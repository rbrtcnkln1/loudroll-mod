// Host mode: the host's side of a relayed campaign, with no $ in it. The mod
// (register.tsx) drives it from $.clock and slash commands; the integration
// script (scripts/host-integration.mjs) drives the same code against a real
// `wrangler dev` relay. State is plain JSON so it can live in $.store and
// survive a hot reload.

import { buildRoundPrompt, cleanName, cleanTraits, MAX_ACTION_CHARS } from './escape'
import type { RoundAction } from './escape'
import { dayFullText, normalizeRelayUrl, OFFLINE, RelayClient, RelayError } from './client'
import type { SpectatorLink } from './client'
import type { Fetch, HostEvent, ReadyInfo, RelayRound, RollRecord, Seat } from './client'
import type { Hand } from './handover'
import type { TabletopPatch, TabletopRoll, TabletopWorld } from '../../types'
import type { CastNote, StakeAsk } from '../vendor.js'
import type { MysteryTableState } from '../hostmystery'
import { MAX_CUTS, withoutRefused } from './refused'
import { waitingOn, wordsIn, type AutoState } from './autoflow'
import type { Ending, Said, WhosePair, WhoseSeat } from '../vendor.js'
import { checkSaid, readWhose, whoseGaps, whoseLine, whyNot } from '../vendor.js'
import { readGoal, MAX_DEFINE, addNotes, addSecretWords, castNotes, readNotes, withNotes, bagName, carried, claimsOutcome, onlyUndraws, splitClaims, stripRawDrawings, undraw, wirePatch } from '../vendor.js'

export const POLL_MS = 2000
/** Between rounds with nobody waiting to be admitted there is nothing to hurry for; every poll is a billed relay request (S4). */
export const IDLE_POLL_MS = 5000
export const MAX_BACKOFF_MS = 30_000
/** How long the relay may keep back one answer to "is this round over?" (`listen`). */
export const LISTEN_S = 8
/** A relay that cannot hold an answer, or would not: this long until it is asked again. The poll finds the end of the round meanwhile. */
const DEAF_MS = 300_000
/** The relay holds nothing for a round open this long (relay/src/campaign.ts HOLD_ROUND_MS): that one is polled, the next listened for. */
const HELD_ROUND_S = 180
export const HEARTBEAT_MS = 20_000
export const DEFAULT_ROUND_SECONDS = 60
export const MAX_NARRATION_CHARS = 2000
/** Game events per push: the relay's MAX_EVENTS_PER_POST. */
export const GAME_BATCH = 50
/** Largest `game` event body the relay takes (MAX_GAME_CHARS in relay/src/limits.ts); flush counts a refused one as drift and moves on. */
export const MAX_GAME_CHARS = 4000

/** Most rolls one patch may cite (MAX_ROLL_IDS in relay/src/limits.ts). */
const MAX_CITED = 10

/** `known`: whose hp a patch claims to change, kept to tell an outcome from a newcomer's starting hp if the relay turns its rolls down. */
export type Outgoing = { key: string; events: HostEvent[]; worldSeq?: number; /** Heroes whose word did not fit, as this screen has said already. */ told?: string[]; known?: string[]; /** Already cut down once: turned down again, it is dropped. */ cut?: true; /** How often a part the relay would not have was left out of it (./refused). */ cuts?: number }

export type HostState = {
  /** The friends have been sent a story: what the host was told, or the Game Master's opening (../story). */
  told?: boolean
  /** The host's own opening, while the Game Master writes one for the friends: sent if that has not come when round 1 opens (../story). */
  owedStory?: string[]
  /** The host's chat was still telling the story when the table opened: when that turn ends, the Game Master writes the friends' opening from it, or without it. */
  storyComing?: true
  /** The Game Master is to be asked for the opening at the next tick: from this text, or from none. */
  askStory?: string[]
  /** The relay keeps the Game Master's word for whose hero it is (#744): its tool asks for it. */
  whose?: true
  /** What the relay did not keep of such a word: told to the Game Master with its next answer. */
  whoseLate?: string
  /** What the host put right by hand (`/loudroll-table-whose`): told to the Game Master with the next round. */
  whoseNews?: string[]
  /** The relay can seat the host at this table (#682): "Play your hero" is offered. */
  canPlay?: true
  /** The relay keeps drawings (#688): the draw tool is offered at this table. */
  draws?: true
  /** It draws creatures only: items and props keep their name cards (`DRAW_THINGS`, #688). */
  creaturesOnly?: true
  /** It has described places dressed with drawn pieces (`DRAW_PLACES`, #688). An older relay never says so: off. */
  places?: true
  /** It reads a described place's whole drawing (#688). An older relay never says so, and gets its words: it would refuse the entire patch. */
  placeArt?: true
  /** This table was handed to this host, who was a player: they keep that seat and are offered no second one. */
  tookOver?: true
  /** The Game Master's own notes on people it made up, where friends get less (#776): kept at the relay for the host alone, so whoever takes the table over has them. `due`: not there yet. */
  castNotes?: Record<string, CastNote>
  castDue?: true
  v: 1
  relay: string
  campaignId: string
  /** The host secret. Lives only here (and so in $.store); never shown or put in a URL. */
  hostToken: string
  inviteUrl: string
  inviteExpires: number
  title: string
  tier: string
  maxSeats: number
  seats: Seat[]
  round: RelayRound | null
  /** Words told since the last round closed: what friends have to read before they can answer (autoflow lateMoveMs). */
  tellingWords?: number
  /** Private words sent so far: their keys. */
  privateCount?: number
  /** The seats that sent a private move in the round that is told now: nothing of ours says anything of them. */
  privately?: number[]
  /** Those moves, until each has an answer that its player alone reads. */
  asides?: { seat: number; text: string; done?: true }[]
  /** Answers the Game Master did not write itself: it reads them with the next round. */
  toldAlone?: { seat: number; text: string }[]
  /** Highest relay action id already read. */
  lastActionId: number
  /** Actions of the open round, as the relay sent them. */
  buffered: RoundAction[]
  /** Pushes not yet acknowledged, oldest first; flushed in order so narration follows its patches. */
  outbox: Outgoing[]
  /** Relay seq of the last acknowledged push, and the host world seq it carried. */
  relaySeq: number
  worldSeq: number
  /** Patches the relay refused (drift); shown in the pane. */
  rejected: number
  errors: number
  nextPollAt: number
  lastHeartbeat: number
  lastError: string | null
  /** Set when the relay says the campaign or the host token is gone. */
  ended: string | null
  /** This client's Game Master seat-lease id (opaque; the relay only compares it). */
  holder: string
  /** Who has marked ready for the open round, as the relay last said. */
  ready: ReadyInfo | null
  /** Roll ids logged on the relay and not yet cited by a patch. */
  unusedRolls: string[]
  rollCount: number
  /** `rollCount` when the last round went to the Game Master: no higher at the next one means that round had no dice. */
  rollsBefore?: number
  /** Seats whose friend made a private move in a round that is told: each later round says again that it is secret. */
  secretSeats?: number[]
  /** What those moves were about, a word each: named with that reminder, so that nobody in the story says them. */
  secretWords?: string[]
  /** What the relay took off an update because it would not have its rolls (#755): told to the Game Master with its next answer. */
  heldBack?: string[]
  /** The relay says the table is paused, and when the last safety (X-card) pause was seen by this host. */
  paused: boolean
  /** That pause is the relay's own, for a computer that was asleep: nobody asked for it, so a drawing waits for its end like any change. */
  offline?: true
  safetySeen: number
  /** Count of game events queued (island views, mystery messages; they key the relay's idempotency on `<campaign>:g:<n>`). */
  gameCount?: number
  /** A hosted murder mystery once the case is open (#302): what rebuilds its engine after a reload. */
  mystery?: MysteryTableState
  /** The automatic round flow (#638, ./autoflow.ts); absent on a save from before it (autoOf fills it in). */
  auto?: AutoState
  /** The next round to be told is the last, said here because the relay cannot (an older one), or because the host ends the game now. */
  lastHere?: true
  /** The last round is being told: its number and since when. The game ends with its answer (0.31.0). `words`: how, once the Game Master has said. */
  last?: { round: number; at: number; words?: Ending }
  /** The change of Game Master agent between rounds (#254, ./handover.ts). Counts and the players' own words only: never the notes. */
  hand?: Hand
}

export type PollResult = {
  joined: string[]; newActions: number; autoResolve: boolean; error: string | null
  /** A new X-card pause: the note that tells the Game Master to steer away. Once per pause. */
  safety: string | null
}

