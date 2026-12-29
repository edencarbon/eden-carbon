import { ArrowLeft, ArrowLeftRight, ArrowRight, ChevronRight, CopyPlus, ExternalLink, List, Minus, RotateCcw, Trash2 } from 'lucide-react'
import { Button, Select } from './ui'
import { tr } from './i18n'
import { content, innerCards, limits, type Board, type Card, type Line } from './canvasData'
import { heading, icons, kinds, tones, type Entry } from './CanvasSurface'
import { go } from './client'

type Props = {
  entry?: Entry
  entries: Entry[]
  board: Board
  line?: Line
  cardEdit: (next: Card, group?: string) => void
  lineEdit: (next: Line, group?: string) => void
  linkTo: (target: string) => void
  duplicate: () => void
  pick: (id: string, kind: 'card' | 'line') => void
  remove: () => void
}
function Swatches({ color, change }: { color?: string; change: (color?: string) => void }) {
  return (
    <div className="cv-swatches">
      <small>{tr('Colore')}</small>
      <div>
        <Button className="icon" label={tr('Colore predefinito')} aria-pressed={!color} onClick={() => change()}>
          <RotateCcw />
        </Button>
        {tones.map((tone, i) => (
          <button
            type="button"
            key={tone}
            aria-label={tr(['Rosso', 'Arancione', 'Giallo', 'Verde', 'Blu', 'Viola'][i])}
            aria-pressed={color === String(i + 1)}
            onClick={() => change(String(i + 1))}
          >
            <span style={{ background: tone }} />
          </button>
        ))}
      </div>
    </div>
  )
}

