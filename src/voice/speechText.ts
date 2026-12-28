import { labelIn, type Language } from '../i18n'
import { hasSpeechText } from './signal'
import { spokenReply } from './spokenReply'

// Only generated responses use this projection. An editable text field or
// a manually selected section in the reader has its own explicit preview.
export function speechText(markdown: string, language: Language) {
  const { text, skippedCode, truncated } = spokenReply(markdown)
  if (!hasSpeechText(text)) {
    return labelIn(language, skippedCode ?
      'La risposta contiene codice. Puoi leggerlo nella chat.' : 'Puoi leggere la risposta nella chat.')
  }
  const lines = [text]
  if (skippedCode) lines.push(labelIn(language, 'Ho saltato il codice. Lo trovi nella chat.'))
  if (truncated) lines.push(labelIn(language, 'Puoi leggere il resto della risposta nella chat.'))
  return lines.join('\n')
}
