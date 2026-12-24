// Murder mystery: the sealed case and the public clue board. Pure and JSON-only.
//
// A case is SEALED once (loudroll_case seal, or an authored case from ./cases.ts) and stored in
// world.mystery.case. It is the whole truth: culprit, secrets, every clue. It is never drawn and never put in a
// tool result before the reveal. Everything the pane and the player may see lives in world.mystery.board (the
// suspects' public roster, the clues found so far, suspicion marks, accusations, the case clock and, once the case
// closes, the verdict). The renderer only ever receives the board (see sim.ts frameOf), so a leak would need a
// bug in this file, not a slip in the drawing code.
//
// Multiplayer later: `board` is what a relay broadcasts; `case` stays with the host (the GM). Per-seat secret
// clues would be a `to:` list on a found clue.

import type {
  MysteryAccusation, MysteryBoard, MysteryCase, MysteryClue, MysteryDifficulty, MysteryFoundClue, MysteryProof, MysteryRoom, MysterySuspect, MysteryVerdict,
  TabletopBiome, TabletopCharSprite, TabletopEntityPatch, TabletopItemSprite, TabletopPatch, TabletopWorld,
} from '../types'
import { applyPatch, autoPlace, CHAR_SPRITES, clueIcon, ITEM_SPRITES, newWorld, skyFromName } from './vendor.js'

// ---------- rooms ----------

export const ROOMS: Record<MysteryRoom, { biome: TabletopBiome; name: string }> = {
  parlor: { biome: 'manor', name: 'The Parlor' },
  library: { biome: 'library', name: 'The Library' },
  study: { biome: 'study', name: 'The Study' },
  kitchen: { biome: 'kitchen', name: 'The Kitchen' },
  garden: { biome: 'garden', name: 'The Garden' },
  cellar: { biome: 'cellar', name: 'The Cellar' },
  taproom: { biome: 'tavern', name: 'The Taproom' },
}
export const ROOM_KEYS = Object.keys(ROOMS) as MysteryRoom[]
export const roomName = (c: MysteryCase | null | undefined, r: MysteryRoom): string => c?.roomNames?.[r] ?? ROOMS[r].name
/** The room whose backdrop is showing (rooms map one-to-one onto biomes). */
export function roomOf(biome: TabletopBiome): MysteryRoom | null {
  return ROOM_KEYS.find(k => ROOMS[k].biome === biome) ?? null
}

export const DETECTIVE_ID = 'detective'
/** The longest description of a room's look or a suspect's look in a case (the board draws them from these words). */
export const MAX_LOOK_WORDS = 120
export const WRONG_TRIES: Record<MysteryDifficulty, number> = { cozy: 3, classic: 1 }
/** Minutes the case clock moves per story turn. */
export const TURN_MINUTES = 10

// ---------- worlds ----------

export const isMystery = (w: TabletopWorld | null | undefined): w is TabletopWorld & { mystery: NonNullable<TabletopWorld['mystery']> } =>
  !!w && w.mode === 'mystery' && !!w.mystery

export function newBoard(difficulty: MysteryDifficulty): MysteryBoard {
  return { status: 'unsealed', difficulty, suspects: [], found: [], suspicion: {}, accusations: [], wrongLeft: WRONG_TRIES[difficulty], minutes: 22 * 60, turns: 0, wrongN: 0 }
}

/** A fresh mystery campaign: night at the manor, no case yet (the GM seals one, or an authored case is sealed at once). */
export function newMysteryWorld(title: string, difficulty: MysteryDifficulty = 'classic'): TabletopWorld {
  const w = newWorld(title.trim() || 'A Death in the House')
  return {
    ...w,
    title: w.title === 'Untitled Campaign' ? 'A Death in the House' : w.title,
    mode: 'mystery',
    scene: { biome: 'manor', name: 'The Parlor' },
    log: ['A scream in the night. The house falls silent.'],
    mystery: { case: null, board: newBoard(difficulty) },
  }
}

// ---------- validation ----------

const ID_RE = /^[a-z0-9_-]{1,24}$/
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const PROOFS: readonly MysteryProof[] = ['means', 'motive', 'opportunity']
const STOP = new Set(['the', 'and', 'with', 'his', 'her', 'their', 'from', 'that', 'this', 'for', 'was', 'into', 'a', 'an', 'of', 'to', 'in', 'on', 'by', 'at', 'be', 'it', 'as', 'or', 'so', 'he', 'she', 'they', 'him', 'them', 'had', 'has', 'have', 'because', 'about', 'over', 'out'])

/** Honorifics that do not identify anyone ("Mr." is in half the cast). */
const TITLES = new Set(['mr', 'mrs', 'ms', 'miss', 'lady', 'lord', 'dr', 'doctor', 'colonel', 'col', 'chef', 'old', 'sir'])

/** The `table` block (choice lists for a hosted table, #302): a short motive label plus 2-4 wrong weapons and wrong motives. */
function tableLists(v: unknown, errors: string[]): MysteryCase['table'] {
  if (!isObj(v)) { errors.push('table must be {motive, weapons: [2-4], motives: [2-4]}'); return undefined }
  const label = (x: unknown, where: string) => (typeof x === 'string' && x.trim().length >= 3 && x.trim().length <= 60 ? x.trim() : (errors.push(`${where} must be text of 3-60 characters`), ''))
  const list = (x: unknown, where: string) => (Array.isArray(x) && x.length >= 2 && x.length <= 4 ? x.map((y, i) => label(y, `${where}[${i}]`)) : (errors.push(`${where} must list 2-4 wrong answers`), []))
  return { motive: label(v.motive, 'table.motive'), weapons: list(v.weapons, 'table.weapons'), motives: list(v.motives, 'table.motives') }
}

/** Whether a map tag is only the person's role or relation: no word of their name, every word from the role or a title. */
function isRoleTag(tag: string, name: string, role: unknown): boolean {
  const words = norm(tag).split(' ').filter(w => w && w !== 'the')
  const mine = new Set(norm(name).split(' '))
  const job = new Set(typeof role === 'string' ? norm(role).split(' ') : [])
  return words.length > 0 && !words.some(w => mine.has(w) && !TITLES.has(w)) && words.every(w => job.has(w) || TITLES.has(w))
}
/** The word of a name to call someone by: the last one nobody else shares (a surname, else a first name), else the last free one. */
function nameTag(name: string, taken: ReadonlySet<string>, shared: ReadonlySet<string>): string | undefined {
  const free = name.split(/\s+/).reverse().filter(w => w.length >= 2 && w.length <= 12 && !TITLES.has(norm(w)) && norm(w) !== 'the' && !taken.has(w.toLowerCase()))
  return free.find(w => !shared.has(norm(w))) ?? free[0]
}

