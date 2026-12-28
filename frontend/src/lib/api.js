export const API_URL = import.meta.env.VITE_API_URL || '/api'

export function apiFetch(endpoint, options = {}) {
  const headers = new Headers(options.headers || {})
  let language
  try {
    language = localStorage.getItem('careconnect-language') === 'kn' ? 'kn' : 'en'
  } catch {
    language = 'en'
  }
  headers.set('Accept-Language', language)

  return fetch(`${API_URL}${endpoint}`, {
    ...options,
    credentials: 'include',
    headers
  })
}

export async function readApiResponse(response, fallbackMessage = 'The server returned an invalid response.') {
  let result
  try {
    result = await response.json()
  } catch {
    throw new Error('The server returned an unreadable response.')
  }
  if (!response.ok) {
    throw new Error(
      typeof result?.message === 'string' && result.message.trim()
        ? result.message
        : fallbackMessage
    )
  }
  return result
}
