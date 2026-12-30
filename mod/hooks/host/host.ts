// Host mode: the host's side of a relayed campaign, with no $ in it. The mod
// (register.tsx) drives it from $.clock and slash commands; the integration
// script (scripts/host-integration.mjs) drives the same code against a real
// `wrangler dev` relay. State is plain JSON so it can live in $.store and
// survive a hot reload.

import { buildRoundPrompt, cleanName, cleanTraits, MAX_ACTION_CHARS } from './escape'
import type { RoundAction } from './escape'
import { normalizeRelayUrl, RelayClient, RelayError } from './client'
import type { SpectatorLink } from './client'
import type { Fetch, HostEvent, ReadyInfo, RelayRound, RollRecord, Seat } from './client'
import type { Hand } from './handover'
import type { TabletopPatch, TabletopRoll, TabletopWorld } from '../../types'
import type { MysteryTableState } from '../hostmystery'
import { wordsIn, type AutoState } from './autoflow'
import { claimsOutcome, splitClaims, wirePatch } from '../vendor.js'

export const POLL_MS = 2000
/** Between rounds with nobody waiting to be admitted there is nothing to hurry for; every poll is a billed relay request (S4). */
export const IDLE_POLL_MS = 5000
export const MAX_BACKOFF_MS = 30_000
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
export type Outgoing = { key: string; events: HostEvent[]; worldSeq?: number; known?: string[]; /** Already cut down once: turned down again, it is dropped. */ cut?: true }

export type HostState = {
  /** The friends have been sent a story: what the host was told, or the Game Master's opening (../story). */
  told?: boolean
  /** The relay can seat the host at this table (#682): "Play your hero" is offered. */
  canPlay?: true
  /** The relay keeps drawings (#688): the draw tool is offered at this table. */
  draws?: true
  /** This table was handed to this host, who was a player: they keep that seat and are offered no second one. */
  tookOver?: true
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
  /** What the relay took off an update because it would not have its rolls (#755): told to the Game Master with its next answer. */
  heldBack?: string[]
  /** The relay says the table is paused, and when the last safety (X-card) pause was seen by this host. */
  paused: boolean
  safetySeen: number
  /** Count of game events queued (island views, mystery messages; they key the relay's idempotency on `<campaign>:g:<n>`). */
  gameCount?: number
  /** A hosted murder mystery once the case is open (#302): what rebuilds its engine after a reload. */
  mystery?: MysteryTableState
  /** The automatic round flow (#638, ./autoflow.ts); absent on a save from before it (autoOf fills it in). */
  auto?: AutoState
  /** The change of Game Master agent between rounds (#254, ./handover.ts). Counts and the players' own words only: never the notes. */
  hand?: Hand
}

