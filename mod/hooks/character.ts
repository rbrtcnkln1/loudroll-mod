// #181: `/loudroll-character [description]`, the character builder in Claude Code.
//
// The player describes their character in their own words. The keyword parser (packages/render
// look/parse.ts, no model) answers at once with a look and an honest "can't draw that yet" list; then
// the session's Claude is handed the same fenced prompt the web page uses and answers through the
// loudroll_character tool, whose input is checked by the strict look validator. Anything it had to
// clamp goes back as a fix prompt, so the model corrects itself instead of the player losing a part.
//
// The look is the shared CharacterLook (packages/world look.ts), kept in the plugin store. Pure logic
// from ./vendor.js plus a tiny store handle register.tsx passes in; no network, no files.

import {
  CHAR_SPRITES, LOOK_ACCS, LOOK_LIMITS, LOOK_PETS, LOOK_SCHEMA, accLabel, addParts, asSeatLook, isBuiltLook, isIsland, checkLookDraft, drawnSummary, gapLines, heroLooks, isOwnCharacter, lookFixPrompt, lookPrompt, parseLook, serializeLook, validateLook, waitingSeats, wornKind,
} from './vendor.js'
import type { CharacterLook, Looks, SeatLook, TabletopWorld } from './vendor.js'
import type { Seat } from './host/client'

export const CHARACTER_TOOL = 'mcp__loudroll__loudroll_character'
export const CHARACTER_STORE_KEY = 'character'
const MAX_DESCRIPTION = LOOK_LIMITS.description

/** The bit of the plugin store this needs. */
export interface CharacterStore {
  get(key: string): Promise<unknown>
  set(key: string, value: unknown): Promise<void>
}

const WORDS_PROPS = {
  words: { type: 'string', description: 'Their own words, as written (up to 600 characters).' },
  name: { type: 'string', description: "Their own name, if any (not a companion's)." },
  parts: { type: 'object', description: 'Only after an answer lists details not drawn: parts for them (a partial look).' },
  recipe: { type: 'object', description: 'Only for a body words cannot draw (a sentient teapot): {layers:[{s:r|e|t|l|p|rows,x,y,w,h,c:"#rrggbb"}]} on the 16x22 sprite grid, feet on row 20.' },
} as const

/** Who the player is, drawn from their own words: the one tool in a running game (#384), and a small schema, since it rides along on every request. */
export const CHARACTER_WORDS_TOOL_SPEC = {
  name: 'loudroll_character',
  description:
    'Draws a player\'s character from their own words. Call it when a player describes themselves, before placing their hero; the answer says what name and sprite to give the hero.',
  inputSchema: { type: 'object', properties: WORDS_PROPS, required: ['words'] },
} as const

/** After /tabletop character: the same tool, plus the full look JSON the fenced prompt asks Claude for. */
export const CHARACTER_TOOL_SPEC = {
  name: 'loudroll_character',
  description:
    'Loudroll character builder (after /loudroll-character): saves the look of the player\'s character. Send the look as JSON in the only parts Loudroll can draw. The answer says whether it passed the automatic check; if it lists problems, fix every one and call again with the whole corrected look.',
  inputSchema: {
    type: 'object',
    properties: { look: LOOK_SCHEMA, ...WORDS_PROPS },
  },
} as const

const BASES = CHAR_SPRITES as readonly string[]

/**
 * A look from the store or a relay seat, clamped: nothing unchecked reaches the renderer. The pane asks every
 * frame with freshly read objects, so clamps are kept by the raw JSON; the same look is then the same object,
 * which the renderer's memo keys on.
 */
const clamped = new Map<string, CharacterLook | undefined>()
function clampLook(raw: unknown): CharacterLook | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const key = JSON.stringify(raw)
  if (clamped.has(key)) return clamped.get(key)
  const c = validateLook(raw, BASES)
  const look = isBuiltLook(c.look) ? c.look : undefined
  if (clamped.size >= 64) clamped.clear() // a table has a handful of seats; never grow without bound
  clamped.set(key, look)
  return look
}

