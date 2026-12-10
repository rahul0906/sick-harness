/** Reads Desktop's language and appearance preferences from the running Web Host. */

import { randomUUID } from 'node:crypto'

/** Native preferences shared with the Web application. */
export interface DesktopStartupPreferences {
  readonly localePreference: string | null
  readonly themePreference: 'light' | 'dark' | 'system'
}

/** Read-only startup settings operations over the authenticated Host API. */
export interface DesktopStartupPreferencesBackend {
  /** @returns the current language and appearance preferences. */
  read(): Promise<DesktopStartupPreferences>
  /** @returns the saved UI language, or null when the user has no preference. */
  readLocalePreference(): Promise<string | null>
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function localePreference(namespaces: unknown[]): string | null {
  const locale = namespaces.find(item => record(item) && item.ns === 'locale')
  if (!record(locale) || !record(locale.value)
    || (locale.value.preference !== undefined && typeof locale.value.preference !== 'string')) {
    throw new Error('desktop startup: invalid locale preference')
  }
  return locale.value.preference ?? null
}

function themePreference(namespaces: unknown[]): DesktopStartupPreferences['themePreference'] {
  const theme = namespaces.find(item => record(item) && item.ns === 'ui-theme')
  if (theme === undefined) return 'system'
  const preference = record(theme) && record(theme.value) ? theme.value.preference : undefined
  if (preference === 'light' || preference === 'dark' || preference === 'system') return preference
  console.warn('desktop appearance: invalid Host theme preference; using system appearance')
  return 'system'
}

/**
 * Connect the main process to Host settings RPC; requests carry only the private Desktop session cookie.
 * @param hostUrl - URL of the running Host; only its origin is used.
 * @param cookie - authenticated Desktop session cookie.
 * @param send - HTTP transport.
 * @returns read-only language and theme preference operations.
 */
export function connectDesktopStartupPreferences(
  hostUrl: string,
  cookie: string,
  send: (input: string, init?: RequestInit) => Promise<Response> = fetch,
): DesktopStartupPreferencesBackend {
  const origin = new URL(hostUrl).origin
  const describe = async (): Promise<unknown[]> => {
    const rpcId = randomUUID()
    const method = 'settings/describe'
    const response = await send(new URL(`/api/${method}`, origin).href, {
      method: 'POST', redirect: 'error',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ type: 'client-request', rpcId, method, payload: { args: {} } }),
    })
    if (!response.ok) throw new Error('desktop startup: Web request failed')
    const envelope: unknown = await response.json()
    if (!record(envelope) || envelope.type !== 'server-response' || envelope.rpcId !== rpcId
      || !record(envelope.result) || envelope.result.ok !== true || !record(envelope.result.value)
      || !Array.isArray(envelope.result.value.namespaces)) {
      throw new Error('desktop startup: invalid settings response')
    }
    return envelope.result.value.namespaces
  }
  return {
    async read() {
      const namespaces = await describe()
      return { localePreference: localePreference(namespaces), themePreference: themePreference(namespaces) }
    },
    async readLocalePreference() { return localePreference(await describe()) },
  }
}
