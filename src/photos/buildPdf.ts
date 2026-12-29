export interface JpegPage {
  jpeg: Blob
  width: number
  height: number
}

const PAGE_WIDTH = 595 // the width of an A4 page, in points (1/72 inch)

/**
 * Builds a PDF with one photo per page.
 *
 * A PDF is a list of numbered objects, then a table with the position of each object,
 * so that a reader can jump to any page. A JPEG photo can be placed inside as it is.
 * Object 1 is the catalog, object 2 the list of pages, then 3 objects per page:
 * the page, its drawing instructions and its photo.
 */
export function buildPdf(pages: JpegPage[]): Blob {
  const parts: (string | Blob)[] = []
  const positions: number[] = []
  let length = 0

  function add(part: string | Blob) {
    parts.push(part)
    // All our text is plain ASCII, so one character is one byte.
    length += typeof part === 'string' ? part.length : part.size
  }

  function addObject(dictionary: string, stream?: string | Blob) {
    positions.push(length)
    add(`${positions.length} 0 obj\n${dictionary}\n`)
    if (stream !== undefined) {
      add('stream\n')
      add(stream)
      add('\nendstream\n')
    }
    add('endobj\n')
  }

  add('%PDF-1.4\n')
  const pageNumbers = pages.map((_, i) => 3 + i * 3)
  addObject('<< /Type /Catalog /Pages 2 0 R >>')
  addObject(
    `<< /Type /Pages /Count ${pages.length} /Kids [${pageNumbers.map((n) => `${n} 0 R`).join(' ')}] >>`,
  )

  pages.forEach((page, i) => {
    const number = 3 + i * 3
    const height = Math.round((PAGE_WIDTH * page.height) / page.width)
    // "cm" stretches the photo to the page, "Do" draws it.
    const drawing = `${PAGE_WIDTH} 0 0 ${height} 0 0 cm /Photo Do`
    addObject(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${height}] ` +
        `/Contents ${number + 1} 0 R /Resources << /XObject << /Photo ${number + 2} 0 R >> >> >>`,
    )
    addObject(`<< /Length ${drawing.length} >>`, drawing)
    addObject(
      `<< /Type /XObject /Subtype /Image /Width ${page.width} /Height ${page.height} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpeg.size} >>`,
      page.jpeg,
    )
  })

  const tablePosition = length
  const size = positions.length + 1
  // Each line of the table must be exactly 20 bytes long.
  const table = positions.map((position) => `${String(position).padStart(10, '0')} 00000 n \n`)
  add(`xref\n0 ${size}\n0000000000 65535 f \n${table.join('')}`)
  add(`trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${tablePosition}\n%%EOF\n`)

  return new Blob(parts, { type: 'application/pdf' })
}
