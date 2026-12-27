import { useEffect, useState } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { useLanguage } from '../i18n/LanguageContext'
import { apiFetch, readApiResponse } from '../lib/api'

async function readActivity(response, label, t) {
  const result = await readApiResponse(response, t('activity.loadError', { label }))
  if (!Array.isArray(result)) {
    throw new Error(t('common.invalidResponse'))
  }

  return result
}

function formatSubmittedAt(value, language, t) {
  if (typeof value !== 'string') {
    return t('activity.dateUnavailable')
  }

  const date = new Date(value.includes('T') ? value : `${value.replace(' ', 'T')}Z`)
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleString(language === 'kn' ? 'kn-IN' : 'en-IN')
}

function translateStatus(status, t) {
  const key = `status.${String(status || '').toLowerCase()}`
  const translated = t(key)
  return translated === key ? status : translated
}

function MatchStatusHistory({ matchId, updatedAt, language, t }) {
  const [isOpen, setIsOpen] = useState(false)
  const [reload, setReload] = useState(0)
  const [events, setEvents] = useState([])
  const [loadState, setLoadState] = useState('closed')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!isOpen) {
      return undefined
    }

    const controller = new AbortController()

    async function loadHistory() {
      setLoadState('loading')
      setError('')
      try {
        const response = await apiFetch(`/matches/${matchId}/events`, {
          signal: controller.signal
        })
        const result = await readApiResponse(response, t('match.historyError'))
        if (!Array.isArray(result)) {
          throw new Error(t('common.invalidResponse'))
        }
        if (!controller.signal.aborted) {
          setEvents(result)
          setLoadState('ready')
        }
      } catch (historyError) {
        if (!controller.signal.aborted) {
          setError(historyError.message || t('match.historyError'))
          setLoadState('error')
        }
      }
    }

    void loadHistory()
    return () => controller.abort()
  }, [isOpen, matchId, reload, t, updatedAt])

  return (
    <div className="match-status-history">
      <button
        type="button"
        className="match-history-toggle"
        aria-expanded={isOpen}
        onClick={() => setIsOpen(open => !open)}
      >
        {t(isOpen ? 'match.hideHistory' : 'match.showHistory')}
      </button>
      {isOpen && (
        <section aria-label={t('match.historyTitle')} aria-live="polite">
          <h4>{t('match.historyTitle')}</h4>
          {loadState === 'loading' && <p role="status">{t('match.historyLoading')}</p>}
          {loadState === 'error' && (
            <div role="alert">
              <p>{error}</p>
              <button type="button" onClick={() => setReload(value => value + 1)}>
                {t('activity.retry')}
              </button>
            </div>
          )}
          {loadState === 'ready' && events.length === 0 && (
            <p>{t('match.noHistory')}</p>
          )}
          {loadState === 'ready' && events.length > 0 && (
            <ol className="match-history-list">
              {events.map((event, index) => {
                const entityKey = {
                  Donation: 'match.historyDonation',
                  Request: 'match.historyRequest',
                  Match: 'match.historyMatch'
                }[event.entity_type]
                const entity = entityKey ? t(entityKey) : event.entity_type
                const fromStatus = event.from_status
                  ? translateStatus(event.from_status, t)
                  : t('match.historyStarted')

                return (
                  <li key={`${matchId}-${index}`}>
                    <p>
                      {entity}: {fromStatus} → {translateStatus(event.to_status, t)}
                    </p>
                    {event.note && <p>{t('match.historyNote')}: {event.note}</p>}
                    <time dateTime={event.created_at}>
                      {formatSubmittedAt(event.created_at, language, t)}
                    </time>
                  </li>
                )
              })}
            </ol>
          )}
        </section>
      )}
    </div>
  )
}

