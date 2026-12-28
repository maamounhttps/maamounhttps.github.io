import type { ReactNode } from 'react'

interface Props {
  kind: 'info' | 'error'
  title?: string
  text: string
  children?: ReactNode
}

/** A message with a symbol and words, so that its meaning never depends on colour alone. */
export function StatusMessage({ kind, title, text, children }: Props) {
  return (
    <div className={`status status-${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
      <span className="status-symbol" aria-hidden="true">
        {kind === 'error' ? '!' : 'i'}
      </span>
      <div className="status-body">
        {title && <strong>{title}</strong>}
        <p>{text}</p>
        {children}
      </div>
    </div>
  )
}
