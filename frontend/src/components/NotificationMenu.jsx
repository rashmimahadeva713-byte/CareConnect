import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { apiFetch, readApiResponse } from '../lib/api'
import { useLanguage } from '../i18n/LanguageContext'

function getNotificationDestination(notification) {
  if (notification.payload?.matchId) {
    return '/dashboard#my-matches'
  }
  if (notification.eventType === 'request_match_found') {
    return '/explore#matching-requests'
  }
  if (notification.eventType === 'donation_match_found') {
    return '/explore#available-donations'
  }
  if (notification.payload?.donationId || notification.payload?.requestId) {
    return '/explore'
  }
  return '/dashboard#my-activity'
}

function NotificationMenu() {
  const { t } = useLanguage()
  const [notifications, setNotifications] = useState([])
  const [isOpen, setIsOpen] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    let timer

    async function loadNotifications() {
      try {
        const response = await apiFetch('/notifications?unreadOnly=true')
        const result = await readApiResponse(response)
        if (active && Array.isArray(result)) {
          setNotifications(result)
          setError('')
        }
      } catch (loadError) {
        if (active) setError(loadError.message)
      } finally {
        if (active) timer = window.setTimeout(loadNotifications, 30000)
      }
    }

    void loadNotifications()
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [])

  async function markRead(notificationId) {
    setError('')
    try {
      const response = await apiFetch(`/notifications/${notificationId}/read`, {
        method: 'PATCH'
      })
      await readApiResponse(response)
      setNotifications(current => current.filter(item => item.id !== notificationId))
    } catch (markError) {
      setError(markError.message)
    }
  }

  return (
    <div className="notification-menu">
      <button
        type="button"
        className="notification-trigger"
        aria-expanded={isOpen}
        aria-controls="notification-panel"
        onClick={() => setIsOpen(value => !value)}
      >
        {t('notifications.title')}
        {notifications.length > 0 && <span className="notification-count">{notifications.length}</span>}
      </button>
      {isOpen && (
        <div className="notification-panel" id="notification-panel">
          <h2>{t('notifications.title')}</h2>
          {error && <p role="alert">{error}</p>}
          {notifications.length === 0 ? (
            <p>{t('notifications.empty')}</p>
          ) : (
            <ul>
              {notifications.map(notification => (
                <li key={notification.id}>
                  <p>
                    <Link
                      to={getNotificationDestination(notification)}
                      onClick={() => setIsOpen(false)}
                    >
                      {t(`notifications.${notification.eventType}`)}
                    </Link>
                  </p>
                  <button type="button" onClick={() => markRead(notification.id)}>
                    {t('notifications.markRead')}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}

export default NotificationMenu
