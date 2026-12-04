export function LoadingSkeleton({ lines = 3, className = '' }) {
  return (
    <div className={`animate-pulse space-y-3 ${className}`} aria-hidden="true">
      {Array.from({ length: lines }).map((_, idx) => (
        <div
          key={idx}
          className="h-4 rounded-md bg-zinc-800/80"
          style={{ width: `${Math.max(45, 100 - idx * 16)}%` }}
        />
      ))}
    </div>
  )
}

export function CardSkeleton() {
  return (
    <div
      className="rounded-2xl border border-white/[0.07] bg-[#14161c] p-5 space-y-4 animate-pulse"
      aria-hidden="true"
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-zinc-800" />
          <div className="space-y-2">
            <div className="h-3.5 w-28 rounded bg-zinc-800" />
            <div className="h-2.5 w-44 rounded bg-zinc-800/70" />
          </div>
        </div>
        <div className="h-6 w-20 rounded-full bg-zinc-800" />
      </div>
      <div className="h-3 w-3/4 rounded bg-zinc-800/60" />
    </div>
  )
}

export function PageLoadingState({ label = 'Loading workspace...' }) {
  return (
    <div className="space-y-6" role="status" aria-live="polite">
      <div className="flex items-center gap-2.5 text-sm text-zinc-400">
        <span className="w-2 h-2 rounded-full bg-indigo-400 animate-ping" />
        <span>{label}</span>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <CardSkeleton />
        <CardSkeleton />
        <CardSkeleton />
        <CardSkeleton />
      </div>
    </div>
  )
}
