/**
 * Stable installation identity for provider account sign-ins.
 *
 * A provider that signs a subscription in identifies the app installation that
 * started the flow, and refuses a login without that identifier. The value
 * therefore has to outlive one process: it is read from, and created in, the
 * Harness home's `state` directory, whose loss only resets that association.
 * It identifies an installation, never a person, and no request carries it.
 * @module @deepseek-ai/dsh-llm-pi-ai/installation-id
 */

import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { dshPath } from '@deepseek-ai/dsh-home-paths'

/** File name holding the installation identifier inside this package's state directory. */
const FILENAME = 'device-id'

/** A canonical RFC 4122 UUID, the only form sign-in flows accept. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Filesystem location of this installation's sign-in identifier.
 * @returns the absolute path inside the Harness home's `state` category.
 */
export function installationIdPath(): string {
  return dshPath('state', 'llm-pi-ai', FILENAME)
}

/**
 * Read the stored identifier, or create and persist one on first use.
 *
 * The file is created exclusively (`wx`), so two processes starting a login at
 * the same time agree on the identifier that was written first. Content that is
 * not a UUID is reported rather than replaced, because silently rolling the
 * identifier would make the provider treat the next sign-in as a new
 * installation while a stored credential still names the old one.
 * @returns the stable UUID this installation presents during sign-in.
 * @throws when the identifier cannot be read or created, or its content is not a UUID.
 */
export function installationDeviceId(): string {
  const path = installationIdPath()
  try {
    return accept(readFileSync(path, 'utf8').trim(), path)
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code !== 'ENOENT') throw error
  }
  const created = randomUUID()
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  try {
    writeFileSync(path, `${created}\n`, { encoding: 'utf8', flag: 'wx', mode: 0o600 })
    return created
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    // Another process registered this installation between the read and the
    // exclusive create; its identifier is the one already sent to the provider.
    return accept(readFileSync(path, 'utf8').trim(), path)
  }
}

/**
 * Adopt stored text as this installation's identifier.
 * @param value - trimmed file content.
 * @param path - file the content came from, named in the diagnostic.
 * @returns the validated identifier.
 * @throws when the content is not a UUID, telling the reader how to start over.
 */
function accept(value: string, path: string): string {
  if (!UUID.test(value)) {
    throw new Error(`the sign-in installation id in ${path} is not a UUID; delete that file to register a new installation`)
  }
  return value
}
