import { useState } from 'react'
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Loader2,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react'
import { ErrorState } from './ErrorState'

const MIN_LEN = 3
const MAX_LEN = 2000

export function ResearchInput({
  onSubmit,
  isSubmitting = false,
  isOffline = false,
  submitError = null,
  defaultTimeout = 120,
  inputRef = null,
}) {
  const [topic, setTopic] = useState('')
  const [showAdvanced, setShowAdvanced] = useState(false)
  const [stageTimeout, setStageTimeout] = useState(defaultTimeout)
  const [touched, setTouched] = useState(false)

  const trimmed = topic.trim()
  const charCount = trimmed.length

  let validationMessage = null
  if (touched && charCount === 0) {
    validationMessage = 'Please enter a research topic before submitting.'
  } else if (charCount > 0 && charCount < MIN_LEN) {
    validationMessage = `Topic must be at least ${MIN_LEN} characters.`
  } else if (charCount > MAX_LEN) {
    validationMessage = `Topic exceeds the ${MAX_LEN}-character limit.`
  }

  const canSubmit =
    charCount >= MIN_LEN &&
    charCount <= MAX_LEN &&
    !isSubmitting &&
    !isOffline

  const handleSubmit = async (e) => {
    e.preventDefault()
    setTouched(true)
    if (!canSubmit) return
    await onSubmit({
      topic: trimmed,
      maxStageTimeout: stageTimeout,
    })
  }

  const handleKeyDown = (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      handleSubmit(e)
    }
  }

  return (
    <section
      aria-label="Research Prompt"
      className="rounded-2xl border border-white/[0.08] bg-gradient-to-b from-[#14161c] to-[#101217] p-5 sm:p-6 shadow-xl shadow-black/30"
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="research-topic-input"
            className="inline-flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-indigo-300/90"
          >
            <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
            <span>Launch Multi-Agent Pipeline</span>
          </label>
          <span
            className={`text-[11px] font-mono tabular-nums ${
              charCount > MAX_LEN ? 'text-rose-400' : 'text-zinc-500'
            }`}
          >
            {charCount} / {MAX_LEN}
          </span>
        </div>

        <div className="relative">
          <textarea
            ref={inputRef}
            id="research-topic-input"
            rows={4}
            value={topic}
            onChange={(e) => {
              setTopic(e.target.value)
              if (!touched) setTouched(true)
            }}
            onKeyDown={handleKeyDown}
            disabled={isSubmitting}
            placeholder="What would you like to research today?"
            aria-invalid={Boolean(validationMessage)}
            aria-describedby="topic-helper-text"
            className="w-full resize-y min-h-[120px] rounded-xl border border-white/[0.08] bg-[#09090b]/80 px-4 py-3.5 text-sm sm:text-base text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-indigo-500/60 focus:ring-2 focus:ring-indigo-500/20 disabled:opacity-60 transition-all"
          />
        </div>

        {validationMessage && (
          <p id="topic-helper-text" className="text-xs text-rose-400" role="alert">
            {validationMessage}
          </p>
        )}

        {submitError && <ErrorState compact error={submitError} />}

        <div className="pt-1 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              aria-expanded={showAdvanced}
              className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-zinc-200 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 rounded-md px-1.5 py-1"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Pipeline timeout ({stageTimeout}s)</span>
              {showAdvanced ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
            <span className="hidden md:inline text-[11px] text-zinc-500">
              Press <kbd className="px-1.5 py-0.5 rounded bg-zinc-800 border border-white/10 font-mono text-[10px]">⌘/Ctrl + Enter</kbd> to run
            </span>
          </div>

          <button
            type="submit"
            disabled={!canSubmit}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 disabled:bg-zinc-800 disabled:text-zinc-500 disabled:cursor-not-allowed text-white text-sm font-medium transition-all shadow-sm shadow-indigo-500/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Starting Pipeline...</span>
              </>
            ) : (
              <>
                <span>Start Research</span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>
        </div>

        {showAdvanced && (
          <div className="rounded-xl border border-white/[0.06] bg-[#09090b]/60 p-4 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="stage-timeout-select" className="text-zinc-300 font-medium">
                Per-Agent Stage Timeout
              </label>
              <span className="font-mono text-indigo-300">{stageTimeout} seconds</span>
            </div>
            <input
              id="stage-timeout-select"
              type="range"
              min={30}
              max={300}
              step={15}
              value={stageTimeout}
              onChange={(e) => setStageTimeout(Number(e.target.value))}
              className="w-full accent-indigo-500 cursor-pointer"
            />
            <p className="text-[11px] text-zinc-500">
              Applies independently to each stage (Search, Reader, Writer, Critic) to prevent stalled external requests.
            </p>
          </div>
        )}
      </form>
    </section>
  )
}
