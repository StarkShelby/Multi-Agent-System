import { useEffect, useState } from 'react'
import { ExternalLink, Image as ImageIcon, Maximize2, X } from 'lucide-react'

export function VisualGallery({ images = [] }) {
  const [brokenUrls, setBrokenUrls] = useState(() => new Set())
  const [selectedImage, setSelectedImage] = useState(null)

  useEffect(() => {
    if (!selectedImage) return undefined
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setSelectedImage(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [selectedImage])

  const validImages = (images || []).filter(
    (img) => img && img.url && !brokenUrls.has(img.url)
  )

  if (validImages.length === 0) {
    return null
  }

  const handleImageError = (url) => {
    setBrokenUrls((prev) => {
      const next = new Set(prev)
      next.add(url)
      return next
    })
  }

  return (
    <>
      <section
        aria-label="Visual References"
        className="rounded-2xl border border-white/[0.07] bg-[#14161c] p-5 space-y-4 print-surface"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ImageIcon className="w-4 h-4 text-cyan-400" />
            <h3 className="text-sm sm:text-base font-semibold text-zinc-100">
              Visual References
            </h3>
          </div>
          <span className="px-2 py-0.5 rounded-full text-[11px] font-mono bg-zinc-800 text-zinc-300">
            {validImages.length}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {validImages.map((img, idx) => (
            <figure
              key={`${img.url}-${idx}`}
              className="group rounded-xl border border-white/[0.07] bg-[#0f1014] overflow-hidden flex flex-col"
            >
              <button
                type="button"
                onClick={() => setSelectedImage(img)}
                aria-label={`Inspect image: ${img.title || img.description || 'Visual reference'}`}
                className="relative aspect-[16/10] w-full bg-zinc-950 overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
              >
                <img
                  src={img.url}
                  alt={img.title || img.description || `Research visual ${idx + 1}`}
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  onError={() => handleImageError(img.url)}
                  className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                />
                <span className="no-print absolute top-2 right-2 p-1.5 rounded-lg bg-black/65 text-zinc-200 opacity-0 group-hover:opacity-100 transition-opacity">
                  <Maximize2 className="w-3.5 h-3.5" />
                </span>
              </button>

              {(img.title || img.description) && (
                <figcaption className="p-3 space-y-1 flex-1 flex flex-col justify-between">
                  <div>
                    {img.title && (
                      <p className="text-xs font-medium text-zinc-200 line-clamp-1">
                        {img.title}
                      </p>
                    )}
                    {img.description && (
                      <p className="text-[11px] text-zinc-400 line-clamp-2 mt-0.5 leading-relaxed">
                        {img.description}
                      </p>
                    )}
                  </div>
                  <a
                    href={img.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="no-print inline-flex items-center gap-1 text-[11px] text-indigo-300 hover:text-indigo-200 pt-1.5"
                  >
                    <span>Open original</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </figcaption>
              )}
            </figure>
          ))}
        </div>
      </section>

      {/* Lightbox Modal */}
      {selectedImage && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Visual reference preview"
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setSelectedImage(null)}
        >
          <div
            className="max-w-4xl w-full rounded-2xl border border-white/10 bg-[#101217] overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-white/[0.07]">
              <p className="text-xs sm:text-sm font-medium text-zinc-100 truncate">
                {selectedImage.title || 'Visual Reference'}
              </p>
              <button
                type="button"
                onClick={() => setSelectedImage(null)}
                aria-label="Close image preview"
                className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.08]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="bg-black flex items-center justify-center max-h-[70vh] overflow-hidden">
              <img
                src={selectedImage.url}
                alt={selectedImage.title || selectedImage.description || 'Expanded visual'}
                referrerPolicy="no-referrer"
                className="max-h-[70vh] w-auto object-contain"
              />
            </div>
            {selectedImage.description && (
              <div className="px-4 py-3 border-t border-white/[0.07] flex items-start justify-between gap-4">
                <p className="text-xs text-zinc-300 leading-relaxed">
                  {selectedImage.description}
                </p>
                <a
                  href={selectedImage.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="shrink-0 inline-flex items-center gap-1 text-xs text-indigo-300 hover:text-indigo-200"
                >
                  <span>Source</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  )
}
