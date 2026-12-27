import { useCallback, useEffect, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { useLanguage } from '../i18n/LanguageContext'
import { apiFetch, readApiResponse } from '../lib/api'

const EMPTY_DATA = {
  overview: null,
  users: [],
  listings: [],
  reports: [],
  organisations: [],
  auditLog: []
}

function formatAuditDate(value, language) {
  if (typeof value !== 'string') {
    return value
  }

  const date = new Date(value.includes('T') ? value : `${value.replace(' ', 'T')}Z`)
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleString(language === 'kn' ? 'kn-IN' : 'en-IN')
}

function translateAuditValue(t, prefix, value) {
  const normalizedValue = String(value || '')
  const key = `${prefix}.${normalizedValue.toLowerCase()}`
  const translated = t(key)
  return translated === key ? normalizedValue : translated
}

function AdminDashboard() {
  const { language, t } = useLanguage()
  const [data, setData] = useState(EMPTY_DATA)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const [accessStatus, setAccessStatus] = useState('checking')
  const [accessError, setAccessError] = useState('')
  const [accessRevision, setAccessRevision] = useState(0)

  const loadDashboard = useCallback(async () => {
    setLoading(true)
    try {
      const endpoints = [
        '/admin/overview',
        '/admin/users',
        '/admin/listings',
        '/admin/reports',
        '/admin/organisations',
        '/admin/audit-log'
      ]
      const responses = await Promise.all(endpoints.map(endpoint => apiFetch(endpoint)))
      if (responses.some(response => response.status === 401)) {
        setAccessStatus('unauthenticated')
        return
      }
      if (responses.some(response => response.status === 403)) {
        setAccessStatus('forbidden')
        return
      }
      const results = await Promise.all(responses.map(response => readApiResponse(response)))
      setData({
        overview: results[0],
        users: results[1],
        listings: results[2],
        reports: results[3],
        organisations: results[4],
        auditLog: results[5]
      })
      setError('')
    } catch (loadError) {
      setError(loadError instanceof TypeError
        ? t('admin.loadError')
        : loadError instanceof Error ? loadError.message : t('common.error'))
    } finally {
      setLoading(false)
    }
  }, [t])

  useEffect(() => {
    const controller = new AbortController()

    async function verifyAdminSession() {
      try {
        const response = await apiFetch('/session', { signal: controller.signal })
        if (response.status === 401) {
          setAccessStatus('unauthenticated')
          return
        }
        if (!response.ok) {
          throw new Error('Unable to verify the session.')
        }

        const result = await response.json()
        if (!result.user || !Number.isSafeInteger(result.user.id) ||
            typeof result.user.role !== 'string') {
          throw new Error('The server returned an invalid session.')
        }
        setAccessStatus(result.user.role === 'Admin' ? 'authorized' : 'forbidden')
      } catch (sessionError) {
        if (sessionError.name === 'AbortError') {
          return
        }
        setAccessError(sessionError instanceof TypeError ? 'connection' : 'session')
        setAccessStatus('error')
      }
    }

    void verifyAdminSession()
    return () => controller.abort()
  }, [accessRevision])

  useEffect(() => {
    if (accessStatus !== 'authorized') {
      return
    }
    void Promise.resolve().then(loadDashboard)
  }, [accessStatus, loadDashboard, revision])

  async function update(endpoint, method, body) {
    setError('')
    try {
      const response = await apiFetch(endpoint, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      })
      await readApiResponse(response)
      setRevision(value => value + 1)
    } catch (updateError) {
      setError(updateError instanceof TypeError
        ? t('admin.updateError')
        : updateError instanceof Error ? updateError.message : t('common.error'))
    }
  }

  if (accessStatus === 'checking') {
    return <main className="page-state" role="status">{t('common.verifyingSession')}</main>
  }
  if (accessStatus === 'unauthenticated') {
    return <Navigate to="/login" replace />
  }
  if (accessStatus === 'forbidden') {
    return <Navigate to="/dashboard" replace />
  }
  if (accessStatus === 'error') {
    return (
      <main className="page-state">
        <p role="alert">
          {t(accessError === 'connection' ? 'common.connectionError' : 'common.sessionError')}
        </p>
        <button type="button" className="secondary-btn" onClick={() => {
          setAccessStatus('checking')
          setAccessRevision(value => value + 1)
        }}>
          {t('activity.retry')}
        </button>
      </main>
    )
  }

  if (loading && !data.overview) {
    return <main className="page-state" role="status">{t('common.loading')}</main>
  }

  return (
    <main className="admin-page">
      <header className="page-heading">
        <p className="tagline">{t('admin.title')}</p>
        <h1>{t('admin.title')}</h1>
      </header>
      {error && (
        <p role="alert">
          {error}
          <button type="button" className="secondary-btn" onClick={() => setRevision(value => value + 1)}>
            {t('activity.retry')}
          </button>
        </p>
      )}
      {data.overview && (
        <section className="admin-overview" aria-label={t('admin.overview')}>
          {Object.entries(data.overview).map(([key, value]) => (
            <article key={key}><strong>{value}</strong><span>{t(`admin.metric.${key}`)}</span></article>
          ))}
        </section>
      )}

      <section className="admin-section">
        <h2>{t('admin.users')}</h2>
        <div className="admin-table-wrap">
          <table>
            <thead><tr><th>{t('auth.name')}</th><th>{t('auth.email')}</th><th>{t('auth.role')}</th><th>{t('admin.active')}</th><th>{t('admin.actions')}</th></tr></thead>
            <tbody>
              {data.users.map(user => (
                <tr key={user.id}>
                  <td>{user.name}</td><td>{user.email}</td>
                  <td>
                    <select
                      value={user.role}
                      aria-label={`${t('admin.roleFor')} ${user.name}`}
                      onChange={event => update(`/admin/users/${user.id}/role`, 'PATCH', { role: event.target.value })}
                    >
                      <option value="Individual">{t('auth.individual')}</option>
                      <option value="Organisation">{t('auth.organisation')}</option>
                      <option value="Admin">{t('admin.role.admin')}</option>
                    </select>
                  </td>
                  <td>{user.is_active ? t('admin.active') : t('admin.suspended')}</td>
                  <td>
                    <button
                      type="button"
                      className="secondary-btn"
                      onClick={() => update(`/admin/users/${user.id}/active`, 'PATCH', { isActive: !user.is_active })}
                    >
                      {user.is_active ? t('admin.suspend') : t('admin.activate')}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="admin-section">
        <h2>{t('admin.listings')}</h2>
        <div className="admin-list">
          {data.listings.map(listing => (
            <article key={`${listing.type}-${listing.id}`}>
              <div>
                <strong>{listing.item}</strong>
                <span>{t(`admin.listing.${listing.type.toLowerCase()}`)} · {t({
                  Food: 'category.food',
                  Clothing: 'category.clothing',
                  'Shelter Essentials': 'category.shelter',
                  'Medical Support': 'category.medical',
                  Education: 'category.education'
                }[listing.category] || 'field.category')} · {t(`status.${String(listing.status || '').toLowerCase()}`)}</span>
              </div>
              <button
                type="button"
                className="secondary-btn"
                onClick={() => update(
                  `/admin/listings/${listing.type.toLowerCase()}/${listing.id}/moderation`,
                  'PATCH',
                  { moderationStatus: listing.moderation_status === 'Visible' ? 'Hidden' : 'Visible' }
                )}
              >
                {listing.moderation_status === 'Visible' ? t('admin.hide') : t('admin.show')}
              </button>
            </article>
          ))}
        </div>
      </section>

      <section className="admin-section">
        <h2>{t('admin.reports')}</h2>
        {data.reports.map(report => (
          <article className="admin-list-item" key={report.id}>
            <p>{report.donation_item || report.request_item}</p>
            <p>{report.reason}</p>
            <button type="button" onClick={() => update(`/admin/reports/${report.id}`, 'PATCH', { status: 'Reviewed' })}>
              {t('admin.review')}
            </button>
            <button type="button" onClick={() => update(`/admin/reports/${report.id}`, 'PATCH', { status: 'Actioned' })}>
              {t('admin.action')}
            </button>
          </article>
        ))}
      </section>

      <section className="admin-section">
        <h2>{t('admin.organisations')}</h2>
        {data.organisations.map(profile => (
          <article className="admin-list-item" key={profile.user_id}>
            <div className="admin-organisation-details">
              <strong>{profile.display_name}</strong>
              <span>{profile.email}</span>
              <span>
                {t('organisation.description')}: {profile.description || t('organisation.notProvided')}
              </span>
              <span>
                {t('organisation.locality')}: {profile.locality || t('organisation.notProvided')}
              </span>
            </div>
            <button type="button" onClick={() => update(`/admin/organisations/${profile.user_id}/verification`, 'PATCH', { verificationStatus: 'Verified' })}>
              {t('admin.verify')}
            </button>
            <button type="button" onClick={() => update(`/admin/organisations/${profile.user_id}/verification`, 'PATCH', { verificationStatus: 'Rejected' })}>
              {t('admin.reject')}
            </button>
          </article>
        ))}
      </section>

      <section className="admin-section">
        <h2>{t('admin.auditLog')}</h2>
        <ul className="admin-audit-list">
          {data.auditLog.map(entry => (
            <li key={entry.id}>
              {formatAuditDate(entry.createdAt || entry.created_at, language)} · {' '}
              {translateAuditValue(t, 'admin.auditAction', entry.action)} · {' '}
              {translateAuditValue(t, 'admin.auditTarget', entry.targetType)} #{entry.targetId}
            </li>
          ))}
        </ul>
      </section>
    </main>
  )
}

export default AdminDashboard
