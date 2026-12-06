/**
 * Model-facing delegation through one configured `ctx.subagents` provider.
 * Provider lifecycle controls tool registration and context-sensitive schema
 * wording. Every delegation starts a managed activation and returns its child
 * id; the subagent runtime owns result delivery and resource cleanup.
 * @module @deepseek-ai/dsh-tool-subagent
 */

import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type {} from '@deepseek-ai/dsh-agent-preset-registry'
import type {} from '@deepseek-ai/dsh-settings'
import { defineTool, ToolContextUnavailableError } from '@deepseek-ai/dsh-tools'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import type { AgentOptions } from '@deepseek-ai/dsh-agent'
import type { ReasoningEffortId } from '@deepseek-ai/dsh-llm/types'
import type { ContentBlock } from '@deepseek-ai/dsh-llm'
import {
  assertSubagentMaxDepth,
  delegationDepthOf,
  parentAgentOptionsForDelegation,
  SubagentError,
} from '@deepseek-ai/dsh-subagent'
import type { SubagentProvider } from '@deepseek-ai/dsh-subagent'
import {
  delegationModelRequest,
  hasConfiguredLlmSelection,
  hasDelegationModelRequest,
  preflightChildLlmRoute,
  requestedAgentOptions,
} from './model-selection.ts'
import type { AllowedModelRoute, DelegationModelRequest } from './model-selection.ts'
import { registerListSubagentModels } from './list-models.ts'
import { SubagentPresetSelection, type PresetSelectionConfig, type PresetSelectionRequest } from './preset-selection.ts'
import {
  assertDelegationRoles, delegationRoleChoices, delegationRoleOptions, selectDelegationRole, type DelegationRole,
} from './roles.ts'
import { SUBAGENT_ROLES_NAMESPACE } from './roles-settings.ts'

/** Untrusted role selection from model/tool JSON. */
interface DelegationRoleRequest {
  readonly role?: unknown
}
// Retains the released Session event declaration in emitted declarations.
import './model-selection-state.ts'
import type {} from './model-selection-settings.ts'

export const name = 'tool-subagent'
export const inject = ['tools', 'subagents', 'systemPrompt']

/**
 * Guidance section every delegation tool shares. Whichever registration the
 * system prompt renders lists the delegation tools the viewing scope's
 * registrations resolve.
 */
const DELEGATION_SECTION = 'tool:subagent'

/** Config: which registered provider this tool delegates to, plus child defaults. */
export interface Config extends PresetSelectionConfig {
  /** The `ctx.subagents` provider name to start runs on (e.g. `spawn`, `acp`). */
  provider: string
  /**
   * Model-facing tool name (default `subagent`). Each loaded instance must use
   * a distinct name.
   */
  toolName?: string
  /**
   * Expose optional child `provider`, `model`, and `reasoning_effort` fields.
   * Requires provider `agentOptions` support. Each call enforces the current
   * Host setting, or restricts explicit selection to the current parent route.
   */
  modelSelection?: boolean
  /**
   * Register the shared `list_subagent_models` tool for this scope.
   * Enable on only one instance per scope; defaults to false and does not
   * enable model selection. Discovery is removed when this instance unloads.
   */
  modelDiscovery?: boolean
  /**
   * Agent options applied to every child; omitted fields use child-loop defaults.
   */
  agentOptions?: AgentOptions
  /**
   * Delegation roles the model may request, keyed by role id.
   *
   * A role is one deployment-chosen child route (`provider`, `model`, optional
   * `reasoningEffort`) and, when declared, the agent preset the child runs
   * under. The model selects a role through the optional `role` argument, so a
   * costly planning or review model and a cheaper implementation model coexist
   * on one tool. A role route is deployment configuration, so it needs no Host
   * model-selection authorization: naming the role is what selects the model.
   * It overlays `agentOptions` and any provider-owned route defaults while route
   * fields named in the call still win. A role's `agentPreset` supplies the
   * composition only when the call omits `agent_preset`, and it must be one of
   * this instance's preset choices; otherwise the mount fails. Roles require a
   * provider with `agentOptions` support, and a role preset additionally requires
   * `agentPreset` support.
   */
  roles?: Record<string, DelegationRole> | undefined
  /**
   * Maximum child depth: a non-negative safe integer (`0` forbids delegation),
   * or `'provider-managed'` to send no cap. A numeric cap
   * requires the provider's `depthLimit` capability (mount fails loud
   * otherwise). The provider checks the calling agent's current depth at every
   * start; the tool remains model-visible so runtime policy owns rejection.
   * `'provider-managed'` is for an out-of-process provider whose recursion
   * budget belongs to the child runtime or its own deployment. Omission reads
   * the current Host subagent depth setting (default `1`) at each delegation.
   */
  maxDepth?: number | 'provider-managed'
}

