/** Host-owned delegation roles that the Subagent settings page edits. */
import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { ReasoningEffortId } from '@deepseek-ai/dsh-llm/types'
import SubagentRolesSettings from '../src/roles-settings.ts'

/** Mount the settings service with the roles a document would carry. */
async function settings(roles: object[]) {
  const ctx = new Context()
  await ctx.plugin(SubagentRolesSettings, { roles })
  return { ctx, service: ctx.subagentRoles }
}

describe('subagent roles settings', () => {
  it('reads an empty document as no user roles', async () => {
    const { ctx, service } = await settings([])
    expect(service.roles()).toBeUndefined()
    await ctx.fiber.dispose()
  })

  it('reads saved entries as the tool consumes them', async () => {
    const { ctx, service } = await settings([
      {
        id: 'review',
        provider: 'openai',
        model: 'gpt-6.1-sol',
        reasoningEffort: brandString<ReasoningEffortId>('high'),
        agentPreset: 'reviewer',
        description: 'audits a change',
      },
      { id: 'implement', provider: 'token-harbor', model: 'deepseek-v4.1-flash-1017' },
    ])
    expect(service.roles()).toEqual({
      review: {
        provider: 'openai',
        model: 'gpt-6.1-sol',
        reasoningEffort: 'high',
        agentPreset: 'reviewer',
        description: 'audits a change',
      },
      implement: { provider: 'token-harbor', model: 'deepseek-v4.1-flash-1017' },
    })
    await ctx.fiber.dispose()
  })

  it('keeps the last entry of a repeated id', async () => {
    const { ctx, service } = await settings([
      { id: 'review', provider: 'one', model: 'first' },
      { id: 'review', provider: 'two', model: 'last' },
    ])
    expect(service.roles()).toEqual({ review: { provider: 'two', model: 'last' } })
    await ctx.fiber.dispose()
  })
})
