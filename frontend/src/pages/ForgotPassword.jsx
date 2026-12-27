import { useState } from 'react'
import { Link } from 'react-router-dom'
import PasswordField from '../components/PasswordField'
import { useLanguage } from '../i18n/LanguageContext'
import { apiFetch } from '../lib/api'

async function postJson(endpoint, payload, t) {
  const response = await apiFetch(`/${endpoint}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  })

  let result
  try {
    result = await response.json()
  } catch {
    throw new Error(t('common.unreadableResponse'))
  }

  if (!response.ok) {
    throw new Error(result.message || t('reset.failed'))
  }

  return result
}

function ForgotPassword() {
  const { t } = useLanguage()
  const [email, setEmail] = useState('')
  const [resetToken, setResetToken] = useState('')
  const [demoToken, setDemoToken] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [message, setMessage] = useState({ type: '', text: '' })

  async function handleRequestToken(event) {
    event.preventDefault()
    setIsSubmitting(true)
    setMessage({ type: '', text: '' })
    setDemoToken('')
    setResetToken('')

    try {
      const result = await postJson('password-reset/request', { email }, t)
      setMessage({ type: 'success', text: result.message })

      if (typeof result.demoResetToken === 'string') {
        setDemoToken(result.demoResetToken)
        setResetToken(result.demoResetToken)
      }
    } catch (error) {
      setMessage({
        type: 'error',
        text: error instanceof TypeError
          ? t('auth.apiError')
          : t(error.message || 'reset.requestError')
      })
    } finally {
      setIsSubmitting(false)
    }
  }

  async function handleResetPassword(event) {
    event.preventDefault()
    setMessage({ type: '', text: '' })
    const form = event.currentTarget
    const formData = new FormData(form)
    const newPassword = formData.get('newPassword')
    const confirmPassword = formData.get('confirmPassword')

    if (newPassword !== confirmPassword) {
      setMessage({ type: 'error', text: t('auth.passwordMismatch') })
      return
    }

    setIsSubmitting(true)

    try {
      const result = await postJson('password-reset/confirm', {
        token: resetToken.trim(),
        newPassword
      }, t)

      setMessage({ type: 'success', text: result.message })
      setResetToken('')
      setDemoToken('')
      form.reset()
    } catch (error) {
      setMessage({
        type: 'error',
        text: error instanceof TypeError
          ? t('auth.apiError')
          : t(error.message || 'reset.submitError')
      })
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <section className="auth-section">
      <div className="auth-card">
        <div className="auth-heading">
          <p className="tagline">{t('reset.eyebrow')}</p>
          <h1>{t('reset.title')}</h1>
          <p>{t('reset.description')}</p>
        </div>

        <form className="auth-form auth-reset-request" onSubmit={handleRequestToken}>
          <div className="form-group">
            <label htmlFor="reset-email">{t('reset.email')}</label>
            <input
              id="reset-email"
              name="email"
              type="email"
              autoComplete="email"
              maxLength={254}
              value={email}
              onChange={event => setEmail(event.target.value)}
              required
            />
          </div>

          <button type="submit" className="auth-submit" disabled={isSubmitting}>
            {isSubmitting ? t('auth.working') : t('reset.request')}
          </button>
        </form>

        {demoToken && (
          <div className="auth-demo-notice">
            {t('reset.demo')}
            <label htmlFor="demo-reset-token">{t('reset.demoToken')}</label>
            <input
              id="demo-reset-token"
              type="text"
              value={demoToken}
              readOnly
              onFocus={event => event.target.select()}
            />
          </div>
        )}

        <form className="auth-form auth-reset-confirm" onSubmit={handleResetPassword}>
          <div className="form-group">
            <label htmlFor="reset-token">{t('reset.token')}</label>
            <input
              id="reset-token"
              name="token"
              type="text"
              autoComplete="one-time-code"
              value={resetToken}
              onChange={event => setResetToken(event.target.value)}
              required
            />
          </div>

          <div className="form-group">
            <PasswordField
              id="new-password"
              name="newPassword"
              label={t('reset.newPassword')}
              autoComplete="new-password"
              minLength={8}
              required
            />
          </div>

          <div className="form-group">
            <PasswordField
              id="confirm-password"
              name="confirmPassword"
              label={t('reset.confirmPassword')}
              autoComplete="new-password"
              minLength={8}
              required
            />
          </div>

          <button type="submit" className="auth-submit" disabled={isSubmitting}>
            {isSubmitting ? t('auth.working') : t('reset.submit')}
          </button>
        </form>

        {message.text && (
          <p
            className={`auth-message ${message.type}`}
            role={message.type === 'error' ? 'alert' : 'status'}
            aria-live="polite"
          >
            {message.text}
          </p>
        )}

        <p className="auth-switch">
          {t('reset.remember')}
          <Link to="/login"> {t('auth.login')}</Link>
        </p>
      </div>
    </section>
  )
}

export default ForgotPassword
