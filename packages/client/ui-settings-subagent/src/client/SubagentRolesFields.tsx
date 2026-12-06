/** Delegation-role rows inside the shared Subagent settings card. */

import { useCallback } from 'react'
import { Button, IconInfoOutlineRegular, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {
  DelegationRoleDraft,
  SubagentRolesCardFace,
  SubagentRolesCardState,
} from './subagent-roles-card-controller.ts'
import type { SubagentModelSelectionCardState } from './subagent-model-selection-card-controller.ts'
import css from './SubagentRolesFields.module.css'

/** Plain state and edit callbacks supplied by the owning Subagent card. */
export type SubagentRolesFieldsProps = PropsLocale<'settings.subagent'>
  & Pick<SubagentRolesCardFace, 'addRole' | 'removeRole' | 'editRole'>
  & { state: SubagentRolesCardState; models: SubagentModelSelectionCardState }

/** Localized labels one draft row renders. */
interface RoleRowLabels {
  row: string
  id: string
  provider: string
  model: string
  effort: string
  preset: string
  presetHelp: string
  emptyChoice: string
  description: string
  remove: string
}

/** One labeled text input bound to a draft row field. */
function RoleInput(props: {
  label: string
  value: string
  disabled: boolean
  onEdit: (value: string) => void
}) {
  const change = useCallback((event: React.ChangeEvent<HTMLInputElement>): void => {
    props.onEdit(event.target.value)
  }, [props.onEdit])
  return (
    <label className={css.field}>
      <span className={css.label}>{props.label}</span>
      <input
        className={css.input}
        type="text"
        value={props.value}
        disabled={props.disabled}
        spellCheck={false}
        onChange={change}
      />
    </label>
  )
}

/** One selectable catalog option; the id stands in when the catalog carries no name. */
interface ChoiceOption {
  readonly id: string
  readonly name?: string
}

/** One catalog-backed choice field; saved values missing from the catalog remain available. */
function RoleSelect(props: {
  label: string
  value: string
  options: readonly ChoiceOption[]
  emptyChoice: string
  disabled: boolean
  onEdit: (value: string) => void
  help?: string
}) {
  const change = useCallback((event: React.ChangeEvent<HTMLSelectElement>): void => { props.onEdit(event.target.value) }, [props.onEdit])
  const options = props.value !== '' && !props.options.some(option => option.id === props.value)
    ? [{ id: props.value, name: props.value }, ...props.options] : props.options
  return <label className={css.field}>
    <span className={css.label}>{props.label}{props.help === undefined ? null : (
      <Tooltip label={props.help} side="top" portal maxWidth={280} openOnClick>
        <button type="button" className={css.info} aria-label={props.help}><IconInfoOutlineRegular size={13} /></button>
      </Tooltip>
    )}</span>
    <select className={css.input} value={props.value} disabled={props.disabled} onChange={change}>
      <option value="">{props.emptyChoice}</option>
      {options.map(option => <option key={option.id} value={option.id}>{option.name ?? option.id}</option>)}
    </select>
  </label>
}

/** One draft row with its six fields and removal action. */
function RoleRow(props: {
  row: DelegationRoleDraft
  index: number
  labels: RoleRowLabels
  models: SubagentModelSelectionCardState
  presets: readonly ChoiceOption[]
  disabled: boolean
  onEdit: (index: number, patch: Partial<DelegationRoleDraft>) => void
  onRemove: (index: number) => void
}) {
  const { row, index, labels, disabled, onEdit, onRemove } = props
  const editId = useCallback((value: string): void => { onEdit(index, { id: value }) }, [onEdit, index])
  const editProvider = useCallback((value: string): void => { onEdit(index, { provider: value, model: '', reasoningEffort: '' }) }, [onEdit, index])
  const editModel = useCallback((value: string): void => { onEdit(index, { model: value, reasoningEffort: '' }) }, [onEdit, index])
  const editEffort = useCallback((value: string): void => { onEdit(index, { reasoningEffort: value }) }, [onEdit, index])
  const editPreset = useCallback((value: string): void => { onEdit(index, { agentPreset: value }) }, [onEdit, index])
  const editDescription = useCallback((value: string): void => { onEdit(index, { description: value }) }, [onEdit, index])
  const remove = useCallback((): void => { onRemove(index) }, [onRemove, index])
  const providers = props.models.catalogGroups.map(group => ({ id: group.id, name: group.name }))
  const providerModels = props.models.catalogGroups.find(group => group.id === row.provider)?.models ?? []
  const modelOptions = providerModels.map(model => ({ id: model.id, name: model.name }))
  const reasoningEfforts = providerModels.find(model => model.id === row.model)?.reasoning?.efforts ?? []
  const efforts = reasoningEfforts.map(effort => ({ id: effort.id, name: effort.name }))
  return (
    <fieldset className={css.row} disabled={disabled}>
      <legend className={css.legend}>{labels.row}</legend>
      <div className={css.fields}>
        <RoleInput label={labels.id} value={row.id} disabled={disabled} onEdit={editId} />
        <RoleSelect label={labels.provider} value={row.provider} options={providers}
          emptyChoice={labels.emptyChoice} disabled={disabled} onEdit={editProvider} />
        <RoleSelect label={labels.model} value={row.model} options={modelOptions}
          emptyChoice={labels.emptyChoice} disabled={disabled} onEdit={editModel} />
        <RoleSelect label={labels.effort} value={row.reasoningEffort} options={efforts}
          emptyChoice={labels.emptyChoice} disabled={disabled} onEdit={editEffort} />
        <RoleSelect label={labels.preset} value={row.agentPreset} options={props.presets}
          emptyChoice={labels.emptyChoice} disabled={disabled} onEdit={editPreset} help={labels.presetHelp} />
        <RoleInput label={labels.description} value={row.description} disabled={disabled} onEdit={editDescription} />
      </div>
      <Button variant="ghost" disabled={disabled} onClick={remove}>{labels.remove}</Button>
    </fieldset>
  )
}

/**
 * Render one editable row per delegation role, with add and remove actions.
 * @param props - Locale copy, the card snapshot, and its row actions.
 * @returns The staged role list inside the shared card.
 */
export function SubagentRolesFields(props: SubagentRolesFieldsProps) {
  const { t, state, models, addRole, removeRole, editRole } = props
  const disabled = !state.writable || state.saving
  return (
    <div className={css.roles}>
      <p className={css.hint}>{t('subagentRolesHint')}</p>
      {state.roles.length === 0 ? <p className={css.empty}>{t('subagentRolesEmpty')}</p> : null}
      {state.roles.map((role, index) => (
        <RoleRow key={index} row={role} index={index} disabled={disabled} models={models} presets={state.presets}
          onEdit={editRole} onRemove={removeRole}
          labels={{
            row: t('subagentRolesRow').replace('{index}', String(index + 1)),
            id: t('subagentRolesId'),
            provider: t('subagentRolesProvider'),
            model: t('subagentRolesModel'),
            effort: t('subagentRolesEffort'),
            preset: t('subagentRolesPreset'),
            description: t('subagentRolesDescription'),
            presetHelp: t('subagentRolesPresetHelp'),
            emptyChoice: t('subagentRolesUnset'),
            remove: t('subagentRolesRemove').replace('{index}', String(index + 1)),
          }} />
      ))}
      <div className={css.actions}>
        <Button variant="outline" disabled={disabled} onClick={addRole}>{t('subagentRolesAdd')}</Button>
      </div>
      {state.invalid ? <p className={css.invalid} role="alert">{t('subagentRolesInvalid')}</p> : null}
      {state.conflicted ? <p className={css.conflict} role="alert">{t('subagentRolesConflict')}</p> : null}
    </div>
  )
}
