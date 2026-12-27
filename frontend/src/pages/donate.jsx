import { useEffect, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import DonationImageUpload from '../components/DonationImageUpload'
import ApproximateLocationPicker from '../components/ApproximateLocationPicker'
import { useLanguage } from '../i18n/LanguageContext'
import { apiFetch, readApiResponse } from '../lib/api'
const CATEGORIES = [
  'Food',
  'Clothing',
  'Shelter Essentials',
  'Medical Support',
  'Education'
]
const EMPTY_DONATION = {
  item: '',
  category: '',
  quantity: '',
  locality: ''
}

function Donate() {
  const { t } = useLanguage()
  const [sessionStatus, setSessionStatus] = useState('checking')
  const [form, setForm] = useState(EMPTY_DONATION)
  const [files, setFiles] = useState([])
  const [imageUploadRevision, setImageUploadRevision] = useState(0)
  const [approximateLocation, setApproximateLocation] = useState(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [message, setMessage] = useState({ type: '', text: '' })

  useEffect(() => {
    const controller = new AbortController()

    async function checkSession() {
      try {
        const response = await apiFetch('/session', {
          signal: controller.signal
        })

        if (response.status === 401) {
          setSessionStatus('unauthenticated')
          return
        }

        if (!response.ok) {
          throw new Error(t('common.sessionError'))
        }

        const result = await response.json()
        if (!result.user || typeof result.user.name !== 'string') {
          throw new Error(t('common.invalidResponse'))
        }

        setSessionStatus('authenticated')
      } catch (error) {
        if (error.name !== 'AbortError') {
          setSessionStatus('error')
        }
      }
    }

    checkSession()
    return () => controller.abort()
  }, [t])

  function handleChange(event) {
    const { name, value } = event.target
    setForm(currentForm => ({ ...currentForm, [name]: value }))
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setMessage({ type: '', text: '' })

    const donation = {
      item: form.item.trim(),
      category: form.category,
      quantity: form.quantity.trim(),
      locality: form.locality.trim()
    }

    if (
      !donation.item ||
      !donation.category ||
      !donation.quantity ||
      !donation.locality
    ) {
      setMessage({ type: 'error', text: t('common.completeRequired') })
      return
    }

    setIsSubmitting(true)

    try {
      const payload = new FormData()
      Object.entries(donation).forEach(([key, value]) => payload.append(key, value))
      if (approximateLocation) {
        payload.append('approxLatitude', String(approximateLocation.latitude))
        payload.append('approxLongitude', String(approximateLocation.longitude))
      }
      files.forEach(file => payload.append('images', file))

      const response = await apiFetch('/donations', {
        method: 'POST',
        body: payload
      })

      const result = await readApiResponse(response, t('donate.submitError'))

      if (typeof result.message !== 'string' || !result.message.trim()) {
        throw new Error(t('common.notConfirmed'))
      }

      setForm(EMPTY_DONATION)
      setFiles([])
      setImageUploadRevision(value => value + 1)
      setApproximateLocation(null)
      setMessage({ type: 'success', text: result.message })
    } catch (error) {
      setMessage({
        type: 'error',
        text: error instanceof TypeError
          ? t('auth.apiError')
          : error.message || t('donate.submitError')
      })
    } finally {
      setIsSubmitting(false)
    }
  }

  if (sessionStatus === 'checking') {
    return (
      <main className="donate-status" role="status">
        {t('common.verifyingSession')}
      </main>
    )
  }

  if (sessionStatus === 'unauthenticated') {
    return <Navigate to="/login" replace />
  }

  if (sessionStatus === 'error') {
    return (
      <main className="donate-status" role="alert">
        <p>{t('common.sessionError')}</p>
        <Link className="primary-btn" to="/login">{t('common.returnToLogin')}</Link>
      </main>
    )
  }

  return (
    <main className="donate-page">
      <header className="donate-heading">
        <p className="tagline">{t('donate.eyebrow')}</p>
        <h1>{t('donate.title')}</h1>
        <p>{t('donate.description')}</p>
      </header>

      <div className="donate-layout">
        <section className="donate-story">
          <p className="tagline">{t('donate.storyEyebrow')}</p>
          <h2>{t('donate.storyTitle')}</h2>
          <p>{t('donate.storyDescription')}</p>
          <div className="donate-note">
            <span aria-hidden="true">🌱</span>
            <p>{t('donate.note')}</p>
          </div>
        </section>

        <section className="donate-form-card" aria-labelledby="donate-form-title">
          <div className="donate-form-heading">
            <h2 id="donate-form-title">{t('donate.formTitle')}</h2>
            <p>{t('donate.formDescription')}</p>
          </div>

          <form className="donate-form" onSubmit={handleSubmit}>
            <div className="donate-field">
              <label htmlFor="donation-item">{t('field.item')}</label>
              <input
                id="donation-item"
                name="item"
                type="text"
                value={form.item}
                onChange={handleChange}
                placeholder={t('field.itemPlaceholder')}
                maxLength={120}
                required
              />
            </div>

            <div className="donate-field">
              <label htmlFor="donation-category">{t('field.category')}</label>
              <select
                id="donation-category"
                name="category"
                value={form.category}
                onChange={handleChange}
                required
              >
                <option value="" disabled>{t('field.selectCategory')}</option>
                {CATEGORIES.map((category, index) => (
                  <option key={category} value={category}>{t([
                    'category.food',
                    'category.clothing',
                    'category.shelter',
                    'category.medical',
                    'category.education'
                  ][index])}</option>
                ))}
              </select>
            </div>

            <div className="donate-field">
              <label htmlFor="donation-quantity">{t('field.quantity')}</label>
              <input
                id="donation-quantity"
                name="quantity"
                type="text"
                value={form.quantity}
                onChange={handleChange}
                placeholder={t('field.quantityPlaceholder')}
                maxLength={100}
                required
              />
            </div>

            <div className="donate-field">
              <label htmlFor="donation-locality">{t('field.locality')}</label>
              <input
                id="donation-locality"
                name="locality"
                type="text"
                value={form.locality}
                onChange={handleChange}
                placeholder={t('field.localityPlaceholder')}
                maxLength={120}
                required
              />
            </div>

            <DonationImageUpload
              key={imageUploadRevision}
              files={files}
              onFilesChange={setFiles}
            />
            <ApproximateLocationPicker
              value={approximateLocation}
              onChange={setApproximateLocation}
            />
            <button className="donate-submit" type="submit" disabled={isSubmitting}>
              {isSubmitting ? t('donate.submitting') : t('donate.submit')}
            </button>
          </form>

          {message.text && (
            <p
              className={`donate-message ${message.type}`}
              role={message.type === 'error' ? 'alert' : 'status'}
              aria-live="polite"
            >
              {message.text}
            </p>
          )}
        </section>
      </div>
    </main>
  )
}

export default Donate
