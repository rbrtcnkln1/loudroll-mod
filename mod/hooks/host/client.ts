// A small, pure client for the Loudroll relay. It takes the
// fetch to use, so the mod passes $.http.fetch and the integration script
// passes Node's fetch. The host token is held here and only ever sent in the
// Authorization header; it is never put in a URL.

import type { TabletopWorld } from '../../types'
import type { Ending, Said, Stake, StakeAsk, WhoseAnswer } from '../vendor.js'

export const PROTO = '1'

export type Fetch = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{ status: number; ok: boolean; text: string }>

/** `look` is the character the player built (#355): untrusted until clamped (character.ts paneLooks). */
export type Seat = { /** How this pair came about, and what the hero is called: said to the host only (#744). */ heroBy?: string; heroName?: string; heroDead?: boolean; seat: number; role: 'host' | 'player'; name: string; status: 'pending' | 'active' | 'kicked'; lastSeen?: number; /** The relay's presence: a live socket, or seen in the last 45 s (absent on an older relay: count as here). */ online?: boolean; look?: unknown; /** The class picked on the join page. */ hero?: string | null; spectator?: boolean; /** A mystery detective's voice and quirks, as the player wrote them (#420): untrusted. */ style?: string; /** The host's own hero, played by the host (#682). */ hostPlay?: boolean; /** The hero on the board that the relay says is this seat's (#717); null: none yet. */ heroId?: string | null }
export type RelayAction = { id: number; seat: number; name: string; roundId: number; text: string; ts: number; /** Sent "Only for the Game Master" (0.26.0). */ private?: true }
export type RelayRound = { id: number; open: boolean; openedAt: number; deadline: number | null; autoResolve?: boolean; autoResolved?: boolean; /** This round, then the end (0.31.0). */ last?: true }
/** A roll made by the host's own fair dice, logged on the relay so players see it and patches can cite it. */
export type RollRecord = { id: string; expr: string; rolls: number[]; kept: number[]; modifier: number; total: number; purpose: string; by: string; source?: 'relay' | 'host'; stake?: Stake }
export type HostEvent = { type: 'patch'; patch: unknown; rollIds?: string[]; /** Whose heroes are whose, beside the patch (packages/world whose.ts); an older relay reads past it. */ seats?: Said; seatsUnread?: number; /** The host's own word, not Claude's. */ byHost?: true } | { type: 'narration'; text: string; to?: number[]; /** What stands under the story; an older relay reads past both. */ goal?: string; ideas?: string[] } | { type: 'roll'; roll: RollRecord } | { type: 'game'; data: unknown; to?: number[] }
export type ReadyInfo = { round: number | null; seats: number[]; total: number; all: boolean }
export type SafetyInfo = { at: number; by: string; seat: number; note: string }
/** The relay paused by itself because this computer went quiet; the next heartbeat ends it. */
export const OFFLINE = 'host offline'
export type ActionsReply = { actions: RelayAction[]; round?: RelayRound | null; ready?: ReadyInfo; paused?: boolean; /** Why, in the relay's words; `OFFLINE` is no person's pause. */ pauseReason?: string | null; safety?: SafetyInfo | null }
export type Created = { campaignId: string; hostToken: string; invite: string; inviteUrl: string; inviteExpires: number; tier: string; maxSeats: number }

/** What a mirror create returns: the host token (stays in the mod) and the watch link, whose viewer token lives only in its #fragment. */
export type MirrorCreated = { campaignId: string; hostToken: string; watchToken: string; watchUrl: string; tier: string; maxSeats: number; mirror: true; /** Said only where drawing is on (#750). */ draws?: boolean; /** `false`: of creatures only (#688). */ things?: boolean; /** It reads a described place's whole drawing. */ placeArt?: boolean }

/** A shared spectator link: a read-only seat. Its secret is the link's #fragment and is returned once. */
export type SpectatorLink = { seat: number; token: string; spectatorUrl: string; links: number; max: number }
/** What the relay hands a new host after a handoff code is redeemed: the new host token and the table's present. */
export type HandoffTaken = { hostToken: string; title: string; tier: string; maxSeats: number; paused: boolean; snapshot: { seq: number; world: TabletopWorld; recent?: { type: string; /** Said to these seats alone. */ to?: number[]; body: { text?: string } }[] } }

/** What of a snapshot the last words are written from. `to`: said to those seats alone. */
export type TableNow = { config?: { paused?: boolean; pauseReason?: string | null }; /** When the X-card was last tapped (and not taken back), by the relay's clock: said to the host alone. */ xcardAt?: number; recent?: { ts?: number; type?: string; to?: number[] | null; body?: { text?: string } }[]; /** What everybody did in a round whose story has not come. */ moves?: { moves?: { name?: string; text?: string; kept?: boolean }[] } | null }