/** The saved character, clamped on the way out (a store edited by hand cannot reach the renderer raw). */
export async function loadCharacterLook(store: CharacterStore): Promise<CharacterLook | null> {
  let raw: unknown
  try { raw = await store.get(CHARACTER_STORE_KEY) } catch { return null }
  return clampLook(raw) ?? null
}

/** The seated players as the board dresses them: what each built or picked, nothing guessed. */
const seatLooks = (seats: readonly Seat[]): SeatLook[] => seats.filter(s => s.role === 'player' && s.status === 'active' && !s.spectator).map(s => {
  return asSeatLook({ ...s, look: clampLook(s.look) })
})

/** Seated players with no hero on the board yet, drawn along the pane's bottom edge (a mystery draws its own suspects). */
export const paneWaiting = (world: TabletopWorld, seats: readonly Seat[] | undefined): SeatLook[] =>
  !seats || world.mystery ? [] : waitingSeats(world, seatLooks(seats))

/**
 * Which heroes the pane draws as a player's own character (#355). Hosting: every seated player's look from
 * the relay plus the host's own saved character, on their hero: the one the relay says, by the rule every browser uses too (packages/render `seatHeroes`).
 * Solo: the saved character, on the hero named after it, else on the only hero there is. Never on a Tuckaway island.
 */
export function paneLooks(world: TabletopWorld, o: { seats?: readonly Seat[]; mine?: CharacterLook | null }): Looks {
  if (isIsland(world)) return {} // residents are heroes with looks of their own
  if (o.seats) {
    const players = seatLooks(o.seats)
    // The relay holds players' looks; the host's own character is only in their store, and the seat list may not
    // have arrived yet, so the host is added from the store alone (#373).
    const host = o.seats.find(s => s.role === 'host')
    const own = o.mine ? [{ seat: host?.seat ?? 0, name: o.mine.name ?? host?.name ?? 'Host', look: o.mine }] : []
    return heroLooks(world, [...players, ...own])
  }
  if (!o.mine) return {}
  const named = o.mine.name ? heroLooks(world, [{ seat: -1, name: o.mine.name, look: o.mine }]) : {}
  if (Object.keys(named).length) return named
  const heroes = world.entities.filter(e => e.kind === 'hero')
  return heroes.length === 1 ? { [heroes[0]!.id]: o.mine } : {}
}

/** Whether an id is a player's own character: a friend's hero, the host's, or a solo player's saved one. The Game Master does not draw those. */
export const ownCharacters = (world: TabletopWorld, o: { seats?: readonly Seat[]; mine?: CharacterLook | null }): ((id: string) => boolean) => {
  const seats = seatLooks(o.seats ?? []), looks = paneLooks(world, o)
  return id => isOwnCharacter(world, id, seats, looks)
}

async function save(store: CharacterStore, look: CharacterLook): Promise<boolean> {
  try { await store.set(CHARACTER_STORE_KEY, JSON.parse(serializeLook(look))); return true } catch { return false }
}

/** One line a player reads: who this is, in the parts that were drawn. */
export function lookLine(look: CharacterLook): string {
  const w = look.wear ?? {}
  const parts = [look.body?.build, look.body?.skin && `${look.body.skin} skin`, w.hair && `${w.hair} hair`, w.beard === 'moustache' && 'moustache', wornKind(w.top), wornKind(w.cape), ...(w.acc ?? []).map(a => wornKind(a)).filter(k => k !== undefined).map(accLabel), w.pet && `a ${w.pet.kind}${w.pet.name ? ` named ${w.pet.name}` : ''}`]
    .filter(p => p && p !== 'none')
  return `${look.name ? `${look.name}, ` : ''}a ${look.base}${parts.length ? ` (${parts.join(', ')})` : ''}`
}

