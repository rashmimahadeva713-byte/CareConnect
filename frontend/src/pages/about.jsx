import { Link } from 'react-router-dom'
import { useLanguage } from '../i18n/LanguageContext'

function About() {
  const { t } = useLanguage()
  return (
    <main className="about-page">
      <header className="about-heading">
        <p className="tagline">{t('about.eyebrow')}</p>
        <h1>{t('about.title')}</h1>
        <p>{t('about.description')}</p>
      </header>

      <section className="about-story">
        <article className="about-card">
          <span className="about-icon" aria-hidden="true">🌱</span>
          <p className="tagline">{t('about.mission')}</p>
          <h2>{t('about.missionTitle')}</h2>
          <p>{t('about.missionDescription')}</p>
        </article>

        <article className="about-card about-vision">
          <span className="about-icon" aria-hidden="true">🌿</span>
          <p className="tagline">{t('about.vision')}</p>
          <h2>{t('about.visionTitle')}</h2>
          <p>{t('about.visionDescription')}</p>
        </article>
      </section>

      <section className="about-how">
        <div className="home-section-heading">
          <p className="tagline">{t('about.how')}</p>
          <h2>{t('about.howTitle')}</h2>
        </div>
        <ol className="about-steps">
          <li><strong>{t('about.step1')}</strong><span>{t('about.step1Description')}</span></li>
          <li><strong>{t('about.step2')}</strong><span>{t('about.step2Description')}</span></li>
          <li><strong>{t('about.step3')}</strong><span>{t('about.step3Description')}</span></li>
        </ol>
      </section>

      <div className="about-actions">
        <Link className="primary-btn" to="/donate">{t('about.share')}</Link>
        <Link className="secondary-btn" to="/request-help">{t('about.request')}</Link>
      </div>
    </main>
  )
}

export default About
