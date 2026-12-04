import { useCallback, useEffect, useRef, useState } from 'react'
import { researchApi } from '../services/api'
import { normalizeApiError } from '../utils/errorHandler'

const SETTINGS_STORAGE_KEY = 'researchflow_preferences_v1'

const DEFAULT_PREFERENCES = {
  defaultStageTimeout: 120,
  autoExpandAgentOutputs: false,
}

export function usePreferences() {
  const [preferences, setPreferences] = useState(() => {
    try {
      const raw = localStorage.getItem(SETTINGS_STORAGE_KEY)
      if (!raw) return DEFAULT_PREFERENCES
      const parsed = JSON.parse(raw)
      return {
        defaultStageTimeout:
          typeof parsed.defaultStageTimeout === 'number'
            ? Math.max(15, Math.min(600, parsed.defaultStageTimeout))
            : DEFAULT_PREFERENCES.defaultStageTimeout,
        autoExpandAgentOutputs: Boolean(parsed.autoExpandAgentOutputs),
      }
    } catch {
      return DEFAULT_PREFERENCES
    }
  })

  const updatePreferences = useCallback((partial) => {
    setPreferences((prev) => {
      const next = { ...prev, ...partial }
      try {
        localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next))
      } catch {
        // Ignore storage quota errors
      }
      return next
    })
  }, [])

  return { preferences, updatePreferences }
}

export function useBackendHealth(pollIntervalMs = 30000) {
  const [state, setState] = useState({
    status: 'checking', // 'checking' | 'connected' | 'degraded' | 'offline'
    health: null,
    error: null,
    lastCheckedAt: null,
  })

  const check = useCallback(async () => {
    try {
      const data = await researchApi.checkHealth()
      setState({
        status: data.status === 'ok' ? 'connected' : 'degraded',
        health: data,
        error: null,
        lastCheckedAt: new Date().toISOString(),
      })
      return data
    } catch (err) {
      const normalized = normalizeApiError(err, 'Backend health check failed.')
      setState({
        status: 'offline',
        health: null,
        error: normalized,
        lastCheckedAt: new Date().toISOString(),
      })
      return null
    }
  }, [])

  useEffect(() => {
    check()
    const id = setInterval(check, pollIntervalMs)
    return () => clearInterval(id)
  }, [check, pollIntervalMs])

  return { ...state, refresh: check }
}

export function useResearchHistory({
  limit = 50,
  status = '',
  savedOnly = false,
  query = '',
} = {}) {
  const [items, setItems] = useState([])
  const [total, setTotal] = useState(0)
  const [stats, setStats] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const fetchHistory = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await researchApi.listResearch({
        limit,
        status: status || undefined,
        savedOnly,
        query: query || undefined,
      })
      setItems(data.items || [])
      setTotal(data.total ?? (data.items ? data.items.length : 0))
      setStats(data.stats || null)
    } catch (err) {
      setError(normalizeApiError(err, 'Failed to load research history.'))
    } finally {
      setLoading(false)
    }
  }, [limit, status, savedOnly, query])

  useEffect(() => {
    fetchHistory()
  }, [fetchHistory])

  const toggleSaved = useCallback(async (sessionId, nextSaved) => {
    const updated = await researchApi.toggleSaved(sessionId, nextSaved)
    setItems((prev) =>
      prev.map((item) => (item.id === sessionId ? updated : item))
    )
    return updated
  }, [])

  const deleteSession = useCallback(async (sessionId) => {
    await researchApi.deleteResearch(sessionId)
    setItems((prev) => prev.filter((item) => item.id !== sessionId))
    setTotal((prev) => Math.max(0, prev - 1))
  }, [])

  return {
    items,
    total,
    stats,
    loading,
    error,
    refresh: fetchHistory,
    toggleSaved,
    deleteSession,
  }
}