export const Config: z<Config> = z.object({
  provider: z.string().required(),
  toolName: z.string().default('subagent'),
  modelSelection: z.boolean().default(false),
  modelDiscovery: z.boolean().default(false),
  // Prevent Schemastery from materializing omitted agentOptions as `{}`.
  agentOptions: z.object({
    provider: z.string(),
    model: z.string(),
    reasoningEffort: z.string().min(1) as z<ReasoningEffortId | undefined>,
    maxTokens: z.number().step(1).min(1).max(Number.MAX_SAFE_INTEGER),
  }).default(undefined as unknown as {
    provider: string
    model: string
    reasoningEffort: ReasoningEffortId
    maxTokens: number
  }),
  agentPreset: z.string().min(1),
  allowedAgentPresets: (z.array(z.string().min(1)).min(1) as z<string[] | undefined>).default(undefined),
  roles: z.dict(z.object({
    provider: z.string().min(1).required(),
    model: z.string().min(1).required(),
    reasoningEffort: z.string().min(1) as z<ReasoningEffortId | undefined>,
    agentPreset: z.string().min(1),
  })).default({}) as z<Record<string, DelegationRole> | undefined>,
  maxDepth: z.union([z.natural().max(Number.MAX_SAFE_INTEGER), z.const('provider-managed' as const)]),
})

/**
 * Model-facing wording from the provider's conversation-history descriptor
 * ({@link SubagentProvider.inheritsParentContext}).
 * A fresh child needs a standalone prompt; a forked child already sees the
 * conversation's completed turns — telling the model to restate everything
 * (or, worse, that the child "does not see this conversation") would be false
 * for a fork.
 * @param inheritsConversation - whether the child's conversation is seeded
 *   with the parent's completed turns; this says nothing about tool, service,
 *   scope, or authority inheritance.
 * @returns the tool `description` and the `prompt` parameter description.
 */
function providerWording(inheritsConversation: boolean): { description: string; promptDescription: string } {
  if (inheritsConversation) {
    return {
      description:
        'Delegate a task to a subagent that inherits this conversation: a child agent seeded with all '
        + 'completed turns so far (it does not see the current in-flight turn). Use this when the subtask '
        + 'builds on this conversation\'s context — a follow-up analysis, '
        + 'a review, a continuation — without consuming this conversation\'s context for the work itself. '
        + 'You receive its result, not its intermediate steps.',
      promptDescription:
        'The task for the subagent. It already sees this conversation\'s completed turns, so build on them '
        + 'freely and state only what is new.',
    }
  }
  return {
    description:
      'Delegate a self-contained task to a subagent (a separate agent that works in its own context) '
      + 'to offload focused, independent work — research, a scoped '
      + 'implementation, an analysis — so it does not consume this conversation\'s context. The subagent '
      + 'returns its result, not its intermediate steps.',
    promptDescription:
      'The complete, self-contained task for the subagent. It does not share this '
      + 'conversation\'s context, so include everything it needs.',
  }
}

/**
 * Install one delegation-tool composition.
 * The owning composition shares its registrations across Agents; child startup resolves the selected preset.
 * @param ctx - Context that owns the registrations.
 * @param config - delegation-tool configuration.
 */
