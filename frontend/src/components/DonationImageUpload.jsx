import { useEffect, useState } from 'react'
import { useLanguage } from '../i18n/LanguageContext'

const MAX_FILE_BYTES = 5 * 1024 * 1024
const MAX_FILE_COUNT = 3
const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])

function DonationImageUpload({ files, onFilesChange }) {
  const { t } = useLanguage()
  const [error, setError] = useState('')
  const [previews, setPreviews] = useState([])

  useEffect(() => {
    return () => previews.forEach(url => URL.revokeObjectURL(url))
  }, [previews])

  function handleChange(event) {
    const selected = Array.from(event.target.files || [])
    setError('')
    if (selected.length > MAX_FILE_COUNT) {
      setError(t('image.countError'))
      event.target.value = ''
      onFilesChange([])
      setPreviews([])
      return
    }
    if (selected.some(file => !ALLOWED_TYPES.has(file.type) || file.size > MAX_FILE_BYTES)) {
      setError(t('image.validationError'))
      event.target.value = ''
      onFilesChange([])
      setPreviews([])
      return
    }
    onFilesChange(selected)
    setPreviews(selected.map(file => URL.createObjectURL(file)))
    event.target.value = ''
  }

  return (
    <div className="donation-image-upload">
      <label htmlFor="donation-images">{t('image.label')}</label>
      <input
        id="donation-images"
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple
        onChange={handleChange}
      />
      <p>{t('image.help')}</p>
      {error && <p role="alert">{error}</p>}
      {previews.length > 0 && (
        <div className="image-preview-grid">
          {previews.map((preview, index) => (
            <div className="image-preview" key={preview}>
              <img src={preview} alt={`${t('image.preview')} ${index + 1}`} />
              <button
                type="button"
                aria-label={`${t('image.remove')} ${index + 1}`}
                onClick={() => {
                  const remainingFiles = files.filter((_file, fileIndex) => fileIndex !== index)
                  onFilesChange(remainingFiles)
                  setPreviews(remainingFiles.map(file => URL.createObjectURL(file)))
                }}
              >
                {t('image.remove')}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export default DonationImageUpload
