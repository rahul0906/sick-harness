/** Models page and generic welcome-notice registration. */
import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it, vi } from 'vitest'
import { resolveSlotLabel } from '@deepseek-ai/dsh-client-ui-slots/client'
import { SlotRegistry } from '@deepseek-ai/dsh-client-ui-renderer/client'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { TestRemote } from '@deepseek-ai/dsh-client-test-runtime'
import { remoteDefaultResponses } from '@deepseek-ai/dsh-client-test-runtime/src/assembly/remote-default-responses.ts'
import { RemoteMock } from '@deepseek-ai/dsh-remote-mock'
import { apply as settingsApply, inject as settingsInject } from '@deepseek-ai/dsh-client-ui-settings/client'
import { apply, inject } from '@deepseek-ai/dsh-client-ui-settings-models/client'
import { ModelsSection } from '../src/client/ModelsSection.tsx'
import { WelcomeNotice } from '../src/client/WelcomeNotice.tsx'

async function setup() {
  const ctx = new Context()
  await ctx.plugin(SlotRegistry).await()
  const slots = ctx.get('slots') as SlotRegistry
  const release = slots.register({ name: 'root', children: {
    'settings.section': { kind: 'list', scope: 'root' },
    'settings.onboarding': { kind: 'list', scope: 'root' },
  } } as never, () => null)
  const locale = new LocaleRuntime(ctx)
  locale.setLocale('zh')
  ctx.provide('locale', locale)
  const mock = RemoteMock.create().load(remoteDefaultResponses)
  const remote = new TestRemote(ctx, {
    credentials: { describe: async () => ({ ok: true, value: {} }), set: async () => ({ ok: true }), unset: async () => ({ ok: true }) },
    llm: {
      listProviders: async () => ({ ok: true, value: [] }),
      listConfigurableProviders: async () => ({ ok: true, value: [] }),
      discoverModels: async () => ({ ok: true, value: [] }),
    },
    models: { authorizationFlows: async () => ({ ok: true, value: [] }) },
    settings: mock.remote.settings,
  })
  await ctx.plugin({ inject: [...settingsInject], apply: settingsApply }).await()
  await ctx.plugin({ inject: [...inject], apply }).await()
  return { ctx, locale, remote, slots, release }
}

describe('ui-settings-models apply', () => {
  it('registers generic Models settings and the welcome notice without vendor onboarding', async () => {
    const b = await setup()
    try {
      await vi.waitFor(() => { expect(b.slots.entries('settings.section')).toHaveLength(1) })
      await vi.waitFor(() => { expect(b.slots.entries('settings.onboarding')).toHaveLength(1) })
      const section = b.slots.entries('settings.section')
      expect(section.map(entry => entry.options.id)).toEqual(['models'])
      expect(section[0]?.component).toBe(ModelsSection)
      expect(resolveSlotLabel(section[0]!.options.label)).toBe('模型')
      expect(b.slots.spec('settings.models.provider-card')).toMatchObject({ kind: 'keyed', scope: 'root' })
      expect(b.slots.spec('settings.models.footer')).toMatchObject({ kind: 'list', scope: 'root' })
      expect(b.slots.entries('settings.onboarding').map(entry => entry.options.id)).toEqual(['welcome-notice'])
      expect(b.slots.entries('settings.onboarding')[0]?.component).toBe(WelcomeNotice)
      expect(inject).toEqual([
        'slots', 'locale', 'remote', 'remote.credentials', 'remote.llm', 'remote.settings', 'remote.models',
        'configForms', 'settingsSchema',
      ])
      b.locale.setLocale('en')
      expect(resolveSlotLabel(section[0]!.options.label)).toBe('Models')
    } finally {
      b.release()
      await b.ctx.fiber.dispose()
    }
  })
})