/** Room keys the model may write as the room's biome or its usual name ("manor", "The Library", "tavern"). */
function roomKey(v: unknown, names: Record<string, string> = {}): unknown {
  if (typeof v !== 'string') return v
  const t = norm(v).replace(/^the /, '')
  if ((ROOM_KEYS as string[]).includes(t) || t === 'anywhere') return t
  const hit = ROOM_KEYS.find(k => ROOMS[k].biome === t || norm(ROOMS[k].name).replace(/^the /, '') === t || norm(names[k] ?? '').replace(/^the /, '') === t)
  return hit ?? v
}
/** "Mr Pembrook" -> "mr-pembrook": the id rule is lowercase letters, digits, - and _, up to 24. */
const slug = (v: string) => v.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24)
/** "10:40 PM", "22:40:00", "9pm", "21.15" -> "HH:MM"; anything else is left for the validator to explain. */
function clock24(v: unknown): unknown {
  if (typeof v !== 'string') return v
  const m = /^\s*(\d{1,2})(?:[:.](\d{2}))?(?::\d{2})?\s*([ap])?\.?\s*m?\.?\s*$/i.exec(v)
  if (!m) return v
  let h = Number(m[1])
  const min = m[2] ?? '00'
  const ap = m[3]?.toLowerCase()
  if (ap) { if (h < 1 || h > 12) return v; h = (h % 12) + (ap === 'p' ? 12 : 0) } else if (!m[2]) return v
  return h > 23 || Number(min) > 59 ? v : `${String(h).padStart(2, '0')}:${min}`
}
/** Whether a clue title fits its card on the pane: two lines of 13 characters, no word cut. */
const fitsCard = (t: string) => t.length <= 26 && t.split(/\s+/).every(w => w.length <= 13) && t.split(/\s+/).reduce<string[]>((ls, w) => { const l = ls.at(-1); if (l !== undefined && `${l} ${w}`.length <= 13) ls[ls.length - 1] = `${l} ${w}`; else ls.push(w); return ls }, []).length <= 2

/** The longest run of leading words that fits a clue card, or '' when fewer than 3 characters would be left. */
function cardTitle(t: string): string {
  const ws = t.trim().split(/\s+/)
  let best = ''
  for (let i = 1; i <= ws.length; i++) {
    const cand = ws.slice(0, i).join(' ')
    if (cand.length <= 18 || fitsCard(cand)) best = cand; else break
  }
  return best.replace(/[,;:\-\s]+$/, '').length >= 3 ? best.replace(/[,;:\-\s]+$/, '') : ''
}
/** A wrong weapon with the words it shares with the true weapon (or its weaponWords) dropped; unchanged when nothing would be left. */
function unlikeWeapon(w: string, weapon: string, extra: string[]): string {
  let cur = w
  for (let i = 0; i < 3; i++) {
    const same = sharedWord(cur, weapon, extra)
    if (!same) return cur
    const kept = cur.split(/\s+/).filter(tok => !norm(tok).includes(norm(same)))
    const next = kept.join(' ').trim()
    if (next.length < 3 || next === cur) return w
    cur = next.charAt(0).toUpperCase() + next.slice(1)
  }
  return sharedWord(cur, weapon, extra) ? w : cur
}

/**
 * Fixes the slips a model makes when it writes a case, before validateCase judges it, and says what it changed. Only
 * shapes are fixed (a case sent as JSON text, ids with capitals or spaces, a 12-hour clock, a single id where a list
 * goes, a room named by its biome, a clue title that still fits its card, a long tag when a name word fits); never the
 * story or the fairness rules, which stay the validator's to refuse.
 */
