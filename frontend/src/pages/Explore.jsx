import { lazy, Suspense, useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useLanguage } from '../i18n/LanguageContext'
import { apiFetch, readApiResponse } from '../lib/api'
const CommunityMap = lazy(() => import('../components/CommunityMap'))
const CATEGORIES = [
  'Food',
  'Clothing',
  'Shelter Essentials',
  'Medical Support',
  'Education'
]

function formatListedAt(value, language, t) {
  if (typeof value !== 'string') {
    return t('activity.dateUnavailable')
  }

  const date = new Date(value.includes('T') ? value : `${value.replace(' ', 'T')}Z`)
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString(language === 'kn' ? 'kn-IN' : 'en-IN')
}

function Explore() {
  const { t, language } = useLanguage()
  const location = useLocation()
  const [donations, setDonations] = useState([])
  const [locations, setLocations] = useState([])
  const [suggestions, setSuggestions] = useState([])
  const [requestSuggestions, setRequestSuggestions] = useState([])
  const [isAuthenticated, setIsAuthenticated] = useState(false)
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('All')
  const [loadState, setLoadState] = useState('loading')
  const [error, setError] = useState('')
  const [actionError, setActionError] = useState('')
  const [pendingDonationId, setPendingDonationId] = useState(null)
  const [reportingId, setReportingId] = useState(null)
  const [reportReason, setReportReason] = useState('')
  const [reportMessage, setReportMessage] = useState('')
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    const controller = new AbortController()

    async function loadDonations() {
      setLoadState('loading')
      setError('')
      setActionError('')

      try {
        const listingsResponse = await apiFetch('/explore/donations', {
          signal: controller.signal
        })
        const listings = await readApiResponse(listingsResponse, t('explore.loadError'))
        if (!Array.isArray(listings)) {
          throw new Error(t('explore.loadError'))
        }
        if (!controller.signal.aborted) {
          setDonations(listings)
          setLoadState('ready')
        }
      } catch (loadError) {
        if (!controller.signal.aborted) {
          setError(loadError.message || t('explore.loadError'))
          setLoadState('error')
        }
        return
      }

      try {
        const locationsResponse = await apiFetch('/explore/locations', {
          signal: controller.signal
        })
        const mapLocations = await readApiResponse(locationsResponse, t('explore.mapError'))
        if (!Array.isArray(mapLocations)) {
          throw new Error(t('explore.mapError'))
        }
        if (!controller.signal.aborted) setLocations(mapLocations)
      } catch (mapError) {
        if (!controller.signal.aborted) setActionError(mapError.message || t('explore.mapError'))
      }

      try {
        const sessionResponse = await apiFetch('/session', { signal: controller.signal })
        if (sessionResponse.status === 401) {
          setIsAuthenticated(false)
          setSuggestions([])
          setRequestSuggestions([])
          return
        }
        await readApiResponse(sessionResponse)
        setIsAuthenticated(true)
        try {
          const suggestionsResponse = await apiFetch('/matches/suggestions', {
            signal: controller.signal
          })
          const matches = await readApiResponse(suggestionsResponse)
          if (!Array.isArray(matches)) {
            throw new Error(t('common.invalidResponse'))
          }
          if (!controller.signal.aborted) setSuggestions(matches)
        } catch (suggestionError) {
          if (!controller.signal.aborted) {
            setActionError(suggestionError.message || t('common.error'))
          }
        }
        try {
          const requestsResponse = await apiFetch('/matches/request-suggestions', {
            signal: controller.signal
          })
          const matchingRequests = await readApiResponse(requestsResponse)
          if (!Array.isArray(matchingRequests)) {
            throw new Error(t('common.invalidResponse'))
          }
          if (!controller.signal.aborted) setRequestSuggestions(matchingRequests)
        } catch (requestSuggestionError) {
          if (!controller.signal.aborted) {
            setActionError(requestSuggestionError.message || t('common.error'))
          }
        }
      } catch (loadError) {
        if (!controller.signal.aborted) setActionError(loadError.message || t('common.error'))
      }
    }

    loadDonations()
    return () => controller.abort()
  }, [retry, t])

  useEffect(() => {
    if (!location.hash) return
    document.getElementById(location.hash.slice(1))?.scrollIntoView({
      behavior: 'smooth',
      block: 'start'
    })
  }, [location.hash, loadState, requestSuggestions])

  const filteredDonations = donations.filter(donation => {
    const matchesCategory = category === 'All' || donation.category === category
    const query = search.trim().toLowerCase()
    const matchesSearch = !query || [
      donation.item,
      donation.category,
      donation.locality
    ].some(value => typeof value === 'string' && value.toLowerCase().includes(query))
    return matchesCategory && matchesSearch
  })

  async function requestDonation(suggestion) {
    setPendingDonationId(suggestion.donationId)
    setActionError('')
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
      setActionError(result.message || t('explore.requestSent'))
      setSuggestions(current => current.filter(item =>
        item.donationId !== suggestion.donationId
      ))
    } catch (requestError) {
      setActionError(requestError.message || t('common.error'))
    } finally {
      setPendingDonationId(null)
    }
  }

  async function submitReport(event) {
    event.preventDefault()
    setReportMessage('')
    try {
      const response = await apiFetch('/reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ donationId: reportingId, reason: reportReason })
      })
      const result = await readApiResponse(response)
      setReportMessage(result.message)
      setReportingId(null)
      setReportReason('')
    } catch (reportError) {
      setReportMessage(reportError.message || t('common.error'))
    }
  }

  return (
    <main className="explore-page">
      <header className="explore-heading">
        <p className="tagline">{t('explore.eyebrow')}</p>
        <h1>{t('explore.title')}</h1>
        <p>{t('explore.description')}</p>
      </header>

      <section className="explore-controls" aria-label={t('explore.filter')}>
        <label className="explore-search">
          <span>{t('explore.search')}</span>
          <input
            type="search"
            value={search}
            onChange={event => setSearch(event.target.value)}
            placeholder={t('explore.searchPlaceholder')}
          />
        </label>
        <label className="explore-filter">
          <span>{t('field.category')}</span>
          <select value={category} onChange={event => setCategory(event.target.value)}>
            <option value="All">{t('explore.allCategories')}</option>
            {CATEGORIES.map(option => (
              <option key={option} value={option}>{t({
                Food: 'category.food',
                Clothing: 'category.clothing',
                'Shelter Essentials': 'category.shelter',
                'Medical Support': 'category.medical',
                Education: 'category.education'
              }[option])}</option>
            ))}
          </select>
        </label>
      </section>

      {loadState === 'loading' && (
        <div className="explore-state" role="status">{t('explore.loading')}</div>
      )}

      {loadState === 'error' && (
        <div className="explore-state explore-state-error" role="alert">
          <p>{error}</p>
          <button type="button" className="explore-retry" onClick={() => setRetry(value => value + 1)}>
            {t('activity.retry')}
          </button>
        </div>
      )}

      {loadState === 'ready' && filteredDonations.length === 0 && (
        <div className="explore-state">
          <span aria-hidden="true">🌿</span>
          <p>
            {donations.length === 0
              ? t('explore.noListings')
              : t('explore.noMatches')}
          </p>
        </div>
      )}

      {loadState === 'ready' && filteredDonations.length > 0 && (
        <section
          id="available-donations"
          className="explore-grid"
          aria-label={t('explore.availableDonations')}
        >
          {filteredDonations.map(donation => (
            <article className="explore-card" key={donation.id}>
              <div className="explore-card-top">
                <span className="explore-category">{t({
                  Food: 'category.food',
                  Clothing: 'category.clothing',
                  'Shelter Essentials': 'category.shelter',
                  'Medical Support': 'category.medical',
                  Education: 'category.education'
                }[donation.category] || 'field.category')}</span>
                <span className="explore-available">{t(`status.${String(donation.status || 'Available').toLowerCase()}`)}</span>
              </div>
              <h2>{donation.item}</h2>
              {donation.imageUrls?.length > 0 && (
                <div className="explore-image-grid">
                  {donation.imageUrls.map((imageUrl, index) => (
                    <img
                      key={imageUrl}
                      src={imageUrl}
                      alt={`${donation.item} ${t('image.preview')} ${index + 1}`}
                      loading="lazy"
                    />
                  ))}
                </div>
              )}
              <dl className="explore-details">
                <div>
                  <dt>{t('field.quantity')}</dt>
                  <dd>{donation.quantity}</dd>
                </div>
                <div>
                  <dt>{t('field.locality')}</dt>
                  <dd>{donation.locality}</dd>
                </div>
              </dl>
              <p className="explore-date">{t('explore.listed')} {formatListedAt(donation.created_at, language, t)}</p>
              {isAuthenticated ? (
                suggestions.filter(match => match.donationId === donation.id).map(match => (
                  <div className="explore-match-action" key={`${match.donationId}-${match.requestId}`}>
                    <p>{t('explore.matchingRequestFor', { item: match.requestItem })}</p>
                    <button
                      className="primary-btn"
                      type="button"
                      disabled={pendingDonationId === donation.id}
                      onClick={() => requestDonation(match)}
                    >
                      {pendingDonationId === donation.id
                        ? t('common.loading')
                        : t('explore.requestItem')}
                    </button>
                  </div>
                ))
              ) : (
                <Link className="primary-btn" to="/login">{t('common.signIn')}</Link>
              )}
              {isAuthenticated && !suggestions.some(match => match.donationId === donation.id) && (
                <Link className="text-link" to="/request-help">{t('explore.noRequest')}</Link>
              )}
              {isAuthenticated ? (
                <button type="button" className="text-link" onClick={() => setReportingId(donation.id)}>
                  {t('explore.report')}
                </button>
              ) : (
                <Link className="text-link" to="/login">{t('common.signIn')}</Link>
              )}
              {reportingId === donation.id && (
                <form className="report-form" onSubmit={submitReport}>
                  <label>
                    {t('report.reason')}
                    <textarea
                      value={reportReason}
                      onChange={event => setReportReason(event.target.value)}
                      minLength={5}
                      maxLength={500}
                      required
                    />
                  </label>
                  <button type="submit" className="secondary-btn">{t('report.submit')}</button>
                  <button type="button" onClick={() => setReportingId(null)}>{t('common.cancel')}</button>
                </form>
              )}
            </article>
          ))}
        </section>
      )}
      {isAuthenticated && requestSuggestions.length > 0 && (
        <section
          id="matching-requests"
          className="request-suggestions"
          aria-labelledby="matching-requests-title"
        >
          <header className="home-section-heading">
            <p className="tagline">{t('explore.matchingRequests')}</p>
            <h2 id="matching-requests-title">{t('explore.matchingRequests')}</h2>
            <p>{t('explore.matchingRequestsDescription')}</p>
          </header>
          <div className="explore-grid">
            {requestSuggestions.map(suggestion => (
              <article className="explore-card" key={`${suggestion.donationId}-${suggestion.requestId}`}>
                <div className="explore-card-top">
                  <span className="explore-category">{t({
                    Food: 'category.food',
                    Clothing: 'category.clothing',
                    'Shelter Essentials': 'category.shelter',
                    'Medical Support': 'category.medical',
                    Education: 'category.education'
                  }[suggestion.category] || 'field.category')}</span>
                  <span className="explore-available">
                    {t(`status.${String(suggestion.matchStatus || 'Pending').toLowerCase()}`)}
                  </span>
                </div>
                <h2>{suggestion.requestItem}</h2>
                <dl className="explore-details">
                  <div>
                    <dt>{t('field.quantity')}</dt>
                    <dd>{suggestion.requestQuantity}</dd>
                  </div>
                  <div>
                    <dt>{t('field.locality')}</dt>
                    <dd>{suggestion.requestLocality}</dd>
                  </div>
                </dl>
                <p className="explore-date">
                  {t('explore.matchingDonation')}: {suggestion.donationItem} · {suggestion.donationQuantity}
                </p>
                <Link
                  className="text-link"
                  to={suggestion.matchStatus === 'Requested' || suggestion.matchStatus === 'Accepted'
                    ? '/dashboard#my-matches'
                    : '/dashboard#my-activity'}
                >
                  {suggestion.matchStatus === 'Requested' || suggestion.matchStatus === 'Accepted'
                    ? t('explore.viewMatch')
                    : t('explore.myActivity')}
                </Link>
              </article>
            ))}
          </div>
        </section>
      )}
      {actionError && <p className="explore-feedback" role="status">{actionError}</p>}
      {reportMessage && <p className="explore-feedback" role="status">{reportMessage}</p>}
      <section className="explore-map-section" aria-labelledby="community-map-title">
        <h2 id="community-map-title">{t('explore.mapTitle')}</h2>
        <p>{t('map.privacy')}</p>
        <Suspense fallback={<p role="status">{t('common.loading')}</p>}>
          <CommunityMap locations={locations} />
        </Suspense>
      </section>
    </main>
  )
}

export default Explore
