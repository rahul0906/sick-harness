/** Host-side Remote authorization stream behavior for the Models page. */
import { describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { ModelController } from '../src/models.ts'
import type { ModelAuthorizationEvent } from '../src/types.ts'

const KEY = 'llm-pi-ai/openai-codex'
const ENTRY = {
  key: KEY,
  label: 'ChatGPT (Codex)',
  methods: [{ id: 'oauth', label: 'Sign in with ChatGPT' }],
  inFlight: false,
}

interface Request {
  method: string
  signal: AbortSignal
  interaction: {
    notify: (notice: { message: string; url?: string }) => void
    prompt: (prompt: { kind: 'text'; message: string; signal?: AbortSignal }) => Promise<string>
  }
}

/** A single-owner stream fixture with a controllable client-to-Host uplink. */
function harness(options: {
  principal?: 'owner' | 'guest'
  entries?: readonly { key: string; label: string; methods: readonly { id: string; label: string }[]; inFlight: boolean }[]
  begin?: (request: Request) => Promise<{ status: 'authorized' | 'cancelled' }>
} = {}) {
  const queue: unknown[] = []
  const waiters: Array<(item: IteratorResult<unknown>) => void> = []
  const uplink = async function *() {
    while (true) {
      const item = queue.shift()
      if (item !== undefined) { yield item; continue }
      const next = await new Promise<IteratorResult<unknown>>((resolve) => { waiters.push(resolve) })
      if (next.done) return
      yield next.value
    }
  }
  const send = (item: unknown): void => {
    const waiter = waiters.shift()
    if (waiter === undefined) queue.push(item)
    else waiter({ done: false, value: item })
  }
  const authorization = {
    list: () => options.entries ?? [ENTRY],
    describe: (key: string) => (options.entries ?? [ENTRY]).find(entry => entry.key === key),
    begin: options.begin ?? (async () => ({ status: 'authorized' as const })),
    cancel: vi.fn(),
  }
  const ctx = new Context()
  ctx.provide('authorization', authorization as never)
  const invocation = {
    peer: { principal: { kind: options.principal ?? 'owner' } },
    uplink,
  }
  const controller = new ModelController(ctx.extend({ invocation }))
  const abort = new AbortController()
  const stream = controller.authorize(KEY, 'oauth', abort.signal)
  return { controller, abort, stream: stream[Symbol.asyncIterator](), send, authorization }
}

describe('Models provider authorization stream', () => {
  it('requires the owner before starting a provider sign-in', async () => {
    const { stream } = harness({ principal: 'guest' })
    await expect(stream.next()).rejects.toMatchObject({ code: 'models/authorization-owner-only' })
  })

  it('lists only pi-ai authorization flows', async () => {
    const fixture = harness({ entries: [
      ENTRY,
      { ...ENTRY, key: 'other-provider/account' },
      { ...ENTRY, key: 'llm-pi-ai/anthropic' },
    ] })
    await expect(fixture.controller.authorizationFlows()).resolves.toEqual([
      { ...ENTRY, credentialStored: false },
      { ...ENTRY, key: 'llm-pi-ai/anthropic', credentialStored: false },
    ])
  })

  it('correlates a prompt response and forwards the settled result', async () => {
    let promptAnswer: Promise<string> | undefined
    const fixture = harness({ begin: async (request) => {
      request.interaction.notify({ message: 'Continue in your browser', url: 'https://example.test/login' })
      promptAnswer = request.interaction.prompt({ kind: 'text', message: 'Enter the code' })
      await promptAnswer
      return { status: 'authorized' }
    } })
    const notice = await fixture.stream.next()
    expect(notice.value).toMatchObject({ type: 'notice', notice: { message: 'Continue in your browser' } })
    const prompt = await fixture.stream.next()
    expect(prompt.value).toMatchObject({ type: 'prompt', prompt: { kind: 'text', message: 'Enter the code' } })
    const event = prompt.value as Extract<ModelAuthorizationEvent, { type: 'prompt' }>
    fixture.send({ promptId: event.id, answer: 'ABCD-EFGH' })
    await expect(promptAnswer).resolves.toBe('ABCD-EFGH')
    await expect(fixture.stream.next()).resolves.toMatchObject({
      value: { type: 'settled', status: 'authorized' },
    })
    await expect(fixture.stream.next()).resolves.toMatchObject({ done: true })
  })

  it('forwards prompt withdrawal before a callback attempt settles', async () => {
    const callback = new AbortController()
    const fixture = harness({ begin: async (request) => {
      const answer = request.interaction.prompt({ kind: 'text', message: 'Paste the redirect URL', signal: callback.signal })
      callback.abort()
      await expect(answer).rejects.toThrow('authorization prompt was withdrawn')
      return { status: 'authorized' }
    } })
    const prompt = await fixture.stream.next()
    const id = (prompt.value as Extract<ModelAuthorizationEvent, { type: 'prompt' }>).id
    await expect(fixture.stream.next()).resolves.toMatchObject({ value: { type: 'prompt-withdrawn', id } })
    fixture.send({ promptId: id, answer: 'late answer' })
    await new Promise<void>((resolve) => { setImmediate(resolve) })
    expect(fixture.authorization.cancel).not.toHaveBeenCalled()
    await expect(fixture.stream.next()).resolves.toMatchObject({ value: { type: 'settled', status: 'authorized' } })
    await expect(fixture.stream.next()).resolves.toMatchObject({ done: true })
  })

  it('isolates attempts by credential key and rejects a duplicate attempt for one key', async () => {
    const started = Promise.withResolvers<undefined>()
    const settle = Promise.withResolvers<{ status: 'authorized' }>()
    const fixture = harness({ begin: async () => { started.resolve(undefined); return settle.promise } })
    const opening = fixture.stream.next()
    await started.promise
    const duplicate = fixture.controller.authorize(KEY, 'oauth', new AbortController().signal)[Symbol.asyncIterator]()
    await expect(duplicate.next()).rejects.toMatchObject({ code: 'models/authorization-busy' })
    settle.resolve({ status: 'authorized' })
    await expect(opening).resolves.toMatchObject({ value: { type: 'settled', status: 'authorized' } })
    await expect(fixture.stream.next()).resolves.toMatchObject({ done: true })
  })

  it('cancels on an oversized or malformed prompt response', async () => {
    const started = Promise.withResolvers<undefined>()
    const settle = Promise.withResolvers<{ status: 'cancelled' }>()
    const fixture = harness({ begin: async () => { started.resolve(undefined); return settle.promise } })
    const reading = fixture.stream.next()
    await started.promise
    fixture.send({ promptId: 'not-a-uuid', answer: 'x'.repeat(4097) })
    await vi.waitFor(() => { expect(fixture.authorization.cancel).toHaveBeenCalledWith(KEY) })
    settle.resolve({ status: 'cancelled' })
    await expect(reading).resolves.toMatchObject({ value: { type: 'settled', status: 'cancelled' } })
    await expect(fixture.stream.next()).resolves.toMatchObject({ done: true })
  })

  it('cancels the matching attempt when the browser withdraws its stream', async () => {
    const started = Promise.withResolvers<undefined>()
    const fixture = harness({ begin: request => new Promise((resolve) => {
      started.resolve(undefined)
      request.signal.addEventListener('abort', () => { resolve({ status: 'cancelled' }) }, { once: true })
    }) })
    const reading = fixture.stream.next()
    await started.promise
    fixture.abort.abort()
    await expect(reading).resolves.toMatchObject({ value: { type: 'settled', status: 'cancelled' } })
    await expect(fixture.stream.next()).resolves.toMatchObject({ done: true })
    expect(fixture.authorization.cancel).toHaveBeenCalledExactlyOnceWith(KEY)
  })

  it('reports a generic failed event when the provider flow rejects', async () => {
    const fixture = harness({ begin: async () => { throw new Error('private provider failure') } })
    await expect(fixture.stream.next()).resolves.toMatchObject({
      value: { type: 'failed', message: 'Sign-in failed. Try again.' },
    })
    await expect(fixture.stream.next()).resolves.toMatchObject({ done: true })
  })
})