export function normalizeCase(input: unknown): { raw: unknown; fixes: string[] } {
  const fixes: string[] = []
  let raw = input
  if (typeof raw === 'string') {
    try { raw = JSON.parse(raw); fixes.push('read the case from JSON text') } catch { return { raw, fixes } }
  }
  if (!isObj(raw)) return { raw, fixes }
  const c: Record<string, unknown> = { ...raw }
  const noted = new Set<string>()
  const note = (s: string) => { if (!noted.has(s)) { noted.add(s); fixes.push(s) } }
  // Rooms by biome or name.
  const names = isObj(c.roomNames) ? Object.fromEntries(Object.entries(c.roomNames).map(([k, v]) => [String(roomKey(k)), String(v)])) : {}
  const room = (v: unknown) => { const k = roomKey(v, names); if (k !== v) note('room names read as room keys'); return k }
  if (Array.isArray(c.rooms)) c.rooms = c.rooms.map(room)
  if (isObj(c.roomNames)) c.roomNames = Object.fromEntries(Object.entries(c.roomNames).map(([k, v]) => [String(room(k)), v]))
  c.startRoom = room(c.startRoom)
  const clock = clock24(c.clock)
  if (clock !== c.clock) { note(`clock "${String(c.clock)}" read as ${String(clock)}`); c.clock = clock }
  // Suspect ids (and every reference to them), tags.
  const ids = new Map<string, string>()
  const aliases: [string, unknown[]][] = []
  if (Array.isArray(c.suspects)) {
    // Tags the model already chose are taken, wherever in the list they stand.
    const tags = new Set<string>(c.suspects.flatMap(x => (isObj(x) && typeof x.tag === 'string' && x.tag.trim().length <= 12 && !isRoleTag(x.tag, String(x.name ?? ''), x.role) ? [x.tag.trim().toLowerCase()] : [])))
    const everyone = [...c.suspects, c.victim]
    const others = (me: unknown) => new Set(everyone.flatMap(x => (x !== me && isObj(x) && typeof x.name === 'string' ? norm(x.name).split(' ') : [])))
    c.suspects = c.suspects.map(s0 => {
      if (!isObj(s0)) return s0
      const s: Record<string, unknown> = { ...s0 }
      if (typeof s.id === 'string' && !ID_RE.test(s.id) && slug(s.id)) { note('ids lowercased'); s.id = slug(s.id) }
      if (typeof s.sprite === 'string' && s.sprite !== s.sprite.trim().toLowerCase()) s.sprite = s.sprite.trim().toLowerCase()
      // A role is a public label; an aside after a comma or dash ("hop trader, really the rival's son") is cut off.
      if (typeof s.role === 'string' && s.role.trim().length > 40) {
        const head = s.role.split(/\s*[,;(]\s*|\s+-+\s+/)[0]!.trim()
        if (head && head.length <= 40) { note('long roles cut at their first comma'); s.role = head }
      }
      const name = typeof s.name === 'string' ? s.name : ''
      if (typeof s.tag === 'string' && s.tag.trim().length > 12) {
        const word = nameTag(name, tags, others(s0))
        if (word) { note(`long tags shortened to a name word ("${s.tag.trim()}" -> "${word}")`); s.tag = word }
      }
      // Narration calls people by name, so a tag that only repeats their role ("Niece") takes a word of the name (#474).
      if (typeof s.tag === 'string' && isRoleTag(s.tag, name, s.role)) {
        const word = nameTag(name, tags, others(s0))
        if (word) { note(`tags that repeated the role changed to the person's name ("${s.tag.trim()}" -> "${word}")`); s.tag = word }
      }
      if (typeof s.tag === 'string') tags.add(s.tag.trim().toLowerCase())
      if (typeof s.id === 'string') aliases.push([s.id, [s0.id, name, s.tag]])
      return s
    })
  }
  // References resolve to a final id first; a name, tag or old id is only a fallback and never shadows another suspect's id.
  const final = new Set(aliases.map(([id]) => id))
  for (const [id, keys] of aliases) for (const k of keys) if (typeof k === 'string' && k.trim() && !ids.has(norm(k))) ids.set(norm(k), id)
  // Motive synonyms only grade an accusation, so extras are dropped; weaponWords also guard the hosted weapon list, so
  // only unusable entries go and an overlong list is left for the validator to refuse.
  for (const k of ['weaponWords', 'motiveWords'] as const) {
    const v = c[k]
    if (!Array.isArray(v)) continue
    const kept = v.filter(x => typeof x === 'string' && x.trim() && x.length <= 24).slice(0, k === 'motiveWords' ? 8 : undefined)
    if (kept.length !== v.length) { c[k] = kept; note(`${k} kept to short words${k === 'motiveWords' ? ' (8 at most)' : ''}`) }
  }
  const ref = (v: unknown) => (typeof v === 'string' && !final.has(v) ? ids.get(norm(v)) ?? v : v)
  if (typeof c.culprit === 'string' && ref(c.culprit) !== c.culprit) { note('the culprit read by name'); c.culprit = ref(c.culprit) }
  const list = (v: unknown, map: (x: unknown) => unknown) => {
    if (typeof v === 'string') { note('a single value read as a list'); v = [v] }
    return Array.isArray(v) ? v.map(map) : v
  }
  // A wrong weapon that shares a word with the true one ("Poisoned wine" beside a poisoning) loses that word.
  if (isObj(c.table) && Array.isArray(c.table.weapons) && typeof c.weapon === 'string') {
    const wordsOf = Array.isArray(c.weaponWords) ? c.weaponWords.filter((x): x is string => typeof x === 'string') : []
    const weapon = c.weapon
    c.table = { ...c.table, weapons: c.table.weapons.map(w => {
      if (typeof w !== 'string') return w
      const fixed = unlikeWeapon(w, weapon, wordsOf)
      if (fixed !== w) note(`look-alike wrong weapons reworded ("${w}" -> "${fixed}")`)
      return fixed
    }) }
  }
  if (Array.isArray(c.clues)) {
    c.clues = c.clues.map(x0 => {
      if (!isObj(x0)) return x0
      const x: Record<string, unknown> = { ...x0 }
      if (typeof x.id === 'string' && !ID_RE.test(x.id) && slug(x.id)) { note('ids lowercased'); x.id = slug(x.id) }
      // A clue's picture is the object itself; any word is accepted and matched to a drawing (#474).
      const said = typeof x.icon === 'string' ? x.icon.trim().toLowerCase() : undefined
      const shown = clueIcon(said, x.title, x.found)
      if (said !== shown) note('clue pictures matched to their objects')
      x.icon = shown
      x.room = room(x.room)
      for (const k of ['implicates', 'clears'] as const) if (x[k] !== undefined) x[k] = list(x[k], ref)
      if (typeof x.title === 'string' && x.title.trim().length > 18 && !fitsCard(x.title.trim())) {
        const cut = cardTitle(x.title)
        if (cut) { note('long clue titles cut at a word to fit the card (18 characters, or two lines of 13)'); x.title = cut }
      }
      if (x.proves !== undefined) x.proves = list(x.proves, p => (typeof p === 'string' ? p.trim().toLowerCase() : p))
      if (x.redHerring === 'true' || x.redHerring === 'false') { note('redHerring read as true/false'); x.redHerring = x.redHerring === 'true' }
      return x
    })
  }
  return { raw: c, fixes }
}

export type CaseCheck = { ok: true; case: MysteryCase } | { ok: false; errors: string[] }

/**
 * Parses and validates a case (authored or generated). A case must be fair and solvable:
 * - 4-6 suspects with alibi, secret and motive; the culprit is one of them;
 * - 6-10 clues, each findable in a room the case uses (or 'anywhere' for testimony);
 * - at least 3 honest clues point at the culprit and between them prove means, motive and opportunity;
 * - an honest clue never points at an innocent (only clues flagged redHerring may) and nothing clears the culprit;
 * - the solution needs no clue that cannot be found.
 */
export function validateCase(raw: unknown): CaseCheck {
  const errors: string[] = []
  if (!isObj(raw)) return { ok: false, errors: ['case must be an object'] }
  const str = (v: unknown, where: string, max: number, min = 1): string => {
    if (typeof v !== 'string' || v.trim().length < min || v.trim().length > max) { errors.push(`${where} must be text of ${min}-${max} characters`); return '' }
    return v.trim()
  }
  const words = (v: unknown, where: string): string[] | undefined => {
    if (v === undefined) return undefined
    if (!Array.isArray(v) || v.length > 8 || v.some(x => typeof x !== 'string' || x.trim() === '' || x.length > 24)) { errors.push(`${where} must be a list of up to 8 short words`); return undefined }
    return (v as string[]).map(x => x.trim().toLowerCase())
  }
  const title = str(raw.title, 'title', 60)
  const setting = str(raw.setting, 'setting', 400)
  const vic = isObj(raw.victim) ? raw.victim : (errors.push('victim must be {name, role, found}'), {} as Record<string, unknown>)
  const victim = { name: str(vic.name, 'victim.name', 40), role: str(vic.role, 'victim.role', 60), found: str(vic.found, 'victim.found', 240) }

  const rooms: MysteryRoom[] = []
  if (!Array.isArray(raw.rooms) || raw.rooms.length < 2 || raw.rooms.length > 7) errors.push(`rooms must list 2-7 of ${ROOM_KEYS.join(', ')}`)
  else for (const r of raw.rooms) {
    if (typeof r !== 'string' || !(ROOM_KEYS as string[]).includes(r)) errors.push(`rooms: "${String(r)}" is not one of ${ROOM_KEYS.join(', ')}`)
    else if (rooms.includes(r as MysteryRoom)) errors.push(`rooms: "${r}" is listed twice`)
    else rooms.push(r as MysteryRoom)
  }
  let roomNames: MysteryCase['roomNames']
  if (raw.roomNames !== undefined) {
    if (!isObj(raw.roomNames)) errors.push('roomNames must map room keys to names')
    else {
      roomNames = {}
      for (const [k, v] of Object.entries(raw.roomNames)) {
        if (!(ROOM_KEYS as string[]).includes(k)) errors.push(`roomNames: "${k}" is not a room`)
        else roomNames[k as MysteryRoom] = str(v, `roomNames.${k}`, 24)
      }
    }
  }
  // What each room looks like (#424/#562): free words, drawn as a generated place. Optional; a room with none keeps its painting.
  let roomArt: MysteryCase['roomArt']
  if (raw.roomArt !== undefined) {
    if (!isObj(raw.roomArt)) errors.push('roomArt must map room keys to a short description of how the room looks')
    else {
      roomArt = {}
      for (const [k, v] of Object.entries(raw.roomArt)) {
        if (!(ROOM_KEYS as string[]).includes(k)) errors.push(`roomArt: "${k}" is not a room`)
        else if (!rooms.includes(k as MysteryRoom)) errors.push(`roomArt: "${k}" is not one of the case rooms`)
        else roomArt[k as MysteryRoom] = str(v, `roomArt.${k}`, MAX_LOOK_WORDS, 3)
      }
    }
  }
  const startRoom = raw.startRoom as MysteryRoom
  if (!rooms.includes(startRoom)) errors.push('startRoom must be one of the case rooms')
  const clock = typeof raw.clock === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(raw.clock) ? raw.clock : (errors.push('clock must be "HH:MM" (24h), e.g. "22:40"'), '22:00')

  const suspects: MysterySuspect[] = []
  if (!Array.isArray(raw.suspects) || raw.suspects.length < 4 || raw.suspects.length > 6) errors.push('suspects must list 4-6 people')
  else raw.suspects.forEach((s, i) => {
    const w = `suspects[${i}]`
    if (!isObj(s)) return void errors.push(`${w} must be an object`)
    const id = typeof s.id === 'string' && ID_RE.test(s.id) && s.id !== DETECTIVE_ID ? s.id : (errors.push(`${w}.id must match [a-z0-9_-]{1,24} (lowercase) and not be "${DETECTIVE_ID}"`), `bad${i}`)
    const sprite = typeof s.sprite === 'string' && (CHAR_SPRITES as readonly string[]).includes(s.sprite) && s.sprite !== 'detective' ? (s.sprite as TabletopCharSprite) : (errors.push(`${w}.sprite must be one of ${CHAR_SPRITES.filter(x => x !== 'detective').join(', ')}`), 'villager')
    suspects.push({
      id, sprite,
      name: str(s.name, `${w}.name`, 40), tag: str(s.tag ?? s.name, `${w}.tag (short map name)`, 12), role: str(s.role, `${w}.role`, 40),
      personality: str(s.personality, `${w}.personality`, 240), alibi: str(s.alibi, `${w}.alibi`, 240), secret: str(s.secret, `${w}.secret`, 240), motive: str(s.motive, `${w}.motive`, 240),
      ...(s.look !== undefined ? { look: str(s.look, `${w}.look (how they look: build, hair, face, clothes)`, MAX_LOOK_WORDS, 3) } : {}),
    })
  })
  const ids = suspects.map(s => s.id)
  for (const [k, list] of [['id', ids], ['tag', suspects.map(s => s.tag.toLowerCase())], ['name', suspects.map(s => s.name.toLowerCase())]] as const) {
    const dup = list.find((x, i) => x && list.indexOf(x) !== i)
    if (dup) errors.push(`suspects: two suspects share the ${k} "${dup}"`)
  }
  if (victim.name && suspects.some(s => s.name.toLowerCase() === victim.name.toLowerCase())) errors.push('the victim cannot also be a suspect')
  const culprit = typeof raw.culprit === 'string' && ids.includes(raw.culprit) ? raw.culprit : (errors.push(`culprit must be one of the suspect ids (${ids.join(', ')})`), '')
  const method = str(raw.method, 'method', 400)
  const weapon = str(raw.weapon, 'weapon', 60)
  const motive = str(raw.motive, 'motive', 300)
  const weaponWords = words(raw.weaponWords, 'weaponWords')
  const motiveWords = words(raw.motiveWords, 'motiveWords')
  const timeline: string[] = []
  if (!Array.isArray(raw.timeline) || raw.timeline.length < 3 || raw.timeline.length > 12) errors.push('timeline must list 3-12 moments')
  else raw.timeline.forEach((t, i) => { const v = str(t, `timeline[${i}]`, 240); if (v) timeline.push(v) })
  const solution = str(raw.solution, 'solution', 700)
  const table = raw.table === undefined ? undefined : tableLists(raw.table, errors)

  // A clue title is pinned on a small card: 18 characters, or longer when it still wraps onto the card's two lines.
  const clueTitle = (v: unknown, w: string) => (typeof v === 'string' && v.trim().length > 18 && fitsCard(v.trim()) ? v.trim() : str(v, `${w}.title (it must fit a small clue card)`, 18))
  const clues: MysteryClue[] = []
  if (!Array.isArray(raw.clues) || raw.clues.length < 6 || raw.clues.length > 10) errors.push('clues must list 6-10 clues')
  else raw.clues.forEach((c, i) => {
    const w = `clues[${i}]`
    if (!isObj(c)) return void errors.push(`${w} must be an object`)
    const id = typeof c.id === 'string' && ID_RE.test(c.id) ? c.id : (errors.push(`${w}.id must match [a-z0-9_-]{1,24} (lowercase)`), `bad${i}`)
    const icon = typeof c.icon === 'string' && (ITEM_SPRITES as readonly string[]).includes(c.icon) ? (c.icon as TabletopItemSprite) : (errors.push(`${w}.icon must be one of ${ITEM_SPRITES.join(', ')}`), 'scroll')
    const room = c.room === 'anywhere' ? 'anywhere' : rooms.includes(c.room as MysteryRoom) ? (c.room as MysteryRoom) : (errors.push(`${w}.room must be one of the case rooms (${rooms.join(', ')}) or "anywhere" (testimony)`), 'anywhere')
    const idList = (v: unknown, k: string): string[] | undefined => {
      if (v === undefined) return undefined
      if (!Array.isArray(v) || v.some(x => typeof x !== 'string' || !ids.includes(x))) { errors.push(`${w}.${k} must list suspect ids (${ids.join(', ')})`); return undefined }
      return [...new Set(v as string[])]
    }
    const proves = c.proves === undefined ? undefined : Array.isArray(c.proves) && c.proves.every(p => (PROOFS as readonly unknown[]).includes(p)) ? [...new Set(c.proves as MysteryProof[])] : (errors.push(`${w}.proves must list means, motive and/or opportunity`), undefined)
    if (c.redHerring !== undefined && typeof c.redHerring !== 'boolean') errors.push(`${w}.redHerring must be true or false`)
    const clue: MysteryClue = {
      id, icon, room, title: clueTitle(c.title, w), found: str(c.found, `${w}.found`, 240), reveals: str(c.reveals, `${w}.reveals`, 240),
      ...(idList(c.implicates, 'implicates') ? { implicates: idList(c.implicates, 'implicates')! } : {}),
      ...(idList(c.clears, 'clears') ? { clears: idList(c.clears, 'clears')! } : {}),
      ...(proves ? { proves } : {}),
      ...(c.redHerring === true ? { redHerring: true } : {}),
    }
    clues.push(clue)
  })
  const dupClue = clues.map(c => c.id).find((x, i, a) => a.indexOf(x) !== i)
  if (dupClue) errors.push(`clues: the id "${dupClue}" is used twice`)
  if (errors.length) return { ok: false, errors }

  // Fair play: the honest clues must convict the culprit and nobody else.
  for (const c of clues) {
    const both = (c.implicates ?? []).filter(id => (c.clears ?? []).includes(id))
    if (both.length) errors.push(`clue "${c.id}" both implicates and clears ${both.join(', ')}`)
    if ((c.clears ?? []).includes(culprit)) errors.push(`clue "${c.id}" clears the culprit; nothing may clear the guilty`)
    if (c.redHerring) {
      if (!(c.implicates ?? []).length) errors.push(`red herring "${c.id}" must implicate an innocent suspect`)
      if ((c.implicates ?? []).includes(culprit)) errors.push(`red herring "${c.id}" points at the culprit; a red herring misleads toward an innocent`)
      if ((c.proves ?? []).length) errors.push(`red herring "${c.id}" cannot prove means, motive or opportunity`)
    } else {
      const innocents = (c.implicates ?? []).filter(id => id !== culprit)
      if (innocents.length) errors.push(`clue "${c.id}" points at ${innocents.join(', ')} who is innocent; flag it redHerring: true or point it at the culprit`)
    }
  }
  const against = clues.filter(c => !c.redHerring && (c.implicates ?? []).includes(culprit))
  if (against.length < 3) errors.push(`only ${against.length} honest clue(s) point at the culprit; a fair case needs at least 3`)
  const proven = new Set(against.flatMap(c => c.proves ?? []))
  const missing = PROOFS.filter(p => !proven.has(p))
  if (missing.length) errors.push(`the clues against the culprit never prove ${missing.join(', ')}; give them means, motive and opportunity`)
  const anywhere = clues.filter(c => c.room === 'anywhere').length
  if (anywhere > 3) errors.push(`${anywhere} clues are "anywhere"; at most 3 may be testimony, the rest must be found in rooms`)
  const placed = new Set(clues.filter(c => c.room !== 'anywhere').map(c => c.room))
  if (placed.size < Math.min(3, rooms.length)) errors.push(`clues are hidden in only ${placed.size} room(s); spread them over at least ${Math.min(3, rooms.length)}`)
  if (table) {
    // A hosted table offers these in its accusation lists: none may name a suspect, and no wrong weapon may be the right one.
    const names = suspects.flatMap(x => [x.name, x.tag]).flatMap(keywords).filter(w => !TITLES.has(w))
    // The true weapon is offered too, word for word: it must not name anyone either.
    for (const t of [weapon, table.motive, ...table.weapons, ...table.motives]) {
      const hit = keywords(t).find(w => names.includes(w))
      if (hit) errors.push(`table: "${t}" names a suspect ("${hit}"); choice labels must not name anyone`)
    }
    for (const w of table.weapons) {
      const same = sharedWord(w, weapon, weaponWords)
      if (same) errors.push(`table.weapons: "${w}" shares "${same}" with the true weapon or its weaponWords; reword it (or drop "${same}" from weaponWords if it is not the weapon itself)`)
    }
    const all = [table.motive, ...table.motives].map(norm)
    if (new Set(all).size < all.length) errors.push('table: the motive labels must all differ')
  }
  if (errors.length) return { ok: false, errors }

  return {
    ok: true,
    case: {
      v: 1, ...(typeof raw.key === 'string' ? { key: raw.key } : {}), title, setting, victim, rooms, ...(roomNames ? { roomNames } : {}), ...(roomArt && Object.keys(roomArt).length ? { roomArt } : {}), startRoom, clock,
      suspects, culprit, method, weapon, ...(weaponWords ? { weaponWords } : {}), motive, ...(motiveWords ? { motiveWords } : {}), timeline, clues, solution,
      ...(table ? { table } : {}),
    },
  }
}

// ---------- sealing ----------

export type MysteryResult = { ok: true; world: TabletopWorld; text: string } | { ok: false; errors: string[] }

const parseClock = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number) as [number, number]; return h * 60 + m }
/** "11:40 PM" from minutes after midnight. */
export function clockText(minutes: number): string {
  const m = ((Math.round(minutes) % 1440) + 1440) % 1440
  const h = Math.floor(m / 60)
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}

