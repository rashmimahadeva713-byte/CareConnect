import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { useLanguage } from '../i18n/LanguageContext'

function CommunityMap({ locations = [] }) {
  const { t } = useLanguage()
  const containerRef = useRef(null)
  const mapRef = useRef(null)

  useEffect(() => {
    if (!containerRef.current || locations.length === 0) return undefined
    const map = L.map(containerRef.current, { scrollWheelZoom: false })
      .setView([12.9716, 77.5946], 10)
    mapRef.current = map
    const tileUrl = import.meta.env.VITE_MAP_TILE_URL ||
      'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
    L.tileLayer(tileUrl, {
      maxZoom: 18,
      attribution: '&copy; OpenStreetMap contributors'
    }).addTo(map)

    const markers = locations.map(location => L.marker([
      location.latitude,
      location.longitude
    ]).bindPopup(`${location.listingCount} ${t('map.listings')}`))
    markers.forEach(marker => marker.addTo(map))
    if (markers.length > 0) {
      map.fitBounds(L.featureGroup(markers).getBounds().pad(0.2), { maxZoom: 13 })
    }

    return () => {
      map.remove()
      mapRef.current = null
    }
  }, [locations, t])

  if (locations.length === 0) {
    return <p className="map-empty">{t('explore.mapUnavailable')}</p>
  }
  return (
    <div
      className="community-map"
      ref={containerRef}
      role="region"
      aria-label={t('explore.mapTitle')}
    />
  )
}

export default CommunityMap