export function apply(ctx: Context, config: Config): void {
  for (const field of ['persona', 'toolFilter']) {
    if (Object.hasOwn(config, field)) {
      throw new Error(`tool-subagent: ${field} is no longer supported; configure persona and tool plugins in an Agent Preset and select it with agentPreset (spawn only)`)
    }
  }
  const presets = new SubagentPresetSelection(config)
  /**
   * Roles in effect: this row's declarations overlaid by the user's saved roles.
   * The Host setting wins for a shared id and may add ids of its own.
   */
  const rolesInEffect = (): Record<string, DelegationRole> => ({
    ...config.roles ?? {},
    ...ctx.get('subagentRoles')?.roles() ?? {},
  })
  /** Role ids and their model-facing descriptions, which the tool schema carries. */
  const roleSignature = (roles: Record<string, DelegationRole>): string =>
    JSON.stringify(Object.entries(roles).map(([id, role]) => [id, role.description ?? '']))
  if (presets.configured && ctx.get('agentPresets') === undefined) {
    throw new Error('tool-subagent: agent preset selection requires the agent-presets service')
  }
  assertDelegationRoles(config.roles, presets.selectable, presets.configured)
  // Direct apply() bypasses Schemastery's numeric constraints. A direct-apply
  // omission stays capless (the schema default only runs through the loader).
  if (config.maxDepth !== 'provider-managed') assertSubagentMaxDepth(config.maxDepth)
  const toolName = config.toolName ?? 'subagent'

  const modelSelectionEnabled = config.modelSelection === true

  const assertSubagentProviderConfiguration = (subagentProvider: SubagentProvider): void => {
    // Only this row's declared roles gate the mount. A saved role is user data
    // that can change at any time, so the call that uses one owns its failure
    // instead of removing the tool from every Session until the document is fixed.
    const roles = config.roles ?? {}
    const rolePresetConfigured = Object.values(roles).some(role => role.agentPreset !== undefined)
    presets.assertProvider(subagentProvider)
    if (ctx.subagents.resolveMaxDepth(config.maxDepth) !== undefined && !subagentProvider.capabilities.depthLimit) {
      throw new Error(
        `tool-subagent: provider "${subagentProvider.name}" cannot enforce maxDepth (no depthLimit capability) — `
        + 'set maxDepth: \'provider-managed\' to leave the recursion budget to the provider',
      )
    }
    if (config.agentOptions !== undefined && !subagentProvider.capabilities.agentOptions) {
      throw new Error(
        `tool-subagent: provider "${subagentProvider.name}" does not support child agentOptions`,
      )
    }
    if (modelSelectionEnabled && !subagentProvider.capabilities.agentOptions) {
      throw new Error(
        `tool-subagent: provider "${subagentProvider.name}" does not support child model selection`,
      )
    }
    if (Object.keys(roles).length > 0 && !subagentProvider.capabilities.agentOptions) {
      throw new Error(
        `tool-subagent: provider "${subagentProvider.name}" does not support child agentOptions required by roles`,
      )
    }
    if (rolePresetConfigured
      && (!subagentProvider.capabilities.agentPreset || subagentProvider.inheritsParentContext)) {
      throw new Error(
        `tool-subagent: provider "${subagentProvider.name}" does not support the independent agent preset a role composes`,
      )
    }
  }

  // Validate provider-owned config outside the optional LLM binding so an
  // invalid provider always rejects its registration or this plugin's load.
  ctx.on('subagent/provider-added', (subagentProvider) => {
    if (subagentProvider.name === config.provider) assertSubagentProviderConfiguration(subagentProvider)
  })
  const initialProvider = ctx.subagents.getProvider(config.provider)
  if (initialProvider !== undefined) assertSubagentProviderConfiguration(initialProvider)

  if (config.modelDiscovery === true) registerListSubagentModels(ctx)

  /**
   * Read the Host default child route for a call without route fields. It
   * replaces only parent inheritance: tool or provider route defaults win.
   */
  const settingsDefaultRoute = (subagentProvider: SubagentProvider): AllowedModelRoute | undefined => (
    modelSelectionEnabled && subagentProvider.agentRouteDefaults === undefined
      && config.agentOptions?.provider === undefined && config.agentOptions?.model === undefined
      ? ctx.get('subagentModelSelection')?.defaultRoute()
      : undefined
  )

  // Load order and HMR replacement can change provider availability while
  // this fiber remains active.
  let mounted: {
    subagentProvider: SubagentProvider
    definition: ToolDefinition
    disposeTool: () => Promise<void>
    roleSignature: string
  } | undefined
  const mount = (subagentProvider: SubagentProvider): void => {
    assertSubagentProviderConfiguration(subagentProvider)
    const roles = rolesInEffect()
    const roleIds = Object.keys(roles)
    const rolePresetConfigured = Object.values(roles).some(role => role.agentPreset !== undefined)
    const wording = providerWording(subagentProvider.inheritsParentContext)
    const providerRouteDefaults = subagentProvider.agentRouteDefaults
    const providerSource = config.modelDiscovery === true ? ' Use a provider id listed by `list_subagent_models`.' : ''
    const definition = defineTool({
      name: toolName,
      environment: 'independent',
      guidance: {
        section: DELEGATION_SECTION,
        order: 'TOOL_SUBAGENT',
        retirement: 'The subagent delegation tools are no longer available. Their instructions no longer apply.',
        text: available => `Start independent delegations with ${available.map(name => `\`${name}\``).join(' or ')} together in one assistant message and continue useful work while they run. The concurrency limit of all the subagents is ${ctx.subagents.maxActiveSubagents}. When only waiting for their results remains, end your turn instead of sleeping or polling; the next result starts a new turn. Collect the subagent results required to complete the task before giving the user a final answer.\n\nBash, formatters, code generators, and scripts can overwrite concurrent edits without conflict detection; coordinate their changes explicitly. The agent integrating the work must review the final diff and run relevant tests.`,
      },
      description: wording.description
        + ' This tool starts an independently managed subagent and immediately returns its name. If you are still online when it finishes, the runtime automatically delivers its completion notice. The notice includes the final answer unless the child sent you a message just before finishing.'
        + (subagentProvider.prepareContinuable !== undefined
          ? ' Use `send_message` to steer it while running or continue its conversation after it finishes.'
          : ' This backend does not accept follow-up messages.')
        + (modelSelectionEnabled && subagentProvider.inheritsParentContext
          ? ' Changing the route can prevent provider-side reuse of the inherited conversation prefix.'
          : ''),
      parameters: {
        description: {
          type: 'string',
          required: true,
          description: 'A short (3-5 word) description of the delegated task, for display. '
            + "Use the language of the user's current request.",
        },
        name: {
          type: 'string',
          description: 'Optional short name for the subagent, unique among the subagents you create: lower-case letters, '
            + 'digits, and hyphens, starting with a letter, at most 32 characters; lead is reserved for the root agent. Omitted names default to agent-1, agent-2, and so on.',
        },
        prompt: {
          type: 'string',
          required: true,
          description: wording.promptDescription,
        },
        ...presets.choices === undefined ? {} : {
          agent_preset: {
            type: 'string' as const,
            enum: [...presets.choices],
            description: presets.description,
          },
        },
        ...roleIds.length === 0 ? {} : {
          role: {
            type: 'string' as const,
            enum: roleIds,
            description: 'Delegation role for this child. Each role runs on its configured model'
              + (rolePresetConfigured ? ' and agent preset' : '')
              + '.' + delegationRoleChoices(roles)
              + ' Omit to use the default child model'
              + (rolePresetConfigured ? ' and preset' : '') + '.',
          },
        },
        ...modelSelectionEnabled ? {
          provider: {
            type: 'string' as const,
            description: 'LLM provider id for the subagent. Set it with `model` only when the task requires a specific model.'
              + providerSource,
          },
          model: {
            type: 'string' as const,
            description: 'Model id within that provider; requires `provider`.',
          },
          reasoning_effort: {
            type: 'string' as const,
            description: 'Reasoning effort id; requires `provider` and `model`. Omit to use that model\'s default effort.',
          },
        } : {},
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            kind: { type: 'string', required: true, const: 'activation' },
            name: { type: 'string', required: true },
          },
        },
        render: (_args, value) => [{ type: 'text', text: `started subagent ${value.name}` }],
        presentationMeta: (_args, value) => ({ kind: value.kind, name: value.name }),
      },
      isConcurrencySafe: () => true,
      async execute(args, exec) {
        const parent = exec.agent
        if (!parent) {
          // Non-agent callers provide no parent for delegation ownership.
          throw new ToolContextUnavailableError('subagent tool requires a calling agent (exec.agent was undefined)')
        }

        const role = selectDelegationRole(rolesInEffect(), (args as DelegationRoleRequest).role)
        const requestedPreset = (args as PresetSelectionRequest).agent_preset
        const explicitPreset = requestedPreset !== undefined && requestedPreset !== '' ? requestedPreset : undefined
        let agentPreset: string | undefined
        if (explicitPreset !== undefined) agentPreset = presets.resolve({ agent_preset: explicitPreset })
        else if (role?.agentPreset !== undefined) {
          presets.assertRolePreset(role.agentPreset)
          agentPreset = role.agentPreset
        } else agentPreset = presets.resolve({})
        const modelRequest = delegationModelRequest(args as DelegationModelRequest)
        const roleOptions = delegationRoleOptions(role)
        const settingsRoute = hasDelegationModelRequest(modelRequest) || roleOptions !== undefined
          ? undefined
          : settingsDefaultRoute(subagentProvider)
        const routes = modelSelectionEnabled && hasDelegationModelRequest(modelRequest)
          ? ctx.get('subagentModelSelection')?.allowedRoutes()
          : undefined
        const modelSelectionPolicy = routes === undefined ? undefined : { routes }
        const parentOptions = parentAgentOptionsForDelegation(parent)
        const requiresRoutePreflight = hasDelegationModelRequest(modelRequest)
          || hasConfiguredLlmSelection(config.agentOptions)
          || settingsRoute !== undefined
          || roleOptions !== undefined
        // The role's route is the most specific configured choice: it overlays
        // tool defaults and provider-owned defaults, while route fields named in
        // the call still overlay it. Like an explicit route, the settings route
        // clears configured and inherited effort so the model's default applies.
        const configuredChildAgentOptions = roleOptions !== undefined
          ? { ...providerRouteDefaults, ...config.agentOptions, reasoningEffort: undefined, ...roleOptions }
          : settingsRoute !== undefined
            ? { ...config.agentOptions, ...settingsRoute, reasoningEffort: undefined }
            : requiresRoutePreflight && providerRouteDefaults !== undefined
              ? { ...providerRouteDefaults, ...config.agentOptions }
              : config.agentOptions
        const requestedChildAgentOptions = requestedAgentOptions(
          configuredChildAgentOptions,
          modelRequest,
          modelSelectionEnabled,
          modelSelectionPolicy,
          parentOptions,
        )
        if (subagentProvider.prepareContinuable === undefined && requiresRoutePreflight) {
          const llm = ctx.get('llm')
          if (llm === undefined) {
            throw new ToolContextUnavailableError('cannot resolve the selected child LLM route because the `llm` service is unavailable')
          }
          const inheritParentReasoningEffort = roleOptions === undefined && providerRouteDefaults === undefined
            && !hasDelegationModelRequest(modelRequest) && settingsRoute === undefined
          await preflightChildLlmRoute(
            llm,
            parentOptions,
            requestedChildAgentOptions,
            exec.signal,
            inheritParentReasoningEffort,
          )
          if (ctx.subagents.getProvider(config.provider) !== subagentProvider) {
            throw new SubagentError(
              `subagent provider "${config.provider}" changed while resolving the child LLM route; retry the delegation`,
              'PROVIDER_CHANGED',
            )
          }
        }
        exec.signal.throwIfAborted()
        const maxDepth = ctx.subagents.resolveMaxDepth(config.maxDepth)
        const request = {
          prompt: [{ type: 'text', text: args.prompt }] as ContentBlock[],
          parent,
          ...agentPreset === undefined ? {} : { agentPreset },
          ...requestedChildAgentOptions !== undefined ? { agentOptions: requestedChildAgentOptions } : {},
          ...maxDepth !== undefined ? { maxDepth } : {},
        }

        const started = await ctx.subagents.startActivation({
          provider: config.provider,
          label: args.description,
          ...args.name === undefined ? {} : { name: args.name },
          ...request,
          signal: exec.signal,
          delivery: 'parent',
        })
        return { kind: 'activation' as const, name: started.name }
      },
    })
    const disposeTool = ctx.effect(() => ctx.tools.register(definition))
    mounted = { subagentProvider, definition, disposeTool, roleSignature: roleSignature(roles) }
  }

  // Register listeners before checking presence so no synchronous change is missed.
  ctx.on('subagent/provider-added', (subagentProvider) => {
    if (subagentProvider.name === config.provider && mounted === undefined) mount(subagentProvider)
  })
  ctx.on('subagent/provider-removed', (name) => {
    if (name !== config.provider || mounted === undefined) return
    void mounted.disposeTool()
    mounted = undefined
  })
  // Role ids and descriptions are part of the tool schema, so a settings edit
  // re-registers the definition. Live Agents pick up the new enum on their next
  // assembly; a delegation already running is unaffected.
  ctx.on('settings/document-updated', (ns) => {
    if (ns !== SUBAGENT_ROLES_NAMESPACE || mounted === undefined) return
    if (roleSignature(rolesInEffect()) === mounted.roleSignature) return
    const subagentProvider = mounted.subagentProvider
    void mounted.disposeTool()
    mounted = undefined
    mount(subagentProvider)
  }, { global: true })
  const present = ctx.subagents.getProvider(config.provider)
  if (present !== undefined) {
    mount(present)
  } else {
    // A backend fiber may activate later; a misspelled provider remains visible in this log.
    ctx.logger.info(`subagent provider "${config.provider}" not registered yet; the "${config.toolName ?? 'subagent'}" tool will register when it appears`)
  }
  ctx.systemPrompt.context({
    name: `tool:${toolName}:depth`,
    order: ctx.systemPrompt.getContextOrder('SUBAGENT_DELEGATION'),
    text: (context) => {
      if (context.agent === undefined || mounted === undefined) return ''
      const maxDepth = ctx.subagents.resolveMaxDepth(config.maxDepth)
      if (maxDepth === undefined) return ''
      const depth = delegationDepthOf(context.agent)
      if (depth < maxDepth) return ''
      return `Delegation depth for \`${toolName}\`: current ${depth}, maximum ${maxDepth}, remaining levels 0.`
        + ` Do not call \`${toolName}\` at this depth; carry out the work directly.`
    },
  })
}
