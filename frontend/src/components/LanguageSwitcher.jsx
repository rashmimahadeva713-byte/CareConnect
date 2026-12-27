import { useLanguage } from '../i18n/LanguageContext'

function LanguageSwitcher() {
  const { language, setLanguage, t } = useLanguage()

  return (
    <label className="language-switcher">
      <span className="sr-only">{t('nav.language')}</span>
      <select
        aria-label={t('nav.language')}
        value={language}
        onChange={event => setLanguage(event.target.value)}
      >
        <option value="en">English</option>
        <option value="kn">ಕನ್ನಡ</option>
      </select>
    </label>
  )
}

export default LanguageSwitcher
