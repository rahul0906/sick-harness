/** Registration, credential order and readiness through `ctx.deepseekAuth`, failure classes, and disposal. */
import { Context } from '@deepseek-ai/cordis'
import { credentialRef } from '@deepseek-ai/dsh-credentials'
import DeepSeekAuth from '@deepseek-ai/dsh-deepseek-auth'
import SpeechToText, { SpeechTranscriptionError } from '@deepseek-ai/dsh-experimental-speech-to-text'
import type { SpeechPreparationState, SpeechProviderId } from '@deepseek-ai/dsh-experimental-speech-to-text/types'
import { expect, it, onTestFinished, vi } from 'vitest'
import * as Provider from '../src/index.ts'
import { failed, recognized, serviceDouble, wave } from './service-double.ts'

const id = 'deepseek-asr' as SpeechProviderId
const KEY = credentialRef('DEEPSEEK_API_KEY')

/** Await a classified recognition failure so its code and diagnostic can be checked separately. */
async function rejection(pending: Promise<unknown>): Promise<SpeechTranscriptionError> {
  try { await pending } catch (error) {
    if (error instanceof SpeechTranscriptionError) return error
    throw error
  }
  throw new Error('expected a classified recognition failure')
}

interface Setup {
  /** API-key deployment. */
  readonly baseURL: string
  /** Stored API keys by reference. */
  readonly stored?: Record<string, string>
  /** Credential store failure on every read. */
  readonly storeFailure?: Error
}

async function host(setup: Setup) {
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  await ctx.plugin(SpeechToText, { defaultProvider: 'auto', autoOrder: [id], language: 'auto' })
  const stored = new Map(Object.entries(setup.stored ?? {}))
  const read = <T>(value: T): Promise<T> => setup.storeFailure === undefined ? Promise.resolve(value) : Promise.reject(setup.storeFailure)
  ctx.provide('credentials', {
    resolve: (ref: string) => read(stored.has(ref) ? { value: stored.get(ref) } : undefined),
    describe: (ref: string) => read({ configured: (stored.get(ref)?.length ?? 0) > 0 }),
  } as never)
  await ctx.plugin(DeepSeekAuth)
  ctx.deepseekAuth.connect('api-key', 'deepseek-official', () => ({ baseURL: setup.baseURL, reference: KEY }))
  const fiber = ctx.plugin(Provider, {})
  await fiber
  const speech = ctx.get('speechToText')!
  const state = (): SpeechPreparationState | undefined => speech.snapshot().providers.find(row => row.id === id)?.preparation
  const dictate = (audio = wave(64)) => speech.transcribe(speech.resolve({ audio }), new AbortController().signal)
  return { ctx, speech, state, dictate, stored, fiber }
}

it('sends the WAV to /v1/tools/asr with the API key and reports the service duration', async () => {
  const { baseURL, requests } = await serviceDouble(recognized('你好', 2000))
  const { speech, state, dictate } = await host({ baseURL, stored: { [KEY]: 'sk-key' } })
  await vi.waitFor(() => { expect(state()).toEqual({ phase: 'ready' }) })
  expect(speech.snapshot().providers[0]).toMatchObject({ name: 'DeepSeek', location: 'cloud', languages: ['auto'] })
  expect(() => speech.resolve({ audio: wave(64), language: 'zh' })).toThrow('No registered speech provider supports language: zh')
  const recording = wave(64)
  expect(await dictate(recording)).toMatchObject({ text: '你好', audioSeconds: 2 })
  const [sent] = requests
  expect(sent!.path).toBe('/v1/tools/asr')
  expect(sent!.headers.authorization).toBe('Bearer sk-key')
  expect([sent!.filename, sent!.fileType]).toEqual(['recording.wav', 'audio/wav'])
  expect(sent!.file).toEqual(recording)
})

