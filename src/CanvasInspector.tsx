import { ArrowRight, ChevronRight, CopyPlus, ExternalLink, RotateCcw, Trash2, X } from 'lucide-react'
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
    ['→', '→'],
    ['←', '←'],
    ['↔', '↔'],
    ['—', '—'],
  ] as [string, string][]
  const end = line?.fromEnd === 'arrow' ? (line.toEnd === 'none' ? '←' : '↔') : line?.toEnd === 'none' ? '—' : '→'
  return (
    <aside className="panel cv-inspector">
      <div className="inline spread">
        <h2>{tr(card ? kinds[card.type] : line ? 'Collegamento' : 'Indice')}</h2>
        {card || line ? (
          <Button className="icon" label={tr('Mostra indice')} onClick={() => pick('', 'card')}>
            <X />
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
                placeholder={tr('Scrivi nella scheda…')}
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
          <div className="cv-size">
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
          </div>
          <Swatches color={card.color} change={(color) => cardEdit({ ...card, color })} />
          <div className="cv-connections">
            <h3>
              {tr('Collegamenti')} <small>{links.length}</small>
            </h3>
            <Select
              label={tr('Collega a…')}
              value=""
              onChange={(v) => v && linkTo(v)}
              disabled={!others.length || board.edges.length >= limits.edges}
              items={[
                ['', tr('Collega a…')],
                ...others.map((x) => [x.card.id, name(x.card.id)] as [string, string]),
              ]}
            />
            {links.map((edge) => (
              <Button className="cv-list-item" key={edge.id} onClick={() => pick(edge.id, 'line')}>
                <ArrowRight size={17} />
                <span>{edge.label || name(edge.fromNode === card.id ? edge.toNode : edge.fromNode)}</span>
                <ChevronRight size={15} />
              </Button>
            ))}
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
          {entries.length > 0 ? (
            <div className="cv-index">
              {entries.map((x) => {
                const Icon = icons[x.card.type]
                return (
                  <Button key={x.card.id} className="cv-list-item" onClick={() => pick(x.card.id, 'card')}>
                    <Icon size={17} />
                    <span>{name(x.card.id)}</span>
                    <ChevronRight size={15} />
                  </Button>
                )
              })}
            </div>
          ) : (
            <p className="muted">
              {tr('Ogni Canvas appartiene al progetto aperto. Le note originali restano nella Biblioteca.')}
            </p>
          )}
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
