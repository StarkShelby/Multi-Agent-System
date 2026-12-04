import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  Bookmark,
  BookmarkCheck,
  Clock,
  ExternalLink,
  History as HistoryIcon,
  RotateCcw,
  Search,
  Trash2,
} from 'lucide-react'
import { Header } from '../components/Header'
import { ErrorState } from '../components/ErrorState'
import { LoadingSkeleton } from '../components/LoadingState'
import { useResearchHistory } from '../hooks/useResearch'
import { researchApi } from '../services/api'
import { formatRelativeDate, normalizeApiError } from '../utils/errorHandler'

function StatusBadge({ status }) {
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

export function HistoryPage({
  savedOnly = false,
  healthStatus,
  onOpenSidebar,
  onRefreshHealth,
}) {
  const navigate = useNavigate()
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [confirmDeleteId, setConfirmDeleteId] = useState(null)
  const [actionError, setActionError] = useState(null)
  const [busyId, setBusyId] = useState(null)

  const {
    items,
    total,
    loading,
    error,
    refresh,
    toggleSaved,
    deleteSession,
  } = useResearchHistory({
    limit: 100,
    savedOnly,
    status: statusFilter,
    query: searchQuery,
  })

  const handleToggleSaved = async (item) => {
    setActionError(null)
    try {
      await toggleSaved(item.id, !item.is_saved)
      if (savedOnly && item.is_saved) {
        refresh()
      }
    } catch (err) {
      setActionError(normalizeApiError(err, 'Failed to update saved state.'))
    }
  }

  const handleDelete = async (sessionId) => {
    setBusyId(sessionId)
    setActionError(null)
    try {
      await deleteSession(sessionId)
      setConfirmDeleteId(null)
    } catch (err) {
      setActionError(normalizeApiError(err, 'Failed to delete session.'))
    } finally {
      setBusyId(null)
    }
  }

  const handleRetry = async (item) => {
    setBusyId(item.id)
    setActionError(null)
    try {
      await researchApi.retryResearch(item.id, item.failed_stage || null)
      navigate(`/research/${item.id}`)
    } catch (err) {
      setActionError(normalizeApiError(err, 'Unable to retry this research session.'))
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="min-h-full flex flex-col">
      <Header
        title={savedOnly ? 'Saved Reports' : 'Research History'}
        description={
          savedOnly
            ? 'Bookmarked research reports stored in your workspace database'
            : 'All persisted research runs, statuses, and critic evaluations'
        }
        healthStatus={healthStatus}
        onOpenSidebar={onOpenSidebar}
        onNewResearch={() => navigate('/')}
        onRefreshHealth={onRefreshHealth}
      />

      <div className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
        {/* Filters */}
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter by research topic..."
              aria-label="Filter by research topic"
              className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-white/[0.08] bg-[#14161c] text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-indigo-500/60 focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter by completion status"
            className="px-3.5 py-2.5 rounded-xl border border-white/[0.08] bg-[#14161c] text-sm text-zinc-200 focus:outline-none focus:border-indigo-500/60 focus:ring-2 focus:ring-indigo-500/20"
          >
            <option value="">All Statuses</option>
            <option value="completed">Completed</option>
            <option value="partial_failed">Partial Failure</option>
            <option value="failed">Failed</option>
            <option value="running">Running</option>
          </select>
        </div>

        {actionError && (
          <ErrorState
            compact
            error={actionError}
            onRetry={() => setActionError(null)}
            retryLabel="Dismiss"
          />
        )}

        {loading ? (
          <div className="rounded-2xl border border-white/[0.07] bg-[#14161c] p-6">
            <LoadingSkeleton lines={5} />
          </div>
        ) : error ? (
          <ErrorState
            title="Could not load research history"
            error={error}
            onRetry={refresh}
            retryLabel="Retry"
          />
        ) : items.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-white/[0.1] bg-[#101217] p-10 text-center space-y-3">
            <div className="w-11 h-11 rounded-xl bg-zinc-900 border border-white/[0.07] flex items-center justify-center mx-auto text-zinc-400">
              {savedOnly ? <Bookmark className="w-5 h-5" /> : <HistoryIcon className="w-5 h-5" />}
            </div>
            <h3 className="text-sm font-medium text-zinc-200">
              {savedOnly ? 'No saved reports yet' : 'No matching research sessions'}
            </h3>
            <p className="text-xs text-zinc-500 max-w-md mx-auto">
              {savedOnly
                ? 'Bookmark any completed or partial report to keep it pinned here.'
                : 'Start a new research pipeline or clear your current search filter.'}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-xs text-zinc-500">
              Showing {items.length} of {total} session{total === 1 ? '' : 's'}
            </p>

            <div className="divide-y divide-white/[0.06] rounded-2xl border border-white/[0.07] bg-[#14161c] overflow-hidden">
              {items.map((item) => {
                const isConfirming = confirmDeleteId === item.id
                const isBusy = busyId === item.id
                const canRetry =
                  item.status === 'failed' || item.status === 'partial_failed'

                return (
                  <div
                    key={item.id}
                    className="p-4 sm:px-5 sm:py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-white/[0.02] transition-colors"
                  >
                    <div className="min-w-0 space-y-1.5">
                      <Link
                        to={`/research/${item.id}`}
                        className="text-sm sm:text-base font-medium text-zinc-100 hover:text-indigo-300 transition-colors line-clamp-2"
                      >
                        {item.topic}
                      </Link>
                      <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-500">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5" />
                          {formatRelativeDate(item.created_at)}
                        </span>
                        <StatusBadge status={item.status} />
                        {typeof item.critic_score === 'number' && (
                          <span className="font-mono text-indigo-300">
                            Critic: {item.critic_score}/10
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <Link
                        to={`/research/${item.id}`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-white/10 bg-zinc-900 hover:bg-zinc-800 text-xs font-medium text-zinc-200 transition-colors"
                      >
                        <span>View Report</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </Link>

                      {canRetry && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleRetry(item)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-indigo-500/30 bg-indigo-500/10 hover:bg-indigo-500/20 disabled:opacity-50 text-xs font-medium text-indigo-200 transition-colors"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Retry</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => handleToggleSaved(item)}
                        aria-label={item.is_saved ? 'Remove bookmark' : 'Save report'}
                        title={item.is_saved ? 'Saved' : 'Save report'}
                        className={`p-2 rounded-xl border transition-colors ${
                          item.is_saved
                            ? 'border-indigo-500/35 bg-indigo-500/15 text-indigo-300'
                            : 'border-white/10 bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        {item.is_saved ? (
                          <BookmarkCheck className="w-4 h-4" />
                        ) : (
                          <Bookmark className="w-4 h-4" />
                        )}
                      </button>

                      {isConfirming ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleDelete(item.id)}
                            className="px-2.5 py-1.5 rounded-lg bg-rose-500 hover:bg-rose-400 text-white text-xs font-medium transition-colors"
                          >
                            Confirm Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2.5 py-1.5 rounded-lg border border-white/10 bg-zinc-900 text-zinc-300 text-xs"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={item.status === 'running'}
                          onClick={() => setConfirmDeleteId(item.id)}
                          aria-label="Delete research session"
                          title={
                            item.status === 'running'
                              ? 'Cannot delete while running'
                              : 'Delete session'
                          }
                          className="p-2 rounded-xl border border-white/10 bg-zinc-900 hover:border-rose-500/30 hover:text-rose-300 disabled:opacity-40 text-zinc-400 transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
