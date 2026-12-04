import { Check, Clock, Loader2, XCircle } from 'lucide-react'

const STAGE_META = [
  { key: 'search', label: 'Search Agent', step: '01' },
  { key: 'reader', label: 'Reader Agent', step: '02' },
  { key: 'writer', label: 'Writer Agent', step: '03' },
  { key: 'critic', label: 'Critic Agent', step: '04' },
]

export function ProgressTracker({ stages = {}, sessionStatus, streamMode }) {
  const completedCount = STAGE_META.filter(
    ({ key }) => stages[key]?.status === 'completed'
  ).length

  return (
    <div className="rounded-2xl border border-white/[0.07] bg-[#14161c] p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-zinc-100">
            Pipeline Execution Progress
          </h2>
          <p className="text-xs text-zinc-400 mt-0.5">
            {completedCount} of {STAGE_META.length} stages confirmed complete
            {sessionStatus === 'running' && streamMode !== 'idle' && (
              <span className="ml-2 text-indigo-300">
                • Live updates ({streamMode === 'sse' ? 'stream' : 'polling'})
              </span>
            )}
          </p>
        </div>

        <span className="text-xs font-mono tabular-nums text-zinc-400 px-2.5 py-1 rounded-lg bg-zinc-900/80 border border-white/[0.06]">
          {completedCount}/4
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {STAGE_META.map(({ key, label, step }) => {
          const st = stages[key] || { status: 'waiting' }
          const status = st.status || 'waiting'

          const styles = {
            waiting: {
              border: 'border-white/[0.06] bg-[#0f1014]',
              badge: 'text-zinc-500 bg-zinc-800/70',
              icon: <Clock className="w-3.5 h-3.5 text-zinc-500" />,
              text: 'Waiting',
            },
            running: {
              border: 'border-indigo-500/40 bg-indigo-500/[0.07]',
              badge: 'text-indigo-300 bg-indigo-500/20',
              icon: <Loader2 className="w-3.5 h-3.5 text-indigo-400 animate-spin" />,
              text: 'Running',
            },
            completed: {
              border: 'border-emerald-500/30 bg-emerald-500/[0.05]',
              badge: 'text-emerald-300 bg-emerald-500/15',
              icon: <Check className="w-3.5 h-3.5 text-emerald-400" />,
              text: 'Completed',
            },
            failed: {
              border: 'border-rose-500/35 bg-rose-500/[0.06]',
              badge: 'text-rose-300 bg-rose-500/15',
              icon: <XCircle className="w-3.5 h-3.5 text-rose-400" />,
              text: 'Failed',
            },
          }[status]

          return (
            <div
              key={key}
              className={`rounded-xl border px-3.5 py-3 transition-colors ${styles.border}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-mono text-zinc-500">{step}</span>
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium ${styles.badge}`}
                >
                  {styles.icon}
                  {styles.text}
                </span>
              </div>
              <p className="text-sm font-medium text-zinc-100 mt-1.5">{label}</p>
            </div>
          )
        })}
      </div>
    </div>
  )
}
