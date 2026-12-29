import { useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { useI18n } from '../i18n/useI18n'
import { move, nextRotation, rotateCrop, type Crop } from '../photos/geometry'
import { MAX_PAGES, readPhoto, turnSmall, type PhotoPage } from '../photos/image'
import { StatusMessage } from './StatusMessage'

interface Props {
  pages: PhotoPage[]
  setPages: Dispatch<SetStateAction<PhotoPage[]>>
  disabled: boolean
}

const SIDES = [
  ['top', 'photo.cutTop'],
  ['right', 'photo.cutRight'],
  ['bottom', 'photo.cutBottom'],
  ['left', 'photo.cutLeft'],
] as const

/** The list of photos. Everything stays on the device until the form is sent. */
export function PhotoEditor({ pages, setPages, disabled }: Props) {
  const { t } = useI18n()
  const camera = useRef<HTMLInputElement>(null)
  const gallery = useRef<HTMLInputElement>(null)
  const [reading, setReading] = useState(false)
  const [unreadable, setUnreadable] = useState<string[]>([])
  const [tooMany, setTooMany] = useState(false)
  const [cropping, setCropping] = useState<string | null>(null)
  const locked = disabled || reading

  async function addPhotos(input: HTMLInputElement) {
    const files = [...(input.files ?? [])]
    input.value = '' // so that the same photo can be chosen again after deleting it
    const accepted = files.slice(0, MAX_PAGES - pages.length)
    setTooMany(files.length > accepted.length)
    setUnreadable([])
    setReading(true)
    for (const file of accepted) {
      try {
        const page = await readPhoto(file)
        setPages((current) => [...current, page])
      } catch {
        setUnreadable((names) => [...names, file.name])
      }
    }
    setReading(false)
  }

  function change(id: string, update: Partial<PhotoPage>) {
    setPages((current) => current.map((page) => (page.id === id ? { ...page, ...update } : page)))
  }

  async function rotate(page: PhotoPage) {
    setReading(true)
    try {
      const small = await turnSmall(page.small)
      URL.revokeObjectURL(page.smallUrl)
      change(page.id, {
        small,
        smallUrl: URL.createObjectURL(small),
        rotation: nextRotation(page.rotation),
        crop: rotateCrop(page.crop),
      })
    } finally {
      setReading(false)
    }
  }

  function remove(page: PhotoPage) {
    URL.revokeObjectURL(page.smallUrl)
    setPages((current) => current.filter((other) => other.id !== page.id))
  }

  return (
    <div>
      {[
        // "capture" opens the camera directly on a phone.
        { ref: camera, props: { capture: 'environment' as const } },
        { ref: gallery, props: { multiple: true } },
      ].map(({ ref, props }, i) => (
        <input
          key={i}
          ref={ref}
          type="file"
          accept="image/*"
          hidden
          {...props}
          onChange={(event) => void addPhotos(event.target)}
        />
      ))}
      <div className="actions">
        <button
          type="button"
          className="button"
          disabled={locked || pages.length >= MAX_PAGES}
          onClick={() => camera.current?.click()}
        >
          {t('photo.take')}
        </button>
        <button
          type="button"
          className="button"
          disabled={locked || pages.length >= MAX_PAGES}
          onClick={() => gallery.current?.click()}
        >
          {t('photo.choose')}
        </button>
      </div>
      <p role="status" className="muted">
        {reading
          ? t('photo.reading')
          : t('photo.help', { count: String(pages.length), max: String(MAX_PAGES) })}
      </p>
      {unreadable.length > 0 && (
        <StatusMessage kind="error" text={t('photo.unreadable', { names: unreadable.join(', ') })} />
      )}
      {tooMany && (
        <StatusMessage kind="error" text={t('photo.tooMany', { max: String(MAX_PAGES) })} />
      )}

      <ol className="photos">
        {pages.map((page, index) => {
          const number = String(index + 1)
          const action = (label: string) => ({
            type: 'button' as const,
            className: 'button-quiet',
            'aria-label': t('photo.actionOn', { action: label, page: number }),
            children: label,
          })
          const isCropping = cropping === page.id
          return (
            <li key={page.id}>
              <h3>{t('photo.page', { page: number })}</h3>
              <div className="photo">
                <img src={page.smallUrl} alt={t('photo.page', { page: number })} />
                <Shade crop={page.crop} />
              </div>
              {page.warnings.map((warning) => (
                <StatusMessage key={warning} kind="info" text={t(`photo.${warning}`)} />
              ))}
              <div className="photo-actions">
                <button
                  {...action(t('photo.up'))}
                  disabled={locked || index === 0}
                  onClick={() => setPages((current) => move(current, index, -1))}
                />
                <button
                  {...action(t('photo.down'))}
                  disabled={locked || index === pages.length - 1}
                  onClick={() => setPages((current) => move(current, index, 1))}
                />
                <button
                  {...action(t('photo.rotate'))}
                  disabled={locked}
                  onClick={() => void rotate(page)}
                />
                <button
                  {...action(isCropping ? t('photo.cropDone') : t('photo.crop'))}
                  aria-expanded={isCropping}
                  disabled={locked}
                  onClick={() => setCropping(isCropping ? null : page.id)}
                />
                <button
                  {...action(t('photo.delete'))}
                  disabled={locked}
                  onClick={() => remove(page)}
                />
              </div>
              {isCropping && (
                <div>
                  {SIDES.map(([side, label]) => (
                    <label key={side} className="crop-side">
                      {t(label)}
                      {/* 45 % at most, so that two opposite sides never meet. */}
                      <input
                        type="range"
                        min={0}
                        max={45}
                        value={page.crop[side]}
                        disabled={locked}
                        onChange={(event) =>
                          change(page.id, {
                            crop: { ...page.crop, [side]: Number(event.target.value) },
                          })
                        }
                      />
                    </label>
                  ))}
                </div>
              )}
            </li>
          )
        })}
      </ol>
    </div>
  )
}

/** Darkens the parts that will be cut. */
function Shade({ crop }: { crop: Crop }) {
  return (
    <div
      className="photo-shade"
      style={{
        top: `${crop.top}%`,
        right: `${crop.right}%`,
        bottom: `${crop.bottom}%`,
        left: `${crop.left}%`,
      }}
    />
  )
}
