/** API-key candidates, their deployment, and the settings connection they use. */
import { afterEach, describe, expect, it } from 'vitest'
import { DeepSeekAuthError } from '@deepseek-ai/dsh-deepseek-auth'
import { disposeMounted, mount, request, summary } from './harness.ts'

const OFFICIAL = 'https://api.deepseek.com/v1/tools/search'
const ROUTE = 'https://route.deepseek.test/anthropic'

afterEach(disposeMounted)

describe('API-key candidates', () => {
  it.each(['deepseek-official', 'moonshotai', undefined])('selects the API key for route %j', async (route) => {
    const ctx = await mount()
    expect(summary(ctx.deepseekAuth.candidates(request({ route })))).toEqual([`api-key ${OFFICIAL}`])
  })

  it('does not offer the API key when the destination does not accept it', async () => {
    const ctx = await mount()
    expect(ctx.deepseekAuth.candidates(request({ accepts: [], billing: 'api-key' }))).toEqual([])
  })

  it('names the kind registered for a connected route until its plugin unloads', async () => {
    const ctx = await mount()
    const routeKind = () => ctx.deepseekAuth.routeKind('deepseek-official')
    expect(routeKind()).toBeUndefined()
    const plugin = await ctx.plugin({ name: 'api-key-route', inject: ['deepseekAuth'], apply: (scope: typeof ctx) => {
      scope.effect(() => scope.deepseekAuth.connect('api-key', 'deepseek-official', () => ({ baseURL: ROUTE })))
    } })
    expect(routeKind()).toBe('api-key')
    await plugin.dispose()
    expect(routeKind()).toBeUndefined()
  })
})

describe('API-key connections', () => {
  it('uses the connected deployment origin', async () => {
    const ctx = await mount()
    ctx.effect(() => ctx.deepseekAuth.connect('api-key', 'deepseek-official', () => ({ baseURL: ROUTE })))
    expect(summary(ctx.deepseekAuth.candidates(request()))).toEqual(['api-key https://route.deepseek.test/v1/tools/search'])
  })

  it('reads the connected settings for each request', async () => {
    const ctx = await mount()
    let baseURL = ROUTE
    ctx.effect(() => ctx.deepseekAuth.connect('api-key', 'deepseek-official', () => ({ baseURL })))
    baseURL = 'https://next.deepseek.test/anthropic'
    expect(summary(ctx.deepseekAuth.candidates(request()))).toEqual(['api-key https://next.deepseek.test/v1/tools/search'])
  })

  it('removes a connection with the plugin that made it', async () => {
    const ctx = await mount()
    const plugin = await ctx.plugin({ name: 'route', inject: ['deepseekAuth'], apply: (scope: typeof ctx) => {
      scope.effect(() => scope.deepseekAuth.connect('api-key', 'deepseek-official', () => ({ baseURL: ROUTE })))
    } })
    expect(summary(ctx.deepseekAuth.candidates(request()))).toEqual(['api-key https://route.deepseek.test/v1/tools/search'])
    await plugin.dispose()
    expect(summary(ctx.deepseekAuth.candidates(request()))).toEqual([`api-key ${OFFICIAL}`])
  })

  it('refuses a second API-key connection', async () => {
    const ctx = await mount()
    ctx.effect(() => ctx.deepseekAuth.connect('api-key', 'deepseek-official', () => ({ baseURL: ROUTE })))
    expect(() => ctx.deepseekAuth.connect('api-key', 'another-route', () => ({ baseURL: ROUTE })))
      .toThrow(expect.objectContaining({ constructor: DeepSeekAuthError, code: 'DUPLICATE_CONNECTION' }))
  })

  it('prefers a request connection over the shared one', async () => {
    const ctx = await mount()
    ctx.effect(() => ctx.deepseekAuth.connect('api-key', 'deepseek-official', () => ({ baseURL: ROUTE })))
    const own = { 'api-key': { baseURL: 'https://own.deepseek.test/api/v1/tools' } }
    expect(summary(ctx.deepseekAuth.candidates(request({ connections: own })))).toEqual(['api-key https://own.deepseek.test/v1/tools/search'])
  })

  it('marks connected settings unresolved when they fail or name an invalid URL', async () => {
    const ctx = await mount()
    const failure = new Error('settings do not resolve')
    ctx.effect(() => ctx.deepseekAuth.connect('api-key', 'deepseek-official', () => { throw failure }))
    expect(ctx.deepseekAuth.candidates(request())).toEqual([{ kind: 'api-key', unresolved: 'connection', error: failure }])
  })
})