/** Where people stand in a room: a staggered row so bodies, tags and bubbles have air. */
export const LINEUP: readonly { x: number; y: number }[] = [{ x: 2, y: 4 }, { x: 5, y: 5 }, { x: 8, y: 4 }, { x: 11, y: 5 }, { x: 14, y: 4 }, { x: 3, y: 7 }, { x: 13, y: 7 }]

/** The public words a suspect is drawn from: their `look`, else role and manner (those are public: the hosted narrator gets them too). */
export const suspectLook = (s: Pick<MysterySuspect, 'look' | 'role' | 'personality'>): string => (s.look ?? `${s.role}. ${s.personality}`).slice(0, 180)

/** Seals the case into a mystery world that has none yet, and stages the opening: everyone gathered in the start room. */
export function sealCase(world: TabletopWorld, kase: MysteryCase): MysteryResult {
  if (!isMystery(world)) return { ok: false, errors: ['this campaign is not a murder mystery (start one with /loudroll-start mystery)'] }
  if (world.mystery.case) return { ok: false, errors: ['the case is already sealed; it cannot be changed. Use loudroll_case {action: "review"} to re-read it.'] }
  const board: MysteryBoard = {
    ...world.mystery.board,
    status: 'open',
    // The words each suspect is drawn from: the case's own `look`, else their public role and manner (never the secret, alibi or motive).
    suspects: kase.suspects.map(s => ({ id: s.id, name: s.name, tag: s.tag, role: s.role, sprite: s.sprite, look: suspectLook(s) })),
    victim: kase.victim.name,
    minutes: parseClock(kase.clock),
  }
  const sealed: TabletopWorld = { ...world, title: world.title === 'A Death in the House' ? kase.title.slice(0, 60) : world.title, mystery: { case: kase, board } }
  const hero = world.entities.find(e => e.id === DETECTIVE_ID)
  const people: TabletopEntityPatch[] = kase.suspects.map((s, i) => ({ id: s.id, name: s.tag, kind: 'npc', sprite: s.sprite, x: LINEUP[i]!.x, y: LINEUP[i]!.y, facing: 'down' }))
  const patch: TabletopPatch = {
    // The setting's words set the night's weather ("a storm-lashed manor"), as a scene name would.
    scene: { biome: ROOMS[kase.startRoom].biome, name: roomName(kase, kase.startRoom), ...skyFromName(kase.setting) },
    entities: [hero ? { id: DETECTIVE_ID, x: 8, y: 8, facing: 'up' } : { id: DETECTIVE_ID, name: 'Inspector', kind: 'hero', sprite: 'detective', x: 8, y: 8, facing: 'up' }, ...people],
    log: `${kase.victim.name} is dead. ${kase.victim.found}`.slice(0, 200),
  }
  // Through the Game Master's door like any scene move: the start room's own words (roomArt) become its generated place.
  const placed = autoPlace(sealed, patch)
  const r = applyPatch(sealed, placed.patch)
  if (!r.ok) return { ok: false, errors: r.errors }
  return {
    ok: true,
    world: r.world,
    text: `Case sealed: "${kase.title}". ${kase.suspects.length} suspects (entity ids ${kase.suspects.map(s => `${s.id}=${s.tag}`).join(', ')}), ${kase.clues.length} clues (ids ${kase.clues.map(c => c.id).join(', ')}). The opening is staged in ${roomName(kase, kase.startRoom)}; the detective is "${DETECTIVE_ID}". The truth is locked: re-read it privately with {action: "review"}.${placed.drew.length ? ` ${placed.drew.join(' ')}` : ''}`,
  }
}

