/** Shared projection of the live LLM registry into the browser model catalog. */

import { brandString } from '@deepseek-ai/dsh-brand'
import type { ReasoningEffortId } from '@deepseek-ai/dsh-llm'
import type {} from '@deepseek-ai/dsh-agent-default-model'
import { principalOf, Remote, RemoteError, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import { credentialRef } from '@deepseek-ai/dsh-credentials'
import type {} from '@deepseek-ai/dsh-settings'
import type { Context } from '@deepseek-ai/cordis'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { AuthorizationDeclinedError } from '@deepseek-ai/dsh-authorization'
import type { AuthorizationEntry, AuthorizationPrompt } from '@deepseek-ai/dsh-authorization/types'
import type { RemoteStream } from '@deepseek-ai/dsh-typert-protocol'
import type {
  ModelCatalog,
  ModelAuthorizationEntry,
  ModelAuthorizationEvent,
  ModelAuthorizationResponse,
  ModelReasoning,
} from './types.ts'

const authorizationResponseSchema = z.union([
  z.object({ promptId: z.uuid(), answer: z.string().max(4096) }).strict(),
  z.object({ promptId: z.uuid(), declined: z.literal(true) }).strict(),
])
const MAX_AUTHORIZATION_PROMPTS = 8

/**
 * Build the browser model catalog without requiring a Session.
 * @param ctx - Host context carrying the live LLM registry.
 * @returns successful non-empty provider groups and isolated provider failures.
 */
async function buildModelCatalog(ctx: Context): Promise<ModelCatalog> {
  const defaultSelection = ctx.agentDefaultModel.currentSelection()
  const providers = ctx.llm.listProviders()
  const catalog = await Promise.all(providers.map(async (provider) => {
    try {
      const models = await ctx.llm.listModels(provider.id)
      const entries = await Promise.all(models.map(async (model) => {
        const resolved = await ctx.llm.resolveModelInfo(provider.id, model.id)
        let reasoning: ModelReasoning | undefined
        if (resolved.reasoning !== undefined) {
          reasoning = {
            efforts: resolved.reasoning.efforts.map(effort => ({
              id: effort.id,
              name: effort.name,
              ...(effort.description === undefined ? {} : { description: effort.description }),
            })),
            ...(resolved.reasoning.defaultEffort === undefined
              ? {}
              : { defaultEffort: resolved.reasoning.defaultEffort }),
          }
        }
        return {
          id: model.id,
          name: model.name,
          ...(model.description === undefined ? {} : { description: model.description }),
          ...(reasoning === undefined ? {} : { reasoning }),
          ...(model.badge === undefined ? {} : { badge: model.badge }),
        }
      }))
      return {
        kind: 'group' as const,
        group: { id: provider.id, name: provider.name, models: entries },
      }
    } catch (error) {
      return {
        kind: 'failure' as const,
        failure: {
          id: provider.id,
          name: provider.name,
          message: error instanceof Error ? error.message : String(error),
        },
      }
    }
  }))
  const groups = catalog.flatMap(item => item.kind === 'group' ? [item.group] : [])
    .filter(group => group.models.length > 0)
  return {
    default: { ...defaultSelection },
    routableProviders: groups.map(group => group.id),
    groups,
    failures: catalog.flatMap(item => item.kind === 'failure' ? [item.failure] : []),
  }
}

/**
 * Check configured provider API-key references independently of model availability.
 * @param ctx - Host registry, settings, and credential services.
 * @returns whether any API-key provider has a configured credential.
 */
async function hasProviderApiKey(ctx: Context): Promise<boolean> {
  const settings = ctx.get('settings')
  const credentials = ctx.get('credentials')
  if (settings === undefined || credentials === undefined) {
    throw new RemoteError('models/provider-credentials-unavailable', 'provider credentials are unavailable', {})
  }
  const namespaces = settings.describe({ redactSecrets: true })
  for (const provider of ctx.llm.listConfigurableProviders()) {
    if (provider.provider === 'deepseek-account') continue
    let profile = namespaces.find(namespace => namespace.ns === provider.settingsNs)?.value
    for (const key of provider.settingsPath) {
      profile = typeof profile === 'object' && profile !== null ? Reflect.get(profile, key) : undefined
    }
    if (typeof profile !== 'object' || profile === null) continue
    const ref: unknown = Reflect.get(profile, 'apiKeyEnv')
    if (typeof ref === 'string' && ref.length > 0
      && (await credentials.describe(credentialRef(ref))).configured) return true
  }
  return false
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Host model catalog and default-selection commands. */
    modelController: ModelController
  }
}

