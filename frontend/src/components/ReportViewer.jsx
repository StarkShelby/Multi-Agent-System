import { useMemo, useState } from 'react'
import {
  AlertCircle,
  Award,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Printer,
  RotateCcw,
  ThumbsUp,
} from 'lucide-react'
import { formatRelativeDate } from '../utils/errorHandler'
import { VisualGallery } from './VisualGallery'

function SafeTextBlock({ text }) {
  if (!text) return null
  const paragraphs = text.split(/\n{2,}/)
  return (
    <div className="space-y-3 text-sm sm:text-[15px] text-zinc-300 leading-relaxed">
      {paragraphs.map((para, i) => {
        const lines = para.split('\n').filter((l) => l.trim().length > 0)
        const isBulletList =
          lines.length > 0 && lines.every((l) => /^(\s*[-*•]|\s*\d+[.)])\s+/.test(l))

        if (isBulletList) {
          return (
            <ul key={i} className="space-y-2 pl-4 list-disc marker:text-indigo-400">
              {lines.map((line, j) => (
                <li key={j} className="pl-1">
                  {line.replace(/^(\s*[-*•]|\s*\d+[.)])\s+/, '')}
                </li>
              ))}
            </ul>
          )
        }

        return (
          <p key={i} className="whitespace-pre-line">
            {para}
          </p>
        )
      })}
    </div>
  )
}

