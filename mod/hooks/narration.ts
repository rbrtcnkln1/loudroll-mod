// Narration guard (#447, #563). What the Game Master's final answer says is sent word for word to the players, so a note
// the model wrote to itself ("(this is the Game Master's note, not a companion)") or a note about its own staging
// ("Pane staging: Idris talks... I added no clues.") must never reach a phone. The prompt asks for none; these strip the
// aside if one slips through. Pure.

/** Words that mark an aside as the Game Master talking about its own instructions rather than the story. */
const META_WORDS = /game master'?s?\s+(?:note|instruction|rule|companion)|\bgm'?s\s+companion\b|\bgm'?s?\s+note|\bnote to self\b|\bsystem prompt\b|\bmy instructions\b|\bnot a companion\b|\bcompanions? (?:you|i) voice\b|\bas (?:the|an) (?:ai|game master)\b/i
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

// #641: dice sums and HP figures in hosted narration. The tray on every phone already shows each roll, and the party strip
// shows HP, so the Game Master's "Roll: d20+1 = 6, not enough" is read three times. The hosted orders forbid it; this cuts
// what still slips through, keeping the story around it. Only shapes that are mechanics (a die expression with a total, an
// HP figure, the "Game Master's companion" aside) are cut: "rolls two dice", "Room 20", "3 days" stay.

/** A die expression with its total, as a label or in parentheses: "Roll: d20+1 = 21", "(1d4+1 = 5)", "d20+2 = 13". */
const ROLL = /\s*\(?\b(?:(?:roll(?:ed|s)?|check|attack|damage)\s*:?\s*)?\d*d\d+(?:\s*[+-]\s*\d+)*\s*(?:=|→|->)\s*\d+\)?(?:\s*,\s*(?:an?\s+|the\s+)?(?:natural|nat)\s+\d+|\s*,\s*(?:an?\s+)?(?:hit|miss|success|failure|critical(?:\s+hit)?|crit|not enough|just enough|enough)(?=[\s,.!?;]))?/gi
/** An HP figure: "(8 HP)", "that leaves you at 10 HP", ", leaving him on 3 hit points". */
const HP_INLINE = /\s*\(\s*-?\d+\s*(?:hp|hit points)\s*\)|,?\s*(?:that\s+leaves|leaving)\s+\w+\s+(?:at|on|with)\s+-?\d+\s*(?:hp|hit points)\b/gi
/** A sentence that is only an HP figure: "You're at 11 HP.", "Zed drops to 6 HP.", "Mika is down to 2 hit points." */
const HP_SENTENCE = /^\s*[\w' ]{1,40}?\b(?:at|to|on|has|with)\s+-?\d+\s*(?:hp|hit points)\s*[.!]?\s*$/i
/** ", the Game Master's companion," as an aside in a sentence. */
const COMPANION_APPOSITIVE = /,\s*(?:the|a)\s+(?:game master|gm)'?s\s+companion\s*,/gi

/** Hosted narration with dice sums, HP figures and the companion aside cut (#641); text with none of them comes back as is. */
export function stripMechanics(text: string): string {
  // A cut keeps the space it started with, so the sentence breaks around it survive.
  const cut = (m: string) => (/^\s/.test(m) ? ' ' : '')
  const out = text.replace(COMPANION_APPOSITIVE, '').replace(ROLL, cut).replace(HP_INLINE, cut)
  if (out === text) return text
  // Sentence by sentence: drop the ones that were only a figure, then tidy what a cut left at the front of the rest.
  const parts = out.split(/(?<=[.!?])\s+/)
  const kept: string[] = []
  for (let p of parts) {
    if (HP_SENTENCE.test(p)) continue
    // What a cut left at the front (", and , so it only stings"): punctuation, then the joining word it orphaned. A sentence
    // that starts with "Then" on its own is story, and keeps it.
    while (/^[\s,;:]/.test(p)) p = p.replace(/^[\s,;:]+/, '').replace(/^(?:and|so|but|then)\b\s*/i, '')
    p = p.replace(/\s+([,.;:!?])/g, '$1').replace(/,\s*,/g, ',').replace(/,\s*([.!?])/g, '$1').replace(/ {2,}/g, ' ').trim()
    if (!p || /^[.!?,;:]+$/.test(p)) continue
    kept.push(p.charAt(0).toUpperCase() + p.slice(1))
  }
  return kept.join(' ')
}
