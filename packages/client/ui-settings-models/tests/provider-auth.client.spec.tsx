// @vitest-environment jsdom
/** Provider OAuth dialog interactions, using a local bidirectional stream. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { ModelAuthorizationEntry, ModelAuthorizationEvent, ModelAuthorizationResponse } from '@deepseek-ai/dsh-api-remotes/client'
import { ProviderAuthorization } from '../src/client/ProviderAuthorization.tsx'
import type { ModelsOperations, ModelAuthorizationStream } from '../src/client/operations.ts'
import { en } from '../src/client/locales.ts'

afterEach(cleanup)

const flow: ModelAuthorizationEntry = {
  key: 'llm-pi-ai/openai' as ModelAuthorizationEntry['key'],
  label: 'OpenAI',
  methods: [{ id: 'oauth', label: 'Sign in with ChatGPT' }],
  inFlight: false,
  credentialStored: false,
}

function operations(
  events: AsyncIterable<ModelAuthorizationEvent>,
  send: (response: ModelAuthorizationResponse) => void = () => {},
  currentFlow: ModelAuthorizationEntry = flow,
) {
  const dispose = vi.fn(async () => {})
  const sendToHost = vi.fn<(response: ModelAuthorizationResponse) => void>(send)
  const stream: ModelAuthorizationStream = {
    [Symbol.asyncIterator]: () => events[Symbol.asyncIterator](),
    send: sendToHost,
    end: () => {},
    dispose,
  }
  const value = {
    storeCredential: vi.fn(async () => undefined),
    removeCredential: vi.fn(async () => undefined),
    writeSettings: vi.fn(),
    discoverModels: vi.fn(),
    authorizationFlows: vi.fn<ModelsOperations['authorizationFlows']>(async () => [currentFlow]),
    authorize: vi.fn<ModelsOperations['authorize']>(() => stream),
  } satisfies ModelsOperations
  return { value, send: sendToHost, dispose }
}

it('renders safe OAuth notices, masks secret prompts, and sends the answer on the active stream', async () => {
  let answerPrompt!: () => void
  const sent: ModelAuthorizationResponse[] = []
  const events = (async function* () {
    yield { type: 'notice', notice: { message: 'Continue in your browser', url: 'javascript:alert(1)' } } as const
    const answered = new Promise<void>((resolve) => { answerPrompt = resolve })
    yield { type: 'prompt', id: '00000000-0000-4000-8000-000000000001', prompt: { kind: 'secret', message: 'Enter the code' } } as const
    await answered
    yield { type: 'settled', status: 'authorized' } as const
  })()
  const actions = operations(events, (response) => { sent.push(response); answerPrompt() })
  render(<ProviderAuthorization provider="openai" displayName="OpenAI" operations={actions.value} t={key => en[key]} />)

  const button = await screen.findByRole('button', { name: 'Sign in with OpenAI' })
  await waitFor(() => { expect((button as HTMLButtonElement).disabled).toBe(false) })
  fireEvent.click(button)
  const input = await screen.findByLabelText('Enter the code')
  expect((input as HTMLInputElement).type).toBe('password')
  expect(screen.getByText('Continue in your browser')).not.toBeNull()
  expect(screen.queryByRole('link')).toBeNull()
  fireEvent.change(input, { target: { value: 'private-answer' } })
  fireEvent.click(screen.getByRole('button', { name: en.authPromptContinue }))

  await screen.findByRole('button', { name: 'Signed in with OpenAI' })
  expect(sent).toEqual([{ promptId: '00000000-0000-4000-8000-000000000001', answer: 'private-answer' }])
  expect(actions.value.authorize).toHaveBeenCalledWith(flow.key, 'oauth')
})

it.each(['localhost', '127.0.0.1'])('keeps the OpenAI callback listener alive until a manual redirect URL is available (%s)', async (host) => {
  let answerPrompt!: () => void
  const sent: ModelAuthorizationResponse[] = []
  const events = (async function* () {
    yield { type: 'notice', notice: { message: 'Complete login in your browser.', url: 'https://auth.example/start' } } as const
    const answered = new Promise<void>((resolve) => { answerPrompt = resolve })
    yield {
      type: 'prompt', id: '00000000-0000-4000-8000-000000000002',
      prompt: { kind: 'text', message: 'Complete login in your browser, or paste the final redirect URL here:', placeholder: `http://${host}:1455/auth/callback` },
    } as const
    await answered
    yield { type: 'settled', status: 'authorized' } as const
  })()
  const actions = operations(events, (response) => { sent.push(response); answerPrompt() })
  render(<ProviderAuthorization provider="openai" displayName="OpenAI" operations={actions.value} t={key => en[key]} />)

  const signInButton = await screen.findByRole('button', { name: 'Sign in with OpenAI' })
  await waitFor(() => { expect((signInButton as HTMLButtonElement).disabled).toBe(false) })
  fireEvent.click(signInButton)
  const link = await screen.findByRole('link', { name: en.authOpenLink })
  const continueButton = await screen.findByRole('button', { name: en.authPromptContinue })
  expect(link.getAttribute('href')).toBe('https://auth.example/start')
  expect((continueButton as HTMLButtonElement).disabled).toBe(true)
  expect(sent).toEqual([])

  const input = screen.getByLabelText(/Complete login in your browser/)
  const callbackUrl = `http://${host}:1455/auth/callback?code=authorization-code&state=state`
  fireEvent.change(input, { target: { value: callbackUrl } })
  expect((continueButton as HTMLButtonElement).disabled).toBe(false)
  fireEvent.click(continueButton)

  await screen.findByRole('button', { name: 'Signed in with OpenAI' })
  expect(sent).toEqual([{
    promptId: '00000000-0000-4000-8000-000000000002',
    answer: callbackUrl,
  }])
})

it('clears a callback prompt withdrawal and keeps reading until credential authorization settles', async () => {
  const promptId = '00000000-0000-4000-8000-000000000003'
  let callbackReceived!: () => void
  const callback = new Promise<void>((resolve) => { callbackReceived = resolve })
  const sent: ModelAuthorizationResponse[] = []
  const events = (async function* () {
    yield { type: 'notice', notice: { message: 'Complete login in your browser.' } } as const
    yield {
      type: 'prompt', id: promptId,
      prompt: { kind: 'text', message: 'Complete login in your browser, or paste the final redirect URL here:', placeholder: 'http://localhost:1455/auth/callback' },
    } as const
    // The loopback callback aborts this prompt while the token exchange continues.
    await callback
    yield { type: 'prompt-withdrawn', id: promptId } as const
    yield { type: 'settled', status: 'authorized' } as const
  })()
  const onAuthorized = vi.fn()
  const actions = operations(events, (response) => { sent.push(response) })
  render(<ProviderAuthorization provider="openai" displayName="OpenAI" operations={actions.value} t={key => en[key]} onAuthorized={onAuthorized} />)

  const button = await screen.findByRole('button', { name: 'Sign in with OpenAI' })
  await waitFor(() => { expect((button as HTMLButtonElement).disabled).toBe(false) })
  fireEvent.click(button)
  const continueButton = await screen.findByRole('button', { name: en.authPromptContinue })
  callbackReceived()
  await waitFor(() => { expect(screen.queryByLabelText(/Complete login in your browser/)).toBeNull() })
  // A click racing with the withdrawal must not send the now-stale prompt id.
  fireEvent.click(continueButton)

  await screen.findByRole('button', { name: 'Signed in with OpenAI' })
  expect(sent).toEqual([])
  expect(onAuthorized).toHaveBeenCalledOnce()
})

it('disposes the authorization stream when the user cancels', async () => {
  let close!: () => void
  const events = (async function* () {
    const closed = new Promise<void>((resolve) => { close = resolve })
    yield { type: 'notice', notice: { message: 'Waiting for sign-in' } } as const
    await closed
  })()
  const actions = operations(events, vi.fn(), { ...flow, key: 'llm-pi-ai/openai-codex' as ModelAuthorizationEntry['key'] })
  actions.dispose.mockImplementation(async () => { close() })
  render(<ProviderAuthorization provider="openai-codex" displayName="OpenAI Codex" operations={actions.value} t={key => en[key]} />)
  const button = await screen.findByRole('button', { name: 'Sign in with OpenAI Codex' })
  await waitFor(() => { expect((button as HTMLButtonElement).disabled).toBe(false) })
  fireEvent.click(button)
  await screen.findByText('Waiting for sign-in')
  fireEvent.click(screen.getByRole('button', { name: en.cancel }))
  await waitFor(() => { expect(actions.dispose).toHaveBeenCalledOnce() })
  expect(screen.queryByText('Waiting for sign-in')).toBeNull()
})
