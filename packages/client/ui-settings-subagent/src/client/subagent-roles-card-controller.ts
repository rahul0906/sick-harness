/** Staged editor for the Host-owned delegation roles. */

import type { SnapshotStore } from '@deepseek-ai/dsh-client-store'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type { SettingsFormScope, SettingsFormShell } from '@deepseek-ai/dsh-client-ui-primitives/client'

/** Namespace of the Host-owned delegation roles. */
export const SUBAGENT_ROLES_NS = 'subagent-roles-settings'

/** One role as the settings document stores it. */
export interface DelegationRoleSettingsEntry {
  /** Role id the delegating agent passes as `role`. */
  id: string
  /** Registered LLM provider id. */
  provider: string
  /** Provider-owned model id. */
  model: string
  /** Optional explicit reasoning effort. */
  reasoningEffort?: string
  /** Optional agent preset the child composes when the call names none. */
  agentPreset?: string
  /** Optional sentence shown beside the role value. */
  description?: string
}

/** Settings fields stored for delegation roles. */
export interface SubagentRolesSettings {
  /** Ordered roles; an empty list leaves each delegation tool's own roles in effect. */
  roles: DelegationRoleSettingsEntry[]
}

/** One row of the staged editor; every field is a plain string input. */
export interface DelegationRoleDraft {
  id: string
  provider: string
  model: string
  reasoningEffort: string
  agentPreset: string
  description: string
}

/** State rendered by the delegation-roles section. */
export interface SubagentRolesCardState extends SettingsFormShell {
  /** Draft rows in display order. */
  roles: readonly DelegationRoleDraft[]
  /** Presets currently available to compose a child Agent. */
  presets: readonly { id: string; name?: string }[]
  /** Whether a row is incomplete or repeats another row's id. */
  invalid: boolean
  /** Whether a newer Host revision invalidated the current draft. */
  conflicted: boolean
}

/** Registration-side face for the delegation-roles section. */
export interface SubagentRolesCardFace {
  hooks: {
    /** Card snapshot bound by the renderer as useSubagentRolesCard. */
    subagentRolesCard: SnapshotStore<SubagentRolesCardState>
  }
  /** Append an empty row. */
  addRole: () => void
  /** Remove one row by position. */
  removeRole: (index: number) => void
  /** Replace one row. */
  editRole: (index: number, patch: Partial<DelegationRoleDraft>) => void
  /** Persist the staged rows as one revision-fenced mutation. */
  save: () => void
  /** Drop the staged rows. */
  discard: () => void
}

/** Host entry to editor row; absent optional values become empty inputs. */
function toDraft(entry: DelegationRoleSettingsEntry): DelegationRoleDraft {
  return {
    id: entry.id,
    provider: entry.provider,
    model: entry.model,
    reasoningEffort: entry.reasoningEffort ?? '',
    agentPreset: entry.agentPreset ?? '',
    description: entry.description ?? '',
  }
}

/** Editor row to stored entry; trimmed values and empty optional fields are dropped. */
function toEntry(row: DelegationRoleDraft): DelegationRoleSettingsEntry {
  const id = row.id.trim()
  const provider = row.provider.trim()
  const model = row.model.trim()
  const reasoningEffort = row.reasoningEffort.trim()
  const agentPreset = row.agentPreset.trim()
  const description = row.description.trim()
  return {
    id,
    provider,
    model,
    ...reasoningEffort === '' ? {} : { reasoningEffort },
    ...agentPreset === '' ? {} : { agentPreset },
    ...description === '' ? {} : { description },
  }
}

/** Whether two row lists describe the same saved value. */
function sameEntries(left: readonly DelegationRoleSettingsEntry[], right: readonly DelegationRoleSettingsEntry[]): boolean {
  return left.length === right.length
    && left.every((entry, index) => JSON.stringify(entry) === JSON.stringify(right[index]))
}

/** Whether a row list can be saved: every row complete, ids unique. */
function entriesProblem(rows: readonly DelegationRoleDraft[]): boolean {
  const ids = new Set<string>()
  for (const row of rows) {
    const id = row.id.trim()
    if (id === '' || row.provider.trim() === '' || row.model.trim() === '') return true
    if (ids.has(id)) return true
    ids.add(id)
  }
  return false
}

/** Bridges one configuration form onto a staged roles list. */
export class SubagentRolesCardController {
  private presets: { id: string; name?: string }[] = []
  private draft: DelegationRoleDraft[] | undefined
  private draftRevision: number | undefined
  private saving = false
  private failed = false
  private conflicted = false
  private disposed = false
  private saveGeneration = 0
  private readonly store: SnapshotStore<SubagentRolesCardState>
  private readonly unsubscribe: () => void

