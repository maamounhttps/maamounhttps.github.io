export type PhotoWarning = 'dark' | 'blurry' | 'small'

/** Shortest side, in pixels, under which small text is hard to read on an A4 page. */
const MIN_SIDE = 900
const MIN_BRIGHTNESS = 80 // 0 is black, 255 is white
const MIN_SHARPNESS = 25

/** The red, green, blue and opacity values of an image, as given by a canvas. */
interface Pixels {
  data: ArrayLike<number>
  width: number
  height: number
}

/** Guesses only. They help the student, and never block a photo. */
export function findWarnings(
  pixels: Pixels,
  original: { width: number; height: number },
): PhotoWarning[] {
  const gray = toGray(pixels)
  const warnings: PhotoWarning[] = []
  const dark = brightness(gray) < MIN_BRIGHTNESS
  if (dark) warnings.push('dark')
  // A dark photo has little contrast, so it would always look blurry too.
  if (!dark && sharpness(gray, pixels.width, pixels.height) < MIN_SHARPNESS) warnings.push('blurry')
  if (Math.min(original.width, original.height) < MIN_SIDE) warnings.push('small')
  return warnings
}

function toGray({ data, width, height }: Pixels): Float32Array {
  const gray = new Float32Array(width * height)
  for (let i = 0; i < gray.length; i++) {
    // The eye is more sensitive to green than to red and blue.
    gray[i] = 0.299 * data[i * 4]! + 0.587 * data[i * 4 + 1]! + 0.114 * data[i * 4 + 2]!
  }
  return gray
}

export function brightness(gray: Float32Array): number {
  let sum = 0
  for (const value of gray) sum += value
  return sum / gray.length
}

/**
 * Compares each pixel with its 4 neighbours. Sharp edges give big differences,
 * a blurry photo gives small ones. This is called "variance of the Laplacian".
 */
export function sharpness(gray: Float32Array, width: number, height: number): number {
  let sum = 0
  let sumOfSquares = 0
  let count = 0
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x
      const difference =
        4 * gray[i]! - gray[i - 1]! - gray[i + 1]! - gray[i - width]! - gray[i + width]!
      sum += difference
      sumOfSquares += difference * difference
      count++
    }
  }
  if (count === 0) return 0
  const mean = sum / count
  return sumOfSquares / count - mean * mean
}
