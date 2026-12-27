import { useState } from 'react'
import { useLanguage } from '../i18n/LanguageContext'

function ApproximateLocationPicker({ value, onChange }) {
  const { t } = useLanguage()
  const [message, setMessage] = useState('')

  function useCurrentLocation() {
    setMessage('')
    if (!navigator.geolocation) {
      setMessage(t('map.locationDenied'))
      return
    }
    navigator.geolocation.getCurrentPosition(
      position => {
        onChange({
          latitude: Number(position.coords.latitude.toFixed(2)),
          longitude: Number(position.coords.longitude.toFixed(2))
        })
        setMessage(t('map.locationSelected'))
      },
      () => setMessage(t('map.locationDenied')),
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 }
    )
  }

  return (
    <div className="approximate-location-picker">
      <button type="button" className="secondary-btn" onClick={useCurrentLocation}>
        {t('map.useApproximate')}
      </button>
      <p>{value ? t('map.locationSelected') : t('map.privacy')}</p>
      {message && <p role="status">{message}</p>}
      {value && (
        <button type="button" onClick={() => onChange(null)}>
          {t('common.cancel')}
        </button>
      )}
    </div>
  )
}

export default ApproximateLocationPicker
