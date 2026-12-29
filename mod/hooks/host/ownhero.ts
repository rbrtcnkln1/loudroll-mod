// "Play your hero" (#682): the host of a table run from here plays the hero they picked, in their browser, like their friends do.
// The relay gives this session (the host key) a one-time code; the page swaps it for a player seat of its own. The code only ever
// goes into the link's fragment: the link is opened, copied or shown in the pane, never put in a command's text (that is the chat
// log), a message to friends or the saved state.

import { PLACEHOLDER_HERO, type CharacterLook } from '../vendor.js'
import type { TabletopEntity, TabletopWorld } from '../../types'
import { viewLink } from '../mirror/mirror'
import type { Host } from './host'
import type { Seat } from './client'
import { RelayError } from './client'

export const HERO_COMMAND = '/loudroll-table-hero'
/** What the host reads right after opening a table that can seat them. */
export const HERO_OFFER = `Play your hero: type ${HERO_COMMAND}. Your browser opens with your hero, and you play it there like your friends do. Until then Claude plays it.`

/** The host's own seat at this table, once they have opened the link. */
export const hostSeatOf = (seats: readonly Seat[]): Seat | undefined => seats.find(s => s.hostPlay && s.status === 'active')

const plain = (s: string) => s.trim().toLowerCase()
/** A name somebody gave: not empty, and not the "You" a hero made without one carries. */
const given = (name: string | undefined): string => (name && plain(name) !== plain(PLACEHOLDER_HERO.name) ? name.trim() : '')

/**
 * The hero the host has really played in this game (they sat down as it): kept beside the save, so a new table offers and holds
 * the same one. `off`: they gave it up, so nothing is held for them.
 */
export type KeptHero = { title: string; id: string; name: string; off?: true }

/** The heroes on the board that no seated friend has. */
function freeHeroes(world: TabletopWorld, seats: readonly Seat[]) {
  const friends = seats.filter(s => s.role === 'player' && s.status === 'active' && !s.hostPlay)
  const heroes = world.entities.filter(e => e.kind === 'hero')
  const theirs = (f: Seat, e: TabletopEntity) => f.heroId === e.id || plain(f.name) === plain(e.name)
  return { friends, heroes, theirs, free: heroes.filter(e => !e.dead && !friends.some(f => theirs(f, e))) }
}
const called = (heroes: readonly TabletopEntity[], name: string | undefined) => (given(name) ? heroes.find(e => plain(e.name) === plain(name!)) : undefined)

/**
 * The hero whose name friends are kept off while nobody plays it. Only where there is no doubt: the one named after the host's
 * saved character, or one they have played. A guess holds nothing: the only hero of a saved game may be a friend's who is not in
 * yet, and theirs is worth more.
 */
export function reservedHeroOf(world: TabletopWorld, seats: readonly Seat[], look: CharacterLook | null, kept: KeptHero | null): TabletopEntity | undefined {
  const { free } = freeHeroes(world, seats)
  return kept?.off ? undefined : called(free, look?.name) ?? called(free, kept?.name)
}

/**
 * The hero the command offers the host: the one of the name they typed, else the one named after their saved character, else the
 * one they had here before, else the one the start placed. Failing those, only a board's one hero with no friend left to give it
 * to: any other may be a companion, or a friend's still to be linked. A typed name no hero has renames only an unnamed one.
 */
export function hostHeroOf(world: TabletopWorld, seats: readonly Seat[], look: CharacterLook | null, kept: KeptHero | null = null, typed = ''): TabletopEntity | undefined {
  const { friends, heroes, theirs, free } = freeHeroes(world, seats)
  const only = heroes.length === 1 && friends.every(f => heroes.some(e => theirs(f, e)))
  const guess = called(free, look?.name)
    ?? (kept ? called(free, kept.name) ?? free.find(e => e.id === kept.id) : undefined)
    ?? free.find(e => e.id === 'hero') ?? (only ? free[0] : undefined)
  return given(typed) ? called(free, typed) ?? (guess && !given(guess.name) ? guess : undefined) : guess
}

/** What a host who took this table over reads: they were a player, and keep that seat. */
export const HERO_SEATED = 'This table was handed to you, so you keep the seat you already have: play on the page you joined on. If you never joined, open the invite link and join like a friend.'

/** What the Game Master is told each round while the host plays: the hero that was theirs to voice no longer is. Names are escaped by the caller. */
export const hostPlaysLine = (seat: number, hero: string): string =>
  `Seat ${seat} is the host, who now plays ${hero} themselves. ${hero} is no longer yours to voice: like every seated player's hero it acts and speaks only as its own <player_action> says.`

/** What the command needs from the engine (register.tsx, the same handles as the Game Master screen's). */
export interface HeroIo {
  world: TabletopWorld | null
  look: CharacterLook | null
  kept: KeptHero | null
  /** Keeps which hero is the host's. */
  remember: (hero: KeptHero) => Promise<void>
  /** Gives a hero that had no name the one the host typed, on the board and at the table. */
  rename: (id: string, name: string) => Promise<void>
  defaultRelay: string
  open: (link: string) => Promise<boolean>
  copy: (link: string) => Promise<boolean>
  /** Shows the link in the pane until it runs out (null takes it away). */
  show: (link: { url: string; until: number } | null) => Promise<void>
}

