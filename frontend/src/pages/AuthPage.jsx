import { useEffect, useRef, useState } from 'react'
import { Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  Sparkles,
  User,
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { authApi } from '../services/api'
import { ErrorState } from '../components/ErrorState'
import { normalizeApiError } from '../utils/errorHandler'

function GoogleIcon() {
  return (
    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#EA4335"
        d="M12 10.2v3.92h5.45c-.24 1.26-.96 2.33-2.04 3.04l3.3 2.56c1.92-1.77 3.03-4.38 3.03-7.47 0-.72-.06-1.41-.19-2.05H12Z"
      />
      <path
        fill="#4285F4"
        d="M12 22c2.7 0 4.96-.9 6.61-2.43l-3.3-2.56c-.91.61-2.07.98-3.31.98-2.54 0-4.7-1.71-5.47-4.02l-3.41 2.63C4.76 19.77 8.12 22 12 22Z"
      />
      <path
        fill="#FBBC05"
        d="M6.53 13.97A5.99 5.99 0 0 1 6.2 12c0-.68.12-1.34.33-1.97L3.12 7.4A9.97 9.97 0 0 0 2 12c0 1.61.39 3.14 1.12 4.6l3.41-2.63Z"
      />
      <path
        fill="#34A853"
        d="M12 6.01c1.47 0 2.79.51 3.83 1.5l2.87-2.87C16.95 3.01 14.69 2 12 2 8.12 2 4.76 4.23 3.12 7.4l3.41 2.63c.77-2.31 2.93-4.02 5.47-4.02Z"
      />
    </svg>
  )
}

function GitHubIcon() {
  return (
    <svg className="w-4 h-4 shrink-0 fill-current" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 2C6.48 2 2 6.59 2 12.25c0 4.53 2.87 8.37 6.84 9.73.5.09.68-.22.68-.49 0-.24-.01-1.05-.01-1.9-2.78.62-3.37-1.21-3.37-1.21-.45-1.18-1.11-1.5-1.11-1.5-.91-.64.07-.62.07-.62 1 .07 1.53 1.06 1.53 1.06.89 1.57 2.34 1.12 2.91.85.09-.66.35-1.12.63-1.37-2.22-.26-4.56-1.14-4.56-5.08 0-1.12.39-2.04 1.03-2.76-.1-.26-.45-1.3.1-2.72 0 0 .84-.28 2.75 1.05A9.3 9.3 0 0 1 12 6.84c.85 0 1.71.12 2.51.35 1.91-1.33 2.75-1.05 2.75-1.05.55 1.42.2 2.46.1 2.72.64.72 1.03 1.64 1.03 2.76 0 3.95-2.34 4.82-4.57 5.07.36.32.68.94.68 1.9 0 1.37-.01 2.48-.01 2.82 0 .27.18.59.69.49A10.26 10.26 0 0 0 22 12.25C22 6.59 17.52 2 12 2Z" />
    </svg>
  )
}

export function AuthPage({ healthStatus, onRefreshHealth }) {
  const {
    isAuthenticated,
    requestOtp,
    verifyOtp,
    login,
    sessionNotice,
    clearSessionNotice,
  } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams, setSearchParams] = useSearchParams()
  const fromPath = location.state?.from?.pathname || '/'

  // 'otp_request' | 'otp_verify' | 'password'
  const [authStep, setAuthStep] = useState('otp_request')
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [otpDigits, setOtpDigits] = useState(['', '', '', '', '', ''])
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)

  const [providers, setProviders] = useState({
    otp: { enabled: true, delivery: 'email' },
    oauth: { google: false, github: false },
  })
  const [otpMeta, setOtpMeta] = useState(null) // { delivery, dev_otp, expires_in }
  const [cooldown, setCooldown] = useState(0)
  const [submitting, setSubmitting] = useState(false)
  const [oauthBusy, setOauthBusy] = useState(null)
  const [error, setError] = useState(null)

  const otpInputRefs = useRef([])

  useEffect(() => {
    const oauthErr = searchParams.get('oauth_error')
    if (oauthErr) {
      setError({ code: 'OAUTH_ERROR', message: oauthErr })
      searchParams.delete('oauth_error')
      setSearchParams(searchParams, { replace: true })
    }
  }, [searchParams, setSearchParams])

  useEffect(() => {
    let active = true
    authApi
      .getProviders()
      .then((data) => {
        if (active && data) setProviders(data)
      })
      .catch(() => {
        // Fallback silently if backend offline
      })
    return () => {
      active = false
    }
  }, [healthStatus])

  useEffect(() => {
    if (cooldown <= 0) return undefined
    const timer = setInterval(() => {
      setCooldown((prev) => Math.max(0, prev - 1))
    }, 1000)
    return () => clearInterval(timer)
  }, [cooldown])

  if (isAuthenticated) {
    return <Navigate to={fromPath} replace />
  }

  const handleOAuthClick = async (provider) => {
    setError(null)
    clearSessionNotice()
    setOauthBusy(provider)
    try {
      const res = await authApi.startOAuth(provider)
      if (res?.authorize_url) {
        window.location.href = res.authorize_url
      }
    } catch (err) {
      setError(
        normalizeApiError(err, `Unable to start ${provider} sign-in.`)
      )
      setOauthBusy(null)
    }
  }

  const handleRequestOtp = async (e) => {
    if (e) e.preventDefault()
    setError(null)
    clearSessionNotice()

    const cleanEmail = email.trim()
    if (!cleanEmail.includes('@') || !cleanEmail.includes('.')) {
      setError({ message: 'Please enter a valid email address.' })
      return
    }

    setSubmitting(true)
    try {
      const res = await requestOtp({ email: cleanEmail, name: name.trim() })
      setOtpMeta(res)
      setCooldown(res.cooldown_seconds || 30)
      setOtpDigits(['', '', '', '', '', ''])
      setAuthStep('otp_verify')
      setTimeout(() => otpInputRefs.current[0]?.focus(), 50)
    } catch (err) {
      setError(normalizeApiError(err, 'Failed to send verification code.'))
    } finally {
      setSubmitting(false)
    }
  }

  const submitOtpCode = async (codeStr) => {
    if (codeStr.length !== 6 || submitting) return
    setError(null)
    setSubmitting(true)
    try {
      await verifyOtp({
        email: email.trim(),
        code: codeStr,
        name: name.trim(),
      })
      navigate(fromPath, { replace: true })
    } catch (err) {
      setError(normalizeApiError(err, 'Verification failed.'))
    } finally {
      setSubmitting(false)
    }
  }

  const handleOtpDigitChange = (index, rawVal) => {
    const digitsOnly = rawVal.replace(/\D/g, '')
    if (!digitsOnly) {
      const next = [...otpDigits]
      next[index] = ''
      setOtpDigits(next)
      return
    }

    // Handle multi-digit paste across boxes
    if (digitsOnly.length > 1) {
      const pasted = digitsOnly.slice(0, 6).split('')
      const next = ['', '', '', '', '', '']
      pasted.forEach((d, idx) => {
        next[idx] = d
      })
      setOtpDigits(next)
      const focusIdx = Math.min(5, pasted.length)
      otpInputRefs.current[focusIdx]?.focus()
      if (pasted.length === 6) {
        submitOtpCode(next.join(''))
      }
      return
    }

    const next = [...otpDigits]
    next[index] = digitsOnly
    setOtpDigits(next)
    if (index < 5) {
      otpInputRefs.current[index + 1]?.focus()
    }
  }

  const handleOtpKeyDown = (index, e) => {
    if (e.key === 'Backspace' && !otpDigits[index] && index > 0) {
      otpInputRefs.current[index - 1]?.focus()
    }
  }

  const handleVerifyFormSubmit = (e) => {
    e.preventDefault()
    const code = otpDigits.join('')
    if (code.length !== 6) {
      setError({ message: 'Please enter all 6 digits of your verification code.' })
      return
    }
    submitOtpCode(code)
  }

  const handlePasswordSubmit = async (e) => {
    e.preventDefault()
    setError(null)
    clearSessionNotice()
    const cleanEmail = email.trim()
    if (!cleanEmail.includes('@')) {
      setError({ message: 'Please enter a valid email address.' })
      return
    }
    if (!password) {
      setError({ message: 'Please enter your password.' })
      return
    }
    setSubmitting(true)
    try {
      await login({ email: cleanEmail, password })
      navigate(fromPath, { replace: true })
    } catch (err) {
      setError(normalizeApiError(err, 'Unable to sign in.'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100 flex flex-col justify-center items-center px-4 py-10 relative overflow-hidden">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-40 left-1/2 -translate-x-1/2 w-[560px] h-[300px] rounded-full bg-indigo-500/10 blur-[110px]"
      />

      <div className="w-full max-w-md space-y-6 relative z-10">
        {/* Brand Header */}
        <div className="text-center space-y-2">
          <div className="inline-flex items-center justify-center w-11 h-11 rounded-2xl bg-gradient-to-br from-indigo-500 to-cyan-500 p-[1px] shadow-lg shadow-indigo-500/20">
            <div className="w-full h-full rounded-[15px] bg-[#0f1014] flex items-center justify-center">
              <Sparkles className="w-5 h-5 text-indigo-400" />
            </div>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-100">
            ResearchFlow
          </h1>
          <p className="text-sm text-zinc-400">
            Sign in with a 6-digit email OTP or OAuth to store your private research history.
          </p>
        </div>

        {healthStatus === 'offline' && (
          <ErrorState
            compact
            error={{
              code: 'BACKEND_UNAVAILABLE',
              message:
                'Backend server is offline. Start FastAPI on port 8000 to sign in.',
            }}
            onRetry={onRefreshHealth}
            retryLabel="Retry"
          />
        )}

        {sessionNotice && !error && (
          <ErrorState
            compact
            error={{ code: 'SESSION_NOTICE', message: sessionNotice }}
            onRetry={clearSessionNotice}
            retryLabel="Dismiss"
          />
        )}

        <div className="rounded-2xl border border-white/[0.08] bg-[#14161c] p-6 sm:p-7 shadow-2xl shadow-black/40 space-y-5">
          {/* OAuth Providers */}
          <div className="space-y-2.5">
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={Boolean(oauthBusy) || healthStatus === 'offline'}
                onClick={() => handleOAuthClick('google')}
                className="inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border border-white/[0.1] bg-[#0f1014] hover:bg-white/[0.05] disabled:opacity-50 text-xs sm:text-sm font-medium text-zinc-100 transition-colors"
              >
                {oauthBusy === 'google' ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <GoogleIcon />
                )}
                <span>Google</span>
              </button>

              <button
                type="button"
                disabled={Boolean(oauthBusy) || healthStatus === 'offline'}
                onClick={() => handleOAuthClick('github')}
                className="inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border border-white/[0.1] bg-[#0f1014] hover:bg-white/[0.05] disabled:opacity-50 text-xs sm:text-sm font-medium text-zinc-100 transition-colors"
              >
                {oauthBusy === 'github' ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <GitHubIcon />
                )}
                <span>GitHub</span>
              </button>
            </div>

            {(!providers.oauth?.google || !providers.oauth?.github) && (
              <p className="text-[11px] text-center text-zinc-500">
                {providers.oauth?.google || providers.oauth?.github
                  ? 'Add missing OAuth client credentials in .env to enable both providers.'
                  : 'OAuth providers ready once Client ID & Secret are set in .env.'}
              </p>
            )}
          </div>

          <div className="relative flex items-center">
            <div className="flex-grow border-t border-white/[0.07]" />
            <span className="px-3 text-[11px] uppercase tracking-wider text-zinc-500">
              {authStep === 'password' ? 'Password Sign In' : 'Or Email OTP'}
            </span>
            <div className="flex-grow border-t border-white/[0.07]" />
          </div>

          {/* Step 1: Request OTP */}
          {authStep === 'otp_request' && (
            <form onSubmit={handleRequestOtp} noValidate className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="otp-email"
                  className="text-xs font-medium text-zinc-300 block"
                >
                  Email Address
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="otp-email"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-white/[0.08] bg-[#09090b] text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-indigo-500/60 focus:ring-2 focus:ring-indigo-500/20"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="otp-name"
                  className="text-xs font-medium text-zinc-300 flex items-center justify-between"
                >
                  <span>Display Name</span>
                  <span className="text-[11px] text-zinc-500 font-normal">
                    Optional for returning users
                  </span>
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="otp-name"
                    type="text"
                    autoComplete="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Alex Rivera"
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-white/[0.08] bg-[#09090b] text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-indigo-500/60 focus:ring-2 focus:ring-indigo-500/20"
                  />
                </div>
              </div>

              {error && <ErrorState compact error={error} />}

              <button
                type="submit"
                disabled={submitting || healthStatus === 'offline'}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 disabled:bg-zinc-800 disabled:text-zinc-500 text-white text-sm font-medium transition-colors shadow-sm shadow-indigo-500/20"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Sending verification code...</span>
                  </>
                ) : (
                  <>
                    <span>Send 6-Digit Code</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>
          )}

          {/* Step 2: Verify 6-Digit OTP */}
          {authStep === 'otp_verify' && (
            <form onSubmit={handleVerifyFormSubmit} noValidate className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setAuthStep('otp_request')
                    setError(null)
                  }}
                  className="inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-zinc-200"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Change email</span>
                </button>
                <span className="text-xs font-mono text-zinc-400 truncate max-w-[200px]">
                  {email.trim()}
                </span>
              </div>

              {otpMeta?.delivery === 'dev_console' && otpMeta?.dev_otp ? (
                <div className="rounded-xl border border-cyan-500/25 bg-cyan-500/10 p-3 text-xs text-cyan-200 space-y-1">
                  <p className="font-medium">
                    Local Dev Preview (SMTP not configured)
                  </p>
                  <p className="text-cyan-100/90">
                    Verification code:{' '}
                    <span className="font-mono font-semibold tracking-widest px-1.5 py-0.5 rounded bg-cyan-950/80 border border-cyan-500/30">
                      {otpMeta.dev_otp}
                    </span>
                  </p>
                </div>
              ) : (
                <div className="flex items-center gap-2 rounded-xl border border-emerald-500/20 bg-emerald-500/10 px-3 py-2.5 text-xs text-emerald-200">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>A 6-digit code was sent to your inbox.</span>
                </div>
              )}

              <div className="space-y-2">
                <label className="text-xs font-medium text-zinc-300 block">
                  Enter 6-Digit Verification Code
                </label>
                <div className="grid grid-cols-6 gap-2">
                  {otpDigits.map((digit, idx) => (
                    <input
                      key={idx}
                      ref={(el) => {
                        otpInputRefs.current[idx] = el
                      }}
                      type="text"
                      inputMode="numeric"
                      autoComplete={idx === 0 ? 'one-time-code' : 'off'}
                      maxLength={6}
                      aria-label={`OTP digit ${idx + 1}`}
                      value={digit}
                      onChange={(e) => handleOtpDigitChange(idx, e.target.value)}
                      onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                      className="h-12 text-center font-mono text-lg font-semibold rounded-xl border border-white/[0.1] bg-[#09090b] text-zinc-100 focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/25"
                    />
                  ))}
                </div>
              </div>

              {error && <ErrorState compact error={error} />}

              <button
                type="submit"
                disabled={submitting || otpDigits.join('').length !== 6}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 disabled:bg-zinc-800 disabled:text-zinc-500 text-white text-sm font-medium transition-colors"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Verifying code...</span>
                  </>
                ) : (
                  <>
                    <KeyRound className="w-4 h-4" />
                    <span>Verify & Sign In</span>
                  </>
                )}
              </button>

              <div className="text-center">
                <button
                  type="button"
                  disabled={cooldown > 0 || submitting}
                  onClick={() => handleRequestOtp()}
                  className="text-xs text-indigo-300 hover:text-indigo-200 disabled:text-zinc-500 transition-colors"
                >
                  {cooldown > 0
                    ? `Resend code in ${cooldown}s`
                    : 'Resend verification code'}
                </button>
              </div>
            </form>
          )}

          {/* Optional Password Login Fallback */}
          {authStep === 'password' && (
            <form onSubmit={handlePasswordSubmit} noValidate className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="pw-email"
                  className="text-xs font-medium text-zinc-300 block"
                >
                  Email Address
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="pw-email"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-white/[0.08] bg-[#09090b] text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-indigo-500/60 focus:ring-2 focus:ring-indigo-500/20"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="pw-input"
                  className="text-xs font-medium text-zinc-300 block"
                >
                  Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="pw-input"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                    className="w-full pl-10 pr-10 py-2.5 rounded-xl border border-white/[0.08] bg-[#09090b] text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-indigo-500/60 focus:ring-2 focus:ring-indigo-500/20"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300"
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              {error && <ErrorState compact error={error} />}

              <button
                type="submit"
                disabled={submitting || healthStatus === 'offline'}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 disabled:bg-zinc-800 disabled:text-zinc-500 text-white text-sm font-medium transition-colors"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Signing in...</span>
                  </>
                ) : (
                  <>
                    <span>Sign In with Password</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>
          )}

          <div className="pt-1 border-t border-white/[0.06] text-center">
            <button
              type="button"
              onClick={() => {
                setError(null)
                setAuthStep((prev) =>
                  prev === 'password' ? 'otp_request' : 'password'
                )
              }}
              className="text-xs text-zinc-400 hover:text-zinc-200 transition-colors"
            >
              {authStep === 'password'
                ? 'Use passwordless Email OTP instead'
                : 'Have a password account? Sign in with password'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
