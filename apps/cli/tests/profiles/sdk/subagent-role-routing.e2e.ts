/** A saved delegation role routes a shipped SDK-profile child to its own model. */
import { createServer } from 'node:http'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DeepSeekHarness } from '@deepseek-ai/dsh-sdk-client'
import { expect, it, onTestFinished } from 'vitest'
import { messagesResponse } from './fixtures/messages-response.ts'
import { profileEnvironment } from './fixtures/profile-environment.ts'

interface LocalMessagesServer {
  readonly baseURL: string
  readonly close: () => Promise<void>
}

async function localMessagesServer(handler: (request: IncomingMessage, response: ServerResponse) => void): Promise<LocalMessagesServer> {
  const server = createServer(handler)
  await new Promise<void>((resolve, reject) => {
    const onError = (error: Error): void => reject(error)
    server.once('error', onError)
    server.listen(0, '127.0.0.1', () => {
      server.off('error', onError)
      resolve()
    })
  })
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('model server did not bind a TCP port')
  return {
    baseURL: `http://127.0.0.1:${address.port}`,
    close: () => new Promise<void>((resolve, reject) => {
      server.close(error => error === undefined ? resolve() : reject(error))
      server.closeAllConnections()
    }),
  }
}

function collectBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    request.on('data', (chunk: Buffer) => chunks.push(chunk))
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    request.on('error', reject)
  })
}

function parsedModel(body: string): string | undefined {
  const request: unknown = JSON.parse(body)
  if (typeof request !== 'object' || request === null || !('model' in request)) return undefined
  const model = request.model
  return typeof model === 'string' ? model : undefined
}

function roleChoices(body: string): unknown {
  const request: unknown = JSON.parse(body)
  if (typeof request !== 'object' || request === null || !('tools' in request) || !Array.isArray(request.tools)) return undefined
  const tool = request.tools.find(value => typeof value === 'object' && value !== null && 'name' in value && value.name === 'subagent')
  if (typeof tool !== 'object' || tool === null || !('input_schema' in tool)
    || typeof tool.input_schema !== 'object' || tool.input_schema === null || !('properties' in tool.input_schema)
    || typeof tool.input_schema.properties !== 'object' || tool.input_schema.properties === null
    || !('role' in tool.input_schema.properties) || typeof tool.input_schema.properties.role !== 'object'
    || tool.input_schema.properties.role === null || !('enum' in tool.input_schema.properties.role)) return undefined
  return tool.input_schema.properties.role.enum
}

function containsAssistantText(notification: { method: string; params: Record<string, unknown> }, text: string): boolean {
  if (notification.method !== 'session.event' || notification.params.sessionId !== 'main') return false
  const event = notification.params.event
  if (typeof event !== 'object' || event === null || !('type' in event) || event.type !== 'assistant/message'
    || !('data' in event) || typeof event.data !== 'object' || event.data === null || !('message' in event.data)
    || typeof event.data.message !== 'object' || event.data.message === null || !('content' in event.data.message)
    || !Array.isArray(event.data.message.content)) return false
  return event.data.message.content.some(block => typeof block === 'object' && block !== null && 'text' in block
    && block.text === text)
}

function toolResponse(name: string, id: string, args: Record<string, unknown>): string {
  const events = [
    { type: 'message_start', message: { id: 'sdk-role-response', model: 'test-model', usage: { input_tokens: 3, output_tokens: 0 } } },
    { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id, name, input: {} } },
    { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(args) } },
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 1 } },
    { type: 'message_stop' },
  ]
  return events.map(event => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join('')
}

async function withTimeout<T>(promise: Promise<T>, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(`timed out waiting for ${label}`)), 15_000)
      }),
    ])
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

