export type Rotation = 0 | 90 | 180 | 270

/** How much to cut from each side of the photo as it is shown, in percent. */
export interface Crop {
  top: number
  right: number
  bottom: number
  left: number
}

export const NO_CROP: Crop = { top: 0, right: 0, bottom: 0, left: 0 }

export function nextRotation(rotation: Rotation): Rotation {
  return ((rotation + 90) % 360) as Rotation
}

/** After a quarter turn clockwise, the left side is at the top, the top is at the right, etc. */
export function rotateCrop(crop: Crop): Crop {
  return { top: crop.left, right: crop.top, bottom: crop.right, left: crop.bottom }
}

/** Which part of the photo to draw, and at what size, so that no side is longer than maxSide. */
export function layout(
  width: number,
  height: number,
  rotation: Rotation,
  crop: Crop,
  maxSide: number,
) {
  const turned = rotation === 90 || rotation === 270
  const shownWidth = turned ? height : width
  const shownHeight = turned ? width : height
  const x = (shownWidth * crop.left) / 100
  const y = (shownHeight * crop.top) / 100
  const cutWidth = shownWidth - x - (shownWidth * crop.right) / 100
  const cutHeight = shownHeight - y - (shownHeight * crop.bottom) / 100
  const scale = Math.min(1, maxSide / Math.max(cutWidth, cutHeight))
  return {
    shownWidth,
    shownHeight,
    x,
    y,
    scale,
    outWidth: Math.max(1, Math.round(cutWidth * scale)),
    outHeight: Math.max(1, Math.round(cutHeight * scale)),
  }
}

/** Moves one item of a list up (-1) or down (+1). */
export function move<T>(list: T[], index: number, step: -1 | 1): T[] {
  const target = index + step
  const item = list[index]
  if (item === undefined || target < 0 || target >= list.length) return list
  const result = list.filter((_, i) => i !== index)
  result.splice(target, 0, item)
  return result
}