/** `/loudroll-character [description]`. */
export async function characterCommand(store: CharacterStore, description: string): Promise<{ text: string; context?: string[] }> {
  const words = description.trim()
  if (!words) {
    const had = await loadCharacterLook(store)
    return {
      text: [
        had ? `Your character: ${lookLine(had)}.` : 'No character yet.',
        'Describe them in your own words: /loudroll-character a towering bald blacksmith in a leather apron with glowing gauntlets',
        'Claude draws them in the game\'s own pixel art and tells you straight if something cannot be drawn yet. The same builder is on the web at /character.',
      ].join('\n'),
    }
  }
  if (words.length > MAX_DESCRIPTION) return { text: `That is ${words.length} characters; a description is at most ${MAX_DESCRIPTION}. Keep the parts that matter most.` }

  // The instant, offline reading: saved now, so the player has a character even if the model never answers.
  const draft = parseLook(words)
  const kept = await save(store, draft.look)
  const gaps = gapLines(draft.gaps, draft.missed)
  const notes = draft.issues.filter(i => !i.path && i.why).map(i => i.why)
  return {
    text: [
      `Character: ${lookLine(draft.look)}.`,
      drawnSummary(draft),
      ...gaps,
      ...[...new Set(notes)],
      ...(kept ? [] : ['This could not be saved on this machine, so it will not be remembered next time.']),
      'Claude will now read your words properly and refine the look.',
    ].join('\n'),
    context: [
      [
        'The player is making their Loudroll character with /loudroll-character. Read their description below and call the loudroll_character tool ONCE with { look } (the JSON the instructions describe). If the tool lists problems, fix them and call it again. Then tell the player, in one or two short sentences, who you drew and anything that could not be drawn yet. Do not start a game.',
        '',
        lookPrompt(words, draft.look.base ? { base: draft.look.base } : {}),
      ].join('\n'),
    ],
  }
}

/** The part names, for the Game Master to fill in what the keyword reading missed. Sent only when something was missed. */
const PARTS_HINT = `parts is a partial look, e.g. {"wear":{"acc":["glasses"],"pet":{"kind":"bird","name":"Edgar"}},"paint":{"top":"#6a3a9a"}}. wear.acc: ${LOOK_ACCS.join(' ')}. wear.pet.kind: ${LOOK_PETS.join(' ')}. Leave out anything with no close part.`

/**
 * A player's free text, drawn with the keyword reading (no model call) and saved: the hero the Game Master places wears it (#384).
 * When the reading missed details, the answer names them and how to send `parts` for them, so the Game Master's own read of the
 * words fills the gaps (#422) without the full look schema riding on every request.
 */
