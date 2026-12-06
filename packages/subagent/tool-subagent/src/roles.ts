/** Deployment-owned delegation roles: one child model route, plus an optional child preset. */

import type { AgentOptions } from '@deepseek-ai/dsh-agent'
import type { ReasoningEffortId } from '@deepseek-ai/dsh-llm/types'
import { ToolArgsError } from '@deepseek-ai/dsh-tools'

/** What one delegation role adds to a child: its model route and, when declared, its composition. */
export interface DelegationRole {
  /** Registered LLM provider id the child requests. */
  readonly provider: string
  /** Provider-owned exact model id the child requests. */
  readonly model: string
  /** Explicit reasoning effort; omission uses the selected model's default. */
  readonly reasoningEffort?: ReasoningEffortId | undefined
  /** Agent preset the child runs under when the call names none. */
  readonly agentPreset?: string | undefined
  /** One sentence telling the model when this role fits; shown with the role value. */
  readonly description?: string | undefined
}

/**
 * Reject delegation roles this tool instance could never honor.
 *
 * A role may name a preset, and this instance can only mount presets it also
 * exposes through `agentPreset` or `allowedAgentPresets`. Validation runs
 * before registration — including for a direct `apply()` that bypasses the
 * schema — so a role pointing at an unreachable preset fails the mount instead
 * of producing a child whose composition contradicts its documented role.
 * @param roles - Configured role id to role mapping.
 * @param selectablePresets - Preset ids this instance can select: the allowlist, or the configured default alone.
 * @param presetsConfigured - Whether this instance configures any preset selection at all.
 * @throws when a role omits a required id, or names a preset this instance cannot select.
 */
export function assertDelegationRoles(
  roles: Readonly<Record<string, DelegationRole>> | undefined,
  selectablePresets: readonly string[],
  presetsConfigured: boolean,
): void {
  if (roles === undefined) return
  for (const [id, role] of Object.entries(roles)) {
    if (id === '') throw new Error('tool-subagent: roles requires a non-empty role id')
    if (role.provider === '' || role.model === '') {
      throw new Error(`tool-subagent: roles["${id}"] requires non-empty provider and model ids`)
    }
    if (role.description === '') {
      throw new Error(`tool-subagent: roles["${id}"] requires a non-empty description or none`)
    }
    if (role.agentPreset === undefined) continue
    if (!presetsConfigured) {
      throw new Error(
        `tool-subagent: roles["${id}"] composes agent preset "${role.agentPreset}", `
        + 'but this tool configures no agentPreset or allowedAgentPresets',
      )
    }
    if (!selectablePresets.includes(role.agentPreset)) {
      throw new Error(
        `tool-subagent: roles["${id}"] composes agent preset "${role.agentPreset}", which this tool does not offer; `
        + `add it to allowedAgentPresets (${selectablePresets.join(', ')})`,
      )
    }
  }
}

/**
 * Read the requested role from model-supplied tool arguments.
 *
 * An empty string counts as omitted, as it does for the other optional
 * delegation fields. The schema constrains the enum, but direct and programmatic
 * callers reach execution without it, so the executor enforces the same rule.
 * @param roles - Configured role id to role mapping.
 * @param requested - Raw `role` argument.
 * @returns the selected role, or undefined when no role was requested.
 * @throws {ToolArgsError} when the value is not one of the configured role ids.
 */
export function selectDelegationRole(
  roles: Readonly<Record<string, DelegationRole>> | undefined,
  requested: unknown,
): DelegationRole | undefined {
  if (roles === undefined || requested === undefined || requested === '') return undefined
  const role = typeof requested === 'string' && Object.hasOwn(roles, requested) ? roles[requested] : undefined
  if (role === undefined) {
    throw new ToolArgsError([`role must be one of: ${Object.keys(roles).join(', ')}`])
  }
  return role
}

/**
 * Model-facing list of the configured roles and what each is for.
 * @param roles - Configured role id to role mapping.
 * @returns one `id: description` entry per role that declares a description, or an empty string.
 */
export function delegationRoleChoices(
  roles: Readonly<Record<string, DelegationRole>> | undefined,
): string {
  const described = Object.entries(roles ?? {})
    .flatMap(([id, role]) => role.description === undefined ? [] : [`${id}: ${role.description}`])
  return described.length === 0 ? '' : ` ${described.join('; ')}.`
}

/**
 * Child options contributed by the selected role.
 * @param role - Selected delegation role, if any.
 * @returns the role's route as child options, or undefined when no role was selected.
 */
export function delegationRoleOptions(role: DelegationRole | undefined): AgentOptions | undefined {
  if (role === undefined) return undefined
  return {
    provider: role.provider,
    model: role.model,
    ...role.reasoningEffort === undefined ? {} : { reasoningEffort: role.reasoningEffort },
  }
}