function CollapsibleSection({ title, isOpen, onToggle, children, badge }) {
  return (
    <section className="rounded-2xl border border-white/[0.07] bg-[#14161c] print-surface overflow-hidden">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={isOpen}
        className="w-full px-5 py-4 flex items-center justify-between gap-3 text-left hover:bg-white/[0.02] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
      >
        <div className="flex items-center gap-2.5">
          <h3 className="text-sm sm:text-base font-semibold text-zinc-100">{title}</h3>
          {badge}
        </div>
        <span className="no-print text-zinc-400">
          {isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </span>
      </button>
      {isOpen && (
        <div className="px-5 pb-5 pt-1 border-t border-white/[0.05]">{children}</div>
      )}
    </section>
  )
}

export function ReportViewer({
  session,
  onRetryCritic,
  isBusy = false,
}) {
  const results = session?.results || {}
  const rawReport = results.report
  const parsedReport = results.parsed_report
  const parsedCritic = results.parsed_critic
  const rawFeedback = results.feedback
  const criticStage = session?.stages?.critic

  const [copied, setCopied] = useState(false)
  const [openSections, setOpenSections] = useState({
    introduction: true,
    key_findings: true,
    conclusion: true,
    sources: true,
    raw: true,
  })

  const hasStructuredSections = Boolean(
    parsedReport &&
      (parsedReport.introduction ||
        parsedReport.key_findings ||
        parsedReport.conclusion)
  )

  const sources = useMemo(() => {
    if (Array.isArray(parsedReport?.sources)) return parsedReport.sources
    return []
  }, [parsedReport])

  if (!rawReport) {
    return null
  }

  const allExpanded = Object.values(openSections).every(Boolean)

  const toggleAll = () => {
    const next = !allExpanded
    setOpenSections({
      introduction: next,
      key_findings: next,
      conclusion: next,
      sources: next,
      raw: next,
    })
  }

  const toggleSection = (key) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }))
  }

  const buildMarkdownExport = () => {
    const lines = [
      `# ${session.topic}`,
      '',
      `_Generated: ${formatRelativeDate(session.completed_at || session.updated_at)}_`,
      '',
      rawReport.trim(),
    ]
    if (rawFeedback) {
      lines.push('', '---', '', '## Critic Evaluation', '', rawFeedback.trim())
    }
    return lines.join('\n')
  }

  const handleCopyReport = async () => {
    try {
      await navigator.clipboard.writeText(buildMarkdownExport())
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // Clipboard API unavailable
    }
  }

  const handleDownloadMarkdown = () => {
    const blob = new Blob([buildMarkdownExport()], {
      type: 'text/markdown;charset=utf-8',
    })
    const url = URL.createObjectURL(blob)
    const slug = (session.topic || 'research-report')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 60)
    const a = document.createElement('a')
    a.href = url
    a.download = `${slug || 'research-report'}.md`
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  }

  const score = parsedCritic?.score ?? session?.critic_score
  const maxScore = parsedCritic?.max_score || 10

  return (
    <div className="space-y-6">
      {/* Report Header & Actions */}
      <div className="rounded-2xl border border-white/[0.08] bg-gradient-to-br from-[#14161c] to-[#101218] p-5 sm:p-6 print-surface">
        <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 text-xs font-medium text-indigo-300">
              <FileText className="w-3.5 h-3.5" />
              <span>Research Report</span>
            </div>
            <h2 className="text-xl sm:text-2xl font-semibold tracking-tight text-zinc-100">
              {session.topic}
            </h2>
            <p className="text-xs text-zinc-400">
              Generated {formatRelativeDate(session.completed_at || session.updated_at)}
            </p>
          </div>

          <div className="no-print flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopyReport}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-white/10 bg-zinc-900 hover:bg-zinc-800 text-xs font-medium text-zinc-200 transition-colors"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span className="text-emerald-300">Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy Report</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleDownloadMarkdown}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-white/10 bg-zinc-900 hover:bg-zinc-800 text-xs font-medium text-zinc-200 transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download .md</span>
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-white/10 bg-zinc-900 hover:bg-zinc-800 text-xs font-medium text-zinc-200 transition-colors"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print</span>
            </button>

            <button
              type="button"
              onClick={toggleAll}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-white/10 bg-zinc-900 hover:bg-zinc-800 text-xs font-medium text-zinc-300 transition-colors"
            >
              {allExpanded ? 'Collapse All' : 'Expand All'}
            </button>
          </div>
        </div>
      </div>

      {/* Report Body + Critic Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 items-start">
        <div className="xl:col-span-2 space-y-4">
          {hasStructuredSections ? (
            <>
              {parsedReport.introduction && (
                <CollapsibleSection
                  title="Introduction"
                  isOpen={openSections.introduction}
                  onToggle={() => toggleSection('introduction')}
                >
                  <SafeTextBlock text={parsedReport.introduction} />
                </CollapsibleSection>
              )}

              {parsedReport.key_findings && (
                <CollapsibleSection
                  title="Key Findings"
                  isOpen={openSections.key_findings}
                  onToggle={() => toggleSection('key_findings')}
                >
                  <SafeTextBlock text={parsedReport.key_findings} />
                </CollapsibleSection>
              )}

              {parsedReport.conclusion && (
                <CollapsibleSection
                  title="Conclusion"
                  isOpen={openSections.conclusion}
                  onToggle={() => toggleSection('conclusion')}
                >
                  <SafeTextBlock text={parsedReport.conclusion} />
                </CollapsibleSection>
              )}
            </>
          ) : (
            <CollapsibleSection
              title="Generated Report"
              isOpen={openSections.raw}
              onToggle={() => toggleSection('raw')}
            >
              <SafeTextBlock text={rawReport} />
            </CollapsibleSection>
          )}

          {/* Visual References (real images returned for the topic) */}
          {Array.isArray(results.images) && results.images.length > 0 && (
            <VisualGallery images={results.images} />
          )}

          {/* Sources */}
          <CollapsibleSection
            title="Sources"
            isOpen={openSections.sources}
            onToggle={() => toggleSection('sources')}
            badge={
              <span className="px-2 py-0.5 rounded-full text-[11px] font-mono bg-zinc-800 text-zinc-300">
                {sources.length}
              </span>
            }
          >
            {sources.length > 0 ? (
              <ul className="space-y-2.5 pt-2">
                {sources.map((src, idx) => (
                  <li key={`${src.url}-${idx}`}>
                    <a
                      href={src.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="group flex items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-[#0f1014] hover:border-indigo-500/35 px-3.5 py-2.5 transition-colors"
                    >
                      <div className="min-w-0">
                        {src.title && (
                          <p className="text-xs font-medium text-zinc-200 group-hover:text-indigo-300 truncate">
                            {src.title}
                          </p>
                        )}
                        <p className="text-xs font-mono text-zinc-400 truncate">
                          {src.url}
                        </p>
                      </div>
                      <ExternalLink className="w-3.5 h-3.5 text-zinc-500 group-hover:text-indigo-300 shrink-0" />
                    </a>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-zinc-400 pt-2">
                No explicit URLs were listed in the Writer Agent&apos;s report output. Check the Search Agent output above to inspect retrieved links.
              </p>
            )}
          </CollapsibleSection>
        </div>

        {/* Critic Evaluation Sidebar */}
        <aside className="space-y-4">
          {criticStage?.status === 'failed' && !rawFeedback ? (
            <div className="rounded-2xl border border-rose-500/25 bg-[#171317] p-5 space-y-3">
              <div className="flex items-center gap-2 text-rose-300 text-sm font-semibold">
                <AlertCircle className="w-4 h-4" />
                <span>Critic Evaluation Unavailable</span>
              </div>
              <p className="text-xs text-zinc-300 leading-relaxed">
                {criticStage.error?.message ||
                  'Critic Agent failed after report generation. Your report was preserved.'}
              </p>
              {onRetryCritic && criticStage.error?.retryable !== false && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={onRetryCritic}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 disabled:opacity-50 text-white text-xs font-medium transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Retry Critic Review
                </button>
              )}
            </div>
          ) : (rawFeedback || parsedCritic) ? (
            <div className="rounded-2xl border border-white/[0.08] bg-[#14161c] p-5 space-y-5 print-surface">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Award className="w-4 h-4 text-indigo-400" />
                  <h3 className="text-sm font-semibold text-zinc-100">
                    Critic Evaluation
                  </h3>
                </div>
                {typeof score === 'number' && (
                  <div className="px-3 py-1 rounded-xl border border-indigo-500/30 bg-indigo-500/15 text-indigo-200 font-mono text-sm font-semibold tabular-nums">
                    {score} / {maxScore}
                  </div>
                )}
              </div>

              {parsedCritic?.verdict && (
                <div className="rounded-xl border border-white/[0.06] bg-[#0f1014] p-3.5">
                  <p className="text-[11px] uppercase tracking-wider font-medium text-zinc-500 mb-1">
                    Final Verdict
                  </p>
                  <p className="text-xs sm:text-sm text-zinc-200 leading-relaxed">
                    {parsedCritic.verdict}
                  </p>
                </div>
              )}

              {parsedCritic?.strengths?.length > 0 && (
                <div className="space-y-2">
                  <h4 className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
                    <ThumbsUp className="w-3.5 h-3.5" />
                    <span>Strengths</span>
                  </h4>
                  <ul className="space-y-1.5 text-xs text-zinc-300 leading-relaxed">
                    {parsedCritic.strengths.map((item, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span className="text-emerald-400 mt-1">•</span>
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {parsedCritic?.areas_to_improve?.length > 0 && (
                <div className="space-y-2">
                  <h4 className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-300">
                    <AlertCircle className="w-3.5 h-3.5" />
                    <span>Areas to Improve</span>
                  </h4>
                  <ul className="space-y-1.5 text-xs text-zinc-300 leading-relaxed">
                    {parsedCritic.areas_to_improve.map((item, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span className="text-amber-400 mt-1">•</span>
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {!parsedCritic?.strengths?.length &&
                !parsedCritic?.areas_to_improve?.length &&
                rawFeedback && (
                  <SafeTextBlock text={rawFeedback} />
                )}
            </div>
          ) : null}
        </aside>
      </div>
    </div>
  )
}