// ---------- clues ----------

/** Adds clues to the board. Each must exist and be found where it is hidden (the current scene's room, or anywhere for testimony). */
export function revealClues(world: TabletopWorld, ids: string[]): MysteryResult {
  if (!isMystery(world)) return { ok: false, errors: ['clue is only for murder-mystery campaigns'] }
  const kase = world.mystery.case
  if (!kase) return { ok: false, errors: ['no case is sealed yet: call loudroll_case {action: "seal", case: {...}} first'] }
  if (world.mystery.board.status !== 'open') return { ok: false, errors: ['the case is closed'] }
  const here = roomOf(world.scene.biome)
  const errors: string[] = []
  const add: MysteryFoundClue[] = []
  const notes: string[] = []
  for (const id of ids) {
    const c = kase.clues.find(x => x.id === id)
    if (!c) { errors.push(`clue "${id}" is not in the sealed case (ids: ${kase.clues.map(x => x.id).join(', ')})`); continue }
    if (world.mystery.board.found.some(f => f.id === id) || add.some(f => f.id === id)) { notes.push(`"${c.title}" was already on the board`); continue }
    if (c.room !== 'anywhere' && c.room !== here) { errors.push(`clue "${id}" is hidden in ${roomName(kase, c.room)}; set the scene there (biome ${ROOMS[c.room].biome}) before it is found`); continue }
    add.push({ id: c.id, title: c.title, icon: c.icon, room: c.room === 'anywhere' ? 'testimony' : roomName(kase, c.room), text: c.found, turn: world.mystery.board.turns })
  }
  if (errors.length) return { ok: false, errors }
  const board: MysteryBoard = { ...world.mystery.board, found: [...world.mystery.board.found, ...add] }
  const text = add.length
    ? add.map(f => { const c = kase.clues.find(x => x.id === f.id)!; return `Clue found: ${f.title} (${f.room}). Seen: ${c.found} Meaning (for you, the GM; let the player work it out): ${c.reveals}` }).join('\n')
    : ''
  return { ok: true, world: { ...world, mystery: { ...world.mystery, board } }, text: [text, ...notes].filter(Boolean).join('\n') }
}

/** One counted story turn: the case clock moves on. */
export function mysteryTurn(world: TabletopWorld): TabletopWorld {
  if (!isMystery(world) || world.mystery.board.status !== 'open') return world
  const b = world.mystery.board
  return { ...world, mystery: { ...world.mystery, board: { ...b, turns: b.turns + 1, minutes: b.minutes + TURN_MINUTES } } }
}

// ---------- suspects ----------

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()

