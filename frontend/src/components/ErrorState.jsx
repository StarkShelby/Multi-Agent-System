import { AlertCircle, RefreshCw, WifiOff } from 'lucide-react'

export function ErrorState({
  title = 'Unable to complete request',
  error,
  onRetry,
  retryLabel = 'Retry',
  compact = false,
  className = '',
}) {
  const code = error?.code
  const message =
    error?.message ||
    (typeof error === 'string' ? error : 'An unexpected error occurred.')
  const isOffline = code === 'BACKEND_UNAVAILABLE'
  const Icon = isOffline ? WifiOff : AlertCircle

  if (compact) {
    return (
      <div
        role="alert"
        className={`flex items-start justify-between gap-3 rounded-xl border border-rose-500/25 bg-rose-500/10 px-4 py-3 text-sm ${className}`}
      >
        <div className="flex items-start gap-2.5 min-w-0">
          <Icon className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <div className="min-w-0">
            <p className="text-rose-200 font-medium leading-snug">{message}</p>
            {code && (
              <p className="text-[11px] font-mono text-rose-400/80 mt-0.5">{code}</p>
            )}
          </div>
        </div>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="shrink-0 inline-flex items-center gap-1.5 rounded-lg border border-rose-400/30 bg-rose-500/15 hover:bg-rose-500/25 px-2.5 py-1 text-xs font-medium text-rose-100 transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            {retryLabel}
          </button>
        )}
      </div>
    )
  }

  return (
    <div
      role="alert"
      className={`rounded-2xl border border-rose-500/20 bg-[#14161c] p-6 sm:p-8 text-center max-w-lg mx-auto ${className}`}
    >
      <div className="w-11 h-11 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-400 flex items-center justify-center mx-auto mb-4">
        <Icon className="w-5 h-5" />
      </div>
      <h3 className="text-base font-semibold text-zinc-100">{title}</h3>
      <p className="text-sm text-zinc-400 mt-2 leading-relaxed">{message}</p>
      {code && (
        <span className="inline-block mt-3 px-2.5 py-0.5 rounded-md bg-zinc-900 border border-white/10 font-mono text-[11px] text-zinc-400">
          {code}
        </span>
      )}
      {onRetry && (
        <div className="mt-5">
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-zinc-100 hover:bg-white text-zinc-900 text-sm font-medium transition-colors"
          >
            <RefreshCw className="w-4 h-4" />
            {retryLabel}
          </button>
        </div>
      )}
    </div>
  )
}
