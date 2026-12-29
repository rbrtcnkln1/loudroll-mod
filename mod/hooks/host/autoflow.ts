// The automatic round flow of a hosted table (#638): once the host has opened the first round, the next one opens by itself
// when the Game Master has answered, and an open round is played out by itself when every friend who is still connected has
// acted (or marked ready). Pure: register.tsx feeds it the host state and what it can see of the host's own session, and
// does what it says. Islands (always open) and hosted mysteries (their own phases) never come here.
//
// Every Game Master answer runs on the host's own Claude plan, so the rules are about never running a turn nobody asked for:
//   - no answer without at least one action this round (a timer that runs out on an empty round leaves it open, silent);
//   - an X-card or any relay pause stops everything, and nothing moves while the Game Master still owes the last round;
//   - a round is not played while the host is typing (the answer would land over them), while the host's own chat is busy
//     with something else, or while the host's plan is at its usage limit; the host is told once, in one line, why.

import type { RelayRound, Seat } from './client'
import type { RoundAction } from './escape'

/** What the auto flow keeps in HostState (`auto`). Saved with the table, so a reload carries on. */
export type AutoState = {
  /** The host's switch: /loudroll-table-auto on|off. On by default. */
  on: boolean
  /** The host has started the table (opened a round, or switched the flow on): nothing opens by itself before that. */
  started: boolean
  /** How long an automatic round waits for a slow friend before it is played without them. */
  seconds: number
  /** The last round whose Game Master answer went out: the next one opens only after it. */
  answered: number
  /** The round the host was already told is waiting on someone (one quiet line per round). */
  slowNoted: number
  /** When a round got its first action (the slow line counts from there). Keyed by round, so a new round needs no reset. */
  firstAct: { round: number; at: number } | null
  /** Why the flow is holding right now (shown in the pane), since when, and the reason the host was last told about. */
  held: string | null
  heldSince: number | null
  told: string | null
}

/** A friend's phone has this long after the first action of the round before the host hears who the table waits on. */
export const SLOW_AFTER_MS = 30_000
/** The default wait for a slow friend: after this the round is played with the actions in (the relay caps a timer at 600 s). */
export const AUTO_ROUND_SECONDS = 120
/**
 * A round that ran out with no move gives the others this long after the first one, and never less than it takes to read the
 * round's telling. The relay moves its own timer by the same (@loudroll/protocol lateMoveMs; this is the mod's copy, pinned by
 * scripts/late-move-rule.test.ts), which is what the phones count down; this holds it against a relay that does not.
 */
export const LATE_MOVE_MS = 45_000
export const LATE_MOVE_MAX_MS = 120_000
export const lateMoveMs = (words: number): number => Math.min(LATE_MOVE_MAX_MS, Math.max(LATE_MOVE_MS, (Math.ceil((words * 60) / 200) + 20) * 1000))
export const wordsIn = (text: string): number => text.split(/\s+/).filter(Boolean).length
/** A draft the host has not touched for this long is not typing (they walked away mid-sentence): it no longer holds the table. */
export const TYPING_HOLD_MS = 15_000
/** A hold shorter than this is not worth a line to the host (a quick keystroke, a short turn). */
export const HOLD_TELL_MS = 5_000

export function newAuto(): AutoState {
  return { on: true, started: false, seconds: AUTO_ROUND_SECONDS, answered: 0, slowNoted: 0, firstAct: null, held: null, heldSince: null, told: null }
}

/** A save from before the auto flow has no `auto`: it gets the defaults, and a table already in play counts as started. */
export function autoOf(s: { auto?: AutoState; round: RelayRound | null }): AutoState {
  const a = { ...newAuto(), ...(s.auto ?? {}) }
  if (!s.auto && s.round) a.started = true
  return a
}

/** What the host's own session is doing, as register.tsx reads it ($.prompt.read, the main turn, $.session.usage). */
export type HostSession = {
  /** The host has a draft in the prompt box that changed in the last TYPING_HOLD_MS. */
  typing: boolean
  /** The host's own chat is running a turn that is not the Game Master's (they asked Claude something else). */
  busy: boolean
  /** Set when the host's plan is at a usage limit: the reason, in words. */
  limited: string | null
}

export type AutoInput = {
  now: number
  round: RelayRound | null
  buffered: RoundAction[]
  /** Words of this round's telling, for the short clock. Left out: not known (a table just taken over), so 45 s. */
  tellingWords?: number
  /** Admitted players (status active), with the relay's `online`. */
  players: Seat[]
  /** Seats that marked ready this round (the relay's ready lights). */
  ready: number[]
  /** The relay closed the round itself (everyone was ready on an auto-resolve round). */
  closedByRelay: boolean
  paused: boolean
  ended: boolean
  /** The Game Master has no round in hand (answered, or never woken). */
  gmIdle: boolean
  /** The Game Master did not answer and waits for /loudroll-table-retry. */
  gmStalled: boolean
  session: HostSession
}