/** Finds a suspect by id, tag, full name, role or one distinctive word of the name. Ambiguous or unknown: null plus a hint. */
export function findSuspect(board: MysteryBoard, who: string): { id: string } | { error: string } {
  const q = norm(who).replace(/^(the|mr|mrs|ms|miss|lady|lord|dr|doctor|colonel|col|chef|old)\s+/, '')
  const full = norm(who)
  if (!full) return { error: 'name a suspect' }
  const roster = board.suspects
  const exact = roster.filter(s => [s.id, norm(s.tag), norm(s.name), norm(s.role)].includes(full) || [s.id, norm(s.tag), norm(s.name), norm(s.role)].includes(q))
  if (exact.length === 1) return { id: exact[0]!.id }
  const words = q.split(' ').filter(x => x.length >= 3 && !STOP.has(x))
  const hits = roster.filter(s => words.some(wd => `${norm(s.name)} ${norm(s.tag)} ${norm(s.role)} ${s.id}`.split(' ').includes(wd)))
  if (hits.length === 1) return { id: hits[0]!.id }
  const list = roster.map(s => `${s.tag} (${s.role})`).join(', ')
  return { error: hits.length > 1 ? `"${who}" could be ${hits.map(s => s.tag).join(' or ')}; be more specific` : `no suspect called "${who}". Suspects: ${list}` }
}

export function setSuspicion(world: TabletopWorld, who: string, level: string): MysteryResult {
  if (!isMystery(world) || !world.mystery.case) return { ok: false, errors: ['no murder-mystery case is open'] }
  const lv = level.toLowerCase()
  const mark = lv === 'high' || lv === 'hi' || lv === 'sus' || lv === '+' ? 'high' : lv === 'low' || lv === 'lo' || lv === '-' ? 'low' : lv === 'clear' || lv === 'none' || lv === 'off' || lv === '0' ? null : undefined
  if (mark === undefined) return { ok: false, errors: ['Usage: /loudroll-mystery-suspect <name> high|low|clear'] }
  const found = findSuspect(world.mystery.board, who)
  if ('error' in found) return { ok: false, errors: [found.error] }
  const suspicion = { ...world.mystery.board.suspicion }
  if (mark) suspicion[found.id] = mark
  else delete suspicion[found.id]
  const s = world.mystery.board.suspects.find(x => x.id === found.id)!
  return { ok: true, world: { ...world, mystery: { ...world.mystery, board: { ...world.mystery.board, suspicion } } }, text: mark ? `${s.tag}: suspicion ${mark}.` : `${s.tag}: suspicion cleared.` }
}

// ---------- accusation ----------

/** Splits "butler with the candlestick because of the will" into its parts. */
export function parseAccusation(text: string): { suspect: string; weapon?: string; motive?: string } {
  let rest = text.trim().replace(/^(that\s+)?/i, '')
  let motive: string | undefined
  let weapon: string | undefined
  const because = /\s+(?:because(?:\s+of)?|for|over|motive:?)\s+(.+)$/i.exec(rest)
  if (because) { motive = because[1]!.trim(); rest = rest.slice(0, because.index) }
  const withM = /\s+(?:with|using|by)\s+(.+)$/i.exec(rest)
  if (withM) { weapon = withM[1]!.trim(); rest = rest.slice(0, withM.index) }
  rest = rest.replace(/\s+(did it|is the (?:killer|murderer|culprit)|killed .*|murdered .*)$/i, '').trim()
  return { suspect: rest, ...(weapon ? { weapon } : {}), ...(motive ? { motive } : {}) }
}

const keywords = (s: string) => norm(s).split(' ').filter(w => w.length >= 3 && !STOP.has(w))
/** Whether the player's words name the thing: any distinctive word of it, or one of its listed synonyms. */
export function matches(said: string | undefined, truth: string, extra: string[] = []): boolean {
  return !!sharedWord(said, truth, extra)
}
/** The word (or listed synonym) the player's words share with the thing, if any. */
function sharedWord(said: string | undefined, truth: string, extra: string[] = []): string | undefined {
  if (!said) return undefined
  const heard = new Set(keywords(said))
  const said2 = norm(said)
  return keywords(truth).find(w => heard.has(w)) ?? extra.find(w => said2.includes(norm(w)))
}

/** Honest clues (the ones that matter for grading): everything that is not a red herring. */
export const keyClues = (c: MysteryCase) => c.clues.filter(x => !x.redHerring)
/** Turns a good detective needs: two per clue plus a few to talk and move. */
export const parTurns = (c: MysteryCase) => c.clues.length * 2 + 4

export function gradeOf(c: MysteryCase, b: MysteryBoard, weaponOk: boolean, wrong: number): 'A' | 'B' | 'C' {
  const key = keyClues(c)
  const found = key.filter(k => b.found.some(f => f.id === k.id)).length
  const ratio = key.length ? found / key.length : 1
  let pts = ratio >= 0.75 ? 2 : ratio >= 0.5 ? 1 : 0
  if (b.turns <= parTurns(c)) pts += 1
  if (weaponOk) pts += 1
  pts -= wrong
  return pts >= 4 ? 'A' : pts >= 2 ? 'B' : 'C'
}

export type AccuseResult =
  | { ok: false; errors: string[] }
  | { ok: true; world: TabletopWorld; correct: boolean; final: boolean; text: string; gm: string }

/**
 * The accusation. Right: the case is solved and graded. Wrong: a try is spent (classic has one, cozy three); out of
 * tries, the case is lost and the truth comes out. Either way the closing is staged as a drawing-room reveal: all the
 * suspects in a row with the culprit in the middle, for the spotlight.
 */
