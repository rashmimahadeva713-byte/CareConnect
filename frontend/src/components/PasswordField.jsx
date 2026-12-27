import { useState } from 'react'
import { useLanguage } from '../i18n/LanguageContext'

function PasswordField({ id, label, ...inputProps }) {
  const [visible, setVisible] = useState(false)
  const { t } = useLanguage()

  return (
    <div className="password-field">
      <label htmlFor={id}>{label}</label>
      <div className="password-input-wrap">
        <input
          {...inputProps}
          id={id}
          type={visible ? 'text' : 'password'}
        />
        <button
          className="password-toggle"
          type="button"
          aria-label={visible ? t('password.hide') : t('password.show')}
          aria-pressed={visible}
          onClick={() => setVisible(value => !value)}
        >
          {visible ? t('password.hideShort') : t('password.showShort')}
        </button>
      </div>
    </div>
  )
}

export default PasswordField
