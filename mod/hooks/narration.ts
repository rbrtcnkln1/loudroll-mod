// Narration guard (#447, #563). What the Game Master's final answer says is sent word for word to the players, so a note
// the model wrote to itself ("(this is the Game Master's note, not a companion)") or a note about its own staging
// ("Pane staging: Idris talks... I added no clues.") must never reach a phone. The prompt asks for none; these strip the
// aside if one slips through. Pure.

/** Words that mark an aside as the Game Master talking about its own instructions rather than the story. */
const META_WORDS = /game master'?s?\s+(?:note|instruction|rule)|\bgm'?s?\s+note|\bnote to self\b|\bsystem prompt\b|\bmy instructions\b|\bnot a companion\b|\bcompanions? (?:you|i) voice\b|\bas (?:the|an) (?:ai|game master)\b/i
const ASIDE = /\s*[([][^()[\]]{0,200}[)\]]/g

/** The text with any meta aside removed; the rest is untouched. */
export function stripMetaNotes(text: string): string {
  const out = text.replace(ASIDE, m => (META_WORDS.test(m) ? '' : m))
  return out === text ? text : out.replace(/ {2,}/g, ' ').replace(/ +([,.;:!?])/g, '$1').trim()
}

/** Where a staging aside starts: at the start of the text, a line, or a sentence, optionally wrapped in a bracket or emphasis mark. */
const STAGING_START = /(?:^|\n|(?<=[.!?"'”’)\]*_] ))[ \t]*[([*_]*\s*(?:pane staging|staging|staged|i (?:have )?added no|i (?:did not|didn't|haven't) add|no (?:clues?|evidence) (?:was|were) (?:added|placed))\b/i

/** The text with a trailing staging note cut off; the story before it is untouched. */
export function stripStaging(text: string): string {
  const m = STAGING_START.exec(text)
  return m ? text.slice(0, m.index).trim() : text
}
