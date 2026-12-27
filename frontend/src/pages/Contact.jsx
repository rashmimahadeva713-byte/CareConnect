import { useState } from 'react'
import { useLanguage } from '../i18n/LanguageContext'
import { apiFetch, readApiResponse } from '../lib/api'
const EMPTY_CONTACT = {
  name: '',
  email: '',
  subject: '',
  message: ''
}

function Contact() {
  const { t } = useLanguage()
  const [form, setForm] = useState(EMPTY_CONTACT)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [feedback, setFeedback] = useState({ type: '', text: '' })

  function handleChange(event) {
    const { name, value } = event.target
    setForm(currentForm => ({ ...currentForm, [name]: value }))
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setFeedback({ type: '', text: '' })

    const contact = {
      name: form.name.trim(),
      email: form.email.trim(),
      subject: form.subject.trim(),
      message: form.message.trim()
    }

    if (!contact.name || !contact.email || !contact.subject || !contact.message) {
      setFeedback({ type: 'error', text: t('common.completeRequired') })
      return
    }

    setIsSubmitting(true)

    try {
      const response = await apiFetch('/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(contact)
      })

      const result = await readApiResponse(response, t('contact.sendError'))

      if (typeof result.message !== 'string' || !result.message.trim()) {
        throw new Error(t('common.notConfirmed'))
      }

      setForm(EMPTY_CONTACT)
      setFeedback({ type: 'success', text: result.message })
    } catch (error) {
      setFeedback({
        type: 'error',
        text: error instanceof TypeError
          ? t('auth.apiError')
          : error.message || t('contact.sendError')
      })
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <main className="contact-page">
      <header className="contact-heading">
        <p className="tagline">{t('contact.eyebrow')}</p>
        <h1>{t('contact.title')}</h1>
        <p>{t('contact.description')}</p>
      </header>

      <div className="contact-layout">
        <section className="contact-story">
          <p className="tagline">{t('contact.storyEyebrow')}</p>
          <h2>{t('contact.storyTitle')}</h2>
          <p>{t('contact.storyDescription')}</p>
          <div className="contact-note">
            <strong>{t('brand.tagline')}</strong>
            <span>{t('contact.deliveryNote')}</span>
          </div>
        </section>

        <section className="contact-card" aria-labelledby="contact-form-title">
          <div className="contact-card-heading">
            <h2 id="contact-form-title">{t('contact.formTitle')}</h2>
            <p>{t('contact.required')}</p>
          </div>

          <form className="contact-form" onSubmit={handleSubmit}>
            <div className="contact-field">
              <label htmlFor="contact-name">{t('contact.name')}</label>
              <input
                id="contact-name"
                name="name"
                autoComplete="name"
                maxLength={100}
                value={form.name}
                onChange={handleChange}
                required
              />
            </div>

            <div className="contact-field">
              <label htmlFor="contact-email">{t('contact.email')}</label>
              <input
                id="contact-email"
                name="email"
                type="email"
                autoComplete="email"
                maxLength={254}
                value={form.email}
                onChange={handleChange}
                required
              />
            </div>

            <div className="contact-field">
              <label htmlFor="contact-subject">{t('contact.subject')}</label>
              <input
                id="contact-subject"
                name="subject"
                maxLength={120}
                value={form.subject}
                onChange={handleChange}
                required
              />
            </div>

            <div className="contact-field">
              <label htmlFor="contact-message">{t('contact.message')}</label>
              <textarea
                id="contact-message"
                name="message"
                rows={5}
                maxLength={5000}
                value={form.message}
                onChange={handleChange}
                required
              />
            </div>

            <button className="contact-submit" type="submit" disabled={isSubmitting}>
              {isSubmitting ? t('contact.submitting') : t('contact.submit')}
            </button>
          </form>

          {feedback.text && (
            <p
              className={`contact-feedback ${feedback.type}`}
              role={feedback.type === 'error' ? 'alert' : 'status'}
              aria-live="polite"
            >
              {feedback.text}
            </p>
          )}
        </section>
      </div>
    </main>
  )
}

export default Contact