export class RelayError extends Error {
  constructor(readonly status: number, readonly code: string, readonly body: Record<string, unknown>) {
    super(`relay ${status} ${code}`)
  }
}

/** The day is full (503 `relay_at_capacity`), in this computer's own time. Null for any other error. The website's twin: web/src/lib/day-full.ts. */
export function dayFullText(e: unknown, nowMs = Date.now()): string | null {
  if (!(e instanceof RelayError) || e.code !== 'relay_at_capacity') return null
  const s = Number(e.body.retryAfter)
  const at = new Date(Math.round((nowMs + s * 1000) / 60_000) * 60_000)
  const when = s > 0 && s <= 86_400 ? `${at.toDateString() === new Date(nowMs).toDateString() ? '' : 'tomorrow '}at ${at.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}` : 'tomorrow'
  return e.body.level === 'hard'
    ? `Loudroll is full for today. Every game is saved just as it is. You can play on, or open a new table, ${when}.`
    : `Loudroll is full for today. You can open a new table ${when}. Games that are already running go on.`
}

/** "The table said no", for the person who typed the command. */
export const relaySaidNo = (e: unknown): string => dayFullText(e) ?? (e instanceof RelayError ? `Relay said no: ${e.code}` : String((e as Error)?.message ?? e))

/** What to tell the host when /loudroll-table-host fails. A relay that answered is running: print its own reason, not the local-relay hint. */
export function hostFailureText(e: unknown): string {
  const full = dayFullText(e)
  if (full) return `${full} To go on with a table you have: /loudroll-resume.`
  if (e instanceof RelayError) {
    const msg = typeof e.body.message === 'string' ? e.body.message : ''
    const sec = typeof e.body.retryAfter === 'number' ? e.body.retryAfter : 0
    // A relay whose words already say when (#226) is not told twice.
    const when = sec <= 0 ? '' : msg.includes('00:00 UTC') ? ' Or /loudroll-resume an existing table.' : ` Try again after 00:00 UTC (about ${sec >= 3600 ? `${Math.round(sec / 3600)} hours` : `${Math.max(1, Math.round(sec / 60))} minutes`}), or /loudroll-resume an existing table.`
    return `Could not host: ${msg || `relay ${e.status} ${e.code}`}${when}`
  }
  return `Could not host: ${String((e as Error)?.message ?? e)}. Is the relay running? (npm run dev -w relay)`
}

/** Accepts http(s) only; plain http only for a local relay. Returns the origin without a trailing slash, or null. */
export function normalizeRelayUrl(raw: string): string | null {
  let u: URL
  try { u = new URL(raw.trim()) } catch { return null }
  if (u.username || u.password || u.search || u.hash) return null
  const local = /^(localhost|127\.0\.0\.1|\[::1\]|[a-z0-9-]+\.localhost)$/i.test(u.hostname)
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) return null
  return `${u.protocol}//${u.host}${u.pathname.replace(/\/+$/, '')}`
}

export class RelayClient {
  constructor(private readonly fetch: Fetch, readonly base: string, private token: string | null = null, readonly campaignId: string | null = null) {}

  /** A client for a campaign this host owns. */
  static forCampaign(fetch: Fetch, base: string, campaignId: string, hostToken: string): RelayClient {
    return new RelayClient(fetch, base, hostToken, campaignId)
  }

