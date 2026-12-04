/**
 * Normalizes Axios, fetch, timeout, JSON, and backend structured errors
 * into safe, human-readable error objects.
 */
export function normalizeApiError(error, fallbackMessage = 'An unexpected error occurred.') {
  if (!error) {
    return {
      code: 'UNKNOWN_ERROR',
      message: fallbackMessage,
      retryable: true,
      status: null,
    }
  }

  // Already normalized
  if (error.isNormalizedError) {
    return error
  }

  // Timeout
  if (error.code === 'ECONNABORTED' || error.message?.toLowerCase().includes('timeout')) {
    return {
      isNormalizedError: true,
      code: 'REQUEST_TIMEOUT',
      message: 'The request timed out while waiting for the backend server. Please try again.',
      retryable: true,
      status: 408,
    }
  }

  // Network disconnection / backend down
  if (!error.response && (error.request || error.message === 'Network Error')) {
    return {
      isNormalizedError: true,
      code: 'BACKEND_UNAVAILABLE',
      message: 'Unable to reach the ResearchFlow backend server. Verify the FastAPI server is running.',
      retryable: true,
      status: 0,
    }
  }

  const status = error.response?.status ?? null
  const data = error.response?.data

  // Structured backend error: { error: { code, message } }
  if (data && typeof data === 'object' && data.error && typeof data.error === 'object') {
    const code = data.error.code || `HTTP_${status || 500}`
    return {
      isNormalizedError: true,
      code,
      message: data.error.message || fallbackMessage,
      retryable: !['MISSING_API_KEY', 'INVALID_API_KEY', 'VALIDATION_ERROR'].includes(code),
      status,
    }
  }

  // Invalid JSON or non-object payload
  if (typeof data === 'string') {
    return {
      isNormalizedError: true,
      code: 'INVALID_RESPONSE',
      message: status >= 500
        ? 'The backend server returned an unexpected response.'
        : fallbackMessage,
      retryable: true,
      status,
    }
  }

  return {
    isNormalizedError: true,
    code: status ? `HTTP_${status}` : 'REQUEST_FAILED',
    message: fallbackMessage,
    retryable: status !== 400 && status !== 422,
    status,
  }
}

export function formatDuration(ms) {
  if (typeof ms !== 'number' || Number.isNaN(ms) || ms < 0) return null
  if (ms < 1000) return `${ms}ms`
  const sec = ms / 1000
  if (sec < 60) return `${sec.toFixed(1)}s`
  const mins = Math.floor(sec / 60)
  const rem = Math.round(sec % 60)
  return `${mins}m ${rem}s`
}

export function formatTimestamp(isoString) {
  if (!isoString) return '—'
  const d = new Date(isoString)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

export function formatRelativeDate(isoString) {
  if (!isoString) return '—'
  const d = new Date(isoString)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}
