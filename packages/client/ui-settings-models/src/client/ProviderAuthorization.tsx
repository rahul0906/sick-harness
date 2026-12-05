/** Provider-native OAuth control for one model provider card. */
import { useCallback, useEffect, useRef, useState } from 'react'
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { ModelAuthorizationEntry, ModelAuthorizationEvent } from '@deepseek-ai/dsh-api-remotes/client'
import type { ModelsOperations } from './operations.ts'
import type { ModelAuthorizationStream } from './operations.ts'
import type { ModelsKey } from './locales.ts'
import styles from './ModelsSection.module.css'

interface PromptState {
  readonly id: string
  readonly prompt: Extract<ModelAuthorizationEvent, { type: 'prompt' }>['prompt']
  readonly value: string
}

/** Check that a provider notice can be opened without allowing script or arbitrary local navigation. */
function loginUrl(value: string | undefined): string | undefined {
  if (value === undefined) return undefined
  try {
    const url = new URL(value)
    if (url.protocol === 'https:') return url.href
    if (url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]')) return url.href
  } catch { /* Invalid provider links are not rendered. */ }
  return undefined
}

/** Keep pi-ai's loopback callback attempt active until manual code entry is available. */
function isManualLoopbackCallbackPrompt(prompt: PromptState['prompt']): boolean {
  if (prompt.kind !== 'text' || ![
    'Complete login in your browser, or paste the authorization code / redirect URL here:',
    'Complete login in your browser, or paste the final redirect URL here:',
  ].includes(prompt.message)) return false
  try {
    const url = new URL(prompt.placeholder ?? '')
    return url.protocol === 'http:' && url.port === '1455' && url.pathname === '/auth/callback'
      && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  } catch { return false }
}

