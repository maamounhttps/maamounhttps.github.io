import { useState, type FormEvent } from 'react'
import { joinClass, type JoinResult } from '../account/api'
import { MyProposals } from '../components/MyProposals'
import { StatusMessage } from '../components/StatusMessage'
import { useI18n } from '../i18n/useI18n'
import { linkTo } from '../lib/router'

type Problem = Exclude<JoinResult, 'joined'> | 'failed'

export function Join({ email, onJoined }: { email: string; onJoined: () => void }) {
  const { t } = useI18n()
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<Problem | null>(null)

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setProblem(null)
    const result = await joinClass(code, name)
    setBusy(false)
    if (result === 'joined') onJoined()
    else setProblem(result)
  }

  return (
    <section>
      <h1>{t('join.title')}</h1>
      <p className="muted">{t('home.signedInAs', { email })}</p>
      <p>{t('join.text')}</p>

      <form onSubmit={(event) => void handleSubmit(event)}>
        <div className="field">
          <label htmlFor="join-code">{t('join.code')}</label>
          <input
            id="join-code"
            value={code}
            onChange={(event) => setCode(event.target.value)}
            required
            maxLength={64}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
          />
        </div>
        <div className="field">
          <label htmlFor="join-name">{t('join.name')}</label>
          <input
            id="join-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
            minLength={2}
            maxLength={40}
            autoComplete="off"
            aria-describedby="join-name-help"
          />
          <p id="join-name-help" className="muted">
            {t('join.nameHelp')}
          </p>
        </div>
        {problem && <StatusMessage kind="error" text={t(`join.${problem}`)} />}
        <button className="button" disabled={busy}>
          {busy ? t('join.busy') : t('join.button')}
        </button>
      </form>

      <h2>{t('propose.noClass')}</h2>
      <p>{t('propose.noClassText')}</p>
      <p>
        <a className="button-second" href={linkTo('propose')}>
          {t('propose.classTitle')}
        </a>
      </p>
      <MyProposals onRefresh={onJoined} />
    </section>
  )
}
