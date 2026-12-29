import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'

// This file is heavy. Always load it with import('./pdf'), only when a PDF must be read.
GlobalWorkerOptions.workerSrc = workerUrl

const assets = `${window.location.origin}${import.meta.env.BASE_URL}pdfjs/`

export async function openPdf(file: Blob): Promise<PDFDocumentProxy> {
  return getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    // Needed by some scanned images and by PDFs that do not contain their fonts.
    wasmUrl: `${assets}wasm/`,
    standardFontDataUrl: `${assets}standard_fonts/`,
  }).promise
}

export type { PDFDocumentProxy }
