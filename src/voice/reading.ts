import type { LocalSpeech } from './signal'

type Request = {
  active: () => boolean
  preparing: () => void
  synthesize: (text: string) => Promise<LocalSpeech>
  play: (speech: LocalSpeech, text: string, started: () => void) => Promise<void>
  cancelPending: () => Promise<void>
}

type Prepared = { speech: LocalSpeech } | { error: unknown }

// Keep exactly one phrase ahead. A successful play() is required before
// asking the worker for another phrase. The native worker stays single-use.
export async function readPhrases(chunks: readonly string[], request: Request) {
  const { active, synthesize, preparing, play, cancelPending } = request
  const prepare = async (text: string): Promise<Prepared> => {
    try {
      return { speech: await synthesize(text) }
    } catch (error) {
      // Playback of the previous phrase may still be in progress.
      return { error }
    }
  }
  let pending: Promise<Prepared> | undefined
  let ready = false
  for (const [index, chunk] of chunks.entries()) {
    if (!active()) return
    if (!ready) preparing()
    if (!active()) return
    const result = await (pending ?? prepare(chunk))
    pending = undefined
    ready = false
    if (!active()) return
    if ('error' in result) throw result.error
    const next = chunks[index + 1]
    let playing = true
    try {
      await play(result.speech, chunk, () => {
        if (!playing || !next || pending || !active()) return
        pending = prepare(next).then((prepared) => {
          ready = true
          return prepared
        })
      })
    } catch (error) {
      // A revoked session has already been stopped. Do not send a stop
      // request after a newer operation has begun.
      if (pending && !ready && active()) await cancelPending()
      throw error
    } finally {
      playing = false
    }
  }
}
