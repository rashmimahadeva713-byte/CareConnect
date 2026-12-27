import { useEffect, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { useLanguage } from '../i18n/LanguageContext'
import { apiFetch, readApiResponse } from '../lib/api'

const EMPTY_PROFILE = { displayName: '', description: '', locality: '' }

function OrganizationProfile() {
  const { t } = useLanguage()
  const [profile, setProfile] = useState(null)
  const [form, setForm] = useState(EMPTY_PROFILE)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [accessStatus, setAccessStatus] = useState('checking')
  const [accessError, setAccessError] = useState('')
  const [accessRevision, setAccessRevision] = useState(0)
  const [profileRevision, setProfileRevision] = useState(0)

  useEffect(() => {
    const controller = new AbortController()

    async function checkAccess() {
      try {
        const response = await apiFetch('/session', { signal: controller.signal })
        if (response.status === 401) {
          setAccessStatus('unauthenticated')
          return
        }
        if (!response.ok) {
          throw new Error('Unable to verify your session.')
        }

        const result = await response.json()
        if (!result.user || !Number.isSafeInteger(result.user.id) ||
            typeof result.user.role !== 'string') {
          throw new Error('The server returned an invalid session.')
        }
        setAccessStatus(result.user.role === 'Organisation' ? 'authorized' : 'forbidden')
      } catch (sessionError) {
        if (sessionError.name === 'AbortError') return
        setAccessError(sessionError instanceof TypeError ? 'connection' : 'session')
        setAccessStatus('error')
      }
    }

    void checkAccess()
    return () => controller.abort()
  }, [accessRevision])

  useEffect(() => {
    if (accessStatus !== 'authorized') return
    let active = true
    const controller = new AbortController()
    apiFetch('/organisation/profile', { signal: controller.signal })
      .then(response => readApiResponse(response))
      .then(result => {
        if (!active) return
        setProfile(result)
        setForm(result ? {
          displayName: result.display_name,
          description: result.description,
          locality: result.locality
        } : EMPTY_PROFILE)
        setError('')
      })
      .catch(loadError => {
        if (active && loadError.name !== 'AbortError') {
          setError(loadError.message)
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
      controller.abort()
    }
  }, [accessStatus, profileRevision])

  async function saveProfile(event) {
    event.preventDefault()
    setError('')
    setMessage('')
    setIsSubmitting(true)
    try {
      const response = await apiFetch('/organisation/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form)
      })
      const result = await readApiResponse(response)
      if (typeof result.message !== 'string' || !result.message.trim()) {
        throw new Error(t('common.notConfirmed'))
      }
      setMessage(result.message)
      setProfile(current => ({
        ...(current || {}),
        display_name: form.displayName.trim(),
        description: form.description.trim(),
        locality: form.locality.trim(),
        verification_status: 'Pending'
      }))
    } catch (saveError) {
      setError(saveError instanceof TypeError
        ? t('common.connectionError')
        : saveError.message || t('common.error'))
    } finally {
      setIsSubmitting(false)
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

  if (loading) {
    return <main className="page-state" role="status">{t('common.loading')}</main>
  }
  if (error && !profile) {
    return (
      <main className="page-state">
        <p role="alert">{error}</p>
        <button type="button" className="secondary-btn" onClick={() => {
          setError('')
          setLoading(true)
          setProfileRevision(value => value + 1)
        }}>
          {t('activity.retry')}
        </button>
      </main>
    )
  }

  return (
    <main className="organisation-page">
      <header className="page-heading">
        <p className="tagline">{t('organisation.title')}</p>
        <h1>{t('organisation.title')}</h1>
        <p>{t('organisation.verification')}: {t(`verification.${(profile?.verification_status || 'Pending').toLowerCase()}`)}</p>
      </header>
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      <form className="organisation-form" onSubmit={saveProfile}>
        <label>
          {t('organisation.name')}
          <input
            value={form.displayName}
            onChange={event => setForm(current => ({ ...current, displayName: event.target.value }))}
            maxLength={120}
            required
          />
        </label>
        <label>
          {t('organisation.description')}
          <textarea
            value={form.description}
            onChange={event => setForm(current => ({ ...current, description: event.target.value }))}
            maxLength={2000}
            rows={5}
          />
        </label>
        <label>
          {t('organisation.locality')}
          <input
            value={form.locality}
            onChange={event => setForm(current => ({ ...current, locality: event.target.value }))}
            maxLength={120}
          />
        </label>
        <button type="submit" className="primary-btn" disabled={isSubmitting}>
          {isSubmitting ? t('organisation.saving') : t('common.save')}
        </button>
      </form>
    </main>
  )
}

export default OrganizationProfile