  private async req<T>(method: string, path: string, body?: unknown, extra: Record<string, string> = {}): Promise<T> {
    const headers: Record<string, string> = { 'x-loudroll-proto': PROTO, ...extra }
    if (body !== undefined) headers['content-type'] = 'application/json'
    if (this.token) headers.authorization = `Bearer ${this.token}`
    const res = await this.fetch(`${this.base}${path}`, { method, headers, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) })
    let data: Record<string, unknown> = {}
    try { data = res.text ? JSON.parse(res.text) : {} } catch { data = { error: 'bad_json' } }
    if (!res.ok) throw new RelayError(res.status, typeof data.error === 'string' ? data.error : `http_${res.status}`, data)
    return data as T
  }

  private c(path: string): string {
    if (!this.campaignId) throw new Error('no campaign')
    return `/c/${this.campaignId}${path}`
  }

  /** `pass`: a host seat pass from loudroll.com (account.ts), which the hosted relay asks for (#485 U7). Sent in the body, never a URL. */
  async create(input: { title?: string; hostName?: string; seatCap?: number; requireApproval?: boolean; settings?: Record<string, unknown>; tierToken?: string; pass?: string }): Promise<Created> {
    return this.req<Created>('POST', '/campaigns', { ...input, proto: 1 })
  }
  /** A solo mirror table (the browser view): one read-only viewer seat, no invite. The `x-loudroll-mirror` header must agree with `mirror: true`. */
  createMirror(input: { title: string }): Promise<MirrorCreated> {
    return this.req<MirrorCreated>('POST', '/campaigns', { title: input.title, hostName: 'Game Master', mirror: true, proto: 1 }, { 'x-loudroll-mirror': '1' })
  }
  seats(): Promise<{ seats: Seat[]; /** Sent while a player has no hero on the board (#744). */ heroless?: { spare: string[]; room: boolean } }> { return this.req('GET', this.c('/seats')) }
  admit(seat: number, approve = true): Promise<{ ok: true; seat: number }> { return this.req('POST', this.c('/admit'), { seat, approve }) }
  kick(seat: number): Promise<{ ok: true; seat: number }> { return this.req('POST', this.c('/kick'), { seat }) }
  actions(since: number): Promise<ActionsReply> { return this.req('GET', this.c(`/actions?since=${Math.max(0, since | 0)}&mark=1&last=1`)) }
  /** Is the open round over? The relay keeps its answer back until it is, for `holdS` seconds at most (an older one answers at once). */
  wait(holdS: number): Promise<{ round: { id: number; open: boolean; openS?: number; timeUp?: boolean } | null; all: boolean; players: number; paused?: boolean }> { return this.req('GET', this.c(`/wait?hold=${holdS}`)) }
  /** "One more round, then the end": every page says so. A relay from before 0.31.0 answers `bad_action`. */
  lastRound(on = true): Promise<{ round: RelayRound | null; last: boolean }> { return this.req('POST', this.c('/round'), { action: 'last', ...(on ? {} : { on: false }) }) }
  round(action: 'open' | 'resolve', timerSeconds?: number, autoResolve?: boolean): Promise<{ round: RelayRound; seq: number }> {
    return this.req('POST', this.c('/round'), { action, ...(timerSeconds ? { timerSeconds } : {}), ...(autoResolve ? { autoResolve: true } : {}) })
  }
  /** `holder` renews this client's Game Master seat lease along with the host heartbeat. */
  heartbeat(holder?: string, tierToken?: string, pass?: string, /** the board id of the hero the host would play ('' none), so no friend is let in under its name (#682) */ hostHero?: string): Promise<{ ok: true; resumed?: boolean; tier?: string; maxSeats?: number; tierUntil?: number | null; lease?: { mine: boolean; expires: number; active: boolean } }> {
    return this.req('POST', this.c('/heartbeat'), { ...(holder ? { holder } : {}), ...(tierToken ? { tierToken } : {}), ...(pass ? { pass } : {}), ...(hostHero !== undefined ? { hostHero } : {}) })
  }
  /** Claims the Game Master seat. `takeover` is the host's explicit hand-over from another client. */
  claimLease(holder: string, takeover = false): Promise<{ holder: string; expires: number; ttlMs: number; /** It keeps the Game Master's word for whose hero it is (#744). */ whose?: boolean; /** This table can seat its host too (#682). Missing on an older relay. */ hostHero?: boolean; /** Drawings are switched on there (#688). */ drawings?: boolean; /** `false`: of creatures only. */ things?: boolean; /** `true`: described places get drawn pieces (#688). */ places?: boolean; /** `true`: it reads a described place's whole drawing. Missing on a relay up to 0.25.0. */ placeArt?: boolean }> {
    return this.req('POST', this.c('/gm/lease'), { holder, ...(takeover ? { takeover: true } : {}) })
  }
  releaseLease(holder: string): Promise<{ released: boolean }> { return this.req('POST', this.c('/gm/lease'), { holder, release: true }) }
  /** The relay rolls: its own crypto dice, logged once for every seat. `key` makes a retry return the same roll. */
  roll(expr: string, purpose: string, key: string, holder?: string, stake?: StakeAsk): Promise<{ roll: RollRecord; seq: number; duplicate: boolean; /** What the relay decided (#780); missing on one that was not asked, or is older. */ outcome?: Stake }> {
    return this.req('POST', this.c('/roll'), { expr, purpose, ...(stake ? { stake } : {}), ...(holder ? { holder } : {}) }, { 'idempotency-key': key.slice(0, 80) })
  }
  /** The host pauses or resumes the table (a player's X-card pause can only be lifted here). */
  setPaused(paused: boolean, reason?: string): Promise<{ paused: boolean; seq: number; round?: RelayRound }> { return this.req('POST', this.c('/pause'), { paused, ...(reason ? { reason } : {}) }) }
  me(): Promise<Record<string, unknown>> { return this.req('GET', this.c('/me')) }
  /** All-or-nothing batch; the key makes a retry safe. */
  pushEvents(events: HostEvent[], idempotencyKey: string, holder?: string): Promise<{ seqs: number[]; seq: number; duplicate?: boolean; /** It keeps the word for whose hero it is. */ whose?: boolean; /** What was not kept of one. */ heroes?: WhoseAnswer; /** Whether the relay keeps drawings now (#750). Missing on an older relay. */ draws?: boolean; /** `false`: of creatures only (#688). */ things?: boolean; /** `true`: described places get drawn pieces (#688). */ places?: boolean; /** `true`: it reads a described place's whole drawing. Missing on a relay up to 0.25.0. */ placeArt?: boolean; /** The drawing limit this push ran into: its drawings were left out (#750). */ draw_limit?: 'turn' | 'hour'; /** Mirror tables only: browsers watching right now. */ viewers?: number; /** Mirror tables only: the page needs the whole present (a viewer connected to an out-of-date copy). */ resync?: boolean; /** Mirror tables only: what the page's viewer clicked since the last answer. */ intents?: { id: string; intent: unknown }[] }> {
    return this.req('POST', this.c('/events'), { events, ...(holder ? { holder } : {}) }, { 'idempotency-key': idempotencyKey.slice(0, 80) })
  }
  /** A mirror table's listen for the page's clicks: held by the relay up to `waitS` seconds (host only). */
  intents(waitS: number): Promise<{ intents: { id: string; intent: unknown }[]; viewers?: number; resync?: boolean }> {
    return this.req('GET', this.c(`/intents?wait=${Math.max(0, Math.min(25, Math.floor(waitS)))}`))
  }
  /** Mints a shared spectator link (host, or a solo table's owner): a read-only seat whose secret is the link's fragment. */
  mintSpectator(): Promise<SpectatorLink> { return this.req('POST', this.c('/spectators'), {}) }
  /** Revokes every shared spectator link at once. */
  revokeSpectators(): Promise<{ revoked: number }> { return this.req('DELETE', this.c('/spectators')) }
  /** What the relay keeps with the table for its host alone: no friend's seat can read it, and it goes with the table. */
  hostNotes(): Promise<{ version: number; state: unknown }> { return this.req('GET', this.c('/host-state')) }
  saveHostNotes(version: number, state: unknown): Promise<{ version: number }> { return this.req('PUT', this.c('/host-state'), { version, state }) }
  /** Host handoff, step 1: a one-time code another session redeems. `cancel` withdraws the offer. */
  offerHandoff(cancel = false): Promise<{ code?: string; expires?: number; ttlMs?: number; cancelled?: boolean; /** The table is full: the host's own hero leaves it when the code is taken. */ heroLeaves?: boolean }> { return this.req('POST', this.c('/handoff'), cancel ? { cancel: true } : {}) }
  /** Host handoff, step 2 (no token: the code is the credential). Returns the NEW host token. */
  takeHandoff(code: string): Promise<HandoffTaken> { return this.req('POST', this.c('/handoff/take'), { code, proto: 1 }) }
  /** "Play your hero" (#682): a one-time code for the host's own player seat. The seat is made when the page redeems it. */
  heroSeat(who: { name: string; look?: unknown; hero?: string; entity?: string }): Promise<{ code: string; expires: number; seat?: number }> { return this.req('POST', this.c('/host-seat'), { ...who, proto: 1 }) }
  /** The host stops playing their own hero. An older relay answers without `left`. */
  heroLeave(): Promise<{ left?: boolean }> { return this.req('POST', this.c('/host-seat'), { off: true, proto: 1 }) }
  rotateInvite(): Promise<{ invite: string; inviteUrl: string; inviteExpires: number }> { return this.req('POST', this.c('/rotate-invite'), {}) }
  /** Ends the session (host only): every phone gets the end screen, and the table goes read-only (it can be reopened). */
  end(words: Ending = {}): Promise<{ ok: true; ended: true; /** The last words are out. An older relay reads past them. */ told?: boolean }> { return this.req('POST', this.c('/end'), words) }
  /** The table as the pages get it, with what was told so far. */
  snapshot(): Promise<TableNow> { return this.req('GET', this.c('/snapshot')) }
  /** Deletes the table (host only): a mirror is deleted when its game ends. */
  closeTable(): Promise<{ ok: true }> { return this.req('DELETE', this.c('/')) }
}
