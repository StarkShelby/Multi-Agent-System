import { useEffect, useMemo, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { AlertCircle, Award, Check, Copy, Download, ExternalLink, Eye, FileText, Image as ImageIcon, Maximize2, PanelLeft, Printer, RotateCcw, ThumbsUp, X } from 'lucide-react'
import { formatRelativeDate } from '../utils/errorHandler'

const slugify = (value = '') => value.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'section'

function splitArticle(markdown = '') {
  const sections = []; let current = { title: 'Report', content: [] }
  markdown.split('\n').forEach((line) => {
    const match = /^(#{1,3})\s+(.+?)\s*$/.exec(line)
    if (match) { if (current.content.join('\n').trim()) sections.push(current); current = { title: match[2].replace(/#+\s*$/, ''), content: [] } } else current.content.push(line)
  })
  if (current.content.join('\n').trim()) sections.push(current)
  return sections.filter((section) => !/^(sources?|references?|citations?)$/i.test(section.title))
}

function takeaways(text = '') { return text.split('\n').map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim()).filter(Boolean).slice(0, 4) }

function ReportImage({ image, onExpand, className = 'my-8' }) {
  const [failed, setFailed] = useState(false); const imageUrl = image.image_url || image.url
  if (!imageUrl || failed) return null
  const alt = image.alt_text || image.title || image.description || 'Research visual'; const sourceUrl = image.source_url
  return <figure className={`${className} overflow-hidden rounded-2xl border border-white/[0.08] bg-[#101217] print-surface`}><button type="button" onClick={() => onExpand(image)} className="group relative block w-full overflow-hidden bg-zinc-950 text-left" aria-label={`Expand image: ${alt}`}><img src={imageUrl} alt={alt} loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} className="max-h-[520px] w-full object-cover transition-transform duration-500 group-hover:scale-[1.015]" /><span className="no-print absolute right-3 top-3 rounded-lg bg-black/70 p-2 text-zinc-100 opacity-0 transition-opacity group-hover:opacity-100"><Maximize2 className="h-4 w-4" /></span></button><figcaption className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-start sm:justify-between"><div className="min-w-0"><p className="text-sm text-zinc-200">{image.caption || image.description || image.title}</p>{image.source_name && <p className="mt-1 text-xs text-zinc-500">Image source: {image.source_name}</p>}</div>{sourceUrl && <a href={sourceUrl} target="_blank" rel="noopener noreferrer" className="no-print inline-flex shrink-0 items-center gap-1 text-xs text-indigo-300 hover:text-indigo-200"><span>View source</span><ExternalLink className="h-3.5 w-3.5" /></a>}</figcaption></figure>
}

function MarkdownArticle({ content, images, onExpand }) {
  const sectionImages = images.filter((image) => !image.is_related_visual)
  const relatedVisuals = images.filter((image) => image.is_related_visual)
  return <><ReactMarkdown remarkPlugins={[remarkGfm]} components={{
    h1: ({ children }) => <h1 className="article-h1">{children}</h1>, h2: ({ children }) => <h2 id={slugify(String(children))} className="article-h2 scroll-mt-24">{children}</h2>, h3: ({ children }) => <h3 id={slugify(String(children))} className="article-h3 scroll-mt-24">{children}</h3>, p: ({ children }) => <p className="article-p">{children}</p>, ul: ({ children }) => <ul className="article-list">{children}</ul>, ol: ({ children }) => <ol className="article-list list-decimal">{children}</ol>, blockquote: ({ children }) => <blockquote className="article-quote">{children}</blockquote>, a: ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer" className="text-indigo-300 underline decoration-indigo-400/40 underline-offset-4 hover:text-indigo-200">{children}</a>, table: ({ children }) => <div className="article-table"><table>{children}</table></div>, code: ({ inline, children }) => inline ? <code className="rounded bg-white/[0.08] px-1.5 py-0.5 text-[.88em] text-indigo-200">{children}</code> : <code>{children}</code>,
  }}>{content}</ReactMarkdown>{sectionImages.map((image, index) => <ReportImage image={image} onExpand={onExpand} key={`section-${image.image_url || image.url}-${index}`} />)}{relatedVisuals.length > 0 && <div className="mt-8 border-t border-white/[0.08] pt-5"><p className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-[.14em] text-cyan-300"><ImageIcon className="h-4 w-4" />Related visuals</p><p className="mb-4 text-xs leading-relaxed text-zinc-500">Topic-related images to help illustrate this report.</p><div className="grid gap-4 sm:grid-cols-2">{relatedVisuals.map((image, index) => <ReportImage image={image} onExpand={onExpand} className="my-0" key={`related-${image.image_url || image.url}-${index}`} />)}</div></div>}</>
}

function CriticList({ icon, title, color, items = [] }) { if (!items.length) return null; return <div className="mt-5"><p className={`flex items-center gap-1.5 text-xs font-semibold ${color}`}>{icon}{title}</p><ul className="mt-2 space-y-2 text-sm leading-relaxed text-zinc-300">{items.map((item, index) => <li key={index}>• {item}</li>)}</ul></div> }
function CriticPanel({ parsedCritic, rawFeedback, criticStage, onRetryCritic, isBusy, visible }) {
  if (!visible) return null
  if (criticStage?.status === 'failed' && !rawFeedback) return <aside className="rounded-2xl border border-rose-500/25 bg-[#171317] p-5"><p className="font-semibold text-rose-300">Critic evaluation unavailable</p><p className="mt-2 text-sm text-zinc-300">{criticStage.error?.message || 'Your report was preserved.'}</p>{onRetryCritic && <button type="button" disabled={isBusy} onClick={onRetryCritic} className="mt-4 inline-flex items-center gap-2 rounded-xl bg-rose-500 px-3 py-2 text-xs font-medium text-white"><RotateCcw className="h-3.5 w-3.5" />Retry review</button>}</aside>
  if (!rawFeedback && !parsedCritic) return null
  return <aside className="rounded-2xl border border-white/[0.08] bg-[#14161c] p-5 print-surface xl:sticky xl:top-6"><div className="flex items-center justify-between gap-3"><div className="flex items-center gap-2"><Award className="h-4 w-4 text-indigo-400" /><h2 className="text-sm font-semibold text-zinc-100">Critic feedback</h2></div>{typeof parsedCritic?.score === 'number' && <span className="rounded-lg border border-indigo-500/30 bg-indigo-500/15 px-2.5 py-1 font-mono text-sm text-indigo-200">{parsedCritic.score}/{parsedCritic.max_score || 10}</span>}</div>{parsedCritic?.verdict && <p className="mt-4 border-l-2 border-indigo-400 pl-3 text-sm leading-relaxed text-zinc-200">{parsedCritic.verdict}</p>}<CriticList icon={<ThumbsUp className="h-3.5 w-3.5" />} title="Strengths" color="text-emerald-300" items={parsedCritic?.strengths} /><CriticList icon={<AlertCircle className="h-3.5 w-3.5" />} title="Areas to improve" color="text-amber-300" items={parsedCritic?.areas_to_improve} />{!parsedCritic?.strengths?.length && rawFeedback && <p className="mt-4 whitespace-pre-line text-sm leading-relaxed text-zinc-300">{rawFeedback}</p>}</aside>
}

export function ReportViewer({ session, onRetryCritic, isBusy = false }) {
  const results = session?.results || {}; const rawReport = results.report || ''; const parsedReport = results.parsed_report || {}
  const [copied, setCopied] = useState(false); const [wide, setWide] = useState(false); const [showCritic, setShowCritic] = useState(true); const [selectedImage, setSelectedImage] = useState(null); const [activeSection, setActiveSection] = useState('')
  const sections = useMemo(() => splitArticle(rawReport), [rawReport]); const sources = parsedReport.sources || []
  const visualBySection = useMemo(() => {
    const available = (Array.isArray(results.images) ? results.images : []).filter(
      (image) => image && (image.image_url || image.url)
    )
    const sectionKeys = new Set(sections.map((section) => slugify(section.title)))
    const map = sections.reduce((sectionImages, section) => {
      const key = slugify(section.title)
      sectionImages[key] = available.filter(
        (image) =>
          image.related_section &&
          slugify(image.related_section) === key
      )
      return sectionImages
    }, {})
    const unassigned = available
      .filter(
        (image) =>
          !image.related_section ||
          !sectionKeys.has(slugify(image.related_section))
      )
      .map((image) => ({ ...image, is_related_visual: true }))
    const firstSection = sections[0]
    if (firstSection && unassigned.length) {
      const key = slugify(firstSection.title)
      map[key] = [...map[key], ...unassigned]
    }
    return map
  }, [results.images, sections])
  useEffect(() => { const headings = [...document.querySelectorAll('.research-article h2[id], .research-article h3[id]')]; if (!headings.length) return undefined; const observer = new IntersectionObserver((entries) => entries.forEach((entry) => { if (entry.isIntersecting) setActiveSection(entry.target.id) }), { rootMargin: '-18% 0px -72% 0px' }); headings.forEach((heading) => observer.observe(heading)); return () => observer.disconnect() }, [rawReport])
  if (!rawReport) return null
  const exportMarkdown = [`# ${session.topic}`, rawReport.trim(), results.feedback ? `---\n\n## Critic Evaluation\n\n${results.feedback}` : ''].filter(Boolean).join('\n\n'); const copy = async () => { try { await navigator.clipboard.writeText(exportMarkdown); setCopied(true); window.setTimeout(() => setCopied(false), 1800) } catch {} }; const download = () => { const blob = new Blob([exportMarkdown], { type: 'text/markdown;charset=utf-8' }); const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url; link.download = `${slugify(session.topic)}.md`; link.click(); URL.revokeObjectURL(url) }; const summary = parsedReport.introduction || sections[0]?.content?.join('\n') || ''; const findings = takeaways(parsedReport.key_findings || '')
  return <section className="research-publication"><header className="border-b border-white/[0.08] pb-8"><div className="flex flex-wrap items-center justify-between gap-3"><span className="inline-flex items-center gap-2 text-xs font-medium uppercase tracking-[.16em] text-indigo-300"><FileText className="h-3.5 w-3.5" />Research publication</span><div className="no-print flex flex-wrap gap-2"><button onClick={copy} className="article-action">{copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}{copied ? 'Copied' : 'Copy'}</button><button onClick={download} className="article-action"><Download className="h-3.5 w-3.5" />Markdown</button><button onClick={() => window.print()} className="article-action"><Printer className="h-3.5 w-3.5" />Print</button><button onClick={() => setWide(!wide)} className="article-action"><PanelLeft className="h-3.5 w-3.5" />{wide ? 'Standard' : 'Wide'}</button><button onClick={() => setShowCritic(!showCritic)} className="article-action"><Eye className="h-3.5 w-3.5" />{showCritic ? 'Hide critic' : 'Show critic'}</button></div></div><h1 className="mt-5 max-w-4xl text-[34px] font-semibold leading-[1.12] tracking-tight text-zinc-50 sm:text-[38px]">{session.topic}</h1><p className="mt-3 text-sm text-zinc-500">Generated {formatRelativeDate(session.completed_at || session.updated_at)}</p></header><div className={`mt-8 grid gap-8 ${wide ? 'xl:grid-cols-[190px_minmax(0,1fr)_270px]' : 'xl:grid-cols-[180px_minmax(0,800px)_260px]'}`}><nav className="no-print hidden xl:block xl:sticky xl:top-6 xl:self-start" aria-label="Table of contents"><p className="mb-3 text-xs font-semibold uppercase tracking-wider text-zinc-500">On this page</p><div className="border-l border-white/[0.08]">{sections.map((section) => <a key={section.title} href={`#${slugify(section.title)}`} className={`block border-l -ml-px px-3 py-1.5 text-sm transition-colors ${activeSection === slugify(section.title) ? 'border-indigo-400 text-indigo-200' : 'border-transparent text-zinc-500 hover:text-zinc-200'}`}>{section.title}</a>)}</div></nav><article className="research-article min-w-0"><section className="mb-10 rounded-2xl border border-indigo-500/20 bg-indigo-500/[0.06] p-5 sm:p-6"><p className="text-xs font-semibold uppercase tracking-[.15em] text-indigo-300">Executive summary</p><div className="article-summary mt-3"><ReactMarkdown remarkPlugins={[remarkGfm]}>{summary}</ReactMarkdown></div>{findings.length > 0 && <div className="mt-5 border-t border-indigo-400/15 pt-4"><p className="text-xs font-semibold uppercase tracking-[.15em] text-indigo-300">Key takeaways</p><ul className="mt-3 space-y-2 text-sm leading-relaxed text-zinc-300">{findings.map((finding, index) => <li key={index}>• {finding}</li>)}</ul></div>}</section>{sections.map((section) => <section key={`${section.title}-${section.content.length}`}><h2 id={slugify(section.title)} className="article-h2 scroll-mt-24">{section.title}</h2><MarkdownArticle content={section.content.join('\n')} images={visualBySection[slugify(section.title)] || []} onExpand={setSelectedImage} /></section>)}<section id="references" className="mt-12 border-t border-white/[0.08] pt-7"><h2 className="article-h2">References</h2>{sources.length ? <ol className="space-y-3">{sources.map((source, index) => <li key={`${source.url}-${index}`} className="text-sm leading-relaxed"><a href={source.url} target="_blank" rel="noopener noreferrer" className="text-indigo-300 hover:text-indigo-200">{source.title || source.url}</a><span className="ml-2 break-all text-xs text-zinc-500">{source.url}</span></li>)}</ol> : <p className="article-p text-zinc-500">No explicit source URLs were included in this report.</p>}</section></article><CriticPanel parsedCritic={results.parsed_critic} rawFeedback={results.feedback} criticStage={session.stages?.critic} onRetryCritic={onRetryCritic} isBusy={isBusy} visible={showCritic} /></div>{selectedImage && <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4" onClick={() => setSelectedImage(null)}><div className="max-h-[90vh] max-w-5xl overflow-auto rounded-2xl border border-white/10 bg-[#101217]" onClick={(event) => event.stopPropagation()}><div className="flex items-center justify-between border-b border-white/[0.08] px-4 py-3"><p className="text-sm text-zinc-200">{selectedImage.caption || selectedImage.title || 'Research visual'}</p><button onClick={() => setSelectedImage(null)} className="p-1 text-zinc-300"><X className="h-5 w-5" /></button></div><img src={selectedImage.image_url || selectedImage.url} alt={selectedImage.alt_text || selectedImage.title || 'Research visual'} className="max-h-[72vh] w-full object-contain" /></div></div>}</section>
}
