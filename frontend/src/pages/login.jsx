
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import PasswordField from '../components/PasswordField'
import { useLanguage } from '../i18n/LanguageContext'
import { apiFetch } from '../lib/api'

function Login() {
  const navigate = useNavigate()
  const { t } = useLanguage()
  const [isLogin, setIsLogin] = useState(true)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [message, setMessage] = useState({ type: '', text: '' })

  async function handleSubmit(event) {
    event.preventDefault()
    setMessage({ type: '', text: '' })

    const form = event.currentTarget
    const formData = new FormData(form)
    const payload = {
      email: formData.get('email').trim(),
      password: formData.get('password')
    }

    if (!isLogin) {
      payload.name = formData.get('name').trim()
      payload.role = formData.get('role')
      if (payload.password !== formData.get('confirmPassword')) {
        setMessage({ type: 'error', text: t('auth.passwordMismatch') })
        return
      }
    }

    setIsSubmitting(true)
    try {
      const response = await apiFetch(`/${isLogin ? 'login' : 'register'}`, {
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
        throw new Error(result.message || t('auth.failed'))
      }

      if (typeof result.message !== 'string' || !result.message.trim()) {
        throw new Error(t('common.notConfirmed'))
      }

      if (isLogin) {
        navigate('/dashboard', { replace: true })
        return
      }

      setMessage({
        type: 'success',
        text: result.message
      })

      form.reset()
    } catch (error) {
      setMessage({
        type: 'error',
        text: error instanceof TypeError
          ? t('auth.apiError')
          : error.message || t('common.connectionError')
      })
    } finally {
      setIsSubmitting(false)
    }
  }

  function changeMode(loginMode) {
    setIsLogin(loginMode)
    setMessage({ type: '', text: '' })
  }

  return (
    <section className="auth-section">
      <div className="auth-card">

        <div className="auth-heading">
          <p className="tagline">{t('auth.welcome')}</p>
          <h1>{isLogin ? t('auth.loginTitle') : t('auth.signupTitle')}</h1>
          <p>
            {isLogin
              ? t('auth.loginDescription')
              : t('auth.signupDescription')}
          </p>
        </div>

        <div className="auth-tabs">
          <button
            type="button"
            className={isLogin ? 'active' : ''}
            onClick={() => changeMode(true)}
          >
            {t('auth.loginTab')}
          </button>

          <button
            type="button"
            className={!isLogin ? 'active' : ''}
            onClick={() => changeMode(false)}
          >
            {t('auth.signupTab')}
          </button>
        </div>

        <form className="auth-form" onSubmit={handleSubmit}>

          {!isLogin && (
            <div className="form-group">
              <label htmlFor="signup-name">{t('auth.name')}</label>
              <input
                id="signup-name"
                name="name"
                type="text"
                placeholder={t('auth.namePlaceholder')}
                maxLength={100}
                autoComplete="name"
                required
              />
            </div>
          )}

          <div className="form-group">
            <label htmlFor="auth-email">{t('auth.email')}</label>
            <input
              id="auth-email"
              name="email"
              type="email"
              placeholder={t('auth.emailPlaceholder')}
              maxLength={254}
              autoComplete="email"
              required
            />
          </div>

          <div className="form-group">
            <PasswordField
              id="auth-password"
              label={t('auth.password')}
              name="password"
              placeholder={t('auth.passwordPlaceholder')}
              minLength={isLogin ? undefined : 8}
              autoComplete={isLogin ? 'current-password' : 'new-password'}
              required
            />
          </div>

          {!isLogin && (
            <div className="form-group">
              <PasswordField
                id="auth-confirm-password"
                label={t('auth.confirmPassword')}
                name="confirmPassword"
                placeholder={t('auth.passwordPlaceholder')}
                minLength={8}
                autoComplete="new-password"
                required
              />
            </div>
          )}

          {isLogin && (
            <Link className="auth-forgot-link" to="/forgot-password">
              {t('auth.forgot')}
            </Link>
          )}

          {!isLogin && (
            <div className="form-group">
              <label htmlFor="signup-role">{t('auth.role')}</label>
              <select id="signup-role" name="role" required defaultValue="">
                <option value="" disabled>{t('auth.selectRole')}</option>
                <option value="Individual">{t('auth.individual')}</option>
                <option value="Organisation">{t('auth.organisation')}</option>
              </select>
            </div>
          )}

          <button type="submit" className="auth-submit" disabled={isSubmitting}>
            {isSubmitting
              ? t('auth.working')
              : isLogin
                ? t('auth.loginSubmit')
                : t('auth.signupSubmit')}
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
          {isLogin ? t('auth.noAccount') : t('auth.hasAccount')}
          <button type="button" onClick={() => changeMode(!isLogin)}>
            {isLogin ? t('auth.signup') : t('auth.login')}
          </button>
        </p>

      </div>
    </section>
  )
}

export default Login
