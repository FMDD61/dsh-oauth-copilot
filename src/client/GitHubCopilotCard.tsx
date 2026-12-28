/** GitHub Copilot card rendered in the Models page footer. */

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react'
import { Button, Checkbox, Modal, Tag } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { ConfigForm } from '@deepseek-ai/dsh-client-ui-settings/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { SettingsPathOpView } from '@deepseek-ai/dsh-api-remotes/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings-models/client'
import {
  COPILOT_PROVIDER_ID,
  type CopilotCatalogView, type CopilotConfigView, type CopilotConnectionView,
  type CopilotLoginView, type CopilotModelPreferences, type CopilotModelView,
} from '../protocol.js'
import { copilotApi, CopilotApiError } from './api.js'
import {
  effectiveSelection, formatTokens, isModelSelectable, resetSelection,
  resolveEffortLabelKey, selectableModelIds, shouldReloadCatalog, toggleModelSelection,
} from './helpers.js'
import { LOCALE_NS, type GitHubCopilotLocaleKey } from './locales.js'

export interface GitHubCopilotCardInjected {
  readonly form: ConfigForm<CopilotConfigView>
}

export type GitHubCopilotCardProps = PropsRuntime<'settings.models.footer'>
  & PropsLocale<typeof LOCALE_NS>
  & InjectFace<GitHubCopilotCardInjected>

type Translate = GitHubCopilotCardProps['t']

const EMPTY_PREFERENCES: CopilotModelPreferences = { mode: 'account', selected: [], defaultEfforts: {} }

const CARD_STYLE: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 12, paddingTop: 8 }
const SECTION_STYLE: CSSProperties = {
  display: 'flex', flexDirection: 'column', gap: 12, padding: 16,
  border: '0.5px solid var(--dsw-alias-border-l2)', borderRadius: 'var(--dsw-radius-xl)',
  background: 'var(--dsw-alias-bg-module-platform)',
}
const ROW_STYLE: CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }
const MUTED_STYLE: CSSProperties = { margin: 0, color: 'var(--dsw-alias-label-tertiary)', fontSize: 12, lineHeight: 1.5 }
const ERROR_STYLE: CSSProperties = { margin: 0, color: 'var(--dsw-alias-state-error-primary)', fontSize: 12, lineHeight: 1.5 }
const SUCCESS_STYLE: CSSProperties = { margin: 0, color: 'var(--dsw-alias-state-success-primary)', fontSize: 12, lineHeight: 1.5 }
const NOTICE_BOX_STYLE: CSSProperties = {
  display: 'flex', flexDirection: 'column', gap: 8, padding: 12,
  border: '0.5px solid var(--dsw-alias-border-l2)', borderRadius: 'var(--dsw-radius-lg)',
}
const WARN_STYLE: CSSProperties = { margin: 0, color: 'var(--dsw-alias-state-warn-label)', fontSize: 12, lineHeight: 1.5 }
const LINK_STYLE: CSSProperties = { color: 'var(--dsw-alias-state-business-primary)', fontSize: 13 }
const SELECT_STYLE: CSSProperties = {
  height: 28, padding: '0 8px', borderRadius: 8, fontSize: 12,
  color: 'var(--dsw-alias-label-primary)', background: 'var(--dsw-alias-bg-module-platform)',
  border: '0.5px solid var(--dsw-alias-border-l3)',
}
const CODE_STYLE: CSSProperties = {
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
  fontSize: 18, letterSpacing: '0.08em', fontWeight: 600,
}

function formatDateTime(ms: number): string {
  try {
    return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(ms))
  } catch {
    return new Date(ms).toLocaleString()
  }
}

function effortLabel(t: Translate, effort: { id: string; name: string }): string {
  const key: GitHubCopilotLocaleKey | undefined = resolveEffortLabelKey(effort.id)
  return key === undefined ? effort.name : t(key)
}

function inputLabel(t: Translate, input: string): string {
  if (input === 'text') return t('inputText')
  if (input === 'image') return t('inputImage')
  return input
}