  /**
   * @param scope - bound `subagent-roles-settings` configuration form.
   */
  constructor(private readonly scope: SettingsFormScope<SubagentRolesSettings>, private readonly ctx: ClientContext) {
    this.store = createSnapshotStore(this.projection())
    this.unsubscribe = scope.subscribe(() => {
      if (!this.saving && this.draft !== undefined
        && this.scope.getSnapshot().revision !== this.draftRevision) {
        if (this.matchesHost()) this.clearDraft()
        else this.conflicted = true
      }
      this.publish()
    })
    void this.loadPresets()
  }

  /** Stop observing settings and suppress late write settlements. */
  dispose(): void {
    this.disposed = true
    this.saveGeneration += 1
    this.unsubscribe()
  }

  /**
   * Build the renderer face for this section.
   * @returns The snapshot and staged actions injected into the renderer.
   */
  inject(): SubagentRolesCardFace {
    return {
      hooks: { subagentRolesCard: this.store },
      addRole: () => { this.addRole() },
      removeRole: (index) => { this.removeRole(index) },
      editRole: (index, patch) => { this.editRole(index, patch) },
      save: () => { void this.save() },
      discard: () => { this.discard() },
    }
  }

  private currentEntries(): DelegationRoleSettingsEntry[] {
    return (this.scope.getSnapshot().value?.roles ?? []).map(entry => ({ ...entry }))
  }

  private draftEntries(): DelegationRoleSettingsEntry[] {
    return this.rows().map(toEntry)
  }

  private rows(): DelegationRoleDraft[] {
    return this.draft ?? this.currentEntries().map(toDraft)
  }

  private matchesHost(): boolean {
    return this.draft === undefined || sameEntries(this.draftEntries(), this.currentEntries())
  }

  private beginDraft(): DelegationRoleDraft[] {
    if (this.draft === undefined) {
      this.draft = this.currentEntries().map(toDraft)
      this.draftRevision = this.scope.getSnapshot().revision
    }
    return this.draft
  }

  private addRole(): void {
    if (!this.editable()) return
    this.beginDraft().push({ id: '', provider: '', model: '', reasoningEffort: '', agentPreset: '', description: '' })
    this.failed = false
    this.publish()
  }

  private removeRole(index: number): void {
    if (!this.editable()) return
    const rows = this.beginDraft()
    if (index < 0 || index >= rows.length) return
    rows.splice(index, 1)
    this.failed = false
    this.publish()
  }

  private editRole(index: number, patch: Partial<DelegationRoleDraft>): void {
    if (!this.editable()) return
    const rows = this.beginDraft()
    const row = rows[index]
    if (row === undefined) return
    rows[index] = { ...row, ...patch }
    this.failed = false
    this.publish()
  }

  private editable(): boolean {
    const snapshot = this.scope.getSnapshot()
    return !this.disposed && snapshot.status === 'ready' && snapshot.writable && !this.saving
  }

  private clearDraft(): void {
    this.draft = undefined
    this.draftRevision = undefined
    this.failed = false
    this.conflicted = false
  }

  private discard(): void {
    if (this.saving) return
    this.clearDraft()
    this.publish()
  }

  private async save(): Promise<void> {
    const snapshot = this.scope.getSnapshot()
    if (this.disposed || snapshot.status !== 'ready' || !snapshot.writable || this.saving) return
    if (this.draft === undefined || this.matchesHost() || entriesProblem(this.draft)) return
    if (snapshot.revision !== this.draftRevision) {
      this.conflicted = true
      this.publish()
      return
    }
    const generation = this.saveGeneration
    this.saving = true
    this.failed = false
    this.conflicted = false
    this.publish()
    await this.scope.mutate([{ op: 'set', path: ['roles'], value: this.draftEntries() }], this.draftRevision)
    if (generation !== this.saveGeneration) return
    const landed = this.matchesHost()
    this.saving = false
    this.failed = !landed
    if (landed) this.clearDraft()
    this.publish()
  }

  private projection(): SubagentRolesCardState {
    const snapshot = this.scope.getSnapshot()
    const rows = this.rows()
    return {
      available: snapshot.status === 'ready',
      writable: snapshot.writable,
      dirty: !this.matchesHost(),
      invalid: entriesProblem(rows),
      saving: this.saving,
      failed: this.failed,
      // The snapshot store freezes what it publishes; the draft stays mutable.
      roles: rows.map(row => ({ ...row })),
      presets: this.presets,
      conflicted: this.conflicted,
    }
  }

  private async loadPresets(): Promise<void> {
    const result = await this.ctx.remote.agentPresets.list()
    if (this.disposed || !result.ok) return
    this.presets = result.value.presets.filter(preset => preset.broken === undefined)
      .map(({ id, name }) => ({ id, ...name === undefined ? {} : { name } }))
    this.publish()
  }

  private publish(): void {
    this.store.set(this.projection())
  }
}
