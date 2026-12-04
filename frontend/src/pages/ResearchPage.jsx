import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  ArrowLeft,
  Bookmark,
  BookmarkCheck,
  Loader2,
  RotateCcw,
} from 'lucide-react'
import { Header } from '../components/Header'
import { ProgressTracker } from '../components/ProgressTracker'
import { AgentCard } from '../components/AgentCard'
import { ReportViewer } from '../components/ReportViewer'
import { VisualGallery } from '../components/VisualGallery'
import { ErrorState } from '../components/ErrorState'
import { PageLoadingState } from '../components/LoadingState'
import { usePreferences, useResearchSession } from '../hooks/useResearch'

const STAGES = ['search', 'reader', 'writer', 'critic']

const SESSION_BADGES = {
  queued: {
    label: 'Queued',
    classes: 'border-indigo-500/25 bg-indigo-500/10 text-indigo-300',
  },
  running: {
    label: 'Running Pipeline',
    classes: 'border-indigo-500/35 bg-indigo-500/15 text-indigo-200',
  },
  completed: {
    label: 'Completed',
    classes: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
  },
  partial_failed: {
    label: 'Partial Failure',
    classes: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
  },
  failed: {
    label: 'Failed',
    classes: 'border-rose-500/30 bg-rose-500/10 text-rose-300',
  },
}

export function ResearchPage({
  healthStatus,
  onOpenSidebar,
  onRefreshHealth,
}) {
  const { id } = useParams()
  const navigate = useNavigate()
  const { preferences } = usePreferences()
  const {
    session,
    loading,
    error,
    retrying,
    actionError,
    streamMode,
    refresh,
    retryFromStage,
    toggleSaved,
    clearActionError,
  } = useResearchSession(id)

  const sessionBadge =
    SESSION_BADGES[session?.status] || {
      label: session?.status || 'Unknown',
      classes: 'border-white/10 bg-zinc-800 text-zinc-300',
    }

  const canRetrySession =
    session &&
    (session.status === 'failed' || session.status === 'partial_failed') &&
    session.error?.retryable !== false

  return (
    <div className="min-h-full flex flex-col">
      <Header
        title="Live Research Execution"
        description={session?.topic || 'Inspecting multi-agent execution state'}
        healthStatus={healthStatus}
        onOpenSidebar={onOpenSidebar}
        onNewResearch={() => navigate('/')}
        onRefreshHealth={onRefreshHealth}
      />

      <div className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
        <div className="no-print flex flex-wrap items-center justify-between gap-3">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 hover:text-zinc-100 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Workspace</span>
          </Link>

          {session && (
            <div className="flex flex-wrap items-center gap-2.5">
              <span
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-xs font-medium ${sessionBadge.classes}`}
              >
                {session.status === 'running' && (
                  <Loader2 className="w-3 h-3 animate-spin" />
                )}
                {sessionBadge.label}
              </span>

              <button
                type="button"
                onClick={toggleSaved}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-medium transition-colors ${
                  session.is_saved
                    ? 'border-indigo-500/40 bg-indigo-500/15 text-indigo-200'
                    : 'border-white/10 bg-zinc-900 hover:bg-zinc-800 text-zinc-300'
                }`}
              >
                {session.is_saved ? (
                  <>
                    <BookmarkCheck className="w-3.5 h-3.5 text-indigo-300" />
                    <span>Saved</span>
                  </>
                ) : (
                  <>
                    <Bookmark className="w-3.5 h-3.5" />
                    <span>Save Report</span>
                  </>
                )}
              </button>

              {canRetrySession && (
                <button
                  type="button"
                  disabled={retrying}
                  onClick={() => retryFromStage(session.failed_stage || null)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-white text-xs font-medium transition-colors"
                >
                  {retrying ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RotateCcw className="w-3.5 h-3.5" />
                  )}
                  <span>
                    Retry {session.failed_stage ? `from ${session.failed_stage}` : 'Session'}
                  </span>
                </button>
              )}
            </div>
          )}
        </div>

        {loading && !session ? (
          <PageLoadingState label="Loading research session..." />
        ) : error && !session ? (
          <ErrorState
            title="Could not load research session"
            error={error}
            onRetry={refresh}
            retryLabel="Retry Loading"
          />
        ) : session ? (
          <>
            {actionError && (
              <ErrorState
                compact
                error={actionError}
                onRetry={clearActionError}
                retryLabel="Dismiss"
              />
            )}

            <div className="rounded-2xl border border-white/[0.07] bg-[#14161c] px-5 py-4">
              <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                Research Topic
              </p>
              <h2 className="text-base sm:text-lg font-semibold text-zinc-100 mt-1">
                {session.topic}
              </h2>
            </div>

            {session.error && (
              <ErrorState
                compact
                error={session.error}
                onRetry={
                  canRetrySession
                    ? () => retryFromStage(session.failed_stage || null)
                    : undefined
                }
                retryLabel={retrying ? 'Retrying...' : 'Retry Failed Stage'}
              />
            )}

            <ProgressTracker
              stages={session.stages}
              sessionStatus={session.status}
              streamMode={streamMode}
            />

            <section aria-label="Agent Execution Cards" className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {STAGES.map((stageKey) => (
                <AgentCard
                  key={stageKey}
                  stageKey={stageKey}
                  stageData={session.stages?.[stageKey]}
                  defaultExpanded={preferences.autoExpandAgentOutputs}
                  isBusy={retrying || session.status === 'running'}
                  onRetryStage={(stage) => retryFromStage(stage)}
                  onContinueWithoutReader={
                    stageKey === 'reader' && session.results?.search_result
                      ? () => retryFromStage('writer')
                      : undefined
                  }
                />
              ))}
            </section>

            {!session.results?.report &&
              Array.isArray(session.results?.images) &&
              session.results.images.length > 0 && (
                <VisualGallery images={session.results.images} />
              )}

            {session.results?.report && (
              <ReportViewer
                session={session}
                isBusy={retrying || session.status === 'running'}
                onRetryCritic={() => retryFromStage('critic')}
              />
            )}
          </>
        ) : null}
      </div>
    </div>
  )
}