export function accuse(world: TabletopWorld, input: { suspect: string; weapon?: string; motive?: string }): AccuseResult {
  if (!isMystery(world)) return { ok: false, errors: ['accusations are for murder-mystery campaigns (/loudroll-start mystery)'] }
  const kase = world.mystery.case
  const b = world.mystery.board
  if (!kase) return { ok: false, errors: ['no case is sealed yet'] }
  if (b.status !== 'open') return { ok: false, errors: [`the case is already ${b.status}`] }
  const found = findSuspect(b, input.suspect)
  if ('error' in found) return { ok: false, errors: [found.error] }
  if (b.accusations.some(a => a.suspect === found.id)) return { ok: false, errors: [`${b.suspects.find(s => s.id === found.id)!.tag} was already accused and cleared; accuse someone else`] }
  const accused = kase.suspects.find(s => s.id === found.id)!
  const correct = accused.id === kase.culprit
  const weaponOk = matches(input.weapon, kase.weapon, kase.weaponWords)
  const acc: MysteryAccusation = { suspect: accused.id, ...(input.weapon ? { weapon: input.weapon.slice(0, 60) } : {}), ...(input.motive ? { motive: input.motive.slice(0, 120) } : {}), correct, turn: b.turns }
  const accusations = [...b.accusations, acc]
  const wrong = accusations.filter(a => !a.correct).length
  const wrongLeft = correct ? b.wrongLeft : b.wrongLeft - 1

  if (!correct && wrongLeft > 0) {
    const board: MysteryBoard = { ...b, accusations, wrongLeft, wrongN: b.wrongN + 1 }
    const next: TabletopWorld = { ...world, mystery: { ...world.mystery, board }, log: [...world.log, `Accused ${accused.tag}: not the killer. ${wrongLeft} accusation${wrongLeft === 1 ? '' : 's'} left.`].slice(-40) }
    return {
      ok: true, world: next, correct: false, final: false,
      text: `${accused.tag} is not the killer. ${wrongLeft} accusation${wrongLeft === 1 ? '' : 's'} left (${b.difficulty}).`,
      gm: `The detective accused ${accused.name} and was WRONG. ${wrongLeft} accusation(s) remain. Do NOT reveal the real culprit. Have ${accused.tag} react (indignant, relieved or wounded, true to their personality) and, if it fits, let their secret slip as the reason they looked guilty. Then let the investigation continue.`,
    }
  }

  const culprit = kase.suspects.find(s => s.id === kase.culprit)!
  const key = keyClues(kase)
  const keyFound = key.filter(k => b.found.some(f => f.id === k.id)).length
  const grade = correct ? gradeOf(kase, b, weaponOk, wrong) : null
  const verdict: MysteryVerdict = {
    n: (b.verdict?.n ?? 0) + 1, correct, grade, culprit: culprit.id, culpritName: culprit.name, accused: accused.id,
    cluesFound: b.found.length, keyFound, keyTotal: key.length, turns: b.turns,
  }
  const board: MysteryBoard = { ...b, accusations, wrongLeft: Math.max(0, wrongLeft), status: correct ? 'solved' : 'failed', verdict }
  const lines = recapLines(kase, board)
  // The reveal: the gathering room, everyone in a row, the culprit in the middle.
  const order = [...kase.suspects.filter(s => s.id !== culprit.id)]
  order.splice(Math.floor(kase.suspects.length / 2), 0, culprit)
  const xs = order.length >= 6 ? [3, 5, 7, 9, 11, 13] : order.length === 5 ? [4, 6, 8, 10, 12] : [5, 7, 9, 11]
  const mid = xs[Math.floor(order.length / 2)]!
  const patch: TabletopPatch = {
    scene: { biome: ROOMS[kase.startRoom].biome, name: 'The Reveal' },
    entities: [
      { id: DETECTIVE_ID, x: mid, y: 8, facing: 'up' },
      // The culprit steps one row forward into the light; the others stagger behind so every name tag stays clear.
      ...order.map((s, i) => ({ id: s.id, name: s.tag, kind: 'npc' as const, sprite: s.sprite, x: xs[i]!, y: s.id === culprit.id ? 5 : Math.abs(i - order.indexOf(culprit)) % 2 ? 3 : 4, facing: 'down' as const })),
    ],
  }
  const withBoard: TabletopWorld = { ...world, mystery: { ...world.mystery, board } }
  const staged = withBoard.entities.some(e => e.id === DETECTIVE_ID) ? patch : { ...patch, entities: patch.entities!.slice(1) }
  const r = applyPatch(withBoard, staged)
  const after = r.ok ? r.world : withBoard
  const next: TabletopWorld = { ...after, log: [...after.log, ...lines].slice(-40) }
  return {
    ok: true, world: next, correct, final: true,
    text: lines.join('\n'),
    gm: correct
      ? `The detective accused ${culprit.name} and is RIGHT. The case is SOLVED (grade ${grade}). Narrate a dramatic drawing-room reveal in 4-6 sentences: walk through the clues the detective actually found (${b.found.map(f => f.title).join(', ') || 'none'}), how they expose the culprit's means, motive and opportunity, and let ${culprit.tag} break (a confession or a last defiant line in a speech bubble). Do not invent new evidence. Truth for your narration: ${kase.solution}`
      : `The detective accused ${accused.name}, which is WRONG, and has no accusations left. The case is LOST. Narrate the twist in 4-5 sentences: ${accused.tag} is innocent (their secret explains why they looked guilty: ${accused.secret}), and the real killer was ${culprit.name}. Show how it was done with clues, including ones the detective missed. Truth: ${kase.solution}`,
  }
}

/** The recap card (public once the case is closed). */
export function recapLines(c: MysteryCase, b: MysteryBoard): string[] {
  const v = b.verdict
  if (!v) return []
  const culprit = c.suspects.find(s => s.id === c.culprit)!
  return [
    v.correct ? `CASE CLOSED: SOLVED, grade ${v.grade}.` : `CASE CLOSED: UNSOLVED. It was ${culprit.name}.`,
    `${culprit.name} (${culprit.role}) killed ${c.victim.name} with ${c.weapon}.`.slice(0, 200),
    `Motive: ${c.motive}`.slice(0, 200),
    `Clues: ${v.cluesFound} found (${v.keyFound}/${v.keyTotal} that mattered) in ${v.turns} turns; ${b.accusations.filter(a => !a.correct).length} wrong accusation(s).`,
  ]
}

// ---------- what the player and the GM are told ----------

/** The player's notebook: only public things. Safe in any tool result. */
export function notesText(world: TabletopWorld): string {
  if (!isMystery(world)) return 'No murder-mystery case is open.'
  const b = world.mystery.board
  const kase = world.mystery.case
  if (!kase || b.status === 'unsealed') return 'The case is still being prepared.'
  const lines = [`Case: "${world.title}". Victim: ${b.victim ?? 'unknown'}. ${clockText(b.minutes)}, turn ${b.turns}. Status: ${b.status}. Accusations left: ${b.wrongLeft} (${b.difficulty}).`, 'Suspects:']
  for (const s of b.suspects) {
    const mark = b.suspicion[s.id]
    const acc = b.accusations.find(a => a.suspect === s.id)
    lines.push(`- ${s.name} (${s.role})${mark ? `, suspicion ${mark}` : ''}${acc ? (acc.correct ? ', ACCUSED: guilty' : ', accused: cleared') : ''}`)
  }
  lines.push(b.found.length ? `Clues found (${b.found.length}):` : 'No clues yet. Search the rooms and question people.')
  for (const f of b.found) lines.push(`- ${f.title} (${f.room}): ${f.text}`)
  if (b.verdict) lines.push(...recapLines(kase, b))
  return lines.join('\n')
}

/** One public line for the end of a loudroll_world result. */
export function boardLine(world: TabletopWorld): string {
  if (!isMystery(world)) return ''
  const b = world.mystery.board
  if (b.status === 'unsealed') return 'Mystery: no case sealed yet (call loudroll_case seal first).'
  return `Mystery: ${b.status}, ${clockText(b.minutes)}, turn ${b.turns}; clues on the board: ${b.found.map(f => f.id).join(', ') || 'none'}; accusations left ${b.wrongLeft}.`
}

/** The GM's private digest of the sealed case for the system prompt: everything, compact. Never shown to the player. */
export function caseDigest(world: TabletopWorld): string {
  if (!isMystery(world) || !world.mystery.case) return 'No case is sealed yet.'
  const c = world.mystery.case
  const b = world.mystery.board
  const found = new Set(b.found.map(f => f.id))
  const lines = [
    `Title: ${c.title}. Setting: ${c.setting}`,
    `Victim: ${c.victim.name}, ${c.victim.role}. ${c.victim.found}`,
    `Rooms: ${c.rooms.map(r => `${r} = ${roomName(c, r)} (biome ${ROOMS[r].biome})`).join('; ')}. The case opened in ${roomName(c, c.startRoom)}.`,
    'Suspects (entity id = suspect id):',
    ...c.suspects.map(s => `- ${s.id} "${s.tag}" ${s.name}, ${s.role} [${s.sprite}]. Personality: ${s.personality} Alibi: ${s.alibi} Secret: ${s.secret} Motive: ${s.motive}`),
    `CULPRIT: ${c.culprit}. Weapon: ${c.weapon}. Method: ${c.method} Motive: ${c.motive}`,
    `Timeline: ${c.timeline.join(' | ')}`,
    'Clues (room: id "title" -> what it reveals):',
    ...c.clues.map(x => `- ${x.room}: ${x.id} "${x.title}"${found.has(x.id) ? ' [FOUND]' : ''}${x.redHerring ? ' [red herring]' : ''} -> found: ${x.found} reveals: ${x.reveals}${x.implicates?.length ? ` implicates: ${x.implicates.join(',')}` : ''}${x.clears?.length ? ` clears: ${x.clears.join(',')}` : ''}`),
    `Solution: ${c.solution}`,
  ]
  return lines.join('\n')
}