/** What goes to the relay beside a patch. `unread`: answers that named no player, counted there and nothing else. `told`: heroes the Game Master has heard about already. */
export type Word = { said: Said; unread: number; told?: string[] }
/** The relay has no such item, or will never take this one. */
const noPlace = (e: unknown): boolean => e instanceof RelayError && (e.status === 404 || e.status === 400 || e.status === 413)

export class Host {
  readonly client: RelayClient
  /** Supplies a fresh tier token for each heartbeat (tokens live 15 minutes), so a paid table doesn't lapse mid-session. Unset = free-tier host. */
  tierToken?: () => string | undefined
  /** Supplies a fresh host seat pass for each heartbeat on the hosted relay (#485 U7, KTD4): a reopened table needs one per sitting. Unset or undefined = none (a live table is never paused for it). */
  pass?: () => string | undefined
  /** The hero the host would play, told to the relay with each heartbeat. Unset = not said (this table cannot seat its host). */
  hostHero?: () => string
  constructor(readonly fetch: Fetch, public state: HostState) {
    // saves from before roll sharing, ready lights and the seat lease lack these fields
    state.holder ||= newHolder()
    state.unusedRolls ??= []
    state.rollCount ??= 0
    state.ready ??= null
    state.paused ??= false
    state.safetySeen ??= 0
    this.client = RelayClient.forCampaign(fetch, state.relay, state.campaignId, state.hostToken)
  }

  /** Creates a campaign on the relay. Throws RelayError or a plain Error on a bad URL. */
  static async create(fetch: Fetch, relayUrl: string, opts: { title: string; hostName?: string; seatCap?: number; now: number; /** a fresh `lrt1.` token from the web app's /api/entitlement; opens the table at its paid size */ tierToken?: string; /** a host seat pass from loudroll.com for a new table (host/account.ts); the hosted relay asks for one */ pass?: string; /** public table settings, e.g. `{ game: 'mystery' }` for the join page */ settings?: Record<string, unknown> }): Promise<Host> {
    const relay = normalizeRelayUrl(relayUrl)
    if (!relay) throw new Error('relay URL must be https://..., or http:// for localhost')
    const made = await new RelayClient(fetch, relay).create({ title: opts.title.slice(0, 80).trim() || 'Untitled Campaign', hostName: opts.hostName ?? 'Host', requireApproval: true,
      // Rolls go through the relay's own dice (Host.rollOnRelay), so the relay can insist that an outcome cites one.
      ...(opts.seatCap ? { seatCap: opts.seatCap } : {}), ...(opts.tierToken ? { tierToken: opts.tierToken } : {}), ...(opts.pass ? { pass: opts.pass } : {}), ...(opts.settings ? { settings: opts.settings } : {}) })
    const state: HostState = {
      v: 1, relay, campaignId: made.campaignId, hostToken: made.hostToken, inviteUrl: made.inviteUrl, inviteExpires: made.inviteExpires,
      title: opts.title, tier: made.tier, maxSeats: made.maxSeats, seats: [], round: null, lastActionId: 0, buffered: [], outbox: [],
      relaySeq: 0, worldSeq: 0, rejected: 0, errors: 0, nextPollAt: opts.now, lastHeartbeat: 0, lastError: null, ended: null,
      holder: newHolder(), ready: null, unusedRolls: [], rollCount: 0, paused: false, safetySeen: 0,
    }
    const host = new Host(fetch, state)
    // One Game Master client writes at a time. A relay without the lease route (older self-host) just has no lease.
    try { heard(state, await host.client.claimLease(state.holder)) } catch { /* optional */ }
    return host
  }


  /** Adopts a table another host handed over (loudroll#23): redeems the one-time code for a NEW host token, reads the table's present, and starts a fresh invite. The caller loads `world` into the mod. Throws RelayError. */
  static async take(fetch: Fetch, relayUrl: string, campaignId: string, code: string, now: number): Promise<{ host: Host; world: TabletopWorld; narration: string[]; /** The table came without what the old Game Master alone knew about its people. */ notesLost?: true }> {
    const relay = normalizeRelayUrl(relayUrl)
    if (!relay) throw new Error('relay URL must be https://..., or http:// for localhost')
    if (!/^[a-f0-9]{24}$/.test(campaignId)) throw new Error('that is not a table id')
    const got = await new RelayClient(fetch, relay, null, campaignId).takeHandoff(code)
    const state: HostState = {
      v: 1, relay, campaignId, hostToken: got.hostToken, inviteUrl: '', inviteExpires: 0, title: got.title, tier: got.tier, maxSeats: got.maxSeats,
      seats: [], round: null, lastActionId: 0, buffered: [], outbox: [], relaySeq: got.snapshot.seq, worldSeq: got.snapshot.world.seq ?? 0, rejected: 0, errors: 0,
      nextPollAt: now, lastHeartbeat: 0, lastError: null, ended: null, holder: newHolder(), ready: null, unusedRolls: [], rollCount: 0, paused: got.paused === true, safetySeen: 0, tookOver: true,
    }
    const host = new Host(fetch, state)
    try { const inv = await host.client.rotateInvite(); state.inviteUrl = inv.inviteUrl; state.inviteExpires = inv.inviteExpires } catch { /* /loudroll-table-invite rotates it later */ }
    try { heard(state, await host.client.claimLease(state.holder, true)) } catch { /* optional */ }
    try { state.seats = (await host.client.seats()).seats } catch { /* the first poll reads them */ }
    // The table itself has only what friends may see of the people in it: the old Game Master's own notes come from the host's item.
    let world: TabletopWorld = got.snapshot.world, notesLost = false
    try {
      const notes = readNotes((await host.storedNotes()).stored.castNotes)
      world = withNotes(world, notes)
      if (Object.keys(notes).length) state.castNotes = notes
    } catch (e) { notesLost = !noPlace(e) && !!Object.keys(world.cast ?? {}).length } // (an older relay never had any)
    const goal = readGoal((got.snapshot as { config?: { goal?: unknown } }).config?.goal)
    const narration = (got.snapshot.recent ?? []).filter(r => r.type === 'narration' && !r.to && typeof r.body?.text === 'string').map(r => String(r.body.text))
    return { host, world: { ...world, patches: [], active: true, title: got.title, ...(goal ? { goal } : {}) }, narration, ...(notesLost ? { notesLost: true as const } : {}) }
  }

  /**
   * Offers the table to another player's Claude Code session (loudroll#23). Nothing changes hands until they redeem the code:
   * this pauses the table (so nothing moves while it travels), asks the relay for a one-time code and mints a spectator link so
   * this host can keep watching. Refuses with a plain reason while a round is open. Throws RelayError (a mystery, a solo table
   * or an account table cannot change hands).
   */
  async offerHandoff(world?: Pick<TabletopWorld, 'cast'> | null): Promise<{ code: string; expires: number; watchUrl: string | null; heroLeaves?: boolean; /** What the Game Master alone knows about its people could not be put with the table. */ notesStay?: true }> {
    const s = this.state
    if (s.round?.open) throw new Error('A round is open. Resolve it first (/loudroll-table-round), then hand the table over.')
    if (this.tellOwed()) await this.flush().catch(() => undefined) // the next host's Game Master is not asked for an opening
    // All of them, once more: a table may have run since before they were noted.
    this.noteCast([{ define: { npcs: Object.values(world?.cast ?? {}) } }])
    const kept = await this.saveCast()
    const offer = await this.client.offerHandoff()
    if (!offer.code || typeof offer.expires !== 'number') throw new Error('the relay did not give a handoff code')
    if (!s.paused) { await this.client.setPaused(true, 'host handoff'); s.paused = true }
    let watchUrl: string | null = null
    try { watchUrl = (await this.client.mintSpectator()).spectatorUrl } catch { /* the code is what matters */ }
    return { code: offer.code, expires: offer.expires, watchUrl, heroLeaves: offer.heroLeaves, ...(kept ? {} : { notesStay: true as const }) }
  }
  async cancelHandoff(): Promise<void> { await this.client.offerHandoff(true) }
  /** A shared read-only link for friends who just want to watch. */
  shareSpectator(): Promise<SpectatorLink> { return this.client.mintSpectator() }

  get players(): Seat[] { return this.state.seats.filter(s => s.role === 'player' && s.status !== 'kicked') }
  get pending(): Seat[] { return this.players.filter(s => s.status === 'pending') }

  private fail(e: unknown, now: number): string {
    const s = this.state
    s.errors += 1
    s.nextPollAt = now + Math.min(MAX_BACKOFF_MS, POLL_MS * 2 ** Math.min(s.errors, 4))
    const msg = dayFullText(e, now) ?? (e instanceof RelayError ? e.code : String((e as Error)?.message ?? e))
    s.lastError = msg
    if (e instanceof RelayError && e.status === 409 && e.code === 'campaign_closed') s.ended = 'closed by the relay (the host ended the session, or 2 hours without activity)'
    if (e instanceof RelayError && (e.status === 401 || e.status === 404)) s.ended = e.status === 404 ? 'campaign gone from the relay' : 'host token refused'
    return msg
  }