/** Global model selection API over the LLM registry and the configured Agent default. */
export class ModelController extends TypertRemoteService {
  static inject = ['llm', 'agentDefaultModel']
  private readonly authorizations = new Map<string, AuthorizationRun>()

  /** @param ctx - Host context containing the model and configuration services. */
  constructor(ctx: Context) {
    super(ctx, 'modelController', { namespace: 'models' })
  }

  /**
   * Make the default an account model after login when no provider API key is configured.
   * A saved default naming a listed account model is retained with its reasoning effort.
   * @returns after saving the first available model or retaining the existing default.
   */
  @Remote
  async initializeDefaultModel(): Promise<void> {
    const provider = 'deepseek-account'
    if (await hasProviderApiKey(this.ctx)) return
    const catalog = await buildModelCatalog(this.ctx)
    const models = catalog.groups.find(group => group.id === provider)?.models ?? []
    const model = models[0]
    if (model === undefined) throw new RemoteError('models/provider-models-unavailable',
      `provider "${provider}" has no available models`, { provider })
    const saved = this.ctx.agentDefaultModel.currentSelection()
    if (saved.provider === provider && models.some(listed => listed.id === saved.model)) return
    const selection = { provider, model: model.id,
      ...model.reasoning?.defaultEffort === undefined ? {}
        : { reasoningEffort: brandString<ReasoningEffortId>(model.reasoning.defaultEffort) },
    }
    await this.ctx.agentDefaultModel.saveSelection(selection)
  }

  /**
   * Describe every currently routable model for Host-generation selectors.
   * @returns provider-grouped models, the deployment default, and isolated provider failures.
   */
  @Remote
  catalog(): Promise<ModelCatalog> {
    return buildModelCatalog(this.ctx)
  }

  /**
   * List pi-ai provider sign-in flows available to the Models page.
   * @returns one entry per flow, with whether a credential is already stored for it.
   * @throws {RemoteError} `models/authorization-owner-only` when the caller is not the Host owner.
   */
  @Remote
  async authorizationFlows(): Promise<readonly ModelAuthorizationEntry[]> {
    const invocation = this.ctx.invocation
    if (principalOf(invocation) !== undefined) {
      throw new RemoteError('models/authorization-owner-only', 'Only the Host owner can sign in to model providers.', {})
    }
    const entries = this.ctx.get('authorization')?.list().filter(entry => entry.key.startsWith('llm-pi-ai/')) ?? []
    const credentials = this.ctx.get('credentials')
    return Promise.all(entries.map(async entry => ({
      ...entry,
      credentialStored: (await credentials?.describeRecord(entry.key))?.configured ?? false,
    })))
  }

  /**
   * Run one provider sign-in while streaming its notices and prompts to the browser.
   * @param key - credential record of a registered pi-ai sign-in flow.
   * @param method - authorization method the flow offers, such as `oauth`.
   * @param signal - cancellation for this attempt, withdrawn when the browser stream closes.
   * @returns a stream of notices, prompt lifecycle events, and one settlement; the browser answers prompts over the same stream.
   * @throws {RemoteError} `models/authorization-owner-only` when the caller is not the Host owner.
   */
  @Remote({ mode: 'stream' })
  async *authorize(
    key: string,
    method: string,
    signal: AbortSignal,
  ): RemoteStream<ModelAuthorizationEvent, ModelAuthorizationResponse> {
    const invocation = this.ctx.invocation
    if (invocation === undefined) throw new RemoteError('gateway/internal', 'provider sign-in requires a Remote stream', {})
    if (principalOf(invocation) !== undefined) {
      throw new RemoteError('models/authorization-owner-only', 'Only the Host owner can sign in to model providers.', {})
    }
    const authorization = this.ctx.get('authorization')
    if (authorization === undefined) throw new RemoteError('gateway/internal', 'provider sign-in is unavailable', {})
    const entry = authorization.describe(key as AuthorizationEntry['key'])
    if (entry === undefined || !key.startsWith('llm-pi-ai/')) {
      throw new RemoteError('gateway/bad-request', 'unknown model-provider sign-in flow', {})
    }
    const run = new AuthorizationRun(key)
    if (this.authorizations.has(key)) {
      throw new RemoteError('models/authorization-busy', 'A sign-in for this provider is already in progress.', { key })
    }
    this.authorizations.set(key, run)
    let cancellationSent = false
    const cancelRun = (): void => {
      if (this.authorizations.get(key) !== run || cancellationSent) return
      cancellationSent = true
      authorization.cancel(entry.key)
    }
    void (async () => {
      try {
        for await (const value of invocation.uplink()) {
          const parsed = authorizationResponseSchema.safeParse(value)
          if (!parsed.success) throw new Error('provider sign-in received an invalid prompt response')
          const response = parsed.data
          const accepted = 'declined' in response
            ? run.answer(response.promptId, undefined)
            : run.answer(response.promptId, response.answer)
          if (!accepted) throw new Error('provider sign-in received an answer for an inactive prompt')
        }
      } finally {
        cancelRun()
      }
    })().catch(() => { cancelRun() })
    const attempt = authorization.begin({
      key: entry.key,
      method,
      signal,
      interaction: {
        notify: (notice) => { run.queue.push({ type: 'notice', notice }) },
        prompt: prompt => run.prompt(prompt),
      },
    })
    void attempt.then(
      (outcome) => { run.queue.push({ type: 'settled', status: outcome.status }) },
      () => { run.queue.push({ type: 'failed', message: 'Sign-in failed. Try again.' }) },
    ).finally(() => { run.queue.close() })
    try {
      for await (const event of run.queue.read(signal)) yield event
    } finally {
      cancelRun()
      run.closePrompts()
      if (this.authorizations.get(key) === run) this.authorizations.delete(key)
    }
  }
}