async function serveWords(store: CharacterStore, words: string, name: string, parts: unknown, recipe: unknown): Promise<{ deny: string } | { result: string }> {
  if (words.length > MAX_DESCRIPTION) return { deny: `That is ${words.length} characters; a description is at most ${MAX_DESCRIPTION}. Send the parts that matter most.` }
  // The name is not a description: "Bobi Bones" must not make a skeleton.
  const who = name.trim()
  const draft = parseLook(who ? words.split(new RegExp(who.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi')).join(' ') : words)
  // parts are checked on their own first, so a bad one is named here and the rest still draws (never a fix prompt for a whole look this tool cannot send)
  const extra = typeof parts === 'string' ? (() => { try { return JSON.parse(parts) as unknown } catch { return undefined } })() : parts
  const usable = !!extra && typeof extra === 'object' && !Array.isArray(extra)
  const checkedParts = usable ? validateLook({ ...(extra as Record<string, unknown>), base: draft.look.base }, BASES) : undefined
  // A sprite recipe (#601) is checked on its own too, so a bad layer is named here and the rest of the look still draws.
  const recipeRaw = typeof recipe === 'string' ? (() => { try { return JSON.parse(recipe) as unknown } catch { return undefined } })() : recipe
  const recipeUsable = !!recipeRaw && typeof recipeRaw === 'object' && !Array.isArray(recipeRaw)
  const checkedRecipe = recipeUsable ? validateLook({ base: draft.look.base, recipe: recipeRaw }, BASES) : undefined
  const res = await serveCharacter(store, { look: { ...addParts(draft.look, checkedParts?.look), ...(checkedRecipe?.look.recipe ? { recipe: checkedRecipe.look.recipe } : {}), ...(who ? { name: who } : {}) } })
  if (!('result' in res)) return res
  const look = await loadCharacterLook(store)
  const recipeIssues = checkedRecipe?.issues.filter(i => i.path !== 'base') ?? []
  // Once the Game Master has sent parts it is not asked again, but the player is still told what the words had that no part drew (#422).
  const partIssues = checkedParts?.issues.filter(i => i.path !== 'base') ?? []
  return {
    result: [
      res.result,
      ...gapLines(draft.gaps, usable ? [] : draft.missed),
      ...(parts !== undefined && !usable ? ['parts must be a partial look object; it was not used.'] : []),
      ...(recipe !== undefined && !recipeUsable ? ['recipe must be an object with a layers list; it was not used.'] : []),
      ...(checkedRecipe?.look.recipe ? [`Sprite recipe kept: ${checkedRecipe.look.recipe.layers.length} layers; the pane draws it instead of the body.`] : []),
      ...(recipeIssues.length ? [`Some of the recipe could not be used: ${recipeIssues.slice(0, 8).map(i => `${i.path} (${i.why})`).join('; ')}.`] : []),
      ...(look?.form && !checkedRecipe?.look.recipe ? [`Body: ${look.form.plan}${look.form.mat ? ` of ${look.form.mat}` : ''}${look.form.shape ? `, ${look.form.shape}` : ''}; composed from the words and drawn by the engine.`] : []),
      ...(partIssues.length ? [`Some parts could not be used: ${partIssues.slice(0, 8).map(i => `${i.path} (${i.why})`).join('; ')}. Call again with the same words and corrected parts if you want them.`] : []),
      ...(draft.missed.length && !usable ? [`If one of those is close to a part, call loudroll_character again with the same words and parts for it; otherwise tell the player it is not drawn yet. ${PARTS_HINT}`] : []),
      ...(draft.missed.length && usable ? [`The words also had: ${draft.missed.join(', ')}. Tell the player which of those your parts did not cover, as not drawn yet.`] : []),
      ...(look ? [`Now put them on the board: in loudroll_world give the player's hero ${look.name ? `the name "${look.name}" and ` : ''}the sprite "${look.base}" (a new hero, or a patch to the hero already there), so the pane draws this look.`] : []),
    ].join('\n'),
  }
}

/** The loudroll_character tool: strict check, fix prompt on anything clamped, save when clean. */
export async function serveCharacter(store: CharacterStore, input: Record<string, unknown>): Promise<{ deny: string } | { result: string }> {
  const fromWords = typeof input.words === 'string' && input.words.trim() !== '' && (input.look === undefined || input.look === null)
  if (fromWords) return serveWords(store, String(input.words).trim(), typeof input.name === 'string' ? input.name : '', input.parts, input.recipe)
  if (input.look === undefined || input.look === null) return { deny: 'words (what the player said) or look (the character look JSON) is required.' }
  const text = typeof input.look === 'string' ? input.look : JSON.stringify(input.look)
  if (text.length > 8_000) return { deny: 'That look is far too long for one character.' }
  const res = checkLookDraft(input.look, { via: 'tool' })
  if (!res.ok) return { result: res.fix }
  const look = res.draft.look
  // Keep the player's own words from the offline reading if the model left the note out.
  const before = await loadCharacterLook(store)
  const kept: CharacterLook = before?.note && !look.note ? { ...look, note: before.note } : look
  const saved = await save(store, kept)
  const gaps = gapLines(res.draft.gaps, res.draft.missed)
  if (res.draft.issues.length) {
    const head = saved ? `Saved what could be drawn (${lookLine(kept)})` : `Checked what could be drawn (${lookLine(kept)}), but it could not be saved this time`
    return { result: [`${head}, and the check had to change some of it.`, lookFixPrompt(res.draft.issues, 'tool'), ...gaps].join('\n') }
  }
  return {
    result: [
      saved ? `Saved: ${lookLine(kept)}.` : `Checked (${lookLine(kept)}), but it could not be saved this time.`,
      ...gaps,
      'Tell the player who you drew in one or two sentences, including anything above that could not be drawn yet.',
    ].join('\n'),
  }
}
