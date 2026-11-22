/**
 * `settings.section` seat — read-only `runtimeInfo()` diagnostics (P7 §1.4).
 *
 * No configuration writes live here: cordis.patch.yml owns plugin config, so
 * this section only shows version/storage/time zone/limits/sandbox state.
 */

import { useState } from 'react'

import { useAsync, useLocale } from '../shared/hooks.js'
import { normalizeRemoteError } from '../shared/remote.js'
import { Button, ErrorBar, Loading, RefreshIcon } from '../shared/ui.jsx'
import { SETTINGS_DOC_PATH, runtimeRows, sandboxMeta } from './model.js'

/**
 * @param {{
 *   remote?: Record<string, (request?: any) => Promise<any>>,
 *   t: (key: string, params?: Record<string, unknown>) => string,
 *   localeService?: { subscribe: Function, getSnapshot: Function } | null,
 * }} props
 */
export function TriggerSettingsSection({ remote = undefined, t, localeService = null }) {
  const locale = useLocale(localeService)
  const [reloadToken, setReloadToken] = useState(0)
  const remoteReady = remote !== null && remote !== undefined && typeof remote.runtimeInfo === 'function'
  const state = useAsync(
    async () => {
      if (!remoteReady) return null
      return remote.runtimeInfo({})
    },
    [remote, remoteReady, reloadToken],
    { initial: null },
  )
  const info = state.data
  const loading = (state.status === 'idle' || state.status === 'loading') && info === null
  const error = state.status === 'error' ? normalizeRemoteError(state.error) : null
  const rows = info === null ? [] : runtimeRows(info, t, locale)
  const sandbox = info === null ? null : sandboxMeta(info)

  return (
    <section className="dsh-trigger-settings" data-trigger-settings="">
      <header className="dsh-trigger-settings-head">
        <div className="dsh-trigger-settings-title-group">
          <h2 className="dsh-trigger-settings-title">{t('settings.title')}</h2>
          <p className="dsh-trigger-settings-subtitle">{t('settings.subtitle')}</p>
        </div>
        <Button
          variant="quiet"
          aria-label={t('settings.refresh')}
          title={t('settings.refresh')}
          onClick={() => setReloadToken((value) => value + 1)}
        >
          <RefreshIcon />
          <span>{t('settings.refresh')}</span>
        </Button>
      </header>

      {!remoteReady ? (
        <p className="dsh-trigger-settings-note">{t('settings.error')}</p>
      ) : loading ? (
        <Loading label={t('settings.loading')} lines={4} />
      ) : error !== null ? (
        <ErrorBar
          error={{ code: t('settings.error'), message: error.message }}
          onRetry={() => setReloadToken((value) => value + 1)}
          retryLabel={t('settings.retry')}
          label={t('settings.error')}
        />
      ) : (
        <dl className="dsh-trigger-settings-list">
          {rows.map((row) => (
            <div key={row.key} className="dsh-trigger-settings-row">
              <dt className="dsh-trigger-settings-label">{row.label}</dt>
              <dd className={`dsh-trigger-settings-value${row.tone === 'warning' ? ' is-warning' : ''}`}>
                {row.value}
              </dd>
            </div>
          ))}
        </dl>
      )}

      {sandbox !== null && sandbox.warning ? (
        <p className="dsh-trigger-settings-warning" role="status">{t('settings.sandboxWarning')}</p>
      ) : null}

      <p className="dsh-trigger-settings-note">
        {t('settings.readOnly')}
      </p>
      <p className="dsh-trigger-settings-docs">
        <span>{t('settings.docs')}</span>
        <code>{SETTINGS_DOC_PATH}</code>
      </p>
    </section>
  )
}
