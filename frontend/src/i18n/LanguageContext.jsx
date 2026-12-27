import { createContext, useContext, useMemo, useState } from 'react'
import { translations } from './translations'

const LANGUAGE_STORAGE_KEY = 'careconnect-language'
const LanguageContext = createContext(null)

function getInitialLanguage() {
  try {
    return localStorage.getItem(LANGUAGE_STORAGE_KEY) === 'kn' ? 'kn' : 'en'
  } catch {
    return 'en'
  }
}

export function LanguageProvider({ children }) {
  const [language, setLanguageState] = useState(getInitialLanguage)

  function setLanguage(nextLanguage) {
    if (!Object.hasOwn(translations, nextLanguage)) {
      return
    }
    setLanguageState(nextLanguage)
    try {
      localStorage.setItem(LANGUAGE_STORAGE_KEY, nextLanguage)
    } catch {
      // The in-memory selection remains usable when storage is unavailable.
    }
  }

  const value = useMemo(() => ({
    language,
    setLanguage,
    t(key, variables = {}) {
      const template = translations[language][key] ?? translations.en[key] ?? key
      return template.replace(/\{\{(\w+)\}\}/g, (_match, name) =>
        String(variables[name] ?? '')
      )
    }
  }), [language])

  return (
    <LanguageContext.Provider value={value}>
      {children}
    </LanguageContext.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export function useLanguage() {
  const context = useContext(LanguageContext)
  if (!context) {
    throw new Error('useLanguage must be used within LanguageProvider.')
  }
  return context
}