/** `/loudroll-table-hero [name]`: a fresh link, opened in the host's browser. Never answers with the link itself. */
export async function heroCommand(io: HeroIo, h: Host, arg: string): Promise<string> {
  const s = h.state
  if (s.ended) return 'This table is closed. Type /loudroll-table-host to open a new one, then play your hero there.'
  if (io.world?.mode === 'tuckaway') return 'On your island you play right here in the chat, so there is no second screen to open.'
  if (s.tookOver) return HERO_SEATED
  if (plain(arg) === 'off') return giveHeroUp(io, h)
  const mine = hostSeatOf(s.seats)
  const picked = io.world && !io.world.mystery ? hostHeroOf(io.world, s.seats, io.look, io.kept, arg) : undefined
  const name = given(arg) || mine?.name || given(picked?.name) || given(io.look?.name)
  // The saved character dresses its own hero only, never a different one.
  const dresses = picked ? plain(given(io.look?.name)) === plain(given(picked.name)) : !given(arg) || !given(io.look?.name) || plain(given(io.look?.name)) === plain(given(arg))
  const look = dresses ? io.look : null
  if (!name) return `You have no hero yet. Type ${HERO_COMMAND} and a name, for example ${HERO_COMMAND} Wren.`
  let code: string
  try {
    const made = await h.client.heroSeat({ name, ...(look ? { look } : {}), ...(picked ? { hero: picked.sprite, entity: picked.id } : {}) })
    code = made.code
    if (picked) {
      if (!mine && !given(picked.name)) await io.rename(picked.id, name)
      await io.remember({ title: s.title, id: picked.id, name: given(picked.name) || name })
    }
    await io.show(null) // any older link has just stopped working
    const link = heroLink(s.inviteUrl, s.relay, s.campaignId, code, io.defaultRelay)
    const who = mine ? `${mine.name} is` : `${name} is`
    const next = s.round ? '' : ' When your friends are in, come back here and type /loudroll-table-round to start.'
    if (await io.open(link)) return `${who} opening in your browser. Play there, like your friends do. Claude, an AI, tells the story and no longer plays your hero.${next}`
    await io.show({ url: link, until: made.expires })
    const copied = await io.copy(link)
    return `Open the link in the pane${copied ? ' (it is copied too: paste it into your browser)' : ''} to play your hero. It works once, for 10 minutes. It is yours alone: do not send it to your friends.${next}`
  } catch (e) {
    if (!(e instanceof RelayError)) return `Your hero could not be opened: there is no connection to the table right now. Try ${HERO_COMMAND} again.`
    if (e.status === 404 && e.code === 'not_found') return 'This table cannot seat its host yet. Until it can, Claude plays your hero.'
    if (e.code === 'name_taken') return `A friend at this table is already called ${name}. Type ${HERO_COMMAND} and another name.`
    if (e.code === 'name_required' || e.code === 'name_mixed_scripts') return `That name does not work here. Type ${HERO_COMMAND} and a plain name, in one alphabet.`
    if (e.code === 'host_has_seat') return HERO_SEATED
    if (e.code === 'host_seat_unsupported') return 'This table gave you your seat when it was made: use the link you got then.'
    return `Your hero could not be opened (the table said ${e.code}). Try ${HERO_COMMAND} again.`
  }
}

/** `/loudroll-table-hero off`: the hero goes back to the Game Master, and nothing is held for the host. */
async function giveHeroUp(io: HeroIo, h: Host): Promise<string> {
  try {
    const left = await h.leaveHero()
    if (left === null) return 'This table cannot do that yet. Try again later.'
    await io.remember({ title: h.state.title, id: '', name: '', off: true })
    await io.show(null) // a link that was waiting no longer works
    return left
      ? `You gave your hero up: Claude plays it from here. ${HERO_COMMAND} brings you back.`
      : 'You are not playing a hero at this table, so there is nothing to give up. A link you had not opened no longer works.'
  } catch (e) {
    return e instanceof RelayError ? `Your hero could not be given up (the table said ${e.code}). Try ${HERO_COMMAND} off again.` : `Your hero could not be given up: there is no connection to the table right now. Try ${HERO_COMMAND} off again.`
  }
}

/** `<site>/hero?c=<table>#<code>`: the site the invite is on; a relay other than the site's own goes in the query, like every link. */
export function heroLink(inviteUrl: string, relay: string, campaignId: string, code: string, defaultRelay: string): string {
  let site = 'https://loudroll.com'
  try { site = new URL(inviteUrl).origin } catch { /* a local relay answers with a bare path */ }
  const [head, frag] = viewLink(`${site}/hero#${encodeURIComponent(code)}`, relay, defaultRelay).split('#')
  return `${head}${head!.includes('?') ? '&' : '?'}c=${campaignId}#${frag}`
}