  /** One poll: seats, new actions, heartbeat, pending pushes. Respects backoff; never throws. */
  async poll(now: number): Promise<PollResult> {
    const s = this.state
    const out: PollResult = { joined: [], newActions: 0, autoResolve: false, error: null, safety: null }
    if (s.ended || now < s.nextPollAt) return out
    try {
      const before = new Set(this.pending.map(p => p.seat))
      s.seats = (await this.client.seats()).seats
      out.joined = this.pending.filter(p => !before.has(p.seat)).map(p => p.name)
      out.newActions = await this.drainActions(out)
      if (now - s.lastHeartbeat >= HEARTBEAT_MS) { await this.client.heartbeat(s.holder, this.tierToken?.(), this.pass?.(), this.hostHero?.()); s.lastHeartbeat = now }
      await this.flush()
      await this.saveCast()
      s.errors = 0
      s.lastError = null
      s.nextPollAt = now + (s.round?.open || this.pending.length ? POLL_MS : IDLE_POLL_MS)
      if (s.round?.open && s.round.deadline !== null && now >= s.round.deadline) out.autoResolve = true
      // everyone readied up on an auto-resolve round: the relay already closed it, the GM still needs waking
      if (s.round?.open && this.closedByRelay) out.autoResolve = true
    } catch (e) {
      out.error = this.fail(e, now)
    }
    return out
  }

  /** Set by drainActions when the relay's round is closed but ours still says open. */
  private closedByRelay = false
  /** The relay closed the open round itself (everyone was ready on an auto-resolve round): it still needs resolving here. */
  get relayClosed(): boolean { return this.closedByRelay }

  private listening = false
  private deafUntil = 0
  private deafRound = 0
  private heardAt = -POLL_MS
  /**
   * Worth listening: one friend is left to move, so the next move ends the round. Not before that: every question counts on the relay's
   * daily waiting line, which the Claude-app tables live on (relay/src/budget.ts).
   */
  get canListen(): boolean {
    const s = this.state
    if (this.listening || s.ended || s.paused || s.errors || !s.round?.open || this.closedByRelay) return false
    const ready = s.ready?.round === s.round.id ? s.ready.seats : []
    // As the relay counts them: a watcher is nobody to wait for, and the host's own seat alone is not a table to hold a request for.
    const players = this.players.filter(p => p.status === 'active' && !p.spectator)
    return players.some(p => !p.hostPlay) && waitingOn({ players, buffered: s.buffered, ready }).length === 1
  }
  /**
   * Hears the last friend's move the moment it is made, instead of at the next poll (up to 2 s later, #508): the relay holds this one
   * request until the round is over. True: poll now. Never throws, never runs twice at once, and never asks within POLL_MS of its
   * last answer: whatever the relay says, it costs no more than the poll does.
   */
  async listen(now: () => number = Date.now): Promise<boolean> {
    const id = this.state.round?.id, from = now()
    if (!this.canListen || from < this.deafUntil || from - this.heardAt < POLL_MS || id === this.deafRound) return false
    this.listening = true
    try {
      const w = await this.client.wait(LISTEN_S)
      const over = !!w.round && w.round.id === id && (!w.round.open || (w.all && w.players > 0))
      // Answered at once and not over: it did not hold. Paused is no fault of the relay's; a long round, or one whose time is up, is this round's own.
      if (!over && !w.paused && now() - from < 1000 && w.round?.id === id) {
        if (w.round.timeUp || (w.round.openS ?? 0) >= HELD_ROUND_S) this.deafRound = w.round.id
        else this.deafUntil = now() + DEAF_MS
      }
      if (!over || this.state.round?.id !== id || !this.state.round.open) return false
      this.state.nextPollAt = 0
      return true
    } catch { this.deafUntil = now() + DEAF_MS; return false } finally { this.listening = false; this.heardAt = now() }
  }

  /** Reads actions past lastActionId; keeps those of the open round. Also notes who is ready and any safety pause. */
  private async drainActions(out?: PollResult): Promise<number> {
    const s = this.state
    let added = 0
    for (let page = 0; page < 5; page++) {
      const reply = await this.client.actions(s.lastActionId)
      const { actions } = reply
      if (page === 0) {
        s.ready = reply.ready ?? s.ready
        s.paused = reply.paused === true
        if (s.paused && reply.pauseReason === OFFLINE) s.offline = true
        else delete s.offline
        this.takeDeadline(reply.round)
        if (s.round?.open && reply.round?.id === s.round.id) { if (reply.round.last) s.round.last = true; else delete s.round.last } // also from the button on the host's own page
        this.closedByRelay = !!(s.round?.open && reply.round && reply.round.id === s.round.id && !reply.round.open)
        if (reply.safety && reply.safety.at > s.safetySeen && out) { s.safetySeen = reply.safety.at; out.safety = reply.safety.note }
      }
      for (const a of actions) {
        s.lastActionId = Math.max(s.lastActionId, a.id)
        if (s.round && a.roundId === s.round.id && !s.buffered.some(b => b.id === a.id)) {
          s.buffered.push({ id: a.id, seat: a.seat, name: a.name, text: String(a.text).slice(0, MAX_ACTION_CHARS * 6), ts: a.ts, ...(a.private === true ? { private: true as const } : {}) })
          added++
        }
      }
      if (actions.length < 200) break
    }
    return added
  }

  /** What has come in since the last poll, for a host who ends the game this very moment. Never throws. */
  async catchUp(): Promise<number> { try { await this.drainActions() } catch { /* what the last poll brought */ } return this.state.buffered.length }

  /** "One more round, then the end". Taken back with `on` false. False: this relay cannot tell the friends; the Game Master hears it all the same. */
  async lastRound(on = true): Promise<boolean> {
    const s = this.state
    try {
      await this.client.lastRound(on)
      delete s.lastHere
      if (s.round?.open) { if (on) s.round.last = true; else delete s.round.last }
      return true
    } catch (e) {
      if (!(e instanceof RelayError) || e.code !== 'bad_action') throw e
      if (on) s.lastHere = true; else delete s.lastHere
      return false
    }
  }
  /** The round that is open now, or the one that comes next, is the last. */
  get lastAhead(): boolean { return this.state.lastHere === true || (this.state.round?.open === true && this.state.round.last === true) }

