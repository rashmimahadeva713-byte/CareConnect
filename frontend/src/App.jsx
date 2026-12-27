
import { useEffect, useState } from 'react'
import {
  BrowserRouter,
  Routes,
  Route,
  Link,
  useLocation,
  useNavigate
} from 'react-router-dom'

import Home from './pages/home'
import About from './pages/about'
import Explore from './pages/Explore'
import Donate from './pages/donate'
import RequestHelp from './pages/RequestHelp'
import Login from './pages/login'
import ForgotPassword from './pages/ForgotPassword'
import Dashboard from './pages/Dashboard'
import Contact from './pages/Contact'
import AdminDashboard from './pages/AdminDashboard'
import OrganizationProfile from './pages/OrganizationProfile'
import { LanguageProvider, useLanguage } from './i18n/LanguageContext'
import { apiFetch } from './lib/api'
import LanguageSwitcher from './components/LanguageSwitcher'
import NotificationMenu from './components/NotificationMenu'

import './App.css'
import './visual-refresh.css'

function Navigation() {
  const location = useLocation()
  const navigate = useNavigate()
  const { t } = useLanguage()
  const [user, setUser] = useState(null)
  const [navigationError, setNavigationError] = useState('')
  const [isLoggingOut, setIsLoggingOut] = useState(false)

  useEffect(() => {
    const controller = new AbortController()

    async function loadSession() {
      try {
        const response = await apiFetch('/session', {
          signal: controller.signal
        })

        if (response.status === 401) {
          setUser(null)
          setNavigationError('')
          return
        }

        if (!response.ok) {
          throw new Error('Unable to verify your session.')
        }

        const result = await response.json()
        if (!result.user ||
          typeof result.user.name !== 'string' ||
          !Number.isSafeInteger(result.user.id) ||
          typeof result.user.role !== 'string') {
          throw new Error('The server returned an invalid session.')
        }

        setUser(result.user)
        setNavigationError('')
      } catch (error) {
        if (error.name !== 'AbortError') {
          setNavigationError(
            error instanceof TypeError
              ? 'Could not connect to CareConnect to verify your session.'
              : error.message || 'Unable to verify your session.'
          )
        }
      }
    }

    loadSession()
    return () => controller.abort()
  }, [location.pathname])

  async function handleLogout() {
    setIsLoggingOut(true)
    setNavigationError('')

    try {
      const response = await apiFetch('/logout', { method: 'POST' })

      let result
      try {
        result = await response.json()
      } catch {
        throw new Error('The server returned an unreadable response.')
      }

      if (!response.ok) {
        throw new Error(
          result && typeof result.message === 'string'
            ? result.message
            : 'Unable to log out.'
        )
      }

      setUser(null)
      navigate('/', { replace: true })
    } catch (error) {
      setNavigationError(
        error instanceof TypeError
          ? 'Could not connect to CareConnect to log out.'
          : error.message || 'Unable to log out.'
      )
    } finally {
      setIsLoggingOut(false)
    }
  }

  return (
    <>
      <nav className="navbar">
        <Link to="/" className="logo">
          CareConnect<span>.</span>
        </Link>

        <div className="nav-links">
          <Link to="/">{t('nav.home')}</Link>
          <Link to="/explore">{t('nav.explore')}</Link>
          <Link to="/donate">{t('nav.donate')}</Link>
          <Link to="/request-help">{t('nav.request')}</Link>
          <Link to="/about">{t('nav.about')}</Link>
          <Link to="/contact">{t('nav.contact')}</Link>
        </div>

        <div className="nav-actions">
          {user ? (
            <>
              <Link className="nav-dashboard-link" to="/dashboard">{t('nav.dashboard')}</Link>
              {user.role === 'Organisation' && (
                <Link className="nav-dashboard-link" to="/organisation">
                  {t('organisation.title')}
                </Link>
              )}
              {user.role === 'Admin' && (
                <Link className="nav-dashboard-link" to="/admin">
                  {t('admin.title')}
                </Link>
              )}
              <NotificationMenu />
              <button
                className="login-btn nav-logout"
                type="button"
                onClick={handleLogout}
                disabled={isLoggingOut}
              >
                {isLoggingOut ? t('nav.logoutWorking') : t('nav.logout')}
              </button>
            </>
          ) : (
            <Link to="/login" className="login-btn">{t('nav.login')}</Link>
          )}
          <LanguageSwitcher />
        </div>
      </nav>

      {navigationError && (
        <p className="nav-feedback" role="alert">{navigationError}</p>
      )}
    </>
  )
}

function AppContent() {
  const { language, t } = useLanguage()

  useEffect(() => {
    document.documentElement.lang = language
    document.title = `CareConnect | ${t('brand.tagline')}`
  }, [language, t])

  return (
    <div className="app">
      <Navigation />

      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/explore" element={<Explore />} />
        <Route path="/about" element={<About />} />
        <Route path="/donate" element={<Donate />} />
        <Route path="/request-help" element={<RequestHelp />} />
        <Route path="/login" element={<Login />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/contact" element={<Contact />} />
        <Route path="/admin" element={<AdminDashboard />} />
        <Route path="/organisation" element={<OrganizationProfile />} />
        <Route path="*" element={<main className="not-found"><h1>{t('common.pageNotFound')}</h1></main>} />
      </Routes>

      <footer>
        <h2>CareConnect<span>.</span></h2>
        <p>{t('brand.tagline')}</p>
        <Link to="/contact">{t('footer.contact')}</Link>
      </footer>
    </div>
  )
}

function App() {
  return (
    <LanguageProvider>
      <BrowserRouter>
        <AppContent />
      </BrowserRouter>
    </LanguageProvider>
  )
}

export default App
