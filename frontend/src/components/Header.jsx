import { Menu, Plus, RefreshCw } from 'lucide-react'

export function Header({
  title,
  description,
  healthStatus,
  onOpenSidebar,
  onNewResearch,
  onRefreshHealth,
  actions,
}) {
  // const badgeConfig = {
  //   connected: {
  //     classes: 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300',
  //     dot: 'bg-emerald-400',
  //     text: 'Backend Connected',
  //   },
  //   degraded: {
  //     classes: 'border-amber-500/25 bg-amber-500/10 text-amber-300',
  //     dot: 'bg-amber-400',
  //     text: 'Backend Degraded',
  //   },
  //   offline: {
  //     classes: 'border-rose-500/25 bg-rose-500/10 text-rose-300',
  //     dot: 'bg-rose-400',
  //     text: 'Backend Offline',
  //   },
  //   checking: {
  //     classes: 'border-white/10 bg-white/[0.04] text-zinc-300',
  //     dot: 'bg-zinc-400 animate-pulse',
  //     text: 'Connecting...',
  //   },
  // }[healthStatus] || {
  //   classes: 'border-white/10 bg-white/[0.04] text-zinc-300',
  //   dot: 'bg-zinc-400',
  //   text: 'Status Unknown',
  // }

  return (
    <header className="sticky top-0 z-30 border-b border-white/[0.07] bg-[#09090b]/85 backdrop-blur-md">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onOpenSidebar}
            aria-label="Open navigation menu"
            className="lg:hidden p-2 -ml-1 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
          >
            <Menu className="w-5 h-5" />
          </button>

          <div className="min-w-0">
            <h1 className="text-base sm:text-lg font-semibold tracking-tight text-zinc-100 truncate">
              {title}
            </h1>
            {description && (
              <p className="text-xs text-zinc-400 truncate hidden sm:block">
                {description}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onRefreshHealth}
            title="Refresh backend status"
          // className={`hidden sm:inline-flex items-center gap-2 px-3 py-1.5 rounded-full border text-xs font-medium transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${badgeConfig.classes}`}
          >
            {/* <span className={`w-1.5 h-1.5 rounded-full ${badgeConfig.dot}`} /> */}
            {/* <span>{badgeConfig.text}</span> */}
            {healthStatus === 'offline' && <RefreshCw className="w-3 h-3" />}
          </button>

          {actions}

          {onNewResearch && (
            <button
              type="button"
              onClick={onNewResearch}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-xs sm:text-sm font-medium shadow-sm shadow-indigo-500/20 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300"
            >
              <Plus className="w-4 h-4" />
              <span>New Research</span>
            </button>
          )}
        </div>
      </div>
    </header>
  )
}
