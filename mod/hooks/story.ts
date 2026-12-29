// What the host was told before the table existed, kept for the friends who join it. The opening of a solo game is a
// reply in the host's chat; without this, round 1 asked friends "What do you do?" with no story on screen. The mod
// notes each story reply while nobody is hosting, and /loudroll-table-host sends the opening (and where the story has
// got to) to the phones. It is the same text, never a second story.
//
// A reply in the host's chat also talks to the host: which hero they want, which command to type, what was placed on
// the board. None of that is for friends, so `tellingOf` keeps only the story. Pure.

import { stripMetaNotes, stripStaging, stripMechanics } from './narration'

export type StoryLog = { title: string; lines: string[] }
export const STORY_KEY = 'loudroll.story'
/** Tellings kept: the opening and the latest few. */
export const MAX_STORY_LINES = 6
const MIN_CHARS = 12

/** From here to the end of the reply is the host choosing a hero (the list of choices follows the question). */
const PICK_OFFER = new RegExp([
  String.raw`\bwho (?:do|will|would) you (?:like to |want to )?(?:play|be)\b`,
  String.raw`\bwho (?:are you playing|is your hero|is this (?:story|tale) for)\b`,
  String.raw`\b(?:pick|choose|select) (?:a |an |your |one of (?:these |the )?)?(?:hero(?:es)?|character|adventurer)\b`,
  String.raw`\b(?:or )?(?:describe|make|create|bring) your own\b`,
  String.raw`\b(?:pick|choose) (?:one|who you)\b`,
  String.raw`\byour (?:hero )?(?:choices|options)\b`,
  String.raw`\bthe (?:dwarf fighter|dwarf|fighter|mage|rogue|cleric)\b[^.?!\n]*,[^.?!\n]*\bthe (?:dwarf|fighter|mage|rogue|cleric)\b[^.?!\n]*\bor\b`,
].join('|'), 'i')

/** A sentence that is about the game's controls or the session, not the story. */
const HOST_ONLY = new RegExp([
  String.raw`(?:^|[\s(\`'"])/[a-z][a-z-]{2,}`, // a slash command
  String.raw`\bloudroll|mcp__|\btoolsearch\b|\btool calls?\b`,
  String.raw`\b\d+\s*(?:hp|hit points)\b`, // a sheet figure in a sentence ("12 HP and ready")
  String.raw`\binvite link\b|\bside panel\b|\bthe pane\b|\bprompt box\b|\bon your screen\b`,
  String.raw`\bclaude\b|\bsystem prompt\b|\bgame master'?s? notes?\b|\bsealed\b`,
  String.raw`^\s*(?:i'?ll|i will|let me|i'?ve|i have|i'?m going to|i am going to)\b.*\b(?:scene|board|map|hero|character|patch|set ?up)\b`,
  String.raw`^\s*(?:(?:the )?(?:scene|board|map) is (?:now )?(?:set|up|ready|drawn))\b`,
].join('|'), 'i')

/** A line that is not story at all: an aside to the host, or a character sheet. */
const HOST_ASIDE = /^\s*[([]?\s*(?:ooc|out of character|notes?|tips?|aside|gm note|for the host|host only|setup)\s*[:)\]—-]/i
const SHEET = /\b(?:HP|AC)\s*:?\s*\d|\b(?:STR|DEX|CON|INT|WIS|CHA)\b\s*[:+]?\s*\d/

const unmark = (line: string) => line
  .replace(/^\s*#{1,6}\s+/, '')
  .replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '')
  .replace(/^\s*>\s?/, '')
  .replace(/\*\*|__|`/g, '')
  .replace(/(^|[\s("'“‘])\*([^*\n]+)\*/g, '$1$2')

/** The story in one reply to the host, fit to show a friend; '' when nothing in it is story. */
export function tellingOf(answer: string): string {
  const raw = stripMechanics(stripStaging(stripMetaNotes(String(answer ?? '')))).trim()
  if (/^\W*ready\b/i.test(raw) && raw.length <= 40) return ''
  const out: string[] = []
  let cut = false
  for (const line of raw.split(/\n+/)) {
    if (cut) break
    if (/^\s*(?:[-*_]\s*){3,}$/.test(line) || HOST_ASIDE.test(unmark(line)) || SHEET.test(line)) continue
    const kept: string[] = []
    for (const sentence of unmark(line).split(/(?<=[.!?]["'”’)]?)\s+/)) {
      if (PICK_OFFER.test(sentence)) { cut = true; break }
      if (sentence.trim() && !HOST_ONLY.test(sentence)) kept.push(sentence.trim())
    }
    // A line that only introduced what was cut ("Your heroes:") goes with it.
    const text = kept.join(' ')
    if (text && !(cut && /:\s*$/.test(text))) out.push(text)
  }
  while (out.length && /:\s*$/.test(out[out.length - 1]!)) out.pop()
  const told = out.join('\n\n').trim()
  return told.length >= MIN_CHARS ? told : ''
}

/** The log after one more reply. `opening` starts it again (a new game, or a recap of an old one). */
export function noteTelling(prior: unknown, title: string, answer: string, opening: boolean): StoryLog | null {
  const text = tellingOf(answer)
  if (!text) return null
  const log = prior as StoryLog | null
  const lines = !opening && log && log.title === title && Array.isArray(log.lines) ? [...log.lines] : []
  lines.push(text)
  // The first one is the opening: it stays, the middle goes.
  if (lines.length > MAX_STORY_LINES) lines.splice(1, lines.length - MAX_STORY_LINES)
  return { title, lines }
}

/** What friends are sent when the table opens: the opening, then the latest two tellings. */
export function storySoFar(log: unknown, title: string): string[] {
  const s = log as StoryLog | null
  if (!s || s.title !== title || !Array.isArray(s.lines)) return []
  const lines = s.lines.filter((l): l is string => typeof l === 'string' && l.length > 0)
  return lines.length <= 3 ? lines : [lines[0]!, ...lines.slice(-2)]
}
