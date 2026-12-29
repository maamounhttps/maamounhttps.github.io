import { describe, expect, it } from 'vitest'
import { buildPdf } from './buildPdf'
import { layout, move, nextRotation, NO_CROP, rotateCrop, type Rotation } from './geometry'
import { findWarnings } from './quality'

describe('geometry', () => {
  it('four quarter turns come back to the start', () => {
    let rotation: Rotation = 0
    let crop = { top: 1, right: 2, bottom: 3, left: 4 }
    for (let i = 0; i < 4; i++) {
      rotation = nextRotation(rotation)
      crop = rotateCrop(crop)
    }
    expect(rotation).toBe(0)
    expect(crop).toEqual({ top: 1, right: 2, bottom: 3, left: 4 })
  })

  it('shrinks large photos and never enlarges small ones', () => {
    expect(layout(4000, 3000, 0, NO_CROP, 1600)).toMatchObject({ outWidth: 1600, outHeight: 1200 })
    expect(layout(400, 300, 0, NO_CROP, 1600)).toMatchObject({ outWidth: 400, outHeight: 300 })
  })

  it('cuts in the direction that the student sees', () => {
    const crop = { ...NO_CROP, left: 50 }
    expect(layout(400, 300, 0, crop, 1600)).toMatchObject({ outWidth: 200, outHeight: 300, x: 200 })
    expect(layout(400, 300, 90, crop, 1600)).toMatchObject({ outWidth: 150, outHeight: 400 })
  })

  it('moves pages and ignores impossible moves', () => {
    expect(move(['a', 'b', 'c'], 2, -1)).toEqual(['a', 'c', 'b'])
    expect(move(['a', 'b', 'c'], 0, 1)).toEqual(['b', 'a', 'c'])
    expect(move(['a', 'b'], 0, -1)).toEqual(['a', 'b'])
    expect(move(['a', 'b'], 1, 1)).toEqual(['a', 'b'])
  })
})

describe('findWarnings', () => {
  const big = { width: 3000, height: 4000 }
  function image(value: (x: number, y: number) => number) {
    const size = 60
    const data = new Uint8ClampedArray(size * size * 4)
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) data.fill(value(x, y), (y * size + x) * 4, (y * size + x) * 4 + 4)
    }
    return { data, width: size, height: size }
  }

  it('accepts sharp dark lines on light paper', () => {
    expect(findWarnings(image((x) => (x % 10 === 0 ? 30 : 220)), big)).toEqual([])
  })
  it('notices a dark photo', () => {
    expect(findWarnings(image((x) => (x % 10 === 0 ? 5 : 50)), big)).toEqual(['dark'])
  })
  it('notices a photo without sharp edges', () => {
    expect(findWarnings(image((x) => 150 + x), big)).toEqual(['blurry'])
  })
  it('notices a photo with too few pixels', () => {
    const lines = image((x) => (x % 10 === 0 ? 30 : 220))
    expect(findWarnings(lines, { width: 600, height: 800 })).toEqual(['small'])
  })
})

describe('buildPdf', () => {
  it('writes a table that points exactly at each object', async () => {
    const jpeg = new Blob([new Uint8Array([0xff, 0xd8, 0x80, 0x90, 0xff, 0xd9])])
    const pdf = buildPdf([
      { jpeg, width: 100, height: 200 },
      { jpeg, width: 200, height: 100 },
    ])
    // latin1 keeps one character per byte, so positions stay correct.
    const text = new TextDecoder('latin1').decode(await pdf.arrayBuffer())
    expect(text.startsWith('%PDF-1.4\n')).toBe(true)
    expect(text).toContain('/Count 2 /Kids [3 0 R 6 0 R]')
    expect(text).toContain('/MediaBox [0 0 595 1190]')

    const start = Number(/startxref\n(\d+)\n/.exec(text)?.[1])
    expect(text.slice(start, start + 9)).toBe('xref\n0 9\n')
    const positions = [...text.slice(start).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]))
    expect(positions).toHaveLength(8)
    positions.forEach((position, i) => {
      expect(text.slice(position).startsWith(`${i + 1} 0 obj\n`)).toBe(true)
    })
  })
})
