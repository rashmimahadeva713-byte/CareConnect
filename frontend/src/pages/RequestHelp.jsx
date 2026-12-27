import { useEffect, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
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
const EMPTY_REQUEST = {
  item: '',
  category: '',
  quantity: '',
  locality: ''
}

function RequestHelp() {
  const { t } = useLanguage()
  const [sessionStatus, setSessionStatus] = useState('checking')
  const [form, setForm] = useState(EMPTY_REQUEST)
  const [approximateLocation, setApproximateLocation] = useState(null)
  const [suggestions, setSuggestions] = useState([])
  const [suggestionsLoaded, setSuggestionsLoaded] = useState(false)
  const [matchMessage, setMatchMessage] = useState('')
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
        if (!Number.isSafeInteger(result.user?.id)) {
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
    setMatchMessage('')
    setSuggestions([])
    setSuggestionsLoaded(false)

    const request = {
      item: form.item.trim(),
      category: form.category,
      quantity: form.quantity.trim(),
      locality: form.locality.trim()
    }

    if (
      !request.item ||
      !request.category ||
      !request.quantity ||
      !request.locality
    ) {
      setMessage({ type: 'error', text: t('common.completeRequired') })
      return
    }

    setIsSubmitting(true)

    try {
      const response = await apiFetch('/requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...request,
          approxLatitude: approximateLocation?.latitude,
          approxLongitude: approximateLocation?.longitude
        })
      })

      const result = await readApiResponse(response, t('request.submitError'))

      if (typeof result.message !== 'string' || !result.message.trim()) {
        throw new Error(t('common.notConfirmed'))
      }

      setForm(EMPTY_REQUEST)
      setMessage({ type: 'success', text: result.message })
      setApproximateLocation(null)
      if (Number.isSafeInteger(result.requestId)) {
        try {
          const matchesResponse = await apiFetch(
            `/matches/suggestions?requestId=${result.requestId}`
          )
          const matches = await readApiResponse(matchesResponse)
          if (!Array.isArray(matches)) {
            throw new Error(t('common.invalidResponse'))
          }
          setSuggestions(matches)
          setSuggestionsLoaded(true)
        } catch (matchError) {
          setMatchMessage(matchError.message)
        }
      }
    } catch (error) {
      setMessage({
        type: 'error',
        text: error instanceof TypeError
          ? t('auth.apiError')
          : error.message || t('request.submitError')
      })
    } finally {
      setIsSubmitting(false)
    }
  }

  async function requestDonation(suggestion) {
    setMatchMessage('')
    try {
      const response = await apiFetch('/matches', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          donationId: suggestion.donationId,
          requestId: suggestion.requestId
        })
      })
      const result = await readApiResponse(response)
      setMatchMessage(result.message || t('explore.requestSent'))
      setSuggestions(current => current.filter(item =>
        item.donationId !== suggestion.donationId
      ))
      setSuggestionsLoaded(false)
    } catch (error) {
      setMatchMessage(error.message || t('common.error'))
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
        <p className="tagline">{t('request.eyebrow')}</p>
        <h1>{t('request.title')}</h1>
        <p>{t('request.description')}</p>
      </header>

      <div className="donate-layout">
        <section className="donate-story">
          <p className="tagline">{t('request.storyEyebrow')}</p>
          <h2>{t('request.storyTitle')}</h2>
          <p>{t('request.storyDescription')}</p>
          <div className="donate-note">
            <span aria-hidden="true">🤝</span>
            <p>{t('request.note')}</p>
          </div>
        </section>

        <section className="donate-form-card" aria-labelledby="request-form-title">
          <div className="donate-form-heading">
            <h2 id="request-form-title">{t('request.formTitle')}</h2>
            <p>{t('request.formDescription')}</p>
          </div>

          <form className="donate-form" onSubmit={handleSubmit}>
            <div className="donate-field">
              <label htmlFor="request-item">{t('field.item')}</label>
              <input
                id="request-item"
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
              <label htmlFor="request-category">{t('field.category')}</label>
              <select
                id="request-category"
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
              <label htmlFor="request-quantity">{t('field.quantity')}</label>
              <input
                id="request-quantity"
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
              <label htmlFor="request-locality">{t('field.locality')}</label>
              <input
                id="request-locality"
                name="locality"
                type="text"
                value={form.locality}
                onChange={handleChange}
                placeholder={t('field.localityPlaceholder')}
                maxLength={120}
                required
              />
            </div>

            <ApproximateLocationPicker
              value={approximateLocation}
              onChange={setApproximateLocation}
            />
            <button className="donate-submit" type="submit" disabled={isSubmitting}>
              {isSubmitting ? t('request.submitting') : t('request.submit')}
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
      {matchMessage && <p className="match-feedback" role="status">{matchMessage}</p>}
      {suggestions.length > 0 && (
        <section className="request-suggestions" aria-labelledby="request-suggestions-title">
          <h2 id="request-suggestions-title">{t('explore.matching')}</h2>
          <div className="explore-grid">
            {suggestions.map(suggestion => (
              <article className="explore-card" key={suggestion.donationId}>
                <h3>{suggestion.item}</h3>
                <p>{t('explore.matchingRequestFor', { item: suggestion.requestItem })}</p>
                <p>{t({
                  Food: 'category.food',
                  Clothing: 'category.clothing',
                  'Shelter Essentials': 'category.shelter',
                  'Medical Support': 'category.medical',
                  Education: 'category.education'
                }[suggestion.category] || 'field.category')} · {suggestion.quantity} · {suggestion.locality}</p>
                <button type="button" className="primary-btn" onClick={() => requestDonation(suggestion)}>
                  {t('explore.requestItem')}
                </button>
              </article>
            ))}
          </div>
        </section>
      )}
      {suggestionsLoaded && suggestions.length === 0 && (
        <div className="explore-state">
          <span aria-hidden="true">🌿</span>
          <p>{t('request.noSuggestions')}</p>
          <Link className="primary-btn" to="/explore">{t('request.browseDonations')}</Link>
        </div>
      )}
    </main>
  )
}

export default RequestHelp
