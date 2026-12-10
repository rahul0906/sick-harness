/** The shipped minimal profile must stop model dispatch when a durable checkpoint fails. */
import { createServer } from 'node:http'
import { existsSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DeepSeekHarness } from '@deepseek-ai/dsh-sdk-client'
import { describe, expect, it, onTestFinished } from 'vitest'

const dshBin = fileURLToPath(new URL('../../../lib/bin.js', import.meta.url))
const fixture = fileURLToPath(new URL('./fixtures/checkpoint-failure.mjs', import.meta.url))

describe.skipIf(!existsSync(dshBin))('sdk-minimal durability checkpoints', () => {
  it.each([false, true])('checkpoint storage failure with policy disabled=%s', async (disabled) => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-sdk-checkpoint-'))
    onTestFinished(async () => { await rm(root, { recursive: true, force: true }) })
    let modelRequests = 0
    const server = createServer((request, response) => {
      request.resume()
      request.on('end', () => {
        modelRequests += 1
        const events = [
          { choices: [{ index: 0, delta: { role: 'assistant', content: 'OK' }, finish_reason: null }] },
          { choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 3, completion_tokens: 1 } },
        ]
        response.writeHead(200, { 'content-type': 'text/event-stream' })
        for (const event of events) {
          response.write(`data: ${JSON.stringify({
            id: 'checkpoint-response', object: 'chat.completion.chunk', created: 1, model: 'checkpoint-model', ...event,
          })}\n\n`)
        }
        response.end('data: [DONE]\n\n')
      })
    })
    onTestFinished(async () => {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => {
          if (error) reject(error)
          else resolve()
        })
      })
    })
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', resolve)
    })
    const address = server.address()
    if (address === null || typeof address === 'string') throw new Error('model server has no TCP address')
    const patch = join(root, 'checkpoint.patch.yml')
    await writeFile(patch, JSON.stringify([
      { id: 'llm-pi-ai', config: { providers: { 'checkpoint-test': {
        api: 'openai-completions', apiKeyEnv: 'CHECKPOINT_KEY', baseURL: `http://127.0.0.1:${address.port}/v1`,
        models: [{ id: 'checkpoint-model' }],
      } } } },
      { insert: [{ id: 'checkpoint-failure', name: fixture }] },
      ...disabled ? [{ id: 'session-checkpoint-policy', disabled: true }] : [],
    ]))
    const harness = new DeepSeekHarness({
      dshBin, profile: 'sdk-minimal', dshHome: join(root, 'home'),
      cwd: root, processCwd: root, patches: [patch],
      provider: 'checkpoint-test', model: 'checkpoint-model', env: { ...process.env, CHECKPOINT_KEY: 'keyless-checkpoint-test' },
    })
    onTestFinished(async () => { await harness.close() })
    const result = await harness.run('Reply OK without calling tools.')
    expect(modelRequests).toBe(disabled ? 1 : 0)
    const terminal = result.events.findLast(event => event.type === 'turn/end')
    expect(terminal).toMatchObject({ data: { reason: { kind: disabled ? 'completed' : 'error' } } })
    if (disabled) {
      expect(result.finalResponse).toBe('OK')
    } else {
      expect(terminal).toMatchObject({
        data: { reason: { kind: 'error', error: { message: 'sdk checkpoint persistence unavailable' } } },
      })
    }
  })
})