it('routes a settings-selected implementation role to a separate model and returns its result', { retry: 0 }, async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-sdk-subagent-role-'))
  const servers: LocalMessagesServer[] = []
  const rootRequests: { body: string; key: string | undefined }[] = []
  const childRequests: { body: string; key: string | undefined }[] = []
  const rootFollowupAnswered = Promise.withResolvers<undefined>()
  const childRequestSeen = Promise.withResolvers<undefined>()
  const implementationResult = 'IMPLEMENTATION_RESULT_FROM_CHILD'
  const rootFinal = 'ROOT_CONFIRMED_CHILD_RESULT'

  onTestFinished(async () => {
    rootFollowupAnswered.resolve(undefined)
    childRequestSeen.resolve(undefined)
    for (const server of servers) await server.close()
    await rm(root, { recursive: true, force: true })
  })

  const childServer = await localMessagesServer((request, response) => {
    void collectBody(request).then(async (body) => {
      childRequests.push({
        body,
        key: typeof request.headers['x-api-key'] === 'string' ? request.headers['x-api-key'] : undefined,
      })
      childRequestSeen.resolve(undefined)
      // Keep the child request open until the parent answers its follow-up.
      await rootFollowupAnswered.promise
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      response.end(messagesResponse({ type: 'text', text: implementationResult }, 'end_turn'))
    }).catch((error) => {
      response.writeHead(500)
      response.end(String(error))
    })
  })
  servers.push(childServer)
  const rootServer = await localMessagesServer((request, response) => {
    void collectBody(request).then(async (body) => {
      rootRequests.push({
        body,
        key: typeof request.headers['x-api-key'] === 'string' ? request.headers['x-api-key'] : undefined,
      })
      if (rootRequests.length === 1) {
        response.writeHead(200, { 'content-type': 'text/event-stream' })
        response.end(toolResponse('subagent', 'delegate-implementation', {
          description: 'Implement change',
          name: 'implementer', prompt: 'Implement the requested change.', role: 'implement',
        }))
        return
      }
      if (rootRequests.length === 2) {
        // Both requests must reach their endpoints before either can finish.
        await withTimeout(childRequestSeen.promise, 'implementation provider request')
        response.writeHead(200, { 'content-type': 'text/event-stream' })
        response.end(messagesResponse({ type: 'text', text: 'Implementation started.' }, 'end_turn'))
        rootFollowupAnswered.resolve(undefined)
        return
      }
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      response.end(messagesResponse({ type: 'text', text: rootFinal }, 'end_turn'))
    }).catch((error) => {
      response.writeHead(500)
      response.end(String(error))
    })
  })
  servers.push(rootServer)

  const patch = join(root, 'subagent-role.patch.yml')
  await writeFile(patch, JSON.stringify([
    {
      id: 'llm-pi-ai',
      config: {
        providers: {
          'root-test': {
            api: 'anthropic-messages', baseURL: rootServer.baseURL, apiKeyEnv: 'DSH_TEST_ROOT_KEY',
            models: [{ id: 'root-model', contextWindow: 65536, maxTokens: 4096 }],
          },
          'implementation-test': {
            api: 'anthropic-messages', baseURL: childServer.baseURL, apiKeyEnv: 'DSH_TEST_CHILD_KEY',
            models: [{ id: 'implementation-model', contextWindow: 65536, maxTokens: 4096 }],
          },
        },
      },
    },
    {
      insert: [{
        id: 'subagent-roles-settings',
        name: '@deepseek-ai/dsh-tool-subagent/roles-settings',
        config: { roles: [{ id: 'implement', provider: 'implementation-test', model: 'implementation-model' }] },
      }],
    },
    { id: 'tool-subagent', inject: ['tools', 'subagents', 'systemPrompt', 'subagentRoles'] },
  ]))

  await using harness = new DeepSeekHarness({
    dshBin: fileURLToPath(new URL('../../../lib/bin.js', import.meta.url)),
    cwd: root,
    processCwd: root,
    dshHome: join(root, 'home'),
    patches: [patch],
    profile: 'sdk',
    provider: 'root-test',
    model: 'root-model',
    env: {
      ...profileEnvironment(root, rootServer.baseURL),
      DSH_TEST_ROOT_KEY: 'root-local-test-key',
      DSH_TEST_CHILD_KEY: 'child-local-test-key',
    },
    initializeTimeoutMs: 30_000,
  })

  const subscription = harness.client.subscribeSessionTree('main')
  const run = await harness.run('Delegate implementation and report its result.', { sessionId: 'main' })
  const notifications = run.notifications
  let started = notifications.find(notification => notification.method === 'subagent.started')
  let finished = notifications.find(notification => notification.method === 'subagent.finished')
  let finalTextSeen = notifications.some(notification => containsAssistantText(notification, rootFinal))
  while (finished === undefined || !finalTextSeen) {
    const next = await withTimeout(subscription.next(), 'child completion and parent follow-up')
    if (next.method === 'subagent.started') started = next
    if (next.method === 'subagent.finished') finished = next
    if (containsAssistantText(next, rootFinal)) finalTextSeen = true
  }
  subscription.close()
  expect(started?.params).toMatchObject({ parentSessionId: run.sessionId })
  expect(typeof started?.params.childSessionId).toBe('string')
  expect(finished?.params).toMatchObject({
    parentSessionId: run.sessionId,
    childSessionId: started?.params.childSessionId,
  })

  expect(rootRequests).toHaveLength(3)
  const finalRequest = rootRequests[2]!
  expect(parsedModel(finalRequest.body)).toBe('root-model')
  expect(finalRequest.body).toContain(implementationResult)
  expect(finalRequest.key).toBe('root-local-test-key')
  expect(childRequests).toHaveLength(1)
  expect(parsedModel(rootRequests[0]!.body)).toBe('root-model')
  expect(roleChoices(rootRequests[0]!.body)).toEqual(['implement'])
  expect(parsedModel(childRequests[0]!.body)).toBe('implementation-model')
  expect(childRequests[0]!.body).toContain('Implement the requested change.')
  expect(rootRequests[0]!.key).toBe('root-local-test-key')
  expect(childRequests[0]!.key).toBe('child-local-test-key')
})