function ActivityPanel({ title, kind, records, emptyMessage, language, t }) {
  const headingId = `activity-${kind}-heading`

  return (
    <section className="activity-panel" aria-labelledby={headingId}>
      <div className="activity-panel-heading">
        <h3 id={headingId}>{title}</h3>
        <span className="activity-count">{records.length}</span>
      </div>

      {records.length === 0 ? (
        <div className="activity-empty">
          <span aria-hidden="true">{kind === 'donations' ? '🌿' : '🤝'}</span>
          <p>{emptyMessage}</p>
        </div>
      ) : (
        <ul className="activity-list">
          {records.map(record => (
            <li className="activity-record" key={record.id}>
              <div className="activity-record-heading">
                <h4>{record.item}</h4>
                <span className={`activity-status ${kind}`}>
                  {t(`status.${String(record.status || '').toLowerCase()}`) || record.status || t('activity.statusUnavailable')}
                </span>
              </div>
              <p className="activity-category">{t({
                Food: 'category.food',
                Clothing: 'category.clothing',
                'Shelter Essentials': 'category.shelter',
                'Medical Support': 'category.medical',
                Education: 'category.education'
              }[record.category] || 'field.category')}</p>
              <dl className="activity-details">
                <div>
                  <dt>{t('activity.quantity')}</dt>
                  <dd>{record.quantity}</dd>
                </div>
                <div>
                  <dt>{t('activity.locality')}</dt>
                  <dd>{record.locality}</dd>
                </div>
                <div>
                  <dt>{t('activity.submitted')}</dt>
                  <dd>{formatSubmittedAt(record.created_at, language, t)}</dd>
                </div>
              </dl>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function Dashboard() {
  const { language, t } = useLanguage()
  const location = useLocation()
  const [user, setUser] = useState(null)
  const [isCheckingSession, setIsCheckingSession] = useState(true)
  const [hasSession, setHasSession] = useState(false)
  const [hasError, setHasError] = useState(false)
  const [activities, setActivities] = useState({ donations: [], requests: [] })
  const [matches, setMatches] = useState([])
  const [matchMessage, setMatchMessage] = useState('')
  const [activityStatus, setActivityStatus] = useState('loading')
  const [activityError, setActivityError] = useState('')
  const [activityRetry, setActivityRetry] = useState(0)

  useEffect(() => {
    const controller = new AbortController()

    async function loadDashboard() {
      let isAuthenticated = false

      try {
        const response = await apiFetch('/session', {
          signal: controller.signal
        })

        if (response.status === 401) {
          setHasSession(false)
          return
        }

        if (!response.ok) {
          throw new Error(t('common.sessionError'))
        }

        const result = await response.json()
        if (
          !result.user ||
          typeof result.user.name !== 'string' ||
          !Number.isSafeInteger(result.user.id)
        ) {
          throw new Error(t('common.invalidResponse'))
        }

        setUser(result.user)
        setHasSession(true)
        isAuthenticated = true
      } catch (error) {
        if (error.name !== 'AbortError') {
          setHasError(true)
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsCheckingSession(false)
        }
      }

      if (!isAuthenticated || controller.signal.aborted) {
        return
      }

      setActivityStatus('loading')
      setActivityError('')

      try {
        const [donationsResponse, requestsResponse, matchesResponse] = await Promise.all([
          apiFetch('/donations', {
            signal: controller.signal
          }),
          apiFetch('/requests', {
            signal: controller.signal
          }),
          apiFetch('/matches', {
            signal: controller.signal
          })
        ])

        if ([donationsResponse, requestsResponse, matchesResponse]
          .some(result => result.status === 401)) {
          setHasSession(false)
          return
        }

        const [donations, requests, userMatches] = await Promise.all([
          readActivity(donationsResponse, t('activity.donationHistory'), t),
          readActivity(requestsResponse, t('activity.requestHistory'), t),
          readActivity(matchesResponse, t('match.heading'), t)
        ])

        if (!controller.signal.aborted) {
          setActivities({ donations, requests })
          setMatches(userMatches)
          setActivityStatus('ready')
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          setActivityError(
            error instanceof TypeError
              ? t('common.connectionError')
              : error.message || t('activity.error')
          )
          setActivityStatus('error')
        }
      }
    }

    loadDashboard()
    return () => controller.abort()
  }, [activityRetry, t])

  useEffect(() => {
    if (activityStatus !== 'ready' || !location.hash) {
      return
    }

    document.getElementById(location.hash.slice(1))?.scrollIntoView({
      behavior: 'smooth',
      block: 'start'
    })
  }, [activityStatus, location.hash])

  if (isCheckingSession) {
    return (
      <main className="dashboard-status" role="status">
        {t('common.verifyingSession')}
      </main>
    )
  }

  if (!hasSession && !hasError) {
    return <Navigate to="/login" replace />
  }

  if (hasError) {
    return (
      <main className="dashboard-status" role="alert">
        <p>{t('common.sessionError')}</p>
        <Link className="primary-btn" to="/login">{t('common.returnToLogin')}</Link>
      </main>
    )
  }

  return (
    <main className="dashboard-page">
      <section className="dashboard-welcome">
        <p className="tagline">{t('dashboard.eyebrow')}</p>
        <h1>{t('dashboard.welcome', { name: user.name })}</h1>
        <p>{t('dashboard.description')}</p>
      </section>

      <section className="dashboard-grid" aria-label={t('nav.dashboard')}>
        <article className="dashboard-card">
          <p className="tagline">{t('dashboard.give')}</p>
          <h2>{t('dashboard.donateTitle')}</h2>
          <p>{t('dashboard.donateDescription')}</p>
          <Link className="primary-btn" to="/donate">{t('dashboard.donateButton')}</Link>
        </article>

        <article className="dashboard-card">
          <p className="tagline">{t('dashboard.find')}</p>
          <h2>{t('dashboard.requestTitle')}</h2>
          <p>{t('dashboard.requestDescription')}</p>
          <Link className="primary-btn" to="/request-help">{t('dashboard.requestButton')}</Link>
        </article>

        <article className="dashboard-card dashboard-activity">
          <p className="tagline">{t('dashboard.contributions')}</p>
          <h2>{t('dashboard.activityTitle')}</h2>
          <p>{t('dashboard.activityDescription')}</p>
          <a className="primary-btn" href="#my-activity">{t('dashboard.activityButton')}</a>
        </article>
      </section>

      <section className="dashboard-activity-section" id="my-activity">
        <div className="activity-heading">
          <p className="tagline">{t('dashboard.contributions')}</p>
          <h2>{t('activity.heading')}</h2>
          <p>{t('activity.description')}</p>
        </div>

        {activityStatus === 'loading' && (
          <div className="activity-state" role="status">{t('activity.loading')}</div>
        )}

        {activityStatus === 'error' && (
          <div className="activity-state activity-state-error" role="alert">
            <p>{activityError}</p>
            <button
              className="activity-retry"
              type="button"
              onClick={() => setActivityRetry(retry => retry + 1)}
            >
              {t('activity.retry')}
            </button>
          </div>
        )}

        {activityStatus === 'ready' && (
          <>
            <div className="activity-summary" aria-label={t('activity.totals')}>
              <article>
                <strong>{activities.donations.length}</strong>
                <span>{t('activity.donationsCount')}</span>
              </article>
              <article>
                <strong>{activities.requests.length}</strong>
                <span>{t('activity.requestsCount')}</span>
              </article>
            </div>
            <div className="activity-panels">
              <ActivityPanel
                title={t('activity.donations')}
                kind="donations"
                records={activities.donations}
                emptyMessage={t('activity.noDonations')}
                language={language}
                t={t}
              />
              <ActivityPanel
                title={t('activity.requests')}
                kind="requests"
                records={activities.requests}
                emptyMessage={t('activity.noRequests')}
                language={language}
                t={t}
              />
            </div>
          </>
        )}
      </section>

      <section className="dashboard-matches-section" id="my-matches">
        <div className="activity-heading">
          <p className="tagline">{t('dashboard.contributions')}</p>
          <h2>{t('match.heading')}</h2>
        </div>
        {matchMessage && <p role="status">{matchMessage}</p>}
        {activityStatus === 'ready' && matches.length === 0 && (
          <p className="activity-empty">{t('match.noMatches')}</p>
        )}
        <div className="match-list">
          {matches.map(match => (
            <article className="match-card" key={match.id}>
              <div>
                <h3>{match.donation_item}</h3>
                <p>{t({
                  Food: 'category.food',
                  Clothing: 'category.clothing',
                  'Shelter Essentials': 'category.shelter',
                  'Medical Support': 'category.medical',
                  Education: 'category.education'
                }[match.category] || 'field.category')} · {match.quantity} · {match.locality}</p>
                <p>{t('match.counterparty')}: {match.counterparty_name}</p>
                <span className="activity-status">{t(`status.${match.status.toLowerCase()}`)}</span>
              </div>
              <div className="match-actions">
                {match.status === 'Requested' && match.current_role === 'Donor' && (
                  <>
                    <button type="button" className="primary-btn" onClick={() => updateMatch(match.id, 'accept')}>
                      {t('match.accept')}
                    </button>
                    <button type="button" className="secondary-btn" onClick={() => updateMatch(match.id, 'decline')}>
                      {t('match.decline')}
                    </button>
                  </>
                )}
                {match.status === 'Accepted' && !match.current_confirmation && (
                  <button type="button" className="primary-btn" onClick={() => updateMatch(match.id, 'confirm-completion')}>
                    {t(match.current_role === 'Requester' ? 'match.confirmReceipt' : 'match.confirmComplete')}
                  </button>
                )}
                {match.status === 'Accepted' && match.current_confirmation && (
                  <p>{t('status.awaiting')}</p>
                )}
                {(match.status === 'Accepted' ||
                  (match.status === 'Requested' && match.current_role === 'Requester')) && (
                  <button type="button" className="secondary-btn" onClick={() => updateMatch(match.id, 'cancel')}>
                    {t('match.cancel')}
                  </button>
                )}
              </div>
              <MatchStatusHistory
                matchId={match.id}
                updatedAt={match.updated_at}
                language={language}
                t={t}
              />
            </article>
          ))}
        </div>
      </section>
    </main>
  )

  async function updateMatch(matchId, action) {
    setMatchMessage('')
    try {
      const response = await apiFetch(`/matches/${matchId}/${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: action === 'cancel' ? JSON.stringify({ reason: 'Cancelled by participant' }) : undefined
      })
      const result = await readApiResponse(response)
      setMatchMessage(result.message || t('common.saved'))
      setActivityRetry(retry => retry + 1)
    } catch (error) {
      setMatchMessage(error.message || t('common.error'))
    }
  }
}

export default Dashboard