  /** Finds a seat by name (case-insensitive, then unique prefix) or by number. */
  findSeat(who: string): Seat | string {
    const q = who.trim().toLowerCase()
    if (!q) return 'Name a player.'
    const list = this.players
    if (/^\d+$/.test(q)) return list.find(p => p.seat === Number(q)) ?? `No player in seat ${q}.`
    const exact = list.filter(p => p.name.toLowerCase() === q)
    if (exact.length === 1) return exact[0]!
    const pre = list.filter(p => p.name.toLowerCase().startsWith(q))
    if (exact.length > 1 || pre.length > 1) return `More than one player matches "${cleanName(who)}"; use the seat number.`
    if (pre.length) return pre[0]!
    // "Orlov" for "Madame Orlov": the start of any word in the name (#446).
    const word = list.filter(p => p.name.toLowerCase().split(/[\s'’-]+/).some(w => w.startsWith(q)))
    if (word.length > 1) return `More than one player matches "${cleanName(who)}"; use the seat number.`
    return word[0] ?? `No player named "${cleanName(who)}".`
  }

  async admit(who: string): Promise<string> {
    this.state.seats = (await this.client.seats()).seats
    const seat = this.findSeat(who)
    if (typeof seat === 'string') return seat
    if (seat.status === 'active') return `${cleanName(seat.name)} is already seated.`
    await this.client.admit(seat.seat, true)
    this.state.seats = (await this.client.seats()).seats
    return `Admitted ${cleanName(seat.name)} (seat ${seat.seat}).`
  }

  async kick(who: string): Promise<string> {
    this.state.seats = (await this.client.seats()).seats
    const seat = this.findSeat(who)
    if (typeof seat === 'string') return seat
    if (seat.hostPlay) return `${cleanName(seat.name)} is your own hero. To give it up: /loudroll-table-hero off.`
    if (seat.status === 'pending') await this.client.admit(seat.seat, false)
    else await this.client.kick(seat.seat)
    this.state.buffered = this.state.buffered.filter(b => b.seat !== seat.seat)
    this.state.seats = (await this.client.seats()).seats
    return `${seat.status === 'pending' ? 'Declined' : 'Kicked'} ${cleanName(seat.name)} (seat ${seat.seat}).`
  }

  /** The host stops playing their own hero: Claude voices it again. False: they had none; null: a table that cannot say. */
  async leaveHero(): Promise<boolean | null> {
    const { left } = await this.client.heroLeave()
    if (left === undefined) return null
    const mine = new Set(this.state.seats.filter(s => s.hostPlay).map(s => s.seat))
    this.state.buffered = this.state.buffered.filter(b => !mine.has(b.seat))
    this.state.seats = (await this.client.seats()).seats
    return left
  }

  /** Opens a round. By default the relay closes it as soon as every player is ready (the timer still applies). */
  async openRound(seconds = DEFAULT_ROUND_SECONDS, autoResolve = true): Promise<RelayRound> {
    if (this.tellOwed()) await this.flush().catch(() => undefined) // the friends read it before they are asked what they do
    const { round } = await this.client.round('open', Math.max(10, Math.min(600, Math.round(seconds))), autoResolve)
    this.state.round = round
    this.state.buffered = []
    this.state.ready = null
    this.closedByRelay = false
    return round
  }

  /** The host pauses the table (the X-card from the host's own keyboard, /loudroll-x). Players see the pause; only the host resumes. */
  async pauseTable(): Promise<string> {
    if (this.state.paused) return 'The table is already paused.'
    await this.client.setPaused(true, 'X-card')
    this.state.paused = true
    return 'Table paused. The Game Master is steering away; /loudroll-table-unpause resumes it when you are ready.'
  }

  /** Lifts a pause (an X-card, or the host's own). The relay emits the `safety` resume event for the players. */
  async resumeTable(): Promise<string> {
    if (!this.state.paused) return 'The table is not paused.'
    const { round } = await this.client.setPaused(false)
    this.state.paused = false
    this.takeDeadline(round)
    return 'Table resumed. Players see the scene come back; keep clear of whatever caused the pause.'
  }

  /** A pause holds the round's timer on the relay: an open round's deadline is the relay's, not the one it opened with. */
  private takeDeadline(round: RelayRound | null | undefined): void {
    const mine = this.state.round
    if (mine?.open && round?.open && round.id === mine.id) mine.deadline = round.deadline
  }

  /** Drops one buffered action (host approval) by its relay id or by player name. */
  drop(which: string): string {
    const s = this.state
    const q = which.trim().toLowerCase()
    const before = s.buffered.length
    s.buffered = s.buffered.filter(b => !(String(b.id) === q || b.name.toLowerCase() === q))
    return s.buffered.length < before ? `Dropped ${before - s.buffered.length} action(s).` : `No action matches "${cleanName(which)}".`
  }

  /**
   * Closes the round on the relay, reads any last actions, and returns the
   * one escaped prompt that wakes the GM. The buffer is cleared.
   * `dice`: this game is played with dice, so a round after one without any asks for a roll.
   */
  async resolveRound(brief?: string, world?: Pick<TabletopWorld, 'entities' | 'goal' | 'island'> | null, dice = false, whose = false): Promise<{ prompt: string; count: number; roundId: number }> {
    const { round, actions } = await this.closeRound()
    const s = this.state, last = round.last === true || s.lastHere === true
    delete s.lastHere
    if (last) s.last = { round: round.id, at: 0 }
    const secrets = this.players.filter(p => s.secretSeats?.includes(p.seat)).map(p => p.name)
    const kept = actions.filter(a => a.private).map(a => a.seat), secretWords = s.secretWords ?? []
    if (kept.length) s.secretWords = addSecretWords(s.secretWords, actions.filter(a => a.private).map(a => a.text), world?.entities.filter(e => e.kind !== 'item').map(e => e.name))
    if (kept.length) s.secretSeats = [...new Set([...(s.secretSeats ?? []), ...kept])]
    const noDice = !dice || s.rollCount > (s.rollsBefore ?? 0) ? undefined : s.rollCount ? 'round' as const : 'game' as const
    s.rollsBefore = s.rollCount
    // Somebody had no hero at the last poll: ask again, so the line about it is never stale (#744). Older relays send no `heroId`.
    let free: { spare: string[]; room: boolean } | undefined
    // Where the tool asks whose hero it is (`whose`), also before any hero stands there (no `heroId` at all then).
    if (this.players.some(p => p.status === 'active' && !p.spectator && (p.heroId === null || (whose && (!p.heroId || p.heroDead))))) {
      try { const seen = await this.client.seats(); this.state.seats = seen.seats; free = seen.heroless ?? (whose && this.whoseSeats.every(p => !p.heroId) ? { spare: [], room: true } : undefined) } catch { /* the last poll's */ }
    }
    const news = this.state.whoseNews ?? []
    delete this.state.whoseNews
    const alone = this.state.toldAlone ?? []
    delete this.state.toldAlone
    const heroName = (p: Seat) => world?.entities.find(e => e.id === p.heroId)?.name ?? p.name
    return { prompt: buildRoundPrompt(round.id, actions, { title: this.state.title, brief, last, ...(world?.island ? {} : { goal: world?.goal ?? '' }), table: this.players.filter(p => p.status === 'active').map(p => ({ seat: p.seat, name: p.name, hero: p.hero, traits: cleanTraits(p.look, p.style), ...(p.hostPlay ? { host: heroName(p) } : {}), ...(whose && p.heroId && p.heroName ? { heroId: p.heroId, heroName: p.heroName } : {}), ...(free && !p.spectator && (p.heroId === null || (whose && !p.heroId)) ? { heroless: true } : whose && p.heroDead ? { heroless: true, dead: true } : {}) })), free, noDice, whose, secrets, secretWords, alone, ...(news.length ? { news: `The host has put this right by hand, and it stays so: ${news.join('; ')}. The names are only names. Tell the story with these heroes, and leave them out of whoseHero.` } : {}) }), count: actions.length, roundId: round.id }
  }

  /** Tells the relay the session is over, so every phone shows the end screen. Best effort: a relay that is down or already closed is fine. */
  async endSession(words: Ending = {}): Promise<void> {
    try { const { leave: _host, ...said } = words; await this.client.end(said) } catch { /* the table closes on its own after two idle hours */ }
  }

  /** Closes the open round on the relay and returns every action it took, including any not yet read. The buffer is cleared. */
  async closeRound(): Promise<{ round: RelayRound; actions: RoundAction[] }> {
    const s = this.state
    if (!s.round?.open) throw new Error('No round is open. /loudroll-table-round opens one.')
    // Close first: the relay refuses actions after this, so the drain below is complete.
    let round: RelayRound
    try { round = (await this.client.round('resolve')).round } catch (e) {
      // the relay already closed it (everyone was ready on an auto-resolve round)
      if (e instanceof RelayError && e.status === 409 && e.code === 'no_open_round') round = { ...s.round, open: false }
      else throw e
    }
    this.closedByRelay = false
    s.round = round
    s.tellingWords = 0 // the next telling is the next round's
    await this.drainActions()
    const actions = s.buffered.slice()
    s.privately = [...new Set(actions.filter(a => a.private).map(a => a.seat))]
    s.asides = s.privately.map(seat => ({ seat, text: actions.filter(a => a.private && a.seat === seat).map(a => a.text).join(' ').slice(0, MAX_ACTION_CHARS) }))
    s.buffered = []
    s.unusedRolls = [] // a roll of the last round backs nothing in the next (#755: an update no longer uses up the ones it does not need)
    return { round, actions }
  }

  private noteCast(patches: readonly unknown[]): void {
    const more = castNotes(patches)
    if (!Object.keys(more).length) return
    this.state.castNotes = addNotes(this.state.castNotes, more)
    this.state.castDue = true
  }
  /** The item only the host can read, asked for up to three times: one lost answer must not cost the notes. */
  private async storedNotes(): Promise<{ version: number; stored: Record<string, unknown> }> {
    for (let tries = 1; ; tries++) {
      try {
        const { version, state } = await this.client.hostNotes()
        return { version, stored: state && typeof state === 'object' && !Array.isArray(state) ? state as Record<string, unknown> : {} }
      } catch (e) { if (tries === 3 || noPlace(e)) throw e }
    }
  }
  /**
   * Puts those notes with the table, beside whatever else is in that item and together with the notes already there. It never holds up a
   * round: a relay that cannot be reached is asked again with the next poll, one that has no such item never again. False: they are not there.
   */
  async saveCast(): Promise<boolean> {
    const s = this.state
    if (!s.castDue) return true
    delete s.castDue // what is noted from here on is due again
    for (let tries = 1; ; tries++) {
      try {
        const { version, stored } = await this.storedNotes()
        s.castNotes = addNotes(readNotes(stored.castNotes), s.castNotes ?? {})
        await this.client.saveHostNotes(version, { ...stored, castNotes: s.castNotes })
        return true
      } catch (e) {
        if (noPlace(e)) return false
        if (tries < 2) continue // somebody wrote in between, or an answer was lost
        s.castDue = true
        return false
      }
    }
  }

  /**
   * Queues an applied world patch; the key carries the host world seq, so a retry never doubles it.
   * A patch that claims an outcome (hp change, an attack that lands) cites the rolls behind it, so the relay can keep a
   * roll from backing two outcomes: those of `rolls` still unused, else the oldest unused one. Never all there are: the
   * rest may be behind the next update of the same round (#755).
   * `world` is the host world from BEFORE the patch: the relay's rule (packages/world claimsOutcome) counts hp on an
   * entity that already exists as an outcome, with or without `kind`.
   */
  queuePatch(patch: unknown, worldSeq: number, world: Pick<TabletopWorld, 'entities'>, rolls: readonly string[] = [], word: Word | null = null): void {
    const s = this.state
    const sent = forRelay(patch, s.draws === true, s.placeArt)
    if (sent === null) return
    const mine = s.unusedRolls.filter(id => rolls.includes(id)).slice(0, MAX_CITED)
    this.noteCast([patch])
    const outcome = claimsOutcome(patch as TabletopPatch, world as TabletopWorld)
    const cite = outcome ? (mine.length ? mine : s.unusedRolls.slice(0, 1)) : []
    s.unusedRolls = s.unusedRolls.filter(id => !cite.includes(id))
    s.outbox.push({ key: `${s.campaignId}:p:${worldSeq}`, events: [{ type: 'patch', patch: sent, ...(cite.length ? { rollIds: cite } : {}), ...(word ? { seats: word.said, ...(word.unread ? { seatsUnread: word.unread } : {}) } : {}) }], worldSeq, ...(word?.told ? { told: word.told } : {}), ...(outcome ? { known: ((patch as TabletopPatch).entities ?? []).filter(e => e.hp !== undefined && (!world || world.entities.some(w => w.id === e.id))).map(e => e.id) } : {}) })
  }

  /** A campaign already in play, for the relay's fresh world: the board, then its drawings where the relay keeps them (#688). */
  queueBoard(world: TabletopWorld): boolean {
    const pushes = boardPushes(world)
    if (!pushes.length) return false
    const s = this.state
    this.noteCast(pushes.flat())
    // The relay does a key once, and refuses or takes a push whole: each has its own.
    pushes.forEach((patches, i) => {
      const events: HostEvent[] = patches.flatMap(p => { const sent = forRelay(p, s.draws === true, s.placeArt); return sent === null ? [] : [{ type: 'patch' as const, patch: sent }] })
      if (events.length) s.outbox.push({ key: `${s.campaignId}:p:${world.seq}${i < pushes.length - 1 ? `:b${i}` : ''}`, events, worldSeq: world.seq })
    })
    if (s.draws) this.queueDrawings(world)
    return true
  }

  /**
   * A saved game's drawings, under keys of their own (the relay does a key once, #750) and in one push where they fit, so
   * the relay counts them as one drawing call.
   */
  private queueDrawings(world: TabletopWorld): void {
    const s = this.state
    let events: HostEvent[] = [], size = 0, n = 0
    const push = () => { if (events.length) s.outbox.push({ key: `${s.campaignId}:p:${world.seq}:d${n++}`, events, worldSeq: world.seq }); events = []; size = 0 }
    for (const patch of drawingPatches(world)) {
      const event: HostEvent = { type: 'patch', patch: wirePatch(patch) }
      const length = JSON.stringify(event).length
      if (size + length > DRAWING_PUSH_CHARS) push()
      events.push(event)
      size += length
    }
    push()
  }

  /** Queues mode state every seat sees (a relay `game` event), e.g. the Tuckaway island view `{ tuckaway: IslandMsg }`. */
  queueGame(data: unknown): void {
    this.queueGames([{ data }])
  }

  /**
   * Queues game events in order, a batch per push (the relay takes 50 events a post, all or nothing). An event with
   * `to` reaches only those seats: the relay filters it per seat, live and in every replay (a mystery's private clue).
   */
  queueGames(events: { data: unknown; to?: number[] }[]): void {
    const s = this.state
    for (let i = 0; i < events.length; i += GAME_BATCH) {
      s.gameCount = (s.gameCount ?? 0) + 1
      s.outbox.push({ key: `${s.campaignId}:g:${s.gameCount}`, events: events.slice(i, i + GAME_BATCH).map(e => ({ type: 'game' as const, data: e.data, ...(e.to ? { to: e.to } : {}) })) })
    }
  }

  /** True when this patch claims an outcome (hp change, a hit) and no unused roll is left to cite: the relay would refuse it. */
  missingRoll(patch: unknown, world: Pick<TabletopWorld, 'entities'>): boolean {
    return claimsOutcome(patch as TabletopPatch, world as TabletopWorld) && this.state.unusedRolls.length === 0
  }

  /**
   * Rolls on the relay (its crypto dice, stamped source "relay") and keeps the id for the next outcome patch.
   * Returns the roll as the pane shows it, or null when the relay cannot be reached or refuses (the caller
   * then falls back to local dice, logged with queueRoll and labelled "host" to the players).
   */
  async rollOnRelay(input: { die: number; modifier: number; label: string; mode: 'normal' | 'advantage' | 'disadvantage'; stake?: StakeAsk }, n: number, abandoned: () => boolean = () => false): Promise<TabletopRoll | null> {
    const s = this.state
    s.rollCount += 1
    const expr = `${input.mode === 'normal' ? 1 : 2}d${input.die}${input.mode === 'advantage' ? 'kh1' : input.mode === 'disadvantage' ? 'kl1' : ''}${input.modifier === 0 ? '' : input.modifier > 0 ? `+${input.modifier}` : input.modifier}`
    try {
      const res = await this.client.roll(expr, input.label.slice(0, 80), `${s.campaignId}:rr:${s.rollCount}:${s.holder}`, s.holder, input.stake)
      const r = res.roll
      if (r.source !== 'relay' || !r.kept.length) return null // an older relay without stamps: do not claim relay dice
      if (abandoned()) return null // the caller gave up waiting and rolled locally: this roll was never shown, so it must not back an outcome
      s.relaySeq = Math.max(s.relaySeq, res.seq)
      s.unusedRolls.push(r.id)
      if (s.unusedRolls.length > 20) s.unusedRolls.shift()
      return { n, die: input.die, mode: input.mode, rolls: [...r.rolls], roll: r.kept[0]!, mod: r.modifier, total: r.total, label: input.label, ...(res.outcome ? { stake: res.outcome } : {}) }
    } catch (e) {
      if (e instanceof RelayError && e.status === 401) s.ended = 'host token refused'
      return null
    }
  }

  /** Logs one of the host's fair rolls on the relay (players watch it land) and keeps its id for the next outcome patch. */
  queueRoll(roll: TabletopRoll): string {
    const s = this.state
    s.rollCount += 1
    const rec = rollRecord(roll, newRollId())
    s.unusedRolls.push(rec.id)
    if (s.unusedRolls.length > 20) s.unusedRolls.shift()
    s.outbox.push({ key: `${s.campaignId}:r:${s.rollCount}:${rec.id}`, events: [{ type: 'roll', roll: rec }] })
    return rec.id
  }

  /** Queues the GM's narration as plain text, capped to what the relay takes. */
  /** `first`: what the story tells and the board lacks (packages/world wordsmove.ts). It goes in the same push, before the story. */
  queueNarration(text: string, key: string, first: readonly TabletopPatch[] = [], worldSeq?: number, under: { goal?: string; ideas?: readonly string[] } = {}): void {
    const t = text.trim()
    if (!t) return
    const capped = t.length > MAX_NARRATION_CHARS ? `${t.slice(0, MAX_NARRATION_CHARS - 1)}…` : t
    this.state.tellingWords = (this.state.tellingWords ?? 0) + wordsIn(capped)
    const moves: HostEvent[] = first.flatMap(p => { const patch = forRelay(p, this.state.draws === true, this.state.placeArt); return patch === null ? [] : [{ type: 'patch' as const, patch }] })
    this.state.outbox.push({ key: `${this.state.campaignId}:n:${key}`, events: [...moves, { type: 'narration', text: capped, ...(under.goal ? { goal: under.goal } : {}), ...(under.ideas?.length ? { ideas: [...under.ideas] } : {}) }], ...(moves.length && worldSeq !== undefined ? { worldSeq } : {}) })
  }

  /** The host's own opening goes to the friends after all: the Game Master's did not come. False when none is owed. */
  tellOwed(): boolean {
    const s = this.state, owed = s.owedStory ?? []
    delete s.owedStory
    if (!this.awaitsStory || !owed.length) return false // somebody has moved: the answer to that is their story now, an opening after it would be the old one
    owed.forEach((t, i) => this.queueNarration(t, `story:${i}`))
    return s.told = true
  }

  /** The friends have been told nothing and nobody has moved: an opening is still one. */
  get awaitsStory(): boolean {
    const { ended, told, round, buffered } = this.state
    return !ended && !told && (!round || (round.id === 1 && round.open && !buffered.length))
  }

  /** A word to one player: only that seat's screen gets it, live and when it comes back (the relay filters by seat). */
  queuePrivate(seat: number, text: string): void {
    const s = this.state
    s.privateCount = (s.privateCount ?? 0) + 1
    s.outbox.push({ key: `${s.campaignId}:w:${s.privateCount}`, events: [{ type: 'narration', text: text.slice(0, MAX_NARRATION_CHARS), to: [seat] }] })
  }

  // ---------- whose hero is whose (#744, packages/world whose.ts) ----------
  /** The players as such a word is read: watchers and people still at the door have no hero. */
  get whoseSeats(): (WhoseSeat & { heroId?: string | null; by?: string })[] {
    return this.players.filter(p => p.status === 'active' && !p.spectator).map(p => ({ seat: p.seat, name: p.name, heroId: p.heroId ?? null, by: p.heroBy, ...(p.hostPlay ? { host: true } : {}) }))
  }
  /** Friends with no hero on this board, as they sit: the page has each of them standing on a square of its own (packages/world spots.ts). */
  waitsFor(w: Pick<TabletopWorld, 'entities'>): { waits: string[]; table: string[] } {
    const all = this.whoseSeats.map(p => ({ ...p, name: p.name.replace(/ \(hero\)$/, '') }))
    return { waits: all.filter(p => !w.entities.some(e => e.id === p.heroId || e.name === p.name)).map(p => p.name), table: all.map(p => p.name) }
  }
  private pairs(): Record<string, WhosePair> { return Object.fromEntries(this.whoseSeats.flatMap(p => (p.heroId ? [[p.seat, { id: p.heroId, ...(p.by ? { by: p.by } : {}) }]] : []))) }
  /**
   * What the Game Master said with a change to the board, against what this screen knows: what goes along with the change, and one line
   * on what does not fit. `fresh`: the heroes the change adds. The relay checks again and has the last word (`whoseLate`).
   */
  hearWhose(raw: Record<string, unknown>, next: Pick<TabletopWorld, 'entities'>, fresh: readonly string[]): { word: Word | null; line: string } {
    if (!Object.keys(raw).length && !fresh.length) return { word: null, line: '' }
    const seats = this.whoseSeats, heroes = next.entities.filter(e => e.kind === 'hero'), before = this.pairs()
    const read = readWhose(raw, seats, heroes)
    const { kept, left } = checkSaid(read.said, { heroes, seats, pairs: before, noHost: this.state.tookOver === true, hostHero: this.hostHero?.() || null, fresh: new Set(fresh) })
    // Until the next poll says it again: who has what now, so the next call in this turn is asked for the right players.
    for (const p of this.state.seats) if (p.heroId && Object.hasOwn(kept, p.heroId) && kept[p.heroId] !== p.seat) p.heroId = null
    for (const [id, seat] of Object.entries(kept)) { const p = seat ? this.state.seats.find(x => x.seat === seat) : undefined; if (p && p.heroId !== id) { p.heroId = id; p.heroBy = 'said'; delete p.heroDead; p.heroName = heroes.find(h => h.id === id)?.name } }
    const gaps = whoseGaps(fresh, read.said, [...read.left, ...left], seats, before, this.pairs(), heroes)
    // Sent as it was read, also what does not fit here: the relay may know better, and it counts them.
    return { word: { said: read.said, unread: read.left.length, ...(left.length ? { told: left.map(l => l.id) } : {}) }, line: whoseLine({ left: [...read.left, ...left], unsaid: gaps.unsaid.map(id => ({ id })), nobody: gaps.nobody, waiting: gaps.waiting }, seats) }
  }
  /** `/loudroll-table-whose <hero> = <player>`: the host's own word, sent at once and kept as such: Claude's field cannot undo it. With a hero of somebody else, the two change places. */
  async giveHero(hero: string, player: string, world: Pick<TabletopWorld, 'entities'>): Promise<string> {
    const s = this.state
    s.seats = (await this.client.seats()).seats
    const plain = (t: string) => t.trim().toLowerCase(), heroes = world.entities.filter(e => e.kind === 'hero' && !e.dead)
    const h = heroes.find(e => plain(e.name) === plain(hero)) ?? heroes.find(e => plain(e.id) === plain(hero))
    if (!h) return `No hero called "${cleanName(hero)}" is on the board. There ${heroes.length === 1 ? 'is' : 'are'}: ${heroes.map(e => cleanName(e.name)).join(', ') || 'none yet'}.`
    const p = this.findSeat(player)
    if (typeof p === 'string') return p
    if (p.status !== 'active') return `${cleanName(p.name)} is not at the table yet.`
    if (p.heroId === h.id && p.heroBy === 'host') return `${cleanName(h.name)} is ${cleanName(p.name)}'s hero already.`
    const owner = this.whoseSeats.find(o => o.heroId === h.id), had = p.heroId === h.id ? undefined : heroes.find(e => e.id === p.heroId)
    if (owner && owner.seat !== p.seat && !had) return `${cleanName(h.name)} is ${cleanName(owner.name)}'s hero, and ${cleanName(p.name)} has none to give back. Give ${cleanName(owner.name)} another one first.`
    const said: Said = { [h.id]: p.seat, ...(had ? { [had.id]: owner ? owner.seat : null } : {}) }
    const res = await this.client.pushEvents([{ type: 'patch', patch: { entities: Object.keys(said).map(id => ({ id })) }, seats: said, byHost: true }], `${s.campaignId}:h:${s.relaySeq}:${h.id}:${p.seat}`, s.holder)
    if (res.whose !== true) return 'This table cannot change that. Ask Claude to give the hero the name of its player instead.'
    s.relaySeq = Math.max(s.relaySeq, res.seq)
    s.seats = (await this.client.seats()).seats
    const no = res.heroes?.left?.[0]
    if (no?.why === 'hosts') return `${cleanName(h.name)} is your own hero, so nothing changed. To give it away, type /loudroll-table-hero off first.`
    if (no || s.seats.find(x => x.seat === p.seat)?.heroId !== h.id) return `Nothing changed${no ? `: ${whyNot(no, this.whoseSeats)}` : ''}. Try again.`
    const put = (hero: string, of: Seat | WhoseSeat | undefined) => `${cleanName(hero)} is ${of ? `the hero of seat ${of.seat}, ${cleanName(of.name)}` : 'no player\'s hero'}`
    s.whoseNews = [...(s.whoseNews ?? []), put(h.name, p), ...(had ? [put(had.name, owner)] : [])].slice(-6)
    return `${cleanName(h.name)} is ${cleanName(p.name)}'s hero now${had ? owner ? `, and ${cleanName(had.name)} is ${cleanName(owner.name)}'s` : `; nobody plays ${cleanName(had.name)}` : ''}. Everybody's screen shows it.`
  }

  /** What of the board the relay would not take, in words. */
  private leftOut: string[] = []
  /** A whole change was turned down, and the relay named no part of it. */
  private lostChange = false
  private leftOutSaid = ''
  /** One plain line on that for the host, not twice in a row for the same parts; null: nothing. */
  takeLeftOut(): string | null {
    const parts = [...new Set(this.leftOut.splice(0))], lost = this.lostChange, same = [...parts, ...(lost ? [' '] : [])].join()
    this.lostChange = false
    if (!same || same === this.leftOutSaid) return null
    this.leftOutSaid = same
    if (lost) return "Loudroll: your friends may not see the last change of the board. If their screens stay wrong: /loudroll-table-unhost, then /loudroll-table-host opens a new link with the whole board (your game stays saved)."
    return `Loudroll: your friends' screens could not take a part of the board (${parts.slice(0, 3).join(', ')}${parts.length > 3 ? ', and more' : ''}). They have everything else.`
  }

  /** Drawings the relay left out because the table is over its limit (#750). */
  private undrawn: Undrawn[] = []
  /** Those, once: this screen takes them off too, so everyone sees the same name card. */
  takeUndrawn(): Undrawn[] { return this.undrawn.splice(0) }

  /**
   * Takes a drawing off at the relay now, ahead of whatever waits in line: a paused table takes this and no other change of
   * the board (#750). A drawing of the same thing still in line is dropped. False: the relay did not take it, it goes in line.
   */
  async sendUndraw(patch: TabletopPatch, id: string, worldSeq: number): Promise<boolean> {
    const s = this.state
    for (const item of s.outbox) for (const ev of item.events) {
      const ready = ev.type === 'patch' ? (ev.patch as TabletopPatch).ready : undefined
      if (!ready || !Object.hasOwn(ready, id)) continue
      const { [id]: _off, ...rest } = ready
      ;(ev.patch as TabletopPatch).ready = rest
    }
    const event: HostEvent = { type: 'patch', patch: wirePatch(patch) }
    const key = `${s.campaignId}:u:${worldSeq}:${id}`
    try { await this.client.pushEvents([event], key, s.holder); return true } catch { s.outbox.push({ key, events: [event], worldSeq }); return false }
  }

  /**
   * Sends pending pushes in order. A refused patch (422) is dropped and counted
   * as drift; a network or 5xx error stops here and the next poll retries.
   *
   * A paused table takes words and refuses changes of the board. Nothing stands in front of the words then: they steer the story
   * away from what somebody paused for. Board changes and rolls wait in the line, in their order, for the end of the pause; a
   * drawing does not wait, it is put aside for good (`takeUndrawn`): it may be what they paused for. The relay's own pause, for a
   * host that went quiet, is nobody's wish: a drawing waits through that one too.
   */
  /**
   * A story never waits for, or falls with, the changes that were read out of it (`queueNarration`): turned down together, it goes by itself, and they
   * come behind it one by one, each as any other change does. False: there is no such story at `i`.
   */
  private storyFirst(i: number): boolean {
    const s = this.state, item = s.outbox[i]!, moves = item.events.filter(ev => ev.type === 'patch'), story = item.events.filter(ev => ev.type !== 'patch')
    if (!moves.length || !story.some(ev => ev.type === 'narration')) return false
    const { worldSeq, ...bare } = item
    s.outbox.splice(i, 1, { ...bare, key: `${item.key}:s`, events: story }, ...moves.map((ev, k) => ({ ...bare, key: `${item.key}:m${k}`, events: [ev], ...(worldSeq !== undefined && k === moves.length - 1 ? { worldSeq } : {}) })))
    return true
  }

  async flush(): Promise<void> {
    const s = this.state
    let paused = false, asked = false
    for (let i = 0; i < s.outbox.length;) {
      const item = s.outbox[i]!
      if (paused && !passesPause(item)) {
        if (asked) {
          this.undrawn.push(...drawingsIn(item.events))
          item.events = item.events.filter(ev => !onlyDraws(ev))
        }
        if (item.events.length) i++
        else s.outbox.splice(i, 1)
        continue
      }
      try {
        const res = await this.client.pushEvents(item.events, item.key, s.holder)
        // Every answer says whether drawings are kept, so switching them off reaches this table with the next push (#750).
        if (typeof res.draws === 'boolean') { if (res.draws) s.draws = true; else delete s.draws; hearThings(s, res) }
        const late = res.heroes?.left?.filter(l => !item.told?.includes(l.id)) ?? []
        if (res.heroes && late.length) s.whoseLate = whoseLine({ left: late, waiting: res.heroes.waiting ?? [] }, this.whoseSeats)
        if (res.draw_limit) this.undrawn.push(...drawingsIn(item.events))
        s.relaySeq = Math.max(s.relaySeq, res.seq)
        if (item.worldSeq !== undefined) s.worldSeq = Math.max(s.worldSeq, item.worldSeq)
      } catch (e) {
        if (e instanceof RelayError && e.status === 409 && e.code === 'lease_expired') {
          heard(s, await this.client.claimLease(s.holder)) // our seat lapsed while we were quiet; take it back and retry next poll
          throw e
        }
        if (e instanceof RelayError && e.status === 409 && e.code === 'paused') {
          paused = true
          asked = e.body.reason !== OFFLINE
          if (this.storyFirst(i)) continue
          if (passesPause(item)) i++ // an older relay takes less while it is paused
          continue
        }
        // Something is taken off a creature whose arrival is held: it goes after that, in its place in the line.
        if (paused && i > 0 && e instanceof RelayError && e.status === 422 && item.events[0]?.type === 'patch') { i++; continue }
        if (e instanceof RelayError && (e.status === 422 || e.status === 400 || e.status === 413 || (e.status === 409 && e.code === 'duplicate_roll'))) {
          if (this.storyFirst(i)) continue
          // Rolls the relay will not have cost the hit, not the round (#755): everything that claims nothing is sent again without them.
          const ev = item.events[0]
          const { rest, held } = e.code === 'invalid_roll_citation' && ev?.type === 'patch' && !item.cut
            ? splitClaims(ev.patch as TabletopPatch, { entities: (item.known ?? []).map(id => ({ id })) as TabletopWorld['entities'] }) : { rest: null, held: [] }
          s.rejected += 1
          if (held.length) s.heldBack = [...(s.heldBack ?? []), ...held].slice(-8)
          if (rest) { s.outbox[i] = { key: `${item.key}:rest`, events: [{ type: 'patch', patch: rest, ...(ev?.type === 'patch' && ev.seats ? { seats: ev.seats } : {}) }], cut: true, ...(item.worldSeq !== undefined ? { worldSeq: item.worldSeq } : {}) }; continue }
          // Any other part it will not have: that part stays out, and the rest of the board goes (./refused).
          if (e.code === 'invalid_patch' && (item.cuts ?? 0) < MAX_CUTS) {
            const n = Number(e.body.index) || 0, bad = item.events[n]
            const less = bad?.type === 'patch' && !onlyUndraws(bad.patch) ? withoutRefused(bad.patch, Array.isArray(e.body.errors) ? e.body.errors : []) : null
            if (less) {
              this.leftOut.push(...less.left)
              const events = item.events.flatMap((ev, k) => (k !== n ? [ev] : less.rest ? [{ ...ev, patch: less.rest } as HostEvent] : []))
              if (events.length) { s.outbox[i] = { ...item, events, key: `${item.key.replace(/:c\d$/, '')}:c${(item.cuts ?? 0) + 1}`, cuts: (item.cuts ?? 0) + 1 }; continue }
            } else if (bad?.type === 'patch' && !onlyUndraws(bad.patch)) this.lostChange = true
          } else if (e.code === 'invalid_patch' || (e.status === 413 && item.events.some(ev => ev.type === 'patch'))) this.lostChange = true
          s.lastError = `relay refused a ${item.events[0]?.type ?? 'push'}: ${JSON.stringify(e.body.errors ?? e.code).slice(0, 160)}`
        } else throw e
      }
      s.outbox.splice(i, 1)
    }
  }
}

/** What a paused table takes: words and game messages, and taking a drawing off. */
const passesPause = (item: Outgoing): boolean => item.events.every(ev => ev.type !== 'roll' && (ev.type !== 'patch' || onlyUndraws(ev.patch)))
/** A patch that draws and does nothing else, as the draw tool sends it. */
const onlyDraws = (ev: HostEvent): boolean => ev.type === 'patch' && Object.keys(ev.patch as object).length > 0 && Object.keys(ev.patch as object).every(k => k === 'drawings' || k === 'ready')

/** Whether it draws items and props too: said with every "drawings are on" (#688). */
function hearThings(s: HostState, said: { things?: boolean; places?: boolean; placeArt?: boolean }): void {
  if (said.things === false) s.creaturesOnly = true
  else delete s.creaturesOnly
  if (said.places === true) s.places = true
  else delete s.places
  if (said.placeArt === true) s.placeArt = true
  else delete s.placeArt
}
/** What a lease says about the relay: whether it seats the host (#682), and whether it keeps drawings (#688), which it stops saying when off (#750). */
function heard(s: HostState, lease: { whose?: boolean; hostHero?: boolean; drawings?: boolean; things?: boolean; places?: boolean; placeArt?: boolean }): void {
  hearThings(s, lease)
  if (lease.whose === true) s.whose = true
  else delete s.whose
  if (lease.hostHero) s.canPlay = true
  if (lease.drawings) s.draws = true
  else delete s.draws
}

export type Undrawn = { id: string; drawing: string }
/** The things a push gave a drawing. */
export const drawingsIn = (events: readonly HostEvent[]): Undrawn[] =>
  events.flatMap(ev => (ev.type === 'patch' ? Object.entries((ev.patch as TabletopPatch).ready ?? {}).map(([id, drawing]) => ({ id, drawing })) : []))

/** Room for one push of drawings, under the relay's limit on a request body. */
const DRAWING_PUSH_CHARS = 200_000

/** A patch as it goes to a relay: where the relay keeps no drawings none is sent (#750), only that one comes off. `placeArt`: it reads a place's whole drawing. Null: there was nothing else in it. */
export function forRelay(patch: unknown, draws: boolean, placeArt = false): unknown {
  const wire = wirePatch(patch, placeArt)
  if (draws || onlyUndraws(wire)) return wire
  const bare = stripRawDrawings(wire) as Record<string, unknown>
  return Object.keys(bare).length || !Object.keys(wire as object).length ? bare : null
}

/**
 * A patch that rebuilds `world` on a fresh relay world: the scene and every
 * living entity. Sent once when hosting starts from a campaign already in play.
 * Not the walk within a generated place, nor what was minted in play: `boardPushes` is the whole board.
 */
export function syncPatch(world: TabletopWorld): TabletopPatch | null {
  const living = world.entities.filter(e => !e.dead)
  // An empty board is still worth sending when the world has a scene of its own (a built game's first place, #370).
  if (!living.length && !world.patches.length) return null
  // The whole scene, look included (weather, light, props at their tiles), so friends see the place the host sees: a
  // generated place by its recipe, a preset look by its word, a described one by the words it was drawn from (wire.ts).
  const { biome, name, weather, time, season, light, props, recipe: saved, kit, art } = world.scene
  // (`gen` is the engine's stamp on a recipe it resolved, not something a patch may carry)
  const { gen: _gen, ...recipe } = saved ?? {}
  return {
    scene: { biome, name, clear: true, ...(saved ? { recipe } : {}), ...(kit ? { kit } : {}), ...(art ? { art } : {}), ...(weather ? { weather } : {}), ...(time ? { time } : {}), ...(season ? { season } : {}), ...(light ? { light } : {}), ...(props?.length ? { props } : {}) },
    entities: living.map(e => ({
      id: e.id, name: e.name, kind: e.kind, sprite: e.sprite, x: e.x, y: e.y,
      ...(e.hp !== undefined ? { hp: e.hp } : {}), ...(e.maxHp !== undefined ? { maxHp: e.maxHp } : {}), ...(e.facing ? { facing: e.facing } : {}), ...(e.gait ? { gait: e.gait } : {}),
      ...(e.locomotion ? { locomotion: e.locomotion } : {}), ...(e.stance ? { stance: e.stance } : {}), ...(e.scale ? { scale: e.scale } : {}), ...(e.open ? { open: true } : {}),
      ...(e.heldBy && living.some(h => h.id === e.heldBy) ? { heldBy: e.heldBy } : {}),
    })),
    log: 'The table opens to friends.',
  }
}

/** The most steps a board walks from where its generated place began: they ride one push with the scene and everyone on it. */
const WALK_STEPS = GAME_BATCH - 2

/**
 * The whole board for a fresh relay world, as pushes of ordinary patches, in order (a relay or a page of any version that
 * takes live play takes these):
 * - what was minted in play, or a later move to one of those places or characters is refused, the whole patch with it;
 * - the scene; where the party has walked from the place's first area (a patch moves one step, #471), and only then
 *   everyone, so nobody is left behind on the way.
 */
export function boardPushes(world: TabletopWorld): TabletopPatch[][] {
  const sync = syncPatch(world)
  if (!sync) return []
  const places = Object.values(world.places ?? {}), cast = Object.values(world.cast ?? {})
  const minted = Array.from({ length: Math.ceil(Math.max(places.length, cast.length) / MAX_DEFINE) }, (_, i): TabletopPatch[] => {
    const some = places.slice(i * MAX_DEFINE, (i + 1) * MAX_DEFINE), who = cast.slice(i * MAX_DEFINE, (i + 1) * MAX_DEFINE)
    return [{ define: { ...(some.length ? { places: some } : {}), ...(who.length ? { npcs: who } : {}) } }]
  })
  const { x = 0, y = 0 } = (world.scene.recipe && world.scene.chunk) || {}
  const walk = [...Array<string>(Math.abs(x)).fill(x > 0 ? 'east' : 'west'), ...Array<string>(Math.abs(y)).fill(y > 0 ? 'south' : 'north')]
  if (!walk.length || walk.length > WALK_STEPS) return [...minted, [sync]]
  const { scene, ...rest } = sync
  return [...minted, [{ scene: scene! }, ...walk.map(go => ({ go })), rest]]
}

/** Whose drawing is kept by name only: they were on the board and are not now. */
const goneFrom = (world: TabletopWorld): string[] => Object.keys(world.drawnAhead ?? {}).filter(id => Object.hasOwn(world.drawnFor ?? {}, id) && !world.entities.some(e => e.id === id))

/**
 * A game as it opens to friends: the drawing of a creature that has left goes, here too, so both screens show the same if it
 * comes back (#750). What a hero carries stays: the bag is on this screen only (#688).
 */
export function forgetGone(world: TabletopWorld): TabletopWorld {
  const bag = carried(world)
  const gone = goneFrom(world).filter(id => !bag.has(bagName(world.drawnFor![id]!)))
  return gone.reduce((w, id) => undraw(w, id).world, world)
}

/** The drawings a board holds (#688), for a table that starts from it: what the living wear, then what was drawn ahead, eight to a patch. Sent after `syncPatch`, so the relay takes each creature's name from the board. A creature that is gone gets none: only its name says whose the drawing is. */
export function drawingPatches(world: TabletopWorld): TabletopPatch[] {
  const own = world.drawings ?? {}
  const wants = new Map<string, string>()
  for (const e of world.entities) if (!e.dead && e.drawing && Object.hasOwn(own, e.drawing)) wants.set(e.id, e.drawing)
  const gone = new Set(goneFrom(world))
  for (const [thing, id] of Object.entries(world.drawnAhead ?? {})) if (!gone.has(thing) && !world.entities.some(e => e.id === thing) && Object.hasOwn(own, id)) wants.set(thing, id)
  const pairs = [...wants]
  // What a hero carries is nobody's on the board, and only a name says whose the drawing is: so each is put down and taken up
  // again in one patch, and the relay knows it by name as this screen does (#688).
  const bag = carried(world)
  const carriedOn = [...gone].filter(id => bag.has(bagName(world.drawnFor![id]!)) && Object.hasOwn(own, world.drawnAhead![id]!)).slice(0, 8)
  const carry: TabletopPatch[] = carriedOn.length ? [{
    drawings: Object.fromEntries(carriedOn.map(id => [world.drawnAhead![id]!, own[world.drawnAhead![id]!]!])), ready: Object.fromEntries(carriedOn.map(id => [id, world.drawnAhead![id]!])),
    entities: carriedOn.map((id, i) => ({ id, name: world.drawnFor![id]!, kind: 'item', sprite: 'evidence', x: i, y: 9 })), remove: carriedOn,
  }] : []
  return [...carry, ...Array.from({ length: Math.ceil(pairs.length / 8) }, (_, i) => {
    const some = pairs.slice(i * 8, i * 8 + 8)
    return { drawings: Object.fromEntries(some.map(([, id]) => [id, own[id]!])), ready: Object.fromEntries(some) }
  })]
}

/** A fresh opaque id for this client's seat lease. */
function newHolder(): string {
  return 'mod-' + randomHex(6)
}
function randomHex(bytes: number): string {
  const c = (globalThis as { crypto?: { getRandomValues?: <T extends ArrayBufferView>(a: T) => T } }).crypto
  const a = new Uint8Array(bytes)
  if (c?.getRandomValues) c.getRandomValues(a)
  else for (let i = 0; i < a.length; i++) a[i] = Math.floor(Math.random() * 256)
  return Array.from(a, b => b.toString(16).padStart(2, '0')).join('')
}
export function newRollId(): string { return 'r_' + randomHex(8) }

/** The mod's last roll as a relay roll record (`2d20kh1+3` for advantage, `kl1` for disadvantage). */
export function rollRecord(r: TabletopRoll, id: string): RollRecord {
  const keep = r.mode === 'advantage' ? 'kh1' : r.mode === 'disadvantage' ? 'kl1' : ''
  const mod = r.mod === 0 ? '' : r.mod > 0 ? `+${r.mod}` : `${r.mod}`
  return {
    id, expr: `${r.rolls.length}d${r.die}${keep}${mod}`, rolls: [...r.rolls], kept: [r.roll], modifier: r.mod, total: r.total,
    purpose: r.label.slice(0, 80), by: '0', ...(r.stake ? { stake: r.stake } : {}),
  }
}
