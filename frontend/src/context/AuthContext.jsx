import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { authApi, getStoredToken, setStoredToken } from '../services/api'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [initializing, setInitializing] = useState(true)
  const [sessionNotice, setSessionNotice] = useState(null)

  const restoreSession = useCallback(async () => {
    const token = getStoredToken()
    if (!token) {
      setUser(null)
      setInitializing(false)
      return
    }
    try {
      const currentUser = await authApi.me()
      setUser(currentUser)
    } catch {
      setStoredToken(null)
      setUser(null)
    } finally {
      setInitializing(false)
    }
  }, [])

  useEffect(() => {
    restoreSession()
  }, [restoreSession])

  useEffect(() => {
    const handleUnauthorized = (evt) => {
      setUser(null)
      setSessionNotice(
        evt.detail?.message || 'Your session expired. Please sign in again.'
      )
    }
    window.addEventListener('researchflow:unauthorized', handleUnauthorized)
    return () =>
      window.removeEventListener('researchflow:unauthorized', handleUnauthorized)
  }, [])

  const applyAuthSession = useCallback((res) => {
    setStoredToken(res.access_token)
    setUser(res.user)
    setSessionNotice(null)
    return res.user
  }, [])

  const requestOtp = useCallback(async ({ email, name }) => {
    return authApi.requestOtp({ email, name })
  }, [])

  const verifyOtp = useCallback(
    async ({ email, code, name }) => {
      const res = await authApi.verifyOtp({ email, code, name })
      return applyAuthSession(res)
    },
    [applyAuthSession]
  )

  const completeOAuth = useCallback(
    async ({ provider, code }) => {
      const res = await authApi.exchangeOAuthCode({ provider, code })
      return applyAuthSession(res)
    },
    [applyAuthSession]
  )

  const login = useCallback(
    async ({ email, password }) => {
      const res = await authApi.login({ email, password })
      return applyAuthSession(res)
    },
    [applyAuthSession]
  )

  const register = useCallback(
    async ({ name, email, password }) => {
      const res = await authApi.register({ name, email, password })
      return applyAuthSession(res)
    },
    [applyAuthSession]
  )

  const logout = useCallback(async () => {
    await authApi.logout()
    setStoredToken(null)
    setUser(null)
    setSessionNotice(null)
  }, [])

  return (
    <AuthContext.Provider
      value={{
        user,
        initializing,
        isAuthenticated: Boolean(user),
        sessionNotice,
        clearSessionNotice: () => setSessionNotice(null),
        requestOtp,
        verifyOtp,
        completeOAuth,
        login,
        register,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider')
  }
  return ctx
}
