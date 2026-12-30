// What is story in a hosted Game Master's turn (#750). Two things only: the draw call's `story` field, and the final answer.
// Everything else the model writes in a turn is it thinking, which can hold plans and secrets: this file is never given it, so
// it can reach nobody. Pure: register.tsx hands it those two and sends what comes back.

/** The draw call's `story` out of its arguments while they are still arriving: null until that one string is whole. */
export function storyInInput(json: string): string | null {
  const found = /"story"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(json)
  if (!found) return null
  try { return (JSON.parse(`"${found[1]}"`) as string).trim() } catch { return null }
}

/** The word the draw tool asks for once the story is in its field. What follows it is said to the tool, not to the friends. */
const DONE = /^\W*(?:done|drawn|already (?:sent|told))(?:\W*$|\W*[.!:;,…–—-]\W*\s)/i

/**
 * The part of `text` the friends have not read: '' when there is none. `told` is what this turn has sent them already, and
 * `answered` says that this round's story is among it, so a "Done. ..." has nothing more for them.
 */
export function untold(text: string, told: readonly string[], answered: boolean): string {
  const word = DONE.exec(text)
  if (word && answered) return ''
  let rest = (word ? text.slice(word[0].length) : text).trim()
  for (const t of told) rest = without(rest, t)
  return rest
}

const wordsOf = (t: string): string[] => t.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
/** A sentence with the space after it, so that joining them gives the text back. */
const sentencesOf = (t: string): string[] => t.match(/[^.!?…\n]*[.!?…]+["'”’*_)\]]*\s*|[^.!?…\n]+\s*|\s+/g) ?? []

/**
 * `text` without the sentences friends have read in `told`, word for word; '' when it has no other. A sentence that differs in
 * one word is told: "misses" where the story said "hits" is the very thing they need to hear. A short one ("No.") goes only
 * with the one before it, and the closing question may be asked again.
 */
function without(text: string, told: string): string {
  const read = new Set(sentencesOf(told).map(s => wordsOf(s).join(' ')))
  const all = sentencesOf(text)
  const isRead = (s: string) => { const w = wordsOf(s).join(' '); return !w || read.has(w) }
  if (all.every(isRead)) return ''
  let gone = false
  return all.filter((s, i) => {
    gone = isRead(s) && i < all.length - 1 && (gone || wordsOf(s).length >= 4)
    return !gone
  }).join('').trim()
}
