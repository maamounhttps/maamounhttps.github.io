import { useEffect, useRef, useState } from 'react'
import { useI18n } from '../i18n/useI18n'
import { openPdf, type PDFDocumentProxy } from '../library/pdf'
import { StatusMessage } from './StatusMessage'

const ZOOMS = [1, 1.5, 2, 3]

/** Draws one page at a time: a cheap phone does not have the memory for a whole document. */
export default function PdfPreview({ file }: { file: Blob }) {
  const { t } = useI18n()
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null)
  const [page, setPage] = useState(1)
  const [zoom, setZoom] = useState(1)
  const [failed, setFailed] = useState(false)
  const frame = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let active = true
    let opened: PDFDocumentProxy | null = null
    openPdf(file).then(
      (document) => {
        opened = document
        if (active) setPdf(document)
        else void document.loadingTask.destroy()
      },
      () => {
        if (active) setFailed(true)
      },
    )
    return () => {
      active = false
      void opened?.loadingTask.destroy()
    }
  }, [file])

  useEffect(() => {
    if (!pdf) return
    let active = true
    let stop = () => {}

    async function draw(document: PDFDocumentProxy) {
      const pdfPage = await document.getPage(page)
      const box = frame.current
      if (!active || !box) return

      // Fit the width of the screen, then apply the zoom. More than 2 pixels per point
      // would use a lot of memory for a difference that nobody sees.
      const width = box.clientWidth * zoom
      const density = Math.min(window.devicePixelRatio, 2)
      const natural = pdfPage.getViewport({ scale: 1 })
      const viewport = pdfPage.getViewport({ scale: (width / natural.width) * density })

      const canvas = window.document.createElement('canvas')
      canvas.width = Math.floor(viewport.width)
      canvas.height = Math.floor(viewport.height)
      canvas.style.width = `${width}px`
      const task = pdfPage.render({ canvas, viewport })
      stop = () => task.cancel()
      await task.promise
      // Show the page only when it is complete, so there is no white flash.
      if (active) box.replaceChildren(canvas)
    }

    draw(pdf).catch(() => {
      if (active) setFailed(true)
    })
    return () => {
      active = false
      stop()
    }
  }, [pdf, page, zoom])

  if (failed) return <StatusMessage kind="error" text={t('preview.error')} />
  if (!pdf) {
    return (
      <p role="status" className="muted">
        {t('loading')}
      </p>
    )
  }

  const nextZoom = ZOOMS[(ZOOMS.indexOf(zoom) + 1) % ZOOMS.length] ?? 1
  return (
    <section className="preview" aria-label={t('preview.label')}>
      <div className="preview-bar">
        <button
          type="button"
          className="button-quiet"
          disabled={page === 1}
          onClick={() => setPage(page - 1)}
        >
          {t('preview.previous')}
        </button>
        <span role="status">
          {t('preview.page', { page: String(page), total: String(pdf.numPages) })}
        </span>
        <button
          type="button"
          className="button-quiet"
          disabled={page === pdf.numPages}
          onClick={() => setPage(page + 1)}
        >
          {t('preview.next')}
        </button>
        <button type="button" className="button-quiet" onClick={() => setZoom(nextZoom)}>
          {t('preview.zoom', { percent: String(zoom * 100) })}
        </button>
      </div>
      {/* tabIndex: a zoomed page can be scrolled with the keyboard. */}
      <div className="preview-page" ref={frame} tabIndex={0} role="img" aria-label={t('preview.page', { page: String(page), total: String(pdf.numPages) })} />
    </section>
  )
}
