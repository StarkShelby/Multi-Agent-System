import { useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  ArrowUpRight,
  Award,
  CheckCircle2,
  Clock,
  FileSearch,
  Layers,
  Sparkles,
} from 'lucide-react'
import { Header } from '../components/Header'
import { ResearchInput } from '../components/ResearchInput'
import { ErrorState } from '../components/ErrorState'
import { LoadingSkeleton } from '../components/LoadingState'
import { researchApi } from '../services/api'
import { usePreferences, useResearchHistory } from '../hooks/useResearch'
import { formatRelativeDate, normalizeApiError } from '../utils/errorHandler'

function StatusPill({ status }) {
  const map = {
    completed: 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300',
    running: 'border-indigo-500/30 bg-indigo-500/15 text-indigo-300',
    queued: 'border-indigo-500/25 bg-indigo-500/10 text-indigo-300',
    partial_failed: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
    failed: 'border-rose-500/30 bg-rose-500/10 text-rose-300',
  }
  const labels = {
    completed: 'Completed',
    running: 'Running',
    queued: 'Queued',
    partial_failed: 'Partial Failure',
    failed: 'Failed',
  }
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full border text-[11px] font-medium ${
        map[status] || 'border-white/10 bg-zinc-800 text-zinc-300'
      }`}
    >
      {labels[status] || status}
    </span>
  )
}

export function Dashboard({
  healthStatus,
  onOpenSidebar,
  onRefreshHealth,
}) {
  const navigate = useNavigate()
  const inputRef = useRef(null)
  const { preferences } = usePreferences()
  const {
    items: recentItems,
    stats,
    loading: historyLoading,
    error: historyError,
    refresh: refreshHistory,
  } = useResearchHistory({ limit: 5 })

  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState(null)

  const handleFocusInput = () => {
    inputRef.current?.focus()
    inputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  const handleStartResearch = async ({ topic, maxStageTimeout }) => {
    if (isSubmitting) return
    setIsSubmitting(true)
    setSubmitError(null)
    try {
      const session = await researchApi.startResearch({
        topic,
        maxStageTimeout,
      })
      navigate(`/research/${session.id}`)
    } catch (err) {
      setSubmitError(normalizeApiError(err, 'Could not start research pipeline.'))
    } finally {
      setIsSubmitting(false)
    }
  }

  const totalSessions = stats?.total_sessions ?? null
  const completedReports = stats?.completed_sessions ?? null
  const averageScore = stats?.average_critic_score ?? null

  return (
    <div className="min-h-full flex flex-col">
      <Header
        title="Your AI Research Workspace"
        description="Coordinate Search, Reader, Writer, and Critic agents with live stage verification."
        healthStatus={healthStatus}
        onOpenSidebar={onOpenSidebar}
        onNewResearch={handleFocusInput}
        onRefreshHealth={onRefreshHealth}
      />

      <div className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-8">
        {healthStatus === 'offline' && (
          <ErrorState
            compact
            error={{
              code: 'BACKEND_UNAVAILABLE',
              message:
                'Cannot connect to the FastAPI backend. Start the Python server before launching a research pipeline.',
            }}
            onRetry={() => {
              onRefreshHealth()
              refreshHistory()
            }}
            retryLabel="Reconnect"
          />
        )}

        {/* Real Metrics Grid (only real backend data, never fabricated) */}
        <section aria-label="Workspace Statistics" className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="rounded-2xl border border-white/[0.07] bg-[#14161c] p-5">
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span>Total Research Sessions</span>
              <Layers className="w-4 h-4 text-indigo-400" />
            </div>
            <p className="mt-2.5 text-2xl font-semibold tracking-tight text-zinc-100 tabular-nums">
              {totalSessions !== null ? totalSessions : '—'}
            </p>
            <p className="mt-1 text-[11px] text-zinc-500">
              {totalSessions === null
                ? 'Waiting for backend metrics'
                : 'Persisted in SQLite history'}
            </p>
          </div>

          <div className="rounded-2xl border border-white/[0.07] bg-[#14161c] p-5">
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span>Completed Reports</span>
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            </div>
            <p className="mt-2.5 text-2xl font-semibold tracking-tight text-zinc-100 tabular-nums">
              {completedReports !== null ? completedReports : '—'}
            </p>
            <p className="mt-1 text-[11px] text-zinc-500">
              {completedReports === null
                ? 'Waiting for backend metrics'
                : 'All 4 stages verified'}
            </p>
          </div>

          <div className="rounded-2xl border border-white/[0.07] bg-[#14161c] p-5">
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span>Average Critic Score</span>
              <Award className="w-4 h-4 text-cyan-400" />
            </div>
            <p className="mt-2.5 text-2xl font-semibold tracking-tight text-zinc-100 tabular-nums">
              {averageScore !== null ? `${averageScore} / 10` : '—'}
            </p>
            <p className="mt-1 text-[11px] text-zinc-500">
              {averageScore !== null
                ? 'Calculated from scored critiques'
                : 'No scored critiques recorded yet'}
            </p>
          </div>
        </section>

        {/* Primary Research Prompt */}
        <ResearchInput
          inputRef={inputRef}
          onSubmit={handleStartResearch}
          isSubmitting={isSubmitting}
          isOffline={healthStatus === 'offline'}
          submitError={submitError}
          defaultTimeout={preferences.defaultStageTimeout}
        />

        {/* Recent Research History */}
        <section aria-label="Recent Research History" className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm sm:text-base font-semibold text-zinc-100">
                Recent Research History
              </h2>
              <p className="text-xs text-zinc-400">
                Latest sessions executed by your 4-agent pipeline
              </p>
            </div>
            <Link
              to="/history"
              className="inline-flex items-center gap-1 text-xs font-medium text-indigo-300 hover:text-indigo-200 transition-colors"
            >
              <span>View all</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          {historyLoading ? (
            <div className="rounded-2xl border border-white/[0.07] bg-[#14161c] p-5">
              <LoadingSkeleton lines={4} />
            </div>
          ) : historyError ? (
            <ErrorState
              compact
              error={historyError}
              onRetry={refreshHistory}
              retryLabel="Reload History"
            />
          ) : recentItems.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/[0.1] bg-[#101217] p-8 text-center space-y-2.5">
              <div className="w-10 h-10 rounded-xl bg-zinc-900 border border-white/[0.07] flex items-center justify-center mx-auto text-zinc-400">
                <FileSearch className="w-5 h-5" />
              </div>
              <h3 className="text-sm font-medium text-zinc-200">
                No research sessions yet
              </h3>
              <p className="text-xs text-zinc-500 max-w-md mx-auto">
                Enter a research question above to run Tavily search, webpage scraping, structured synthesis, and critical evaluation.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-white/[0.06] rounded-2xl border border-white/[0.07] bg-[#14161c] overflow-hidden">
              {recentItems.map((item) => (
                <Link
                  key={item.id}
                  to={`/research/${item.id}`}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-4 hover:bg-white/[0.03] transition-colors focus-visible:outline-none focus-visible:bg-white/[0.04]"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2">
                      <Sparkles className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                      <p className="text-sm font-medium text-zinc-100 truncate">
                        {item.topic}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 text-xs text-zinc-500">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {formatRelativeDate(item.created_at)}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    {typeof item.critic_score === 'number' && (
                      <span className="text-xs font-mono tabular-nums text-indigo-300 bg-indigo-500/10 border border-indigo-500/20 px-2 py-0.5 rounded-md">
                        {item.critic_score}/10
                      </span>
                    )}
                    <StatusPill status={item.status} />
                    <ArrowUpRight className="w-4 h-4 text-zinc-500" />
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
