import { useSyncExternalStore } from 'react'
import { activeChat, change, confirmAction, current, getModel, go, open, route, useStateData } from '../client'
import { tr } from '../i18n'
import { modelNames } from '../model-library/labels'
import { knownIssue } from '../model-library/checks'
import type { State } from '../types'
import { Button } from '../ui'
import { acceptChoice, confirmedFields, lastService, onChoice, pendingSwitch, type Switch } from './chatSession'

const changed = 'La selezione è cambiata. Scegli di nuovo il modello.'
const name = (s: State, id: string) => modelNames(s.models).get(id)

export function checkTarget(s: State) {
  const now = current(), a = s.connection, b = now?.connection
  if (!now || now.profile.id !== s.profile.id || now.project !== s.project || now.chat !== s.chat ||
      !!now.restored !== !!s.restored || !!now.personalProfile !== !!s.personalProfile ||
      now.previousManaged?.ticket !== s.previousManaged?.ticket || now.previousManaged?.model !== s.previousManaged?.model ||
      now.settings.model !== s.settings.model || a?.id !== b?.id || a?.model !== b?.model ||
      a?.engine !== b?.engine || a?.active !== b?.active || a?.managed !== b?.managed ||
      a?.cloud !== b?.cloud || a?.pending !== b?.pending) throw Error(tr(changed))
}

// A deliberate model choice can retire the native confirmation even if the
// user does not send anything yet. Plain navigation never reaches this path.
export async function confirmLocalChoice(s: State, expected: Switch | undefined, model: string) {
  checkTarget(s)
  if (!expected || expected !== pendingSwitch(s) || s.settings.model !== model || s.connection?.pending)
    throw Error(tr(changed))
  if (expected.ticket) {
    if (expected.ticket !== s.previousManaged?.ticket) throw Error(tr(changed))
    await change('chat.acceptLocal', { project: s.project, model, ticket: expected.ticket })
  } else acceptChoice(s, expected, model)
}

// Only an explicit change from a service or an @ action needs a review.
// Picking another GGUF from the normal model selector remains a single click.
export function chooseChatModel(s: State, id: string, commit: () => Promise<unknown>, fromText = false) {
  const page = route.get(), before = lastService(s), label = name(s, id)
  if (!label) throw Error(tr(changed))
  const apply = async () => {
    checkTarget(s)
    if (route.get() !== page || lastService(s) !== before || name(current(), id) !== label || knownIssue(current(), id)) throw Error(tr(changed))
    if (await commit() === false) return
    const now = current()
    if (before && now.profile.id === s.profile.id && now.project === s.project && now.chat === s.chat &&
        now.settings.model === id && before === pendingSwitch(now))
      await confirmLocalChoice(now, before, id)
  }
  if (!s.connection && (!fromText || getModel(s)?.id === id && !before)) return apply()
  const detail = s.connection
    ? tr('Scegliendo un GGUF scolleghi la chat da {name}.', {name: s.connection.engine})
    : tr('La scelta cambia il modello del progetto. Il messaggio resta nella bozza.')
  return confirmAction(tr('Usare {model} nella chat?', {model: label}), detail, tr('Usa nella chat'), apply)
}

export function disconnectFromPicker(s: State) {
  const link = s.connection, page = route.get()
  if (!link?.active) return
  const label = name(s, s.settings.model)
  confirmAction(tr('Scollegare la chat da {name}?', {name: link.engine}), label
    ? tr('Prima del prossimo invio potrai confermare il modello locale {model}.', {model: label})
    : tr('Scegli un modello o ricollega il servizio. La bozza resta in chat.'),
  tr('Scollega chat'), async () => {
    checkTarget(s)
    if (route.get() !== page) throw Error(tr(changed))
    await change('connection.disable', {project: s.project, id: link.id})
  })
}

export function ChatDestination({problem}: {problem?:string} = {}) {
  const s = useStateData()
  const previous = useSyncExternalStore(onChoice, () => pendingSwitch(s))
  const busy = s.managedBusy && !s.connection?.active && !!getModel(s)
  if (busy) return <div className="inline wrap" data-chat-busy-basalt="">
    <small role="status" style={{overflowWrap:'anywhere',flex:'1 1 14rem'}}>
      {tr('Prima di usare {model}, ferma Basalt. La bozza resta qui.', {model: name(s, s.settings.model) || tr('Modello locale')})}
    </small>
    <Button className="small" onClick={() => open('modelMemory')}>{tr('Modelli in memoria')}</Button>
  </div>
  if (!previous && !problem) return null
  const label = name(s, s.settings.model)
  return <div className="inline wrap" data-chat-destination="">
    <small role="status" style={{overflowWrap:'anywhere',flex:'1 1 14rem'}}>
      {previous && tr('Chat scollegata da {service}.', {service: previous.engine})}{' '}
      {problem ? <span data-chat-file-issue="">{tr(problem)} · <bdi>{label}</bdi></span> :
       label ? tr('Prima del prossimo invio potrai confermare il modello locale {model}.', {model: label}) :
        tr('Scegli un modello o ricollega il servizio. La bozza resta in chat.')}
    </small>
    {previous?.managed && s.managedInstalled && !s.connection &&
      <Button className="small" data-reopen-managed="" onClick={() => {
        checkTarget(s)
        if (previous !== pendingSwitch(current())) throw Error(tr(changed))
        go('connections', previous.model ? 'managed:' + previous.model : 'managed')
      }}>{tr(previous.model ? 'Torna a Basalt' : 'Gestisci Basalt')}</Button>}
  </div>
}

export function reviewLocalSend(s: State, token: Switch, regenerate: boolean, send: () => Promise<void>) {
  const page = route.get(), model = name(s, s.settings.model)
  if (s.managedBusy) throw Error(tr('Basalt è occupato. Attendi prima di riprovare.'))
  if (!model || s.connection?.active || token !== pendingSwitch(s)) throw Error(tr(changed))
  confirmAction(regenerate ? tr('Rigenerare con {model}?', {model}) : tr('Invia a {service}?', {service: model}),
    tr('La chat è scollegata da {service}. Se confermi, userà {model} su questo PC.', {service: token.engine, model}),
    tr(regenerate ? 'Rigenera risposta' : 'Conferma invio'), async () => {
      checkTarget(s)
      const now = current()
      if (route.get() !== page || token !== pendingSwitch(now) || name(now, s.settings.model) !== model ||
          now.stopped || now.managedBusy || activeChat(now) || now.connection?.pending || knownIssue(now, now.settings.model)) throw Error(tr(changed))
      await send()
    })
}

export function regenerateLocal(s: State, id: string) {
  checkTarget(s)
  if (!getModel(s)) return go('hub')
  if (knownIssue(s, s.settings.model)) return go('hub', 'installed:' + s.settings.model)
  if (s.managedBusy) return open('modelMemory')
  const token = pendingSwitch(s)
  const run = async () => {
    const now = current()
    if (now.messages.at(-1)?.id !== id || now.connection?.active || activeChat(now) || now.stopped) throw Error(tr(changed))
    await change('chat.send', {regenerate:true, ...confirmedFields(token, s.settings.model)})
    acceptChoice(current(), token, s.settings.model)
  }
  return token ? reviewLocalSend(s, token, true, run) : run()
}