/** Hidden context on each player turn: where the detective is and which clues are still hidden here. */
export function mysteryTurnContext(world: TabletopWorld): string {
  if (!isMystery(world)) return ''
  const b = world.mystery.board
  const c = world.mystery.case
  if (!c) return 'Murder mystery: NO CASE IS SEALED YET. Before anything else this turn, invent an original case and call mcp__loudroll__loudroll_case with action "seal" (see the system prompt for the shape). Then open the scene.'
  if (b.status !== 'open') return `Murder mystery: the case is closed (${b.status}). Answer questions about the solution freely now; offer /loudroll-start mystery for a new case.`
  const here = roomOf(world.scene.biome)
  const hidden = c.clues.filter(x => !b.found.some(f => f.id === x.id) && (x.room === here || x.room === 'anywhere'))
  return `Murder mystery (private GM note), ${clockText(b.minutes)}, turn ${b.turns + 1}. The detective is in ${here ? roomName(c, here) : world.scene.name}. Clues still hidden here: ${hidden.map(x => `${x.id} "${x.title}"`).join(', ') || 'none (nudge the detective elsewhere)'}. Clues on the board: ${b.found.map(f => f.id).join(', ') || 'none'}. Accusations left: ${b.wrongLeft}. If the player accuses someone, call loudroll_case {action: "accuse"}.`
}

export const MYSTERY_PROMPT = (world: TabletopWorld) => `# Murder mystery: "${world.title}"

You are the Game Master of a solo murder mystery played in this chat. The player is the detective (entity id "${DETECTIVE_ID}"). A side pane draws the house at night as a 16x10 pixel map, with the suspects, a clue board and a case clock. Keep it original and generic; never name a commercial game, book or show.

The sealed case (SECRET: for you only)
- The truth is fixed in a sealed case (shown below). Stay consistent with it every turn: the culprit, the weapon, the timeline, each suspect's alibi, secret and personality. Never change it. If unsure, call mcp__loudroll__loudroll_case {action: "review"} privately.
- NEVER reveal or hint the culprit, the solution, a clue's id, or which clues are red herrings before the accusation. Do not say "red herring". Do not print the case.
- Suspects lie ONLY to protect their own secret, and their lies can be caught by clues. Everyone else tells the truth as they know it. The culprit lies about the murder.
- Play fair: every clue in the case can be found. Reveal a clue only in the room where it is hidden (or "anywhere" clues, which are testimony, when the right suspect is pressed). When the detective searches a room with a hidden clue, or questions the right person, let them find it; a failed roll means it surfaces later (a second search, a slip, a noise), never that it is lost forever.

Turns
- Short and atmospheric: 2-5 sentences, candlelight, rain, creaking floors. End with "What do you do?" or a pointed choice. Never decide for the detective.
- Player verbs: look around / search a room, examine something, question a suspect, move to another room, review notes, accuse.
- Dice (optional): for a hard search or to press a reluctant witness, call mcp__loudroll__loudroll_roll (d20, about 12 to succeed, 15 for hard). Narrate around the real number. When the detective's own character (what they wrote, via loudroll_character) plainly fits the check (a locksmith at a lock, a doctor at a body), roll with mode advantage and name the trait in the roll label ("edge: locksmith"); a trait is never a clue, never skips a roll, and never changes the sealed case.
- When the detective FINDS a clue, include clue: ["<id>"] in the same mcp__loudroll__loudroll_world patch as the narration (the pane pins it to the clue board), and describe what they see. Do not explain what it means; let the player deduce.
- Never narrate a look the loudroll_world answer did not confirm; say what changed and offer the closest look.
- Questioning: put the suspect's answer in a speech bubble (say, under 140 characters) and show a reaction with an action: talk, sweat (nervous), glare (hostile), cower (afraid), jump (startled). One or two speakers per patch.
- Moving rooms: scene {biome, name, clear: true} with the room's biome (parlor=manor, library=library, study=study, kitchen=kitchen, garden=garden, cellar=cellar, taproom=tavern) and the case's name for it; put the detective and whoever is in that room on the grid (suspect entity ids, kind npc, their sprite). Spread people out (2+ tiles apart). Items for clues may lie on the floor: the object's own sprite (knife, paddle, rope, bottle, candlestick, hammer, watch, scroll, gem, crown, cup, book, boot, glove, key, coin, potion, chest), else evidence; never a knife for something else.
- The weather and light of the house: scene {weather: storm|rain|fog|snow, light: candle|dim} with no biome sets the mood without moving anyone. Weather stays until changed; light belongs to the room, so repeat it in the scene patch when you move rooms.
- The case clock moves 10 minutes each turn on its own.

Accusation
- When the player accuses someone (in words, or /loudroll-mystery-accuse), call mcp__loudroll__loudroll_case {action: "accuse", suspect, weapon?, motive?} with what THEY said; do not accuse on their behalf. The tool decides. If it was wrong and tries remain, do not reveal the truth. If the case closes, narrate the reveal as the tool result tells you; the pane stages it (blackout, spotlight, verdict).
- /loudroll-mystery-suspect <name> high|low marks suspicion on the pane; /loudroll-mystery-notes shows the notebook.

Before the case is sealed
- If no case is sealed, invent an ORIGINAL case first and call mcp__loudroll__loudroll_case {action: "seal", case: {title, setting, victim: {name, role, found}, rooms: [3-6 room keys], roomNames?, roomArt?: {<room key>: how that room looks, 3-120 chars}, startRoom, clock: "HH:MM", suspects: [4-6 x {id, name, tag (12 max: the name you call them by, never their job or relation), role, sprite, look: how they look, 3-120 chars, personality, alibi, secret, motive}], culprit: <suspect id>, method, weapon, weaponWords?, motive, motiveWords?, timeline: [3-12 lines], clues: [6-10 x {id, title (18 max, or two short words), icon (one word for the object itself: paddle, rope, bottle, letter...), room, found, reveals, implicates?: [ids], clears?: [ids], proves?: [means|motive|opportunity], redHerring?}], solution, table: {motive: short neutral label for the true motive, weapons: [2-4 wrong weapons], motives: [2-4 wrong motives]}}}. The table lists let friends accuse from their phones if the host opens the case to them: labels under 60 characters that name nobody (the weapon text is offered among them, so it names nobody either), and every wrong weapon must fit how the victim was found (a stabbing gets other blades, a poisoned cup other poisons), or the opening gives the answer away, yet share no word with the true weapon or its weaponWords (true weapon "poisoned tea": wrong ones "Arsenic in the brandy", "Foxglove tonic", never "Poisoned wine"). Keep every text field to one short sentence; the tool tidies a title or a look-alike weapon it can fix and says so. Rules the tool enforces: at least 3 honest clues implicate the culprit and together prove means, motive and opportunity; only redHerring clues may implicate an innocent; nothing clears the culprit. Write each clue's "found" text as what the detective sees, neutral, no conclusions. Testimony points at someone by a detail (a limp, a smell, a coat), never by their name. Sprites for people: butler, noble, lady, merchant, knight, king, cook, villager, mage, cleric, rogue, fighter (a body to start from). Each suspect's look is drawn on the board from your words, so write what a camera sees (build, hair, beard, glasses, hat, coat colours: "stern, square shoulders, grey moustache, tweed jacket"); two suspects must not read alike. When the setting is not a country house (a space liner, an inn, a lighthouse), give roomArt for every room, written the same way ("curved observation lounge, brushed steel, a wall viewport onto Saturn's rings"): it is drawn in place of the stock house rooms.
- The seal stages the opening (everyone gathered in the start room). Then open: 3-4 sentences on the body and the night, one short line introducing each suspect, and "What do you do?".

${caseDigest(world)}
Board right now: ${boardLine(world)}`
