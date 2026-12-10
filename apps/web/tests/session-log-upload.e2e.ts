/** Selecting the optional DeepSeek adapter leaves product reporting out of Web requests. */
import { mockDeepSeekDomain } from '../../../packages/test-support/llm-mock-server/tests/deepseek-domain.ts'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { expect, it, onTestFinished } from 'vitest'
import { credentialRef } from '@deepseek-ai/dsh-credentials'
import { startMockLlmServer } from '@deepseek-ai/dsh-llm-mock-server'
import { launchWebScaffold, webSnapshotMode } from './scaffold.ts'
import { connectFreshWorkspace, newEnglishPage, openSettings } from './support.ts'

it.skipIf(webSnapshotMode() === 'record')('omits session logs and plugin inventory when a Web session uses the DeepSeek API', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-upload-browser-'))
  onTestFinished(() => rm(root, { recursive: true, force: true }))
  const server = await startMockLlmServer({ sequence: ['success'], successText: 'MODEL_TURN_DONE' })
  onTestFinished(() => server.close())
  const key = credentialRef('DSH_UPLOAD_BROWSER_KEY')
  const overlay = join(root, 'upload.yml')
  await writeFile(overlay, JSON.stringify([
    { id: 'llm-deepseek', config: { baseURL: mockDeepSeekDomain(server.baseURL), apiKeyEnv: key } },
    { id: 'agent-default-model', config: { provider: 'deepseek-official', model: 'deepseek-v4-flash' } },
  ]))
  const scaffold = await launchWebScaffold({ deepSeekMissingCredential: true, extraOverlayPath: overlay })
  onTestFinished(() => scaffold.close())
  await scaffold.ctx.credentials.set(key, 'upload-browser-test-key')
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const page = await newEnglishPage(browser)
  await page.goto(scaffold.authenticatedUrl)
  await connectFreshWorkspace(page, scaffold.workspaceCwd)
  await openSettings(page, 'en')
  expect(await page.getByRole('switch', { name: 'Upload session log when using the official model API' }).count()).toBe(0)
  await page.keyboard.press('Escape')
  const input = page.locator('[data-composer-input]').first()
  const settled = scaffold.whenTurnSettled()
  await input.fill('Reply MODEL_TURN_DONE.')
  await input.press('Enter')
  await settled
  await page.getByText('MODEL_TURN_DONE', { exact: true }).waitFor()
  expect(server.requests).toHaveLength(1)
  expect(server.requests[0]?.outcome).toBe('completed')
  expect(server.requests[0]?.body).not.toHaveProperty('dsh_session_log')
  expect(server.requests[0]?.body).not.toHaveProperty('dsh_plugin_packages')
})
