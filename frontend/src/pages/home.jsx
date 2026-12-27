import { Link } from 'react-router-dom'
import { useEffect, useState } from 'react'
import { apiFetch, readApiResponse } from '../lib/api'
import { useLanguage } from '../i18n/LanguageContext'

const CATEGORIES = [
  { icon: '🍎', name: 'category.food', description: 'home.foodDescription' },
  { icon: '👕', name: 'category.clothing', description: 'home.clothingDescription' },
  { icon: '🏠', name: 'category.shelter', description: 'home.shelterDescription' },
  { icon: '🩺', name: 'category.medical', description: 'home.medicalDescription' },
  { icon: '📚', name: 'category.education', description: 'home.educationDescription' }
]

function Home() {
  const { t } = useLanguage()
  const [impact, setImpact] = useState(null)
  const [impactError, setImpactError] = useState('')

  useEffect(() => {
    let active = true
    apiFetch('/impact')
      .then(response => readApiResponse(response))
      .then(result => {
        if (active) setImpact(result)
      })
      .catch(error => {
        if (active) setImpactError(error.message)
      })
    return () => { active = false }
  }, [])

  return (
    <>
      <section className="hero" id="home">
        <div className="hero-content">
          <p className="tagline">{t('home.eyebrow')}</p>
          <h1>
            {t('home.title1')}<br />
            <span>{t('home.title2')}</span>
          </h1>
          <p className="hero-tagline">{t('brand.tagline')}</p>
          <p className="hero-description">{t('home.description')}</p>
          <div className="hero-buttons">
            <Link className="primary-btn" to="/donate">{t('home.donate')}</Link>
            <Link className="secondary-btn" to="/request-help">{t('home.request')}</Link>
          </div>
          <p className="hero-note">{t('home.note')}</p>
        </div>

        <div className="hero-image" role="img" aria-label={t('home.communityVisual')}>
          <div className="hero-image-caption" aria-hidden="true">
            <span>✦</span>
            <p>{t('home.strongerTogether')}</p>
            <small>{t('home.visualCaption')}</small>
          </div>
        </div>
      </section>

      <section className="categories" id="categories">
        <p className="tagline">{t('home.categoriesEyebrow')}</p>
        <h2>{t('home.categoriesTitle')}</h2>
        <p>{t('home.categoriesDescription')}</p>

        <div className="category-grid">
          {CATEGORIES.map(category => (
            <article className="category-card" key={category.name}>
              <span aria-hidden="true">{category.icon}</span>
              <h3>{t(category.name)}</h3>
              <p>{t(category.description)}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="home-how" id="about">
        <div className="home-section-heading">
          <p className="tagline">{t('home.howEyebrow')}</p>
          <h2>{t('home.howTitle')}</h2>
          <p>{t('home.howDescription')}</p>
        </div>
        <div className="home-steps">
          <article className="home-step">
            <span>01</span>
            <h3>{t('home.step1Title')}</h3>
            <p>{t('home.step1Description')}</p>
          </article>
          <article className="home-step">
            <span>02</span>
            <h3>{t('home.step2Title')}</h3>
            <p>{t('home.step2Description')}</p>
          </article>
          <article className="home-step">
            <span>03</span>
            <h3>{t('home.step3Title')}</h3>
            <p>{t('home.step3Description')}</p>
          </article>
        </div>
        <Link className="text-link" to="/about">{t('home.learnAbout')}</Link>
      </section>

      <section className="impact-section" aria-labelledby="impact-title">
        <p className="tagline">{t('impact.eyebrow')}</p>
        <h2 id="impact-title">{t('impact.title')}</h2>
        {impact ? (
          <div className="impact-grid">
            <article><strong>{impact.completedExchanges}</strong><span>{t('impact.completed')}</span></article>
            <article><strong>{impact.sharedItems}</strong><span>{t('impact.items')}</span></article>
            <article><strong>{impact.activeCommunityMembers}</strong><span>{t('impact.members')}</span></article>
          </div>
        ) : (
          <p role={impactError ? 'alert' : 'status'}>
            {impactError ? t('impact.error') : t('common.loading')}
          </p>
        )}
      </section>

      <section className="home-contact" id="contact">
        <div>
          <p className="tagline">{t('home.contactEyebrow')}</p>
          <h2>{t('home.contactTitle')}</h2>
          <p>{t('home.contactDescription')}</p>
        </div>
        <Link className="primary-btn" to="/contact">{t('home.contactButton')}</Link>
      </section>
    </>
  )
}

export default Home
