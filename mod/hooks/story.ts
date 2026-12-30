// What the host was told before the table existed, kept for the friends who join it. The opening of a solo game is a
// reply in the host's chat; without this, round 1 asked friends "What do you do?" with no story on screen. The mod
// notes each story reply while nobody is hosting, and /loudroll-table-host sends the opening (and where the story has
// got to) to the phones. It is the same text, never a second story.
//
// A reply in the host's chat also talks to the host: which hero they want, which command to type, what was placed on
// the board. None of that is for friends, so `tellingOf` keeps only the story. Pure.

import { stripRoundHeader } from './vendor.js'
import { stripMetaNotes, stripStaging, stripMechanics } from './narration'

export type StoryLog = { title: string; lines: string[] }
export const STORY_KEY = 'loudroll.story'
/** Tellings kept: the opening and the latest few. */
export const MAX_STORY_LINES = 6
const MIN_CHARS = 12

/** A sentence that asks the host to choose a hero. */
const PICK_OFFER = new RegExp([
  String.raw`\bwho (?:do|will|would) you (?:like to |want to )?(?:play|be)\b`,
  String.raw`\bwho (?:are you playing|is your hero|is this (?:story|tale) for)\b`,
  String.raw`\b(?:pick|choose|select) (?:a |an |your |one of (?:these |the )?)?(?:hero(?:es)?|character|adventurer)\b`,
  String.raw`\b(?:or )?(?:describe|make|create|bring) your own\b`,
  String.raw`\b(?:pick|choose) (?:one|who you)\b`,
  String.raw`\byour (?:hero )?(?:choices|options)\b`,
  String.raw`\bthe (?:dwarf fighter|dwarf|fighter|mage|rogue|cleric)\b[^.?!\n]*,[^.?!\n]*\bthe (?:dwarf|fighter|mage|rogue|cleric)\b[^.?!\n]*\bor\b`,
].join('|'), 'i')

// The hero list itself, found by what it is and not by how the Game Master words the question (0.21.0 replay, N1): choices that
// name the ready-made heroes (or the game's own cast), next to a question about which one. Friends have their heroes already.
// A leaked list is a small thing and a cut story is not: when in doubt the text stays. So a list needs three of those heroes or
// "your own" (two names, strangers and bare classes are as likely to be the story), and only the offer goes, never what follows.

/** The four the host is offered at the start (register.tsx, core-quest.json). */
const READY_HEROES = ['Brother Oswin', 'Oswin', 'Bramble', 'Wren', 'Pip']
const anyCase = (words: string) => words.replace(/\b[a-z]/g, c => `[${c.toUpperCase()}${c}]`)
const CLASS = anyCase('(?:dwarf|fighter|mage|rogue|cleric|wizard|thief|priest|healer|warrior|ranger|bard|knight|archer|scout|paladin|druid|witch|lamplighter|wanderer)')
const KIND = String.raw`(?:(?:[Tt]he|[Aa]n?) )?(?:[A-Za-z'’-]+ ){0,3}?${CLASS}(?: ${CLASS})?\b`
const MORE = String.raw`(?: (?:with|who|of) (?:(?! (?:or|and) )[^,;:.?!()])*)?`
const JOIN = String.raw`(?: ?[,:(—–] ?| - | )`
/** Words a choice may hold besides the heroes themselves. */
const FILLER = new Set('or and either maybe perhaps else someone somebody one of your own a an the new hero heroes character describe make create bring roll build invent give me us name class their kind you can also just tell could may'.split(' '))
/** A question, or a heading, that is about which hero. */
const CHOOSING = /\b(?:who(?:m|se)?|which|play(?:s|ing)?|pick|choose|be|hero(?:es)?|character)\b/i
const BE_ONE = /\b(?:be|play(?:s|ing)?|pick|choose|hero)\b/i

type Names = { any: RegExp; known: RegExp }
/** `heroes`: the different ready-made or cast heroes named. `any`: every mention, strangers and bare classes too. */
type Choice = { heroes: Set<string>; any: number; or: boolean; own: boolean }