interface PendingPrompt {
  readonly resolve: (answer: string) => void
  readonly reject: (error: Error) => void
}

/** One stream and its queued interaction events for a browser-owned sign-in. */
class AuthorizationRun {
  readonly queue = new EventQueue<ModelAuthorizationEvent>()
  private readonly pending = new Map<string, PendingPrompt>()
  private readonly withdrawn = new Set<string>()
  private readonly key: string
  private closed = false

  constructor(key: string) { this.key = key }

  async prompt(prompt: AuthorizationPrompt): Promise<string> {
    if (this.closed) throw new Error(`provider sign-in ${this.key} is closed`)
    if (this.pending.size >= MAX_AUTHORIZATION_PROMPTS) {
      throw new Error('provider sign-in exceeded the active prompt limit')
    }
    const id = randomUUID()
    return new Promise<string>((resolve, reject) => {
      const clean = () => { this.pending.delete(id); prompt.signal?.removeEventListener('abort', onAbort) }
      const onAbort = () => {
        clean()
        this.withdrawn.add(id)
        this.queue.push({ type: 'prompt-withdrawn', id })
        reject(new Error('authorization prompt was withdrawn'))
      }
      this.pending.set(id, { resolve: (value) => { clean(); resolve(value) }, reject: (error) => { clean(); reject(error) } })
      if (prompt.signal?.aborted) { onAbort(); return }
      prompt.signal?.addEventListener('abort', onAbort, { once: true })
      const { signal: _signal, ...wirePrompt } = prompt
      this.queue.push({ type: 'prompt', id, prompt: wirePrompt })
    })
  }

  answer(id: string, answer: string | undefined): boolean {
    const pending = this.pending.get(id)
    if (pending === undefined) return this.withdrawn.delete(id)
    if (answer === undefined) pending.reject(new AuthorizationDeclinedError())
    else pending.resolve(answer)
    return true
  }

  closePrompts(): void {
    this.closed = true
    for (const prompt of this.pending.values()) prompt.reject(new Error(`authorization ${this.key} closed`))
    this.pending.clear()
    this.withdrawn.clear()
    this.queue.close()
  }
}

/** Minimal async event queue whose iterator ends when the sign-in settles. */
class EventQueue<T> {
  private readonly values: T[] = []
  private readonly waiters: (() => void)[] = []
  private closed = false

  push(value: T): void { if (!this.closed) { this.values.push(value); this.waiters.shift()?.() } }
  close(): void { this.closed = true; for (const wake of this.waiters.splice(0)) wake() }

  async *read(signal: AbortSignal): AsyncIterable<T> {
    while (true) {
      const value = this.values.shift()
      if (value !== undefined) { yield value; continue }
      if (this.closed || signal.aborted) return
      await new Promise<void>((resolve) => {
        const wake = () => {
          const index = this.waiters.indexOf(wake)
          if (index >= 0) this.waiters.splice(index, 1)
          signal.removeEventListener('abort', wake)
          resolve()
        }
        this.waiters.push(wake)
        signal.addEventListener('abort', wake, { once: true })
      })
    }
  }
}
