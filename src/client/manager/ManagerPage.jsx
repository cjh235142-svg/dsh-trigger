/**
 * Manager page (`main` slot, key `triggers`).
 *
 * Header: title, scope switch, refresh, "~" legend.
 * Tabs: dashboard (default) + five placeholders for P4–P6.
 */

import { useEffect, useState } from 'react'

import { formatDateTime } from '../shared/format.js'
import { useCatalog, useLocale } from '../shared/hooks.js'
import { Button, Card, Chip, RefreshIcon, Tabs } from '../shared/ui.jsx'
import { Dashboard } from '../dashboard/Dashboard.jsx'
import { readCurrentSessionId, scopeForSessionId } from './scope.js'
import {
  DEFAULT_TAB,
  TABS,
  placeholderBatchFor,
  placeholderKeyFor,
} from './tabs.js'

/**
 * @param {{ key: string, t: Function }} props
 */
function PlaceholderTab({ tabKey, t }) {
  const batch = placeholderBatchFor(tabKey)
  const descriptionKey = placeholderKeyFor(tabKey)
  return (
    <Card
      title={t(`placeholder.batch`, { batch })}
      subtitle={t(tabKey === 'dashboard' ? 'tabs.dashboard' : `tabs.${tabKey}`)}
    >
      <div className="dsh-trigger-placeholder">
        <p className="dsh-trigger-placeholder-desc">
          {descriptionKey === null ? '' : t(descriptionKey)}
        </p>
      </div>
    </Card>
  )
}

/**
 * @param {{
 *   store: any,
 *   t: Function,
 *   getCurrentSessionId?: () => string | null | undefined,
 *   localeService?: { subscribe: Function, getSnapshot: Function },
 * }} props
 */
export function ManagerPage({ store, t, getCurrentSessionId = undefined, localeService = undefined }) {
  const snapshot = useCatalog(store)
  const [tab, setTab] = useState(DEFAULT_TAB)
  const [sessionId, setSessionId] = useState(() => readCurrentSessionId(getCurrentSessionId))

  // The Shell has no session event for "main view switched", so re-read the
  // current session whenever the page mounts / becomes visible / is focused.
  // This keeps the scope from pointing at the session that was open when the
  // page first rendered. Unknown session → global (design §8).
  useEffect(() => {
    const sync = () => setSessionId(readCurrentSessionId(getCurrentSessionId))
    sync()
    const windowObject = typeof window === 'undefined' ? null : window
    const documentObject = typeof document === 'undefined' ? null : document
    const onFocus = () => sync()
    const onVisibilityChange = () => {
      if (documentObject === null || documentObject.visibilityState !== 'hidden') sync()
    }
    windowObject?.addEventListener?.('focus', onFocus)
    documentObject?.addEventListener?.('visibilitychange', onVisibilityChange)
    return () => {
      windowObject?.removeEventListener?.('focus', onFocus)
      documentObject?.removeEventListener?.('visibilitychange', onVisibilityChange)
    }
  }, [getCurrentSessionId])

  useEffect(() => {
    store.setScope(scopeForSessionId(sessionId))
    store.start()
    return () => store.stop()
  }, [store, sessionId])

  const locale = useLocale(localeService)
  const tabs = TABS.map((definition) => ({
    key: definition.key,
    label: t(definition.labelKey),
  }))
  const scope = snapshot.scope

  return (
    <div className="dsh-trigger-page">
      <header className="dsh-trigger-header">
        <div className="dsh-trigger-title-group">
          <h1 className="dsh-trigger-title">{t('manager.title')}</h1>
          <span className="dsh-trigger-subtitle">{t('manager.subtitle')}</span>
        </div>
        <div className="dsh-trigger-actions">
          <div className="dsh-trigger-scope" role="group" aria-label={t('scope.label')}>
            <button
              type="button"
              className="dsh-trigger-scope-btn"
              aria-pressed={scope === 'session'}
              disabled={sessionId === null}
              title={sessionId === null ? t('scope.noSession') : undefined}
              onClick={() => {
                if (sessionId !== null) store.setScope({ kind: 'session', sessionId })
              }}
            >
              {t('scope.current')}
            </button>
            <button
              type="button"
              className="dsh-trigger-scope-btn"
              aria-pressed={scope === 'global'}
              onClick={() => store.setScope({ kind: 'global' })}
            >
              {t('scope.global')}
            </button>
          </div>
          {sessionId === null ? (
            <Chip tone="muted" title={t('scope.noSession')}>{t('scope.global')}</Chip>
          ) : (
            <Chip tone="muted">{t('scope.sessionChip', { id: sessionId.slice(0, 8) })}</Chip>
          )}
          <span className="dsh-trigger-legend" title={t('common.approximateHint')}>
            <Chip tone="accent">{t('common.approximate')}</Chip>
            <span>{t('dashboard.legend')}</span>
          </span>
          <Button
            variant="icon"
            aria-label={t('common.refresh')}
            title={t('common.refresh')}
            onClick={() => store.refreshNow()}
          >
            <RefreshIcon />
          </Button>
          {snapshot.lastUpdated === null ? null : (
            <span className="dsh-trigger-footnote">
              {t('common.updatedAt', { time: formatDateTime(snapshot.lastUpdated, locale) })}
            </span>
          )}
        </div>
      </header>

      <Tabs tabs={tabs} value={tab} onChange={setTab} ariaLabel={t('tabs.aria')} />

      <div
        className="dsh-trigger-tabpanel"
        role="tabpanel"
        id={`dsh-trigger-panel-${tab}`}
        aria-labelledby={`dsh-trigger-tab-${tab}`}
      >
        {tab === 'dashboard' ? (
          <Dashboard
            store={store}
            snapshot={snapshot}
            t={t}
            locale={locale}
          />
        ) : (
          <PlaceholderTab tabKey={tab} t={t} />
        )}
      </div>
    </div>
  )
}