export type PollResult = {
  joined: string[]; newActions: number; autoResolve: boolean; error: string | null
  /** A new X-card pause: the note that tells the Game Master to steer away. Once per pause. */
  safety: string | null
}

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
    try { const lease = await host.client.claimLease(state.holder); if (lease.hostHero) state.canPlay = true; if (lease.draws) state.draws = true } catch { /* optional */ }
    return host
  }


  /** Adopts a table another host handed over (loudroll#23): redeems the one-time code for a NEW host token, reads the table's present, and starts a fresh invite. The caller loads `world` into the mod. Throws RelayError. */
  static async take(fetch: Fetch, relayUrl: string, campaignId: string, code: string, now: number): Promise<{ host: Host; world: TabletopWorld; narration: string[] }> {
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
    try { const lease = await host.client.claimLease(state.holder, true); if (lease.hostHero) state.canPlay = true; if (lease.draws) state.draws = true } catch { /* optional */ }
    try { state.seats = (await host.client.seats()).seats } catch { /* the first poll reads them */ }
    const narration = (got.snapshot.recent ?? []).filter(r => r.type === 'narration' && typeof r.body?.text === 'string').map(r => String(r.body.text))
    return { host, world: { ...got.snapshot.world, patches: [], active: true, title: got.title }, narration }
  }

  /**
   * Offers the table to another player's Claude Code session (loudroll#23). Nothing changes hands until they redeem the code:
   * this pauses the table (so nothing moves while it travels), asks the relay for a one-time code and mints a spectator link so
   * this host can keep watching. Refuses with a plain reason while a round is open. Throws RelayError (a mystery, a solo table
   * or an account table cannot change hands).
   */
  async offerHandoff(): Promise<{ code: string; expires: number; watchUrl: string | null; heroLeaves?: boolean }> {
    const s = this.state
    if (s.round?.open) throw new Error('A round is open. Resolve it first (/loudroll-table-round), then hand the table over.')
    const offer = await this.client.offerHandoff()
    if (!offer.code || typeof offer.expires !== 'number') throw new Error('the relay did not give a handoff code')
    if (!s.paused) { await this.client.setPaused(true, 'host handoff'); s.paused = true }
    let watchUrl: string | null = null
    try { watchUrl = (await this.client.mintSpectator()).spectatorUrl } catch { /* the code is what matters */ }
    return { code: offer.code, expires: offer.expires, watchUrl, heroLeaves: offer.heroLeaves }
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
    const msg = e instanceof RelayError ? e.code : String((e as Error)?.message ?? e)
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
        this.takeDeadline(reply.round)
        this.closedByRelay = !!(s.round?.open && reply.round && reply.round.id === s.round.id && !reply.round.open)
        if (reply.safety && reply.safety.at > s.safetySeen && out) { s.safetySeen = reply.safety.at; out.safety = reply.safety.note }
      }
      for (const a of actions) {
        s.lastActionId = Math.max(s.lastActionId, a.id)
        if (s.round && a.roundId === s.round.id && !s.buffered.some(b => b.id === a.id)) {
          s.buffered.push({ id: a.id, seat: a.seat, name: a.name, text: String(a.text).slice(0, MAX_ACTION_CHARS * 6), ts: a.ts })
          added++
        }
      }
      if (actions.length < 200) break
    }
    return added
  }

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
   */
  async resolveRound(brief?: string, world?: Pick<TabletopWorld, 'entities'> | null): Promise<{ prompt: string; count: number; roundId: number }> {
    const { round, actions } = await this.closeRound()
    const heroName = (p: Seat) => world?.entities.find(e => e.id === p.heroId)?.name ?? p.name
    return { prompt: buildRoundPrompt(round.id, actions, { title: this.state.title, brief, table: this.players.filter(p => p.status === 'active').map(p => ({ seat: p.seat, name: p.name, traits: cleanTraits(p.look, p.style), ...(p.hostPlay ? { host: heroName(p) } : {}) })) }), count: actions.length, roundId: round.id }
  }

  /** Tells the relay the session is over, so every phone shows the end screen. Best effort: a relay that is down or already closed is fine. */
  async endSession(): Promise<void> {
    try { await this.client.end() } catch { /* the table closes on its own after two idle hours */ }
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
    s.buffered = []
    s.unusedRolls = [] // a roll of the last round backs nothing in the next (#755: an update no longer uses up the ones it does not need)
    return { round, actions }
  }

  /**
   * Queues an applied world patch; the key carries the host world seq, so a retry never doubles it.
   * A patch that claims an outcome (hp change, an attack that lands) cites the rolls behind it, so the relay can keep a
   * roll from backing two outcomes: those of `rolls` still unused, else the oldest unused one. Never all there are: the
   * rest may be behind the next update of the same round (#755).
   * `world` is the host world from BEFORE the patch: the relay's rule (packages/world claimsOutcome) counts hp on an
   * entity that already exists as an outcome, with or without `kind`.
   */
  queuePatch(patch: unknown, worldSeq: number, world: Pick<TabletopWorld, 'entities'>, rolls: readonly string[] = []): void {
    const s = this.state
    const mine = s.unusedRolls.filter(id => rolls.includes(id)).slice(0, MAX_CITED)
    const outcome = claimsOutcome(patch as TabletopPatch, world as TabletopWorld)
    const cite = outcome ? (mine.length ? mine : s.unusedRolls.slice(0, 1)) : []
    s.unusedRolls = s.unusedRolls.filter(id => !cite.includes(id))
    s.outbox.push({ key: `${s.campaignId}:p:${worldSeq}`, events: [{ type: 'patch', patch: wirePatch(patch), ...(cite.length ? { rollIds: cite } : {}) }], worldSeq, ...(outcome ? { known: ((patch as TabletopPatch).entities ?? []).filter(e => e.hp !== undefined && (!world || world.entities.some(w => w.id === e.id))).map(e => e.id) } : {}) })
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
  async rollOnRelay(input: { die: number; modifier: number; label: string; mode: 'normal' | 'advantage' | 'disadvantage' }, n: number, abandoned: () => boolean = () => false): Promise<TabletopRoll | null> {
    const s = this.state
    s.rollCount += 1
    const expr = `${input.mode === 'normal' ? 1 : 2}d${input.die}${input.mode === 'advantage' ? 'kh1' : input.mode === 'disadvantage' ? 'kl1' : ''}${input.modifier === 0 ? '' : input.modifier > 0 ? `+${input.modifier}` : input.modifier}`
    try {
      const res = await this.client.roll(expr, input.label.slice(0, 80), `${s.campaignId}:rr:${s.rollCount}:${s.holder}`, s.holder)
      const r = res.roll
      if (r.source !== 'relay' || !r.kept.length) return null // an older relay without stamps: do not claim relay dice
      if (abandoned()) return null // the caller gave up waiting and rolled locally: this roll was never shown, so it must not back an outcome
      s.relaySeq = Math.max(s.relaySeq, res.seq)
      s.unusedRolls.push(r.id)
      if (s.unusedRolls.length > 20) s.unusedRolls.shift()
      return { n, die: input.die, mode: input.mode, rolls: [...r.rolls], roll: r.kept[0]!, mod: r.modifier, total: r.total, label: input.label }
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
  queueNarration(text: string, key: string): void {
    const t = text.trim()
    if (!t) return
    const capped = t.length > MAX_NARRATION_CHARS ? `${t.slice(0, MAX_NARRATION_CHARS - 1)}…` : t
    this.state.tellingWords = (this.state.tellingWords ?? 0) + wordsIn(capped)
    this.state.outbox.push({ key: `${this.state.campaignId}:n:${key}`, events: [{ type: 'narration', text: capped }] })
  }

  /**
   * Sends pending pushes in order. A refused patch (422) is dropped and counted
   * as drift; a network or 5xx error stops here and the next poll retries.
   */
  async flush(): Promise<void> {
    const s = this.state
    while (s.outbox.length) {
      const item = s.outbox[0]!
      try {
        const res = await this.client.pushEvents(item.events, item.key, s.holder)
        s.relaySeq = Math.max(s.relaySeq, res.seq)
        if (item.worldSeq !== undefined) s.worldSeq = Math.max(s.worldSeq, item.worldSeq)
      } catch (e) {
        if (e instanceof RelayError && e.status === 409 && e.code === 'lease_expired') {
          await this.client.claimLease(s.holder) // our seat lapsed while we were quiet; take it back and retry next poll
          throw e
        }
        if (e instanceof RelayError && (e.status === 422 || e.status === 400 || (e.status === 409 && e.code === 'duplicate_roll'))) {
          // Rolls the relay will not have cost the hit, not the round (#755): everything that claims nothing is sent again without them.
          const ev = item.events[0]
          const { rest, held } = e.code === 'invalid_roll_citation' && ev?.type === 'patch' && !item.cut
            ? splitClaims(ev.patch as TabletopPatch, { entities: (item.known ?? []).map(id => ({ id })) as TabletopWorld['entities'] }) : { rest: null, held: [] }
          s.rejected += 1
          if (held.length) s.heldBack = [...(s.heldBack ?? []), ...held].slice(-8)
          if (rest) { s.outbox[0] = { key: `${item.key}:rest`, events: [{ type: 'patch', patch: rest }], cut: true, ...(item.worldSeq !== undefined ? { worldSeq: item.worldSeq } : {}) }; continue }
          s.lastError = `relay refused a ${item.events[0]?.type ?? 'push'}: ${JSON.stringify(e.body.errors ?? e.code).slice(0, 160)}`
        } else throw e
      }
      s.outbox.shift()
    }
  }
}

/**
 * A patch that rebuilds `world` on a fresh relay world: the scene and every
 * living entity. Sent once when hosting starts from a campaign already in play.
 */
export function syncPatch(world: TabletopWorld): TabletopPatch | null {
  const living = world.entities.filter(e => !e.dead)
  // An empty board is still worth sending when the world has a scene of its own (a built game's first place, #370).
  if (!living.length && !world.patches.length) return null
  // The whole scene, look included (weather, light, props at their tiles), so friends see the place the host sees.
  const { biome, name, weather, time, season, light, props } = world.scene
  return {
    scene: { biome, name, clear: true, ...(weather ? { weather } : {}), ...(time ? { time } : {}), ...(season ? { season } : {}), ...(light ? { light } : {}), ...(props?.length ? { props } : {}) },
    entities: living.map(e => ({
      id: e.id, name: e.name, kind: e.kind, sprite: e.sprite, x: e.x, y: e.y,
      ...(e.hp !== undefined ? { hp: e.hp } : {}), ...(e.maxHp !== undefined ? { maxHp: e.maxHp } : {}), ...(e.facing ? { facing: e.facing } : {}), ...(e.gait ? { gait: e.gait } : {}),
    })),
    log: 'The table opens to friends.',
  }
}

/** The drawings a board holds (#688), for a table that starts from it: what the living wear, then what was drawn ahead, eight to a patch. Sent after `syncPatch`. */
export function drawingPatches(world: TabletopWorld): TabletopPatch[] {
  const own = world.drawings ?? {}
  const wants = new Map<string, string>()
  for (const e of world.entities) if (!e.dead && e.drawing && Object.hasOwn(own, e.drawing)) wants.set(e.id, e.drawing)
  for (const [thing, id] of Object.entries(world.drawnAhead ?? {})) if (!wants.has(thing) && Object.hasOwn(own, id)) wants.set(thing, id)
  const pairs = [...wants]
  return Array.from({ length: Math.ceil(pairs.length / 8) }, (_, i) => {
    const some = pairs.slice(i * 8, i * 8 + 8)
    return { drawings: Object.fromEntries(some.map(([, id]) => [id, own[id]!])), ready: Object.fromEntries(some) }
  })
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
    purpose: r.label.slice(0, 80), by: '0',
  }
}
