import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  FileText,
  Loader2,
  PenTool,
  RotateCcw,
  Search,
  ShieldCheck,
  SkipForward,
  XCircle,
} from 'lucide-react'
import { formatDuration, formatTimestamp } from '../utils/errorHandler'

const AGENT_CONFIG = {
  search: {
    name: 'Search Agent',
    role: 'Queries Tavily for recent, reliable sources & URLs',
    icon: Search,
  },
  reader: {
    name: 'Reader Agent',
    role: 'Selects top URL and extracts webpage text via BeautifulSoup',
    icon: FileText,
  },
  writer: {
    name: 'Writer Agent',
    role: 'Synthesizes structured research report with citations',
    icon: PenTool,
  },
  critic: {
    name: 'Critic Agent',
    role: 'Evaluates report rigor, assigns score, and surfaces gaps',
    icon: ShieldCheck,
  },
}

const STATUS_BADGE = {
  waiting: {
    label: 'Waiting',
    classes: 'border-white/10 bg-zinc-800/70 text-zinc-400',
    icon: Clock,
  },
  running: {
    label: 'Running',
    classes: 'border-indigo-500/35 bg-indigo-500/15 text-indigo-300',
    icon: Loader2,
    spin: true,
  },
  completed: {
    label: 'Completed',
    classes: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300',
    icon: CheckCircle2,
  },
  failed: {
    label: 'Failed',
    classes: 'border-rose-500/35 bg-rose-500/15 text-rose-300',
    icon: XCircle,
  },
}

export function AgentCard({
  stageKey,
  stageData = {},
  defaultExpanded = false,
  onRetryStage,
  onContinueWithoutReader,
  isBusy = false,
}) {
  const [expanded, setExpanded] = useState(defaultExpanded)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (defaultExpanded && stageData?.output) {
      setExpanded(true)
    }
  }, [defaultExpanded, stageData?.output])

  const meta = AGENT_CONFIG[stageKey] || {
    name: stageKey,
    role: 'Pipeline stage',
    icon: FileText,
  }
  const Icon = meta.icon
  const status = stageData?.status || 'waiting'
  const badge = STATUS_BADGE[status] || STATUS_BADGE.waiting
  const BadgeIcon = badge.icon

  const duration = formatDuration(stageData?.duration_ms)
  const output = stageData?.output
  const error = stageData?.error
  const warning = stageData?.warning

  const handleCopyOutput = async () => {
    if (!output) return
    try {
      await navigator.clipboard.writeText(output)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      // Clipboard fallback ignored
    }
  }

  return (
    <article
      aria-label={`${meta.name} status ${badge.label}`}
      className={`rounded-2xl border transition-colors ${
        status === 'running'
          ? 'border-indigo-500/40 bg-[#141722]'
          : status === 'failed'
          ? 'border-rose-500/30 bg-[#171317]'
          : status === 'completed'
          ? 'border-white/[0.08] bg-[#14161c]'
          : 'border-white/[0.06] bg-[#101217]'
      }`}
    >
      <div className="p-4 sm:p-5 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div
              className={`p-2.5 rounded-xl border shrink-0 ${
                status === 'running'
                  ? 'border-indigo-500/30 bg-indigo-500/15 text-indigo-300'
                  : status === 'completed'
                  ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300'
                  : status === 'failed'
                  ? 'border-rose-500/25 bg-rose-500/10 text-rose-300'
                  : 'border-white/[0.07] bg-zinc-900 text-zinc-400'
              }`}
            >
              <Icon className="w-4 h-4" />
            </div>

            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-zinc-100">{meta.name}</h3>
              <p className="text-xs text-zinc-400 mt-0.5 leading-snug">{meta.role}</p>
            </div>
          </div>

          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-medium shrink-0 ${badge.classes}`}
          >
            <BadgeIcon
              className={`w-3.5 h-3.5 ${badge.spin ? 'animate-spin' : ''}`}
            />
            {badge.label}
          </span>
        </div>

        {status === 'running' && (
          <div className="space-y-1.5">
            <div className="h-1.5 w-full rounded-full bg-zinc-800 overflow-hidden">
              <div className="h-full w-2/3 rounded-full bg-gradient-to-r from-indigo-500 via-cyan-400 to-indigo-500 animate-subtle-pulse" />
            </div>
            <p className="text-[11px] text-indigo-300/90">
              Executing on backend — awaiting completion confirmation...
            </p>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-zinc-500 font-mono">
          <span>Started: {formatTimestamp(stageData?.started_at)}</span>
          {stageData?.completed_at && (
            <span>Finished: {formatTimestamp(stageData.completed_at)}</span>
          )}
          {duration && <span className="text-zinc-300">Duration: {duration}</span>}
        </div>

        {warning && (
          <div className="flex items-start gap-2 rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-200">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <span>{warning}</span>
          </div>
        )}

        {status === 'failed' && error && (
          <div
            role="alert"
            className="rounded-xl border border-rose-500/25 bg-rose-500/10 p-3.5 space-y-3"
          >
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-rose-200">
                  Stage Error
                </span>
                {error.code && (
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-rose-950/60 text-rose-300 border border-rose-500/20">
                    {error.code}
                  </span>
                )}
              </div>
              <p className="text-xs text-rose-100/90 leading-relaxed">
                {error.message || 'This agent failed during execution.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {onRetryStage && error.retryable !== false && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => onRetryStage(stageKey)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500 hover:bg-rose-400 disabled:opacity-50 text-white text-xs font-medium transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Retry from {meta.name}
                </button>
              )}

              {stageKey === 'reader' && onContinueWithoutReader && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={onContinueWithoutReader}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/15 bg-zinc-900 hover:bg-zinc-800 disabled:opacity-50 text-zinc-200 text-xs font-medium transition-colors"
                >
                  <SkipForward className="w-3.5 h-3.5" />
                  Continue to Writer with Search Results
                </button>
              )}
            </div>
          </div>
        )}

        {output && (
          <div className="pt-1 border-t border-white/[0.06]">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                aria-expanded={expanded}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-300 hover:text-white py-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 rounded"
              >
                {expanded ? (
                  <ChevronDown className="w-3.5 h-3.5 text-zinc-400" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-zinc-400" />
                )}
                <span>{expanded ? 'Hide Agent Output' : 'Inspect Agent Output'}</span>
              </button>

              {expanded && (
                <button
                  type="button"
                  onClick={handleCopyOutput}
                  className="inline-flex items-center gap-1 text-[11px] text-zinc-400 hover:text-zinc-200 transition-colors"
                >
                  {copied ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-400" />
                      <span className="text-emerald-300">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              )}
            </div>

            {expanded && (
              <pre className="mt-2 max-h-64 overflow-y-auto rounded-xl border border-white/[0.06] bg-[#09090b] p-3.5 text-xs font-mono text-zinc-300 whitespace-pre-wrap break-words leading-relaxed">
                {output}
              </pre>
            )}
          </div>
        )}
      </div>
    </article>
  )
}
