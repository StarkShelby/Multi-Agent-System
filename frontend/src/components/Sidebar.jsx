import { useEffect } from 'react'
import { NavLink } from 'react-router-dom'
import {
  Bookmark,
  History,
  LogOut,
  PlusCircle,
  Settings,
  Sparkles,
  X,
  Activity,
} from 'lucide-react'

const NAV_ITEMS = [
  { to: '/', label: 'New Research', icon: PlusCircle, end: true },
  { to: '/history', label: 'Research History', icon: History },
  { to: '/saved', label: 'Saved Reports', icon: Bookmark },
  { to: '/settings', label: 'Settings', icon: Settings },
]

export function Sidebar({
  isOpen,
  onClose,
  healthStatus,
  healthData,
  onRefreshHealth,
  user,
  onLogout,
}) {
  useEffect(() => {
    if (!isOpen) return undefined
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isOpen, onClose])

  const statusMeta = {
    connected: {
      dot: 'bg-emerald-400',
      label: 'API Connected',
    },
    degraded: {
      dot: 'bg-amber-400',
      label: 'API Degraded',
    },
    offline: {
      dot: 'bg-rose-400',
      label: 'Backend Offline',
    },
    checking: {
      dot: 'bg-zinc-400 animate-pulse',
      label: 'Checking API...',
    },
  }[healthStatus] || {
    dot: 'bg-zinc-400',
    label: 'Unknown',
  }

  const env = healthData?.environment
  const keysReady = env && env.tavily_configured && env.groq_configured

  return (
    <>
      {isOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/70 backdrop-blur-sm lg:hidden"
          onClick={onClose}
          aria-hidden="true"
        />
      )}

      <aside
        aria-label="Primary Navigation"
        className={`fixed inset-y-0 left-0 z-50 w-64 bg-[#0f1014] border-r border-white/[0.07] flex flex-col transition-transform duration-200 ease-out lg:static lg:translate-x-0 ${
          isOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-16 px-5 flex items-center justify-between border-b border-white/[0.07]">
          <NavLink
            to="/"
            onClick={onClose}
            className="flex items-center gap-2.5 group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 rounded-lg"
          >
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-indigo-500 to-cyan-500 p-[1px] shadow-sm shadow-indigo-500/20">
              <div className="w-full h-full rounded-[7px] bg-[#0f1014] flex items-center justify-center">
                <Sparkles className="w-4 h-4 text-indigo-400 group-hover:text-cyan-300 transition-colors" />
              </div>
            </div>
            <div>
              <span className="text-sm font-semibold tracking-tight text-zinc-100 block leading-none">
                ResearchFlow
              </span>
              <span className="text-[11px] text-zinc-500 block mt-0.5">
                Multi-Agent Engine
              </span>
            </div>
          </NavLink>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close navigation menu"
            className="lg:hidden p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          <p className="px-3 pb-1.5 text-[11px] font-medium uppercase tracking-wider text-zinc-500">
            Workspace
          </p>
          {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              onClick={onClose}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${
                  isActive
                    ? 'bg-indigo-500/15 text-zinc-100 border border-indigo-500/25 shadow-sm shadow-indigo-950/20'
                    : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.04] border border-transparent'
                }`
              }
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="p-3.5 border-t border-white/[0.07] space-y-2.5">
          {user && (
            <div className="flex items-center justify-between gap-2.5 rounded-xl border border-white/[0.07] bg-[#14161c] px-3 py-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-7 h-7 rounded-lg bg-indigo-500/20 border border-indigo-500/30 text-indigo-200 flex items-center justify-center text-xs font-semibold shrink-0 uppercase">
                  {user.name?.slice(0, 2) || 'U'}
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-medium text-zinc-100 truncate">
                    {user.name}
                  </p>
                  <p className="text-[11px] text-zinc-500 truncate">
                    {user.email}
                  </p>
                </div>
              </div>
              {onLogout && (
                <button
                  type="button"
                  onClick={onLogout}
                  title="Sign out"
                  aria-label="Sign out"
                  className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-300 hover:bg-rose-500/10 transition-colors shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={onRefreshHealth}
            title="Click to re-check backend connection"
            className="w-full text-left rounded-xl border border-white/[0.07] bg-[#14161c] hover:border-white/[0.14] p-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 text-xs font-medium text-zinc-200">
                <span className={`w-2 h-2 rounded-full ${statusMeta.dot}`} />
                {statusMeta.label}
              </span>
              <Activity className="w-3.5 h-3.5 text-zinc-500" />
            </div>

            {healthStatus === 'connected' && healthData ? (
              <div className="mt-2 flex items-center justify-between text-[11px] text-zinc-400">
                <span>
                  {keysReady ? 'Tavily & Groq ready' : 'Check API keys'}
                </span>
                <span className="font-mono text-zinc-500">
                  {healthData.active_jobs ?? 0} active
                </span>
              </div>
            ) : (
              <p className="mt-1.5 text-[11px] text-zinc-500">
                {healthStatus === 'offline'
                  ? 'Start FastAPI on port 8000'
                  : 'Verifying pipeline health...'}
              </p>
            )}
          </button>
        </div>
      </aside>
    </>
  )
}