function namesOf(cast: readonly string[]): Names {
  const known = [...READY_HEROES, ...cast].map(n => n.replace(/[^\p{L}\p{N} '’-]/gu, '').trim()).filter(n => n.length > 1).sort((a, b) => b.length - a.length).join('|')
  return {
    known: new RegExp(String.raw`\b(?:${known})\b`, 'u'),
    any: new RegExp([
      String.raw`\b(?:${known})\b(?:${JOIN}${KIND}\)?)?${MORE}`,
      String.raw`\b(?!(?:Or|And|The|An?|Your|You|Will|Be|Is)\b)\p{Lu}[\p{L}'’-]+${JOIN}${KIND}${MORE}\)?`, // a new face: only with what they are
      String.raw`\b(?:[Tt]he|[Aa]n?) (?:[a-z'’-]+ ){0,2}?${CLASS}\b${MORE}`,
    ].join('|'), 'gu'),
  }
}
const heroOf = (name: string) => (name === 'Oswin' ? 'Brother Oswin' : name)

/** What `text` offers when it is nothing but heroes (and "or your own"); null when it says anything else. */
function choiceIn(text: string, who: Names): Choice | null {
  const bare = text.replace(/\([^()]*\d[^()]*\)/g, ' ') // a sheet in brackets
  const heroes = new Set<string>()
  let any = 0
  const rest = bare.replace(who.any, m => {
    any++
    const name = who.known.exec(m)
    if (name && name.index === 0) heroes.add(heroOf(name[0]))
    return ' '
  })
  const words = rest.toLowerCase().match(/\p{L}+/gu) ?? []
  if (!words.every(w => FILLER.has(w))) return null
  const own = /\byour own\b/i.test(bare)
  return any || own ? { heroes, any, or: /\bor\b/i.test(bare), own } : null
}
const enough = (c: Choice | null) => !!c && c.any > 0 && (c.own || c.heroes.size >= 3)

/** One sentence that asks and lists together: "Who plays: A, B or C?", "A, B or C: who will it be?", "Will you be A, B or C?". */
function offers(sentence: string, who: Names): boolean {
  const colon = /^([^:—]*)[:—]([\s\S]*)$/.exec(sentence)
  if (colon) {
    const [, lead, tail] = colon as unknown as [string, string, string]
    const after = choiceIn(tail, who)
    if (enough(after) && (after!.or || after!.own || CHOOSING.test(lead))) return true
    if (enough(choiceIn(lead, who)) && CHOOSING.test(tail)) return true
  }
  const first = who.any.exec(sentence)
  who.any.lastIndex = 0
  if (!first || !BE_ONE.test(sentence.slice(0, first.index))) return false
  const rest = choiceIn(sentence.slice(first.index), who)
  return enough(rest) && rest!.or
}

/**
 * Lines that each start with another hero, three or more in a row, whatever is said about them (a sheet of choices, or a table).
 * A line of story starts with a hero too, so the line must look like an entry: no full stop, or the name and then what they are.
 */
function listedLines(lines: string[], who: Names): Set<number> {
  const entry = (line: string): string | null => {
    const text = line.replace(/^\s*\|\s*/, '')
    const name = who.known.exec(text)
    if (!name || name.index !== 0) return null
    const rest = text.slice(name[0].length)
    const sheet = /^\s*(?:[:—–(|]|- )/.test(rest) && !/\byou(?:r)?\b/i.test(rest)
    const kind = new RegExp(String.raw`^,? (?:(?:[Tt]he|[Aa]n?) )(?:[A-Za-z'’-]+ ){0,3}?${CLASS}(?: ${CLASS})?(?:[.;!]?\s*$|\s*[:—–(]| - |,? (?:with|who|of)\b)`).test(rest)
    return sheet || kind || !/[.!?]["'”’)]*\s*$/.test(text) ? heroOf(name[0]) : null
  }
  const found = new Set<number>()
  for (let i = 0; i < lines.length; i++) {
    const seen = new Set<string>()
    let end = i
    for (let h: string | null; end < lines.length && (h = entry(lines[end]!)) && !seen.has(h); end++) seen.add(h)
    if (seen.size < 3) continue
    let from = i
    if (/^\s*\|/.test(lines[i]!)) while (from > 0 && /^\s*\|/.test(lines[from - 1]!)) from-- // the table's own head
    for (let n = from; n < end; n++) found.add(n)
    i = end - 1
  }
  return found
}

/** The sentences that offer the heroes: the list, the question that goes with it and a heading over it. Nothing else. */
function offerIn(units: { line: number; text: string }[], lines: string[], who: Names): Set<number> {
  const drop = new Set<number>()
  const asks = (i: number) => /[?:]["'”’)]?$/.test(units[i]?.text ?? '') && CHOOSING.test(units[i]!.text)
  const choice = units.map(u => choiceIn(u.text, who))
  const entries = listedLines(lines, who)
  units.forEach((u, i) => {
    if (entries.has(u.line)) {
      drop.add(i)
      for (const n of [i - 1, i + 1]) if (units[n] && !entries.has(units[n]!.line) && asks(n)) drop.add(n)
    }
    const asked = PICK_OFFER.test(u.text)
    if (!asked && !offers(u.text, who)) return
    drop.add(i)
    for (let n = i + 1; choice[n]; n++) drop.add(n) // the names under the question
    if (/\?["'”’)]?$/.test(u.text)) for (let n = i - 1; choice[n]; n--) drop.add(n) // or over it
  })
  for (let i = 0; i < units.length; i++) {
    let end = i
    while (choice[end]) end++
    if (end === i) continue
    const run = choice.slice(i, end) as Choice[]
    const heroes = new Set(run.flatMap(c => [...c.heroes]))
    const listed = run.some(c => c.any > 0) && (run.some(c => c.own) || (heroes.size >= 3
      && (run.some(c => c.or) || asks(i - 1) || asks(end) || new Set(units.slice(i, end).map(u => u.line)).size >= 3)))
    if (listed) {
      for (let n = i; n < end; n++) drop.add(n)
      if (asks(i - 1)) drop.add(i - 1)
      if (asks(end)) drop.add(end)
    }
    i = end - 1
  }
  for (let i = units.length - 2; i >= 0; i--) if (drop.has(i + 1) && /:\s*$/.test(units[i]!.text)) drop.add(i)
  return drop
}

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

/**
 * The story in one reply to the host, fit to show a friend; '' when nothing in it is story. `cast`: the game's own heroes.
 * `setup`: the host has no hero yet, so whatever the reply asks, it asks the host (about their hero, the options, the
 * setup), however it words it. A question somebody says aloud in the story, in quotation marks, stays.
 */
export function tellingOf(answer: string, cast: readonly string[] = [], setup = false): string {
  const raw = stripRoundHeader(stripMechanics(stripStaging(stripMetaNotes(String(answer ?? '')))).trim())
  if (/^\W*ready\b/i.test(raw) && raw.length <= 40) return ''
  const lines = raw.split(/\n+/)
  const units: { line: number; text: string; shown: boolean }[] = []
  lines.forEach((line, n) => {
    if (/^\s*(?:[-*_]\s*){3,}$/.test(line) || HOST_ASIDE.test(unmark(line))) return
    const sheet = SHEET.test(line)
    for (const sentence of unmark(line).split(/(?<=[.!?]["'”’)]?)\s+/)) {
      const text = sentence.trim()
      if (text) units.push({ line: n, text, shown: !sheet && !HOST_ONLY.test(text) && !(setup && /\?\)?$/.test(text)) })
    }
  })
  const offer = offerIn(units, lines.map(unmark), namesOf(cast))
  const kept = new Map<number, string[]>()
  units.forEach((u, i) => { if (u.shown && !offer.has(i)) kept.set(u.line, [...(kept.get(u.line) ?? []), u.text]) })
  const out = [...kept.values()].map(l => l.join(' '))
  while (out.length && /:\s*$/.test(out[out.length - 1]!)) out.pop() // a line that only introduced what was cut
  const told = out.join('\n\n').trim()
  return told.length >= MIN_CHARS ? told : ''
}

/** The log after one more reply. `opening` starts it again (a new game, or a recap of an old one). */
export function noteTelling(prior: unknown, title: string, answer: string, opening: boolean, cast: readonly string[] = [], setup = false): StoryLog | null {
  const text = tellingOf(answer, cast, setup)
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
