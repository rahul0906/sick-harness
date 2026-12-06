/** Shared presentation and actions for the two Host-owned Subagent settings sections. */

import type { SettingsFormShell } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { SubagentLimitsCardFace, SubagentLimitsCardState } from './subagent-limits-card-controller.ts'
import type {
  SubagentModelSelectionCardFace, SubagentModelSelectionCardState,
} from './subagent-model-selection-card-controller.ts'
import type { SubagentRolesCardFace, SubagentRolesCardState } from './subagent-roles-card-controller.ts'

/** Every form source and action the one Subagent card exposes. */
export interface SubagentCardFace {
  hooks: SubagentLimitsCardFace['hooks'] & SubagentModelSelectionCardFace['hooks'] & SubagentRolesCardFace['hooks']
  editLimit: SubagentLimitsCardFace['edit']
  resetLimit: SubagentLimitsCardFace['resetField']
  toggleEnabled: SubagentModelSelectionCardFace['toggleEnabled']
  toggleModel: SubagentModelSelectionCardFace['toggleModel']
  selectDefault: SubagentModelSelectionCardFace['selectDefault']
  retryCatalog: SubagentModelSelectionCardFace['retryCatalog']
  addRole: SubagentRolesCardFace['addRole']
  removeRole: SubagentRolesCardFace['removeRole']
  editRole: SubagentRolesCardFace['editRole']
  /** Save valid drafts through their owning namespace controllers. */
  save: () => void
  /** Discard both drafts without changing persisted settings. */
  discard: () => void
}

/**
 * Derive the shared card state without duplicating either form's subscriptions.
 * @param limits - Current delegation-limit form.
 * @param models - Current model-authorization form.
 * @param roles - Current delegation-roles form.
 * @returns Availability and settlement across the sections this Host serves.
 */
export function subagentCardShell(
  limits: SubagentLimitsCardState,
  models: SubagentModelSelectionCardState,
  roles: SubagentRolesCardState,
): SettingsFormShell {
  const sections = [limits, models, roles].filter(section => section.available)
  return {
    available: sections.length > 0,
    writable: sections.every(section => section.writable),
    dirty: sections.some(section => section.dirty),
    invalid: sections.some(section => section.invalid)
      || (models.available && models.dirty && models.conflicted)
      || (roles.available && roles.dirty && roles.conflicted),
    saving: sections.some(section => section.saving),
    failed: sections.some(section => section.failed),
  }
}

/**
 * Compose one card from the existing forms; each write retains its namespace revision fence.
 * @param limits - Limit form source and actions.
 * @param models - Model form source and actions.
 * @param roles - Delegation-roles form source and actions.
 * @returns Framework-bound sources and shared save/discard actions.
 */
export function subagentCardFace(
  limits: SubagentLimitsCardFace,
  models: SubagentModelSelectionCardFace,
  roles: SubagentRolesCardFace,
): SubagentCardFace {
  return {
    hooks: { ...limits.hooks, ...models.hooks, ...roles.hooks },
    editLimit: limits.edit,
    resetLimit: limits.resetField,
    toggleEnabled: models.toggleEnabled,
    toggleModel: models.toggleModel,
    selectDefault: models.selectDefault,
    retryCatalog: models.retryCatalog,
    addRole: roles.addRole,
    removeRole: roles.removeRole,
    editRole: roles.editRole,
    save: () => {
      const limitState = limits.hooks.subagentLimitsCard.getSnapshot()
      const modelState = models.hooks.subagentModelSelectionCard.getSnapshot()
      const roleState = roles.hooks.subagentRolesCard.getSnapshot()
      const state = subagentCardShell(limitState, modelState, roleState)
      if (!state.available || !state.writable || !state.dirty || state.invalid || state.saving) return
      if (roleState.available && roleState.dirty) roles.save()
      if (modelState.available && modelState.dirty) models.save()
      if (limitState.available && limitState.dirty) limits.save()
    },
    discard: () => {
      if (subagentCardShell(
        limits.hooks.subagentLimitsCard.getSnapshot(),
        models.hooks.subagentModelSelectionCard.getSnapshot(),
        roles.hooks.subagentRolesCard.getSnapshot(),
      ).saving) return
      limits.discard()
      models.discard()
      roles.discard()
    },
  }
}