export function GitHubCopilotCard(props: GitHubCopilotCardProps) {
  const { t, form } = props
  const tRef = useRef(t)
  tRef.current = t
  const subscribe = useCallback((listener: () => void) => form.subscribe(listener), [form])
  const getSnapshot = useCallback(() => form.getSnapshot(), [form])
  const snapshot = useSyncExternalStore(subscribe, getSnapshot)
  const preferences = snapshot.value?.models ?? EMPTY_PREFERENCES
  const writable = snapshot.status === 'ready' && snapshot.writable

  const [connection, setConnection] = useState<CopilotConnectionView | null>(null)
  const [catalog, setCatalog] = useState<CopilotCatalogView | null>(null)
  const [loading, setLoading] = useState(true)
  const [initialError, setInitialError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [savingPreferences, setSavingPreferences] = useState(false)
  const [notice, setNotice] = useState<{ tone: 'error' | 'success'; text: string } | null>(null)
  const [modal, setModal] = useState<'reconnect' | 'disconnect' | null>(null)
  const [copied, setCopied] = useState(false)
  const recoveryTimers = useRef<number[]>([])

  const errorText = useCallback((error: unknown): string => {
    const translate = tRef.current
    if (error instanceof CopilotApiError) {
      if (error.code === 'NETWORK' || error.code === 'BAD_RESPONSE' || error.code === 'REQUEST_FAILED') {
        return translate('genericError')
      }
      return translate('requestFailed', { message: error.message })
    }
    return translate('genericError')
  }, [])

  const loadAll = useCallback(async (): Promise<void> => {
    setLoading(true)
    setInitialError(null)
    try {
      const [nextState, nextCatalog] = await Promise.all([copilotApi.state(), copilotApi.catalog()])
      setConnection(nextState)
      setCatalog(nextCatalog)
    } catch (error: unknown) {
      setInitialError(errorText(error))
    } finally {
      setLoading(false)
    }
  }, [errorText])

  const refreshQuietly = useCallback(async (): Promise<void> => {
    try {
      const [nextState, nextCatalog] = await Promise.all([copilotApi.state(), copilotApi.catalog()])
      setConnection(nextState)
      setCatalog(nextCatalog)
    } catch { /* best-effort late-commit recovery */ }
  }, [])

  useEffect(() => { void loadAll() }, [loadAll])

  useEffect(() => () => {
    for (const timer of recoveryTimers.current) window.clearTimeout(timer)
    recoveryTimers.current = []
  }, [])

  const login: CopilotLoginView | null = connection?.login ?? null
  const pendingLogin = login !== null && login.phase === 'pending' ? login : null
  const terminalLogin = connection !== null && !connection.configured && login !== null && login.phase !== 'pending' && login.phase !== 'succeeded' ? login : null
  const loginPending = pendingLogin !== null || (connection !== null && connection.login === null && connection.loginInFlight)

  useEffect(() => {
    if (!loginPending) return
    let stopped = false
    const timer = window.setInterval(() => {
      void (async () => {
        try {
          const next = await copilotApi.state()
          if (stopped) return
          let nextCatalog: CopilotCatalogView | undefined
          if (shouldReloadCatalog(next)) {
            try { nextCatalog = await copilotApi.catalog() } catch { /* a manual refresh can retry the catalog */ }
          }
          if (stopped) return
          setConnection(next)
          if (nextCatalog !== undefined) setCatalog(nextCatalog)
        } catch { /* keep polling while the attempt is pending */ }
      })()
    }, 1_500)
    return () => { stopped = true; window.clearInterval(timer) }
  }, [loginPending])

  useEffect(() => { setCopied(false) }, [login?.id])

  useEffect(() => {
    if (login === null) return
    if (login.phase !== 'cancelled' && login.phase !== 'expired' && login.phase !== 'failed') return
    scheduleRecoveryRefresh()
  }, [login?.id, login?.phase])

  const writePreferences = useCallback(async (ops: SettingsPathOpView[]): Promise<void> => {
    if (!writable) return
    setSavingPreferences(true)
    setNotice(null)
    try {
      const accepted = await form.mutate(ops)
      if (!accepted) setNotice({ tone: 'error', text: tRef.current('genericError') })
    } catch (error: unknown) {
      setNotice({ tone: 'error', text: errorText(error) })
    } finally {
      setSavingPreferences(false)
    }
  }, [form, writable, errorText])

  const copyCode = async (code: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2_000)
    } catch {
      setNotice({ tone: 'error', text: tRef.current('genericError') })
    }
  }

  const scheduleRecoveryRefresh = (): void => {
    for (const timer of recoveryTimers.current) window.clearTimeout(timer)
    recoveryTimers.current = []
    for (const delay of [1_500, 3_500]) {
      recoveryTimers.current.push(window.setTimeout(() => { void refreshQuietly() }, delay))
    }
  }

  const connect = async (reconnect: boolean): Promise<void> => {
    setModal(null)
    setBusy('connect')
    setNotice(null)
    try {
      const next = await copilotApi.connect(reconnect)
      setConnection(next)
      setCopied(false)
      try { setCatalog(await copilotApi.catalog()) } catch { /* state still useful */ }
    } catch (error: unknown) {
      setNotice({ tone: 'error', text: errorText(error) })
    } finally {
      setBusy(null)
    }
  }

  const disconnect = async (): Promise<void> => {
    setModal(null)
    setBusy('disconnect')
    setNotice(null)
    try {
      const next = await copilotApi.disconnect()
      setConnection(next)
      scheduleRecoveryRefresh()
      try { setCatalog(await copilotApi.catalog()) } catch { /* state still useful */ }
    } catch (error: unknown) {
      setNotice({ tone: 'error', text: errorText(error) })
    } finally {
      setBusy(null)
    }
  }

  const cancelLogin = async (): Promise<void> => {
    setBusy('cancel')
    setNotice(null)
    try {
      setConnection(await copilotApi.cancelLogin())
      scheduleRecoveryRefresh()
    } catch (error: unknown) {
      setNotice({ tone: 'error', text: errorText(error) })
    } finally {
      setBusy(null)
    }
  }

  const refreshModels = async (): Promise<void> => {
    setBusy('refresh')
    setNotice(null)
    try {
      const result = await copilotApi.refreshModels()
      setConnection(result.state)
      setCatalog(result.catalog)
      setNotice({ tone: 'success', text: tRef.current('refreshSuccess') })
    } catch (error: unknown) {
      setNotice({ tone: 'error', text: errorText(error) })
    } finally {
      setBusy(null)
    }
  }

  const setDefaultModel = async (modelId: string): Promise<void> => {
    setBusy(`default:${modelId}`)
    setNotice(null)
    const effort = preferences.defaultEfforts[modelId]
    try {
      const next = await copilotApi.defaultModel(modelId, effort === undefined || effort === '' ? undefined : effort)
      setConnection(next)
      setNotice({ tone: 'success', text: tRef.current('defaultModelSet') })
    } catch (error: unknown) {
      setNotice({ tone: 'error', text: errorText(error) })
    } finally {
      setBusy(null)
    }
  }

  const onToggleModel = (model: CopilotModelView, checked: boolean): void => {
    if (catalog === null) return
    const next = toggleModelSelection(preferences, catalog, model.id, checked)
    if (next === preferences) return
    const ops: SettingsPathOpView[] = [
      { op: 'set', path: ['models', 'mode'], value: next.mode },
      { op: 'set', path: ['models', 'selected'], value: next.selected },
    ]
    void writePreferences(ops)
  }

  const onChangeEffort = (modelId: string, effort: string): void => {
    const ops: SettingsPathOpView[] = effort === ''
      ? [{ op: 'unset', path: ['models', 'defaultEfforts', modelId] }]
      : [{ op: 'set', path: ['models', 'defaultEfforts', modelId], value: effort }]
    void writePreferences(ops)
  }

  const onResetSelection = (): void => {
    const next = resetSelection(preferences)
    const ops: SettingsPathOpView[] = [
      { op: 'set', path: ['models', 'mode'], value: next.mode },
      { op: 'set', path: ['models', 'selected'], value: next.selected },
    ]
    void writePreferences(ops)
  }
  const selectedIds = catalog === null ? new Set<string>() : new Set(effectiveSelection(preferences, catalog))
  const selectableIds = catalog === null ? [] : selectableModelIds(catalog)
  const selectedAvailableCount = selectableIds.filter(id => selectedIds.has(id)).length
  const preferencesWritable = writable && !savingPreferences
  const canConfigureModels = connection?.configured === true && catalog?.accountFilterActive === true && connection.routeOwned === true
  const defaultModel = connection?.defaultModel ?? null
  const defaultModelId = defaultModel?.provider === COPILOT_PROVIDER_ID && connection?.routeOwned === true && catalog !== null
    ? defaultModel.model
    : undefined
  const defaultModelChoice = defaultModelId === undefined ? undefined : catalog?.models.find(model => model.id === defaultModelId)
  const defaultModelUnavailable = defaultModelId !== undefined
    && (defaultModelChoice === undefined || (catalog?.accountFilterActive === true && defaultModelChoice.accountAvailable === false))
  const defaultModelCustomHidden = defaultModelId !== undefined && !defaultModelUnavailable
    && preferences.mode === 'custom' && !preferences.selected.includes(defaultModelId)
  const defaultModelWarning = defaultModelUnavailable
    ? 'defaultModelUnavailableWarning' as const
    : defaultModelCustomHidden ? 'defaultModelFilteredWarning' as const : undefined
  const codeNotice = pendingLogin === null
    ? undefined
    : [...pendingLogin.notices].reverse().find(notice => notice.code !== undefined || notice.url !== undefined)
  const code = codeNotice?.code
  const verificationUrl = codeNotice?.url
  const progressMessage = codeNotice === undefined ? pendingLogin?.notices.at(-1)?.message : undefined
  const loginErrorMessage = terminalLogin === null
    ? undefined
    : terminalLogin.phase === 'failed'
      ? `${t('loginFailed')} ${terminalLogin.error ?? t('loginErrorFallback')}`
      : terminalLogin.phase === 'cancelled'
        ? t('loginCancelled')
        : t('loginExpired')

  if (loading && connection === null) {
    return (
      <section style={CARD_STYLE} aria-busy='true'>
        <h3 style={{ margin: 0, fontSize: 16 }}>{t('cardHeading')}</h3>
        <p style={MUTED_STYLE}>{t('description')}</p>
        <p style={MUTED_STYLE}>{t('loadingState')}</p>
      </section>
    )
  }

  if (connection === null) {
    return (
      <section style={CARD_STYLE}>
        <h3 style={{ margin: 0, fontSize: 16 }}>{t('cardHeading')}</h3>
        <p style={MUTED_STYLE}>{t('description')}</p>
        <div role='alert' style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span style={ERROR_STYLE}>{initialError ?? t('errorState')}</span>
          <Button variant='outline' size='sm' onClick={() => { void loadAll() }}>{t('retry')}</Button>
        </div>
      </section>
    )
  }

  return (
    <section style={CARD_STYLE} aria-labelledby='dsh-github-copilot-card-title'>
      <div style={ROW_STYLE}>
        <h3 id='dsh-github-copilot-card-title' style={{ margin: 0, fontSize: 16 }}>{t('cardHeading')}</h3>
        {connection.invalidGrant
          ? <Tag tone='warning'>{t('statusInvalid')}</Tag>
          : connection.configured
            ? <Tag tone='success'>{t('statusConnected')}</Tag>
            : <Tag tone='neutral'>{t('statusDisconnected')}</Tag>}
      </div>
      <p style={MUTED_STYLE}>{t('description')}</p>
      {notice !== null && (
        <p role={notice.tone === 'error' ? 'alert' : 'status'} style={notice.tone === 'error' ? ERROR_STYLE : SUCCESS_STYLE}>
          {notice.text}
        </p>
      )}

      <div style={SECTION_STYLE} aria-label={t('connection')}>
        <h4 style={{ margin: 0, fontSize: 13 }}>{t('connection')}</h4>
        {connection.configured && connection.expiresAt !== null && (
          <p style={MUTED_STYLE}>
            {connection.expiresAt < Date.now()
              ? t('expiresPast')
              : t('expiresAt', { date: formatDateTime(connection.expiresAt) })}
          </p>
        )}
        {connection.invalidGrant && <p style={MUTED_STYLE}>{t('invalidGrant')}</p>}
        {pendingLogin === null && !connection.configured && !connection.invalidGrant && <p style={MUTED_STYLE}>{t('notConnected')}</p>}
        {!connection.loginAvailable && <p style={MUTED_STYLE}>{t('loginUnavailable')}</p>}
        {login === null && connection.loginInFlight && <p style={MUTED_STYLE}>{t('loginInProgressExternal')}</p>}
        {pendingLogin !== null && (
          <div style={NOTICE_BOX_STYLE}>
            <p style={{ margin: 0, fontWeight: 600, fontSize: 13 }}>{t('waitingForBrowser')}</p>
            {code !== undefined && (
              <div style={ROW_STYLE}>
                <span style={MUTED_STYLE}>{t('codeLabel')}</span>
                <code style={CODE_STYLE}>{code}</code>
                <Button variant='outline' size='sm' onClick={() => { void copyCode(code) }}>
                  {copied ? t('copied') : t('copyCode')}
                </Button>
              </div>
            )}
            {verificationUrl !== undefined && (
              <a href={verificationUrl} target='_blank' rel='noopener noreferrer' style={LINK_STYLE}>
                {t('openVerification')}
              </a>
            )}
            {progressMessage !== undefined && progressMessage !== '' && <p style={MUTED_STYLE}>{progressMessage}</p>}
            <p style={MUTED_STYLE}>{t('loginPending')}</p>
          </div>
        )}
        {loginErrorMessage !== undefined && <p role='alert' style={ERROR_STYLE}>{loginErrorMessage}</p>}
        <div style={ROW_STYLE}>
          {(pendingLogin !== null || (login === null && connection.loginInFlight)) && (
            <Button variant='outline' onClick={() => { void cancelLogin() }} disabled={busy !== null}>
              {busy === 'cancel' ? t('connecting') : t('cancelLogin')}
            </Button>
          )}
          {pendingLogin === null && connection.configured && (
            <>
              <Button variant='primary' onClick={() => setModal('reconnect')} disabled={busy !== null || !connection.loginAvailable || connection.loginInFlight}>
                {t('reconnect')}
              </Button>
              <Button variant='outline' onClick={() => setModal('disconnect')} disabled={busy !== null}>
                {t('disconnect')}
              </Button>
            </>
          )}
          {pendingLogin === null && !connection.configured && (
            <>
              <Button variant='primary' onClick={() => { void connect(false) }} disabled={busy !== null || !connection.loginAvailable || connection.loginInFlight}>
                {t('connect')}
              </Button>
              {connection.invalidGrant && (
                <Button variant='outline' onClick={() => setModal('disconnect')} disabled={busy !== null}>
                  {t('disconnect')}
                </Button>
              )}
            </>
          )}
        </div>
      </div>

      <div style={SECTION_STYLE} aria-label={t('modelsTitle')}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
          <h4 style={{ margin: 0, fontSize: 13 }}>{t('modelsTitle')}</h4>
          <Button variant='outline' size='sm' onClick={() => { void refreshModels() }} disabled={busy !== null || !connection.configured || !connection.routeOwned}>
            {busy === 'refresh' ? t('refreshingModels') : t('refreshModels')}
          </Button>
        </div>
        <p style={MUTED_STYLE}>{t('modelsHelp')}</p>
        {!connection.routeOwned && <p role='status' style={WARN_STYLE}>{t('routeNotOwned')}</p>}
        {!writable && <p style={MUTED_STYLE}>{t('preferencesReadOnly')}</p>}
        {catalog === null ? (
          <p style={MUTED_STYLE}>{t('loadingModels')}</p>
        ) : (
          <>
            {catalog.accountFilterActive
              ? <p style={MUTED_STYLE}>{t('accountModelCount', { available: catalog.availableCount ?? 0, total: catalog.catalogCount })}</p>
              : <p style={MUTED_STYLE}>{connection.configured ? t('accountModelsUnknown') : t('connectToConfigureModels')}</p>}
            {!catalog.accountFilterActive && connection.configured && <p style={MUTED_STYLE}>{t('refreshNeeded')}</p>}
            {catalog.accountFilterActive && <p style={MUTED_STYLE}>{t('selectedModelsCount', { selected: selectedAvailableCount, available: selectableIds.length })}</p>}
            {defaultModelWarning !== undefined && <p style={WARN_STYLE}>{t(defaultModelWarning)}</p>}
            {!connection.defaultModelAvailable && <p style={MUTED_STYLE}>{t('defaultModelUnavailable')}</p>}
            <div style={ROW_STYLE}>
              <Button variant='outline' size='sm' onClick={onResetSelection} disabled={!writable || savingPreferences || preferences.mode === 'account' || !connection.routeOwned}>
                {t('resetSelection')}
              </Button>
              <span style={MUTED_STYLE}>{t('resetSelectionHint')}</span>
            </div>
            {catalog.models.length === 0 ? (
              <p style={MUTED_STYLE}>{t('noModels')}</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column' }}>
                {catalog.models.map((model, index) => {
                  const selectable = isModelSelectable(model)
                  const checked = selectedIds.has(model.id)
                  const isDefault = connection.defaultModel?.provider === COPILOT_PROVIDER_ID && connection.defaultModel.model === model.id
                  const controlsDisabled = !preferencesWritable || !canConfigureModels || !selectable
                  const defaultDisabled = controlsDisabled || busy !== null || !connection.defaultModelAvailable
                  const contextWindow = formatTokens(model.contextWindow)
                  const maxTokens = formatTokens(model.maxTokens)
                  const effortValue = preferences.defaultEfforts[model.id] ?? ''
                  return (
                    <div key={model.id} style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '12px 0', borderTop: index === 0 ? 'none' : '0.5px solid var(--dsw-alias-border-l2)', opacity: selectable ? 1 : 0.6 }}>
                      <div style={ROW_STYLE}>
                        <Checkbox checked={checked} onChange={(next) => onToggleModel(model, next)} label={model.name} disabled={controlsDisabled} />
                        <code style={{ fontSize: 11, color: 'var(--dsw-alias-label-tertiary)' }}>{model.id}</code>
                        {!selectable && <Tag tone='quiet'>{t('modelUnavailable')}</Tag>}
                        {isDefault && <Tag tone='solid'>{t('defaultModelBadge')}</Tag>}
                      </div>
                      <div style={{ ...ROW_STYLE, rowGap: 4, marginLeft: 24 }}>
                        {contextWindow !== undefined && <span style={MUTED_STYLE}>{t('contextWindow', { tokens: contextWindow })}</span>}
                        {maxTokens !== undefined && <span style={MUTED_STYLE}>{t('maxOutput', { tokens: maxTokens })}</span>}
                        {model.input.length > 0 && (
                          <span style={MUTED_STYLE}>
                            {t('inputModalities')}: {model.input.map(input => inputLabel(t, input)).join(' + ')}
                          </span>
                        )}
                        {model.efforts.length === 0
                          ? <span style={MUTED_STYLE}>{t('reasoningUnsupported')}</span>
                          : (
                            <span style={MUTED_STYLE}>
                              {t('supportedEfforts')}: {model.efforts.map(effort => effortLabel(t, effort)).join(' / ')}
                            </span>
                          )}
                      </div>
                      <div style={{ ...ROW_STYLE, marginLeft: 24 }}>
                        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--dsw-alias-label-secondary)' }}>
                          <span>{t('defaultEffortLabel')}</span>
                          <select value={effortValue} onChange={(event) => onChangeEffort(model.id, event.target.value)} disabled={controlsDisabled} style={SELECT_STYLE} aria-label={`${t('defaultEffortLabel')}: ${model.name}`}>
                            <option value=''>{t('modelDefaultOption')}</option>
                            {model.efforts.map(effort => <option key={effort.id} value={effort.id}>{effortLabel(t, effort)}</option>)}
                          </select>
                        </label>
                        {connection.defaultModelAvailable && (
                          <Button variant='outline' size='sm' onClick={() => { void setDefaultModel(model.id) }} disabled={defaultDisabled || isDefault}>
                            {busy === `default:${model.id}` ? t('connecting') : t('setDefaultModel')}
                          </Button>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </>
        )}
      </div>

      <Modal
        open={modal === 'reconnect'}
        onClose={() => setModal(null)}
        title={t('reconnectConfirmTitle')}
        closeLabel={t('close')}
        footer={(
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <Button variant='ghost' onClick={() => setModal(null)} disabled={busy !== null}>{t('cancel')}</Button>
            <Button variant='primary' onClick={() => { void connect(true) }} disabled={busy !== null}>{t('confirmReconnect')}</Button>
          </div>
        )}
      >
        <p style={{ margin: 0, fontSize: 13 }}>{t('reconnectConfirmBody')}</p>
      </Modal>
      <Modal
        open={modal === 'disconnect'}
        onClose={() => setModal(null)}
        title={t('disconnectConfirmTitle')}
        closeLabel={t('close')}
        footer={(
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <Button variant='ghost' onClick={() => setModal(null)} disabled={busy !== null}>{t('cancel')}</Button>
            <Button variant='primary' onClick={() => { void disconnect() }} disabled={busy !== null}>{t('confirmDisconnect')}</Button>
          </div>
        )}
      >
        <p style={{ margin: 0, fontSize: 13 }}>{t('disconnectConfirmBody')}</p>
      </Modal>
    </section>
  )
}