export function useResearchSession(sessionId) {
  const [session, setSession] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [retrying, setRetrying] = useState(false)
  const [actionError, setActionError] = useState(null)
  const [streamMode, setStreamMode] = useState('idle') // 'idle' | 'sse' | 'polling'
  const pollTimerRef = useRef(null)
  const eventSourceRef = useRef(null)

  const cleanupLive = useCallback(() => {
    if (eventSourceRef.current) {
      eventSourceRef.current.close()
      eventSourceRef.current = null
    }
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current)
      pollTimerRef.current = null
    }
  }, [])

  const fetchSession = useCallback(async () => {
    if (!sessionId) return null
    try {
      const data = await researchApi.getResearch(sessionId)
      setSession(data)
      setError(null)
      return data
    } catch (err) {
      setError(normalizeApiError(err, 'Unable to load this research session.'))
      return null
    } finally {
      setLoading(false)
    }
  }, [sessionId])

  useEffect(() => {
    setLoading(true)
    setError(null)
    setActionError(null)
    fetchSession()
    return cleanupLive
  }, [fetchSession, cleanupLive])

  // Manage live SSE + polling fallback while session is active
  useEffect(() => {
    if (!sessionId || !session) return undefined
    const isActive = session.status === 'queued' || session.status === 'running'
    if (!isActive) {
      cleanupLive()
      setStreamMode('idle')
      return undefined
    }

    let cancelled = false

    const startPolling = () => {
      if (cancelled || pollTimerRef.current) return
      setStreamMode('polling')
      pollTimerRef.current = setInterval(async () => {
        try {
          const latest = await researchApi.getResearch(sessionId)
          if (!cancelled) {
            setSession(latest)
            setError(null)
            if (!['queued', 'running'].includes(latest.status)) {
              cleanupLive()
              setStreamMode('idle')
            }
          }
        } catch (err) {
          if (!cancelled) {
            setActionError(
              normalizeApiError(err, 'Lost connection while tracking research progress.')
            )
          }
        }
      }, 2500)
    }

    if (typeof EventSource !== 'undefined') {
      try {
        const es = new EventSource(researchApi.getEventsUrl(sessionId))
        eventSourceRef.current = es
        setStreamMode('sse')

        es.addEventListener('session', (evt) => {
          if (cancelled) return
          try {
            const parsed = JSON.parse(evt.data)
            if (parsed && parsed.id && parsed.stages) {
              setSession(parsed)
              setActionError(null)
              if (!['queued', 'running'].includes(parsed.status)) {
                cleanupLive()
                setStreamMode('idle')
              }
            }
          } catch {
            // Ignore malformed SSE chunk and wait for next event/poll
          }
        })

        es.onerror = () => {
          es.close()
          eventSourceRef.current = null
          startPolling()
        }
      } catch {
        startPolling()
      }
    } else {
      startPolling()
    }

    return () => {
      cancelled = true
      cleanupLive()
    }
  }, [sessionId, session?.status, cleanupLive])

  const retryFromStage = useCallback(
    async (fromStage = null) => {
      if (!sessionId || retrying) return
      setRetrying(true)
      setActionError(null)
      try {
        const updated = await researchApi.retryResearch(sessionId, fromStage)
        setSession(updated)
      } catch (err) {
        setActionError(normalizeApiError(err, 'Failed to retry research stage.'))
      } finally {
        setRetrying(false)
      }
    },
    [sessionId, retrying]
  )

  const toggleSaved = useCallback(async () => {
    if (!session) return
    setActionError(null)
    try {
      const updated = await researchApi.toggleSaved(session.id, !session.is_saved)
      setSession(updated)
    } catch (err) {
      setActionError(normalizeApiError(err, 'Failed to update saved state.'))
    }
  }, [session])

  return {
    session,
    loading,
    error,
    retrying,
    actionError,
    streamMode,
    refresh: fetchSession,
    retryFromStage,
    toggleSaved,
    clearActionError: () => setActionError(null),
  }
}