export type AutoStep =
  | { do: 'none'; hold?: string | null; slow?: string }
  | { do: 'resolve'; skipped: string[] }
  | { do: 'open' }
  /** Everyone marked ready with no action at all: the round closes with no Game Master turn and the next one opens. */
  | { do: 'skip' }

const online = (p: Seat) => p.online !== false
const names = (list: Seat[]) => list.map(p => p.name).join(', ')

/** Who the open round still waits on: connected, admitted players with no action and no ready light. */
export function waitingOn(inp: Pick<AutoInput, 'players' | 'buffered' | 'ready'>): Seat[] {
  const done = new Set([...inp.buffered.map(b => b.seat), ...inp.ready])
  return inp.players.filter(p => online(p) && !done.has(p.seat))
}

/** Why a Game Master turn must not start now, or null. Typing only holds a turn; opening a round is silent. */
function holdFor(s: HostSession, turn: boolean): string | null {
  if (s.limited) return s.limited
  if (s.busy) return 'your chat is busy with something else; the table carries on when it is done'
  if (turn && s.typing) return 'you are typing; the round plays once you send or clear it'
  return null
}

/** When the round's time is up. Every move came after the relay's timer: the others get `lateMoveMs` from the first one. */
function endsAt(a: AutoState, r: RelayRound, buffered: RoundAction[], tellingWords = 0): number | null {
  if (r.deadline === null) return null
  const late = buffered.every(b => b.ts !== undefined && b.ts >= r.deadline!)
  return late && a.firstAct?.round === r.id ? Math.max(r.deadline, a.firstAct.at + lateMoveMs(tellingWords)) : r.deadline
}

/**
 * One step of the auto flow. Mutates only `a` (slow line bookkeeping); returns what to do. The caller runs at most one
 * relay or Game Master action per step.
 */
export function autoStep(a: AutoState, inp: AutoInput): AutoStep {
  if (!a.on || !a.started || inp.ended || inp.paused) return { do: 'none', hold: null }
  const r = inp.round
  if (r?.open) {
    if (inp.buffered.length && a.firstAct?.round !== r.id) a.firstAct = { round: r.id, at: inp.now }
    const waiting = waitingOn(inp)
    // Nobody acted: nothing to answer. A run-out timer or an all-ready table leaves it open (or, all ready, rolls it over).
    if (!inp.buffered.length) return inp.closedByRelay && !inp.session.limited ? { do: 'skip' } : { do: 'none', hold: null }
    const end = endsAt(a, r, inp.buffered, inp.tellingWords)
    const due = waiting.length === 0 || inp.closedByRelay || (end !== null && inp.now >= end)
    if (due) {
      const hold = holdFor(inp.session, true)
      if (hold) return { do: 'none', hold }
      return { do: 'resolve', skipped: waiting.map(p => p.name) }
    }
    if (a.firstAct?.round === r.id && inp.now - a.firstAct.at >= SLOW_AFTER_MS && a.slowNoted !== r.id) {
      a.slowNoted = r.id
      const left = end !== null ? Math.max(0, Math.round((end - inp.now) / 1000)) : null
      return { do: 'none', hold: null, slow: `Loudroll: round ${r.id} is waiting on ${names(waiting)}. /loudroll-table-round plays it now without them${left !== null ? `; it plays by itself in ${left} s` : ''}.` }
    }
    return { do: 'none', hold: null }
  }
  // Between rounds: the next one opens once the Game Master has answered this one.
  if (inp.gmStalled || !inp.gmIdle) return { do: 'none', hold: null }
  if (r && a.answered < r.id) return { do: 'none', hold: null }
  if (!inp.players.some(online)) return { do: 'none', hold: 'nobody at the table is connected' }
  const hold = holdFor(inp.session, false)
  if (hold) return { do: 'none', hold }
  return { do: 'open' }
}

/**
 * Records a hold (or its end) and answers the one line to tell the host, once per reason, when a hold has lasted
 * HOLD_TELL_MS. A hold that clears says nothing: the table just carries on.
 */
export function noteHold(a: AutoState, hold: string | null, now: number): string | null {
  if (hold !== a.held) { a.held = hold; a.heldSince = hold ? now : null }
  if (!hold) { a.told = null; return null }
  if (a.told === hold || a.heldSince === null || now - a.heldSince < HOLD_TELL_MS) return null
  a.told = hold
  return `Loudroll: the table is waiting: ${hold}.`
}

/** The pane's one line about the flow. */
export function autoLine(a: AutoState): string {
  if (!a.on) return 'Auto rounds: off (/loudroll-table-auto on)'
  if (!a.started) return 'Auto rounds: on once you open the first round'
  return a.held ? `Auto rounds: waiting (${a.held})` : `Auto rounds: on (a slow friend gets ${a.seconds} s; /loudroll-table-auto off)`
}
