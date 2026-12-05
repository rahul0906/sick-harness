import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const dirs: string[] = []

afterEach(async () => {
  vi.unstubAllEnvs()
  vi.resetModules()
  await Promise.all(dirs.splice(0).map(dir => rm(dir, { recursive: true, force: true })))
})

/** Point the Harness home at a fresh directory, so the test never touches the real one. */
async function home(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-pi-installation-'))
  dirs.push(dir)
  vi.stubEnv('DSH_HOME', dir)
  return dir
}

/** Load the module afresh, as a later process would. */
async function installation(): Promise<typeof import('../src/installation-id.ts')> {
  return await import('../src/installation-id.ts')
}

describe('sign-in installation id', () => {
  it('creates one identifier and reuses it for every later sign-in', async () => {
    const dir = await home()
    const first = (await installation()).installationDeviceId()
    expect(first).toMatch(UUID)

    vi.resetModules()
    vi.stubEnv('DSH_HOME', dir)
    const second = await installation()
    expect(second.installationDeviceId()).toBe(first)
    await expect(readFile(join(dir, 'state', 'llm-pi-ai', 'device-id'), 'utf8')).resolves.toBe(`${first}\n`)
  })

  it('addresses the state category of the Harness home', async () => {
    const dir = await home()
    const module = await installation()
    expect(module.installationIdPath()).toBe(join(dir, 'state', 'llm-pi-ai', 'device-id'))
    module.installationDeviceId()
    expect(existsSync(module.installationIdPath())).toBe(true)
  })

  it('reports stored content that is not an identifier instead of replacing it', async () => {
    const dir = await home()
    const path = join(dir, 'state', 'llm-pi-ai', 'device-id')
    await mkdir(join(dir, 'state', 'llm-pi-ai'), { recursive: true })
    await writeFile(path, 'not-a-uuid\n', 'utf8')

    const module = await installation()
    expect(() => module.installationDeviceId()).toThrow(/is not a UUID; delete that file/)
    await expect(readFile(path, 'utf8')).resolves.toBe('not-a-uuid\n')
  })
})
