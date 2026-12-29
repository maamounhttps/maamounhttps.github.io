import { useState } from 'react'
import { useI18n } from '../i18n/useI18n'
import { useLoad } from '../lib/useLoad'
import { loadMyProposals, withdrawProposal, type MyProposal } from '../library/proposals'
import { StatusMessage } from './StatusMessage'

const SYMBOLS = { waiting: '…', approved: '✓', refused: '✕' }

/** What I proposed and the answers. Shows nothing while there is nothing to say. */
export function MyProposals({ onRefresh }: { onRefresh?: () => void }) {
  const { t } = useI18n()
  const { result, reload } = useLoad(loadMyProposals, '')
  if (result.status !== 'ready' || result.data.length === 0) return null
  const waitsForClass = result.data.some((p) => p.kind === 'class' && p.status !== 'refused')

  return (
    <section>
      <h2>{t('propose.mine')}</h2>
      <ul className="mine">
        {result.data.map((proposal) => (
          <Item key={proposal.id} proposal={proposal} onWithdrawn={reload} />
        ))}
      </ul>
      {onRefresh && waitsForClass && (
        <button type="button" className="button-second" onClick={onRefresh}>
          {t('propose.refresh')}
        </button>
      )}
    </section>
  )
}

function Item({ proposal, onWithdrawn }: { proposal: MyProposal; onWithdrawn: () => void }) {
  const { t, language } = useI18n()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const subjects = proposal.subjects.map((subject) => subject.name).join(', ')
  const name = proposal.kind === 'class' ? (proposal.class_name ?? '') : subjects

  async function withdraw() {
    setBusy(true)
    setFailed(false)
    const problem = await withdrawProposal(proposal.id).catch(() => 'failed' as const)
    setBusy(false)
    // "changed": the admin decided at the same moment, so the list must be loaded again.
    if (problem === null || problem === 'changed') onWithdrawn()
    else setFailed(true)
  }

  return (
    <li>
      <h3>{t(`propose.${proposal.kind}Named`, { name })}</h3>
      <p className="muted small">{new Date(proposal.created_at).toLocaleDateString(language)}</p>
      <p className="status-label">
        <span aria-hidden="true">{SYMBOLS[proposal.status]}</span> {t(`propose.${proposal.status}`)}
      </p>
      {proposal.reason && (
        <p className="free-text">{t('mine.reason', { reason: proposal.reason })}</p>
      )}
      {failed && <StatusMessage kind="error" text={t('propose.failed')} />}
      {proposal.status === 'waiting' && (
        <div className="mine-actions">
          <button
            type="button"
            className="button-quiet"
            aria-label={t('admin.actionOn', { action: t('mine.withdraw'), name })}
            disabled={busy}
            onClick={() => void withdraw()}
          >
            {t('mine.withdraw')}
          </button>
        </div>
      )}
    </li>
  )
}
