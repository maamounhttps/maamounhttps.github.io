import { MAX_FILE_SIZE } from '../library/fileCheck'
import { buildPdf, type JpegPage } from './buildPdf'
import { layout, NO_CROP, type Crop, type Rotation } from './geometry'
import { findWarnings, type PhotoWarning } from './quality'

export const MAX_PAGES = 30

export interface PhotoPage {
  id: string
  /** The photo as it was taken. The browser keeps it on disk, not in memory. */
  file: File
  rotation: Rotation
  crop: Crop
  warnings: PhotoWarning[]
  /** A small copy, already turned the right way, and its temporary address. */
  small: Blob
  smallUrl: string
}

/** Reads a new photo. Fails if the browser does not know the format, for example HEIC. */
export async function readPhoto(file: File): Promise<PhotoPage> {
  const bitmap = await createImageBitmap(file)
  try {
    const canvas = draw(bitmap, 0, NO_CROP, 800)
    const pixels = context(canvas).getImageData(0, 0, canvas.width, canvas.height)
    const small = await toJpeg(canvas, 0.7)
    return {
      id: crypto.randomUUID(),
      file,
      rotation: 0,
      crop: NO_CROP,
      warnings: findWarnings(pixels, bitmap),
      small,
      smallUrl: URL.createObjectURL(small),
    }
  } finally {
    bitmap.close() // frees the memory now: a phone photo uses about 50 MB once opened
  }
}

/** Turns the small copy by a quarter turn. */
export async function turnSmall(small: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(small)
  try {
    return await toJpeg(draw(bitmap, 90, NO_CROP, 800), 0.7)
  } finally {
    bitmap.close()
  }
}

/** Builds the PDF, with smaller images if there are many pages or if the result is too big. */
export async function photosToPdf(
  pages: PhotoPage[],
  onPage: (done: number) => void,
): Promise<Blob> {
  const settings = [
    { maxSide: 1700, quality: 0.72 },
    { maxSide: 1400, quality: 0.6 },
    { maxSide: 1100, quality: 0.5 },
  ]
  let pdf: Blob | null = null
  for (const { maxSide, quality } of settings.slice(pages.length > 10 ? 1 : 0)) {
    const jpegs: JpegPage[] = []
    // One after the other: several large photos open together can crash a cheap phone.
    for (const page of pages) {
      const bitmap = await createImageBitmap(page.file)
      try {
        const canvas = draw(bitmap, page.rotation, page.crop, maxSide)
        const jpeg = await toJpeg(canvas, quality)
        jpegs.push({ jpeg, width: canvas.width, height: canvas.height })
      } finally {
        bitmap.close()
      }
      onPage(jpegs.length)
    }
    pdf = buildPdf(jpegs)
    if (pdf.size <= MAX_FILE_SIZE / 2) break
  }
  if (!pdf) throw new Error('No page')
  return pdf
}

function draw(
  bitmap: ImageBitmap,
  rotation: Rotation,
  crop: Crop,
  maxSide: number,
): HTMLCanvasElement {
  const box = layout(bitmap.width, bitmap.height, rotation, crop, maxSide)
  const canvas = document.createElement('canvas')
  canvas.width = box.outWidth
  canvas.height = box.outHeight
  const pen = context(canvas)
  pen.fillStyle = '#fff' // a transparent image would become black in a JPEG
  pen.fillRect(0, 0, canvas.width, canvas.height)
  pen.imageSmoothingQuality = 'high'
  // Read from the last line to the first: centre the photo, turn it, cut it, shrink it.
  pen.scale(box.scale, box.scale)
  pen.translate(box.shownWidth / 2 - box.x, box.shownHeight / 2 - box.y)
  pen.rotate((rotation * Math.PI) / 180)
  pen.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2)
  return canvas
}

function context(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const pen = canvas.getContext('2d')
  if (!pen) throw new Error('This browser cannot edit images')
  return pen
}

function toJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Could not compress the photo'))),
      'image/jpeg',
      quality,
    )
  })
}