/** @param props - provider identity, model operations, and localized copy. @returns OAuth action and its interaction dialog. */
export function ProviderAuthorization({ provider, displayName, operations, t, onAuthorized }: {
  provider: string
  displayName: string
  operations: ModelsOperations
  t: (key: ModelsKey) => string
  onAuthorized?: () => void
}) {
  const [entry, setEntry] = useState<ModelAuthorizationEntry>()
  const [flowLoaded, setFlowLoaded] = useState(false)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(false)
  const [notice, setNotice] = useState<{ message: string; url?: string; code?: string }>()
  const [prompt, setPrompt] = useState<PromptState>()
  const promptRef = useRef<PromptState | undefined>(undefined)
  const [failure, setFailure] = useState(false)
  const streamRef = useRef<ModelAuthorizationStream | undefined>(undefined)
  const cancelRequested = useRef(false)

  useEffect(() => {
    let current = true
    void operations.authorizationFlows().then((flows) => {
      if (!current) return
      setEntry(flows.find(flow => flow.key === `llm-pi-ai/${provider}`))
      setFlowLoaded(true)
    }).catch(() => { if (current) { setEntry(undefined); setFlowLoaded(true) } })
    return () => { current = false }
  }, [operations, provider])

  const start = useCallback(async (): Promise<void> => {
    cancelRequested.current = false
    setOpen(true)
    setActive(true)
    setFailure(false)
    setNotice(undefined)
    setPrompt(undefined)
    try {
      const flow = entry
      const method = flow?.methods.find(candidate => candidate.id === 'oauth')
      if (flow === undefined || method === undefined) { setFailure(true); return }
      const stream = operations.authorize(flow.key, method.id)
      streamRef.current = stream
      try {
        for await (const event of stream) {
          if (event.type === 'notice') {
            setNotice({ ...event.notice })
          } else if (event.type === 'prompt') {
            const nextPrompt = {
              id: event.id,
              prompt: event.prompt,
              value: event.prompt.kind === 'select' ? event.prompt.options[0]?.id ?? '' : '',
            }
            promptRef.current = nextPrompt
            setPrompt(nextPrompt)
          } else if (event.type === 'prompt-withdrawn') {
            if (promptRef.current?.id === event.id) {
              promptRef.current = undefined
              setPrompt(undefined)
            }
          } else if (event.type === 'settled') {
            promptRef.current = undefined
            setPrompt(undefined)
            if (event.status === 'authorized') {
              setEntry({ ...flow, credentialStored: true })
              onAuthorized?.()
            }
          } else {
            setFailure(true)
          }
        }
        stream.end()
      } finally {
        await stream.dispose()
        streamRef.current = undefined
      }
    } catch {
      setFailure(true)
    } finally {
      setActive(false)
      promptRef.current = undefined
      setPrompt(undefined)
    }
  }, [entry, onAuthorized, operations])

  const dismiss = useCallback((): void => {
    if (active) {
      cancelRequested.current = true
      promptRef.current = undefined
      void streamRef.current?.dispose()
    }
    setOpen(false)
  }, [active, prompt])
  const startAuthorization = useCallback((): void => { void start() }, [start])
  const closeDialog = useCallback((): void => { setOpen(false) }, [])
  const submitPrompt = (): void => {
    if (prompt === undefined || promptRef.current?.id !== prompt.id || cancelRequested.current) return
    streamRef.current?.send({ promptId: prompt.id, answer: prompt.value })
    promptRef.current = undefined
    setPrompt(undefined)
  }
  const declinePrompt = useCallback((): void => {
    if (prompt === undefined || promptRef.current?.id !== prompt.id || cancelRequested.current) return
    streamRef.current?.send({ promptId: prompt.id, declined: true })
    promptRef.current = undefined
    setPrompt(undefined)
  }, [prompt])
  // An empty submission cancels pi-ai's active loopback callback listener.
  const awaitingManualCode = prompt !== undefined && isManualLoopbackCallbackPrompt(prompt.prompt)
  const url = loginUrl(notice?.url)
  const buttonLabel = entry?.credentialStored
    ? t('authSignedIn').replace('{provider}', () => displayName)
    : t('authSignIn').replace('{provider}', () => displayName)

  return <>
    <div className={styles['oauthRow']}>
      <Button variant="outline" size="sm" disabled={entry === undefined || entry.inFlight} onClick={startAuthorization}>
        {entry?.inFlight ? t('authStarting') : buttonLabel}
      </Button>
      {flowLoaded && entry === undefined && <span className={styles['oauthUnavailable']}>{t('authUnavailable')}</span>}
    </div>
    <Modal open={open} title={displayName} closeLabel={t('close')} onClose={dismiss}>
      <div className={styles['oauthContent']} aria-live="polite">
        {notice !== undefined && <p className={styles['oauthNotice']}>{notice.message}</p>}
        {url !== undefined && <a className={styles['oauthLink']} href={url} target="_blank" rel="noopener noreferrer">{t('authOpenLink')}</a>}
        {notice?.code !== undefined && <p className={styles['oauthCode']}>{t('authCode')} <code>{notice.code}</code></p>}
        {prompt !== undefined && <form onSubmit={(event) => { event.preventDefault(); submitPrompt() }}>
          <label className={styles['oauthPromptLabel']}>
            {prompt.prompt.message}
            {prompt.prompt.kind === 'select' ? (
              <select className={`${styles['oauthInput']} ${styles['selectInput']}`} value={prompt.value} onChange={(event) => {
                setPrompt(current => current === undefined ? current : { ...current, value: event.target.value })
              }}>
                {prompt.prompt.options.map(option => (
                  <option key={option.id} value={option.id}>{option.label}</option>
                ))}
              </select>
            ) : (
              <input className={styles['oauthInput']} type={prompt.prompt.kind === 'secret' ? 'password' : 'text'}
                autoComplete="off" placeholder={prompt.prompt.placeholder} value={prompt.value}
                onChange={(event) => {
                  setPrompt(current => current === undefined ? current : { ...current, value: event.target.value })
                }} />
            )}
          </label>
          <div className={styles['oauthActions']}>
            <Button variant="outline" type="button" onClick={declinePrompt}>{t('authPromptDecline')}</Button>
            <Button variant="primary" type="submit" disabled={awaitingManualCode && prompt.value.trim() === ''}>{t('authPromptContinue')}</Button>
          </div>
        </form>}
        {active && prompt === undefined && notice === undefined && <p className={styles['oauthNotice']}>{t('authStarting')}</p>}
        {failure && <p className={styles['oauthError']} role="alert">{t('authFailed')}</p>}
      </div>
      {prompt === undefined && <div className={styles['oauthActions']}>
        {active
          ? <Button variant="outline" onClick={dismiss}>{t('cancel')}</Button>
          : <Button variant="primary" onClick={closeDialog}>{t('close')}</Button>}
      </div>}
    </Modal>
  </>
}
