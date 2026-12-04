
import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { ErrorState } from '../components/ErrorState'
import { normalizeApiError } from '../utils/errorHandler'

// Share the same request during React StrictMode effect replay
const oauthRequests = new Map()

export function OAuthCallbackPage() {
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const { completeOAuth } = useAuth()
  const [error, setError] = useState(null)

  const provider = searchParams.get('provider')
  const code = searchParams.get('code')

  useEffect(() => {
    if (!provider || !code) {
      setError({
        code: 'INVALID_OAUTH_CALLBACK',
        message: 'Missing OAuth verification parameters. Please sign in again.',
      })
      return
    }

    let cancelled = false
    const requestKey = `${provider}:${code}`

    let request = oauthRequests.get(requestKey)

    if (!request) {
      request = Promise.resolve().then(() =>
        completeOAuth({ provider, code })
      )
      oauthRequests.set(requestKey, request)
    }

    request
      .then(() => {
        if (!cancelled) {
          navigate('/', { replace: true })
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            normalizeApiError(err, 'Failed to complete OAuth sign-in.')
          )
        }
      })

    return () => {
      cancelled = true
    }
  }, [provider, code, completeOAuth, navigate])

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100 flex items-center justify-center p-6">
      {error ? (
        <div className="max-w-md w-full space-y-4 text-center">
          <ErrorState title="OAuth Sign-In Failed" error={error} />
          <Link
            to="/login"
            className="inline-flex items-center px-4 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-sm font-medium transition-colors"
          >
            Back to Sign In
          </Link>
        </div>
      ) : (
        <div className="flex flex-col items-center gap-3 text-sm text-zinc-300">
          <Loader2 className="w-6 h-6 text-indigo-400 animate-spin" />
          <span>Completing secure OAuth sign-in...</span>
        </div>
      )}
    </div>
  )
}
