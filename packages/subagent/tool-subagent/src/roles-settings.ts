/**
 * Host-owned delegation roles that the Subagent settings page edits.
 *
 * A role names a child model route and, optionally, the agent preset that
 * child composes. The settings document stores an ordered list so the page can
 * keep the user's ordering; the tool reads it as a map keyed by role id and
 * overlays it on its own configured roles, so a saved role wins for the same id
 * and adds ids the deployment did not declare.
 * @module @deepseek-ai/dsh-tool-subagent/roles-settings
 */

import type { Volatile } from '@deepseek-ai/cordis'
import { Context, Service } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { SettingsNamespace } from '@deepseek-ai/dsh-settings/types'
import type { ReasoningEffortId } from '@deepseek-ai/dsh-llm/types'
import z from '@deepseek-ai/schemastery'
import type { DelegationRole } from './roles.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** User preference: delegation roles read at each delegation and at tool registration. */
    subagentRoles: SubagentRolesConfig
  }
}

/** Settings namespace this service owns; a settings row id must match it. */
export const SUBAGENT_ROLES_NAMESPACE = brandString<SettingsNamespace>('subagent-roles-settings')

/** One role as the settings document stores it: plain strings, with the id part of the entry. */
export interface DelegationRoleEntry {
  /** Role id the model passes as `role`. */
  readonly id: string
  /** Registered LLM provider id. */
  readonly provider: string
  /** Provider-owned model id. */
  readonly model: string
  /** Adapter-owned effort spelling; omission uses the model's default. */
  readonly reasoningEffort?: string | undefined
  /** Agent preset the child composes when the call names none. */
  readonly agentPreset?: string | undefined
  /** Sentence shown beside the role value. */
  readonly description?: string | undefined
}

/** Deployment base for the preference; the shipped composition defaults it empty. */
export interface Config {
  /** Ordered role list; an empty list leaves the tool's configured roles in effect. */
  roles: Volatile<DelegationRoleEntry[]>
}

/** Host settings owner read by delegation tools for user-defined roles. */
export class SubagentRolesConfig extends Service {
  static Config = z.object({
    roles: z.array(z.object({
      id: z.string().min(1).required(),
      provider: z.string().min(1).required(),
      model: z.string().min(1).required(),
      reasoningEffort: z.string().min(1),
      agentPreset: z.string().min(1),
      description: z.string().min(1),
    })).default([]).volatile(),
  })

  constructor(ctx: Context, private config: Config) {
    super(ctx, 'subagentRoles')
  }

  /**
   * Read the saved roles as the tool consumes them. Each call samples the live
   * setting, so an edit applies to the next delegation in every Session.
   * @returns a detached id-to-role map, or undefined when the user saved none.
   */
  roles(): Record<string, DelegationRole> | undefined {
    const entries = this.config.roles.get()
    if (entries.length === 0) return undefined
    const roles: Record<string, DelegationRole> = {}
    // A repeated id keeps its last entry; the settings page rejects duplicates
    // before saving, so this only settles a hand-edited document.
    for (const entry of entries) {
      roles[entry.id] = {
        provider: entry.provider,
        model: entry.model,
        ...entry.reasoningEffort === undefined
          ? {}
          : { reasoningEffort: brandString<ReasoningEffortId>(entry.reasoningEffort) },
        ...entry.agentPreset === undefined ? {} : { agentPreset: entry.agentPreset },
        ...entry.description === undefined ? {} : { description: entry.description },
      }
    }
    return roles
  }
}

export const name = 'subagent-roles-settings'
export default SubagentRolesConfig
