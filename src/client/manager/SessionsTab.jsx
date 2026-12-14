/**
 * Global "sessions" tab: every session that still has at least one enabled
 * trigger, with a direct jump into that session's trigger page.
 *
 * The row data comes from the manager's shared store (`snapshot.sessions`),
 * which is the same `catalogSessions()` aggregate used by the session row
 * marks; opening the tab does not add a Remote read.
 *
 * @module dsh-trigger/client/manager/SessionsTab
 */

import { formatDateTime } from '../shared/format.js'
import { Chip, Empty, Table } from '../shared/ui.jsx'
import { collectActiveSessions, openSessionPage, sessionLabel } from './sessions-model.js'

/**
 * @param {{
 *   snapshot: any,
 *   t: (key: string, params?: Record<string, unknown>) => string,
 *   locale: 'zh' | 'en',
 *   pageNav?: any,
 *   getSessionLabel?: ((sessionId: string) => string | null | undefined) | undefined,
 *   isSessionArchived?: ((sessionId: string) => boolean) | undefined,
 * }} props
 */
export function SessionsTab({
  snapshot,
  t,
  locale,
  pageNav = undefined,
  getSessionLabel = undefined,
  isSessionArchived = undefined,
}) {
  const rows = collectActiveSessions(snapshot?.sessions, isSessionArchived)

  if (rows.length === 0) {
    return (
      <Empty
        title={t('sessions.empty')}
        description={t('sessions.emptyDesc')}
      />
    )
  }

  const columns = [
    {
      key: 'session',
      title: t('sessions.col.session'),
      render: (row) => (
        <span className="dsh-trigger-session-cell">
          <span className="dsh-trigger-session-name">{sessionLabel(row, getSessionLabel, t)}</span>
          <span className="dsh-trigger-footnote"> {row.sessionId.slice(0, 8)}</span>
        </span>
      ),
    },
    {
      key: 'active',
      title: t('sessions.col.active'),
      width: '96px',
      render: (row) => <Chip tone="muted">{row.active}</Chip>,
    },
    {
      key: 'total',
      title: t('sessions.col.total'),
      width: '80px',
      render: (row) => row.total,
    },
    {
      key: 'nextAt',
      title: t('sessions.col.nextAt'),
      width: '180px',
      render: (row) => (row.nextAt === null ? '—' : formatDateTime(row.nextAt, locale)),
    },
  ]

  return (
    <div className="dsh-trigger-sessions-tab">
      <p className="dsh-trigger-footnote">{t('sessions.hint')}</p>
      <div className="dsh-trigger-table-wrap">
        <Table
          columns={columns}
          rows={rows}
          rowKey={(row) => row.sessionId}
          onRowClick={(row) => openSessionPage(pageNav, row.sessionId)}
        />
      </div>
    </div>
  )
}