it('waits for a credential without contacting the service and follows credential changes', async () => {
  const { baseURL, requests } = await serviceDouble(recognized('ok'))
  const { ctx, state, dictate, stored } = await host({ baseURL })
  await vi.waitFor(() => { expect(state()).toEqual({ phase: 'unavailable', reason: 'sign-in-required' }) })
  expect((await rejection(dictate())).code).toBe('sign-in-required')
  stored.set(KEY, 'sk-key')
  ctx.emit('credentials/reference-updated', KEY)
  await vi.waitFor(() => { expect(state()).toEqual({ phase: 'ready' }) })
  stored.delete(KEY)
  ctx.emit('credentials/reference-updated', KEY)
  await vi.waitFor(() => { expect(state()).toEqual({ phase: 'unavailable', reason: 'sign-in-required' }) })
  expect(requests).toHaveLength(0)
})

it('reports an unusable API key and propagates credential store failures', async () => {
  const { baseURL, requests } = await serviceDouble(recognized('ok'))
  const blank = await host({ baseURL, stored: { [KEY]: '   ' } })
  await vi.waitFor(() => { expect(blank.state()).toEqual({ phase: 'ready' }) })
  const unusable = await rejection(blank.dictate())
  expect(unusable.code).toBe('api-key-invalid')
  expect(unusable.message).toContain('DEEPSEEK_API_KEY is blank')
  const locked = await host({ baseURL, storeFailure: new Error('keychain locked') })
  await vi.waitFor(() => { expect(locked.state()).toEqual({ phase: 'failed', message: 'keychain locked' }) })
  await expect(locked.dictate()).rejects.toThrow('keychain locked')
  expect(requests).toHaveLength(0)
})

it('reports a rejected API key', async () => {
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
  onTestFinished(() => { errors.mockRestore() })
  const { baseURL } = await serviceDouble(failed(401, 'Authentication Fails (invalid API key)'))
  const keyed = await host({ baseURL, stored: { [KEY]: 'sk-wrong' } })
  await vi.waitFor(() => { expect(keyed.state()).toEqual({ phase: 'ready' }) })
  const wrongKey = await rejection(keyed.dictate())
  expect([wrongKey.code, wrongKey.message]).toEqual(['api-key-invalid', 'The DeepSeek API key was rejected (HTTP 401)'])
  expect(errors).toHaveBeenCalledWith('[speech-to-text-deepseek]', '/v1/tools/asr rejected the api-key credential: HTTP 401')
})

it('classifies service failures without retrying', async () => {
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
  onTestFinished(() => { errors.mockRestore() })
  const busy = await serviceDouble(failed(503, 'busy'))
  const keyed = await host({ baseURL: busy.baseURL, stored: { [KEY]: 'sk-key' } })
  await vi.waitFor(() => { expect(keyed.state()).toEqual({ phase: 'ready' }) })
  expect(await rejection(keyed.dictate())).toMatchObject({ code: 'rate-limited', message: 'Cloud recognition failed: HTTP 503: busy' })
  expect(busy.requests).toHaveLength(1)
  expect(errors).toHaveBeenCalledWith('[speech-to-text-deepseek]', '/v1/tools/asr failed (rate-limited): HTTP 503: busy')
})

it('rejects malformed and oversized recordings before reading a credential', async () => {
  const { baseURL, requests } = await serviceDouble(recognized('ok'))
  const { ctx, speech, state } = await host({ baseURL })
  await vi.waitFor(() => { expect(state()).toEqual({ phase: 'ready' }) })
  await expect(speech.transcribe(speech.resolve({ audio: new Uint8Array(8) }), new AbortController().signal))
    .rejects.toMatchObject({ code: 'invalid-audio' })
  const small = ctx.plugin(Provider, { providerId: 'deepseek-small', maxRequestBytes: 100 })
  await small
  await expect(speech.transcribe(speech.resolve({ audio: wave(64), providerId: 'deepseek-small' as SpeechProviderId }),
    new AbortController().signal)).rejects.toMatchObject({ code: 'invalid-audio', message: 'Recording is 108 bytes; the service accepts 100' })
  expect(requests).toHaveLength(0)
})

it('withdraws the registration and stops publishing when the plugin unloads', async () => {
  const { baseURL } = await serviceDouble(recognized('ok'))
  const { speech, fiber, dictate } = await host({ baseURL })
  expect(speech.listProviders().map(row => row.id)).toEqual([id])
  await fiber.dispose()
  expect(speech.listProviders()).toEqual([])
  expect(() => dictate()).toThrow('unavailable')
})