export function Inspector({
  entry,
  entries,
  board,
  line,
  cardEdit,
  lineEdit,
  linkTo,
  duplicate,
  pick,
  remove,
}: Props) {
  const card = entry?.card
  const name = (key: string) => {
    const item = entries.find((x) => x.card.id === key)
    return item ? item.order + 1 + ' · ' + heading(item) : ''
  }
  const value = card ? (card.type === 'file' ? card.file : content(card)) : ''
  const others = entries.filter((x) => x.card.id !== card?.id)
  const links = board.edges.filter((l) => l.fromNode === card?.id || l.toNode === card?.id)
  const directions = [
    ['→', '→  ' + tr('Verso la seconda scheda')],
    ['←', '←  ' + tr('Verso la prima scheda')],
    ['↔', '↔  ' + tr('Entrambe le direzioni')],
    ['—', '—  ' + tr('Senza frecce')],
  ] as [string, string][]
  const end = line?.fromEnd === 'arrow' ? (line.toEnd === 'none' ? '←' : '↔') : line?.toEnd === 'none' ? '—' : '→'
  return (
    <aside className="panel cv-inspector" id="cv-inspector" aria-label={tr(card || line ? 'Proprietà' : 'Indice')}>
      <div className="inline spread">
        <h2>{tr(card ? kinds[card.type] : line ? 'Collegamento' : 'Indice')}</h2>
        {card || line ? (
          <Button className="small plain cv-show-index" label={tr('Mostra indice')} onClick={() => pick('', 'card')}>
            <List size={16} aria-hidden />{tr('Indice')}
          </Button>
        ) : (
          <small>{entries.length}</small>
        )}
      </div>
      {card && entry ? (
        <>
          {entry.note ? (
            <>
              <div className="cv-reference">
                <b>{entry.note.title}</b>
                <p>{entry.note.excerpt}</p>
              </div>
              <Button onClick={() => go('library', entry.note?.id)}>
                <ExternalLink size={17} />
                {tr('Apri nota')}
              </Button>
            </>
          ) : (
            <label>
              {tr(
                card.type === 'group'
                  ? 'Nome gruppo'
                  : card.type === 'link'
                    ? 'Indirizzo'
                    : card.type === 'file'
                      ? 'Percorso nel documento'
                      : 'Contenuto',
              )}
              <textarea
                key={card.id}
                className="cv-editor"
                rows={card.type === 'text' ? 6 : 2}
                spellCheck={card.type === 'text'}
                placeholder={card.type === 'link' ? 'https://…' : tr(card.type === 'group' ? 'Nome gruppo'
                  : card.type === 'file' ? 'Percorso nel documento' : 'Scrivi nella scheda…')}
                value={value}
                maxLength={card.type === 'text' ? limits.text : card.type === 'link' ? 8192 : 4096}
                onChange={(e) => {
                  const v = e.currentTarget.value
                  const next =
                    card.type === 'text'
                      ? { ...card, text: v }
                      : card.type === 'file'
                        ? { ...card, file: v }
                        : card.type === 'group'
                          ? { ...card, label: v }
                          : { ...card, url: v }
                  cardEdit(next, 'text:' + card.id)
                }}
              />
            </label>
          )}
          {(card.type === 'link' || (card.type === 'file' && !entry.note)) && (
            <small>{tr('Riferimento in sola lettura. Nessun file o sito viene aperto.')}</small>
          )}
          {card.type === 'group' && (
            <small>
              {tr('Il gruppo sposta con sé le schede completamente incluse.') +
                ' (' +
                innerCards(board, card).length +
                ')'}
            </small>
          )}
          <details className="cv-size">
            <summary>{tr('Dimensioni scheda')} <span>{card.width} × {card.height}</span></summary>
            {(['width', 'height'] as const).map((field) => (
              <label key={card.id + field + card[field]}>
                {tr(field === 'width' ? 'Larghezza' : 'Altezza')}
                <input
                  type="number"
                  defaultValue={card[field]}
                  min={1}
                  max={limits.side}
                  step={1}
                  inputMode="numeric"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') e.currentTarget.blur()
                  }}
                  onBlur={(e) => {
                    const el = e.currentTarget
                    const n = Math.max(1, Math.min(limits.side, Math.round(Number(el.value) || card[field])))
                    el.value = String(n)
                    if (n !== card[field]) cardEdit({ ...card, [field]: n })
                  }}
                />
              </label>
            ))}
          </details>
          <Swatches color={card.color} change={(color) => cardEdit({ ...card, color })} />
          <div className="cv-connections">
            <h3>
              {tr('Collegamenti')} <small>{links.length}</small>
            </h3>
            {others.length ? <Select
              label={tr('Collega a…')}
              value=""
              onChange={(v) => v && linkTo(v)}
              disabled={board.edges.length >= limits.edges}
              items={[
                ['', tr('Collega a…')],
                ...others.map((x) => [x.card.id, name(x.card.id)] as [string, string]),
              ]}
            /> : <small>{tr('Aggiungi una seconda scheda per creare un collegamento.')}</small>}
            {links.map((edge) => {
              const from = edge.fromNode === card.id
              const toward = from ? edge.fromEnd === 'arrow' : edge.toEnd !== 'none'
              const away = from ? edge.toEnd !== 'none' : edge.fromEnd === 'arrow'
              const Arrow = toward ? (away ? ArrowLeftRight : ArrowLeft) : away ? ArrowRight : Minus
              const other = name(from ? edge.toNode : edge.fromNode)
              return (
                <Button className="cv-list-item" key={edge.id} title={other} onClick={() => pick(edge.id, 'line')}>
                  <Arrow size={17} aria-hidden />
                  <span>{edge.label || other}</span>
                  <ChevronRight size={15} aria-hidden />
                </Button>
              )
            })}
          </div>
        </>
      ) : line ? (
        <>
          <div className="cv-reference">
            {name(line.fromNode)} {end} {name(line.toNode)}
          </div>
          <label>
            {tr('Etichetta')}
            <input
              maxLength={4096}
              value={line.label || ''}
              onChange={(e) => lineEdit({ ...line, label: e.currentTarget.value }, 'edge:' + line.id)}
            />
          </label>
          <label>
            {tr('Direzione')}
            <Select
              value={end}
              items={directions}
              label={tr('Direzione')}
              onChange={(v) =>
                lineEdit({
                  ...line,
                  fromEnd: v === '←' || v === '↔' ? 'arrow' : 'none',
                  toEnd: v === '→' || v === '↔' ? 'arrow' : 'none',
                })
              }
            />
          </label>
          <Swatches color={line.color} change={(color) => lineEdit({ ...line, color })} />
        </>
      ) : (
        <>
          <div className="cv-index">
            {entries.map((x) => {
              const Icon = icons[x.card.type]
              return (
                <Button key={x.card.id} className="cv-list-item" title={heading(x)} onClick={() => pick(x.card.id, 'card')}>
                  <Icon size={17} aria-hidden />
                  <span>{name(x.card.id)}</span>
                  <ChevronRight size={15} aria-hidden />
                </Button>
              )
            })}
          </div>
          <p className="cv-hint">
            {tr('Seleziona una scheda per modificarla o usa la rotella per ingrandire la tela.')}
          </p>
        </>
      )}
      {(card || line) && (
        <div className="inline wrap cv-tools">
          {card && (
            <Button className="small" onClick={duplicate} disabled={board.nodes.length >= limits.cards}>
              <CopyPlus size={16} />
              {tr('Duplica')}
            </Button>
          )}
          <Button className="small" onClick={remove}>
            <Trash2 size={16} />
            {tr('Rimuovi')}
          </Button>
        </div>
      )}
    </aside>
  )
}
