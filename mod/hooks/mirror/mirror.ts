// Solo mirror: the owner's browser view of a SOLO game (loudroll#528). The mod keeps a relay table for the game and pushes
// every world change to it, so a browser tab draws the same world at 30 fps instead of the laggy mod pane. Claude stays the
// Game Master in the chat and nothing about a turn changes: no hosting lockdown, no rounds, no Game Master agent, no seats
// but one read-only viewer. Pure, with no $ in it (like host/host.ts), so the integration tests drive it against a fake fetch.
//
// The viewer's secret is the fragment of the watch link and nothing else: it is never sent in a request, a URL path or
// query, a log line or the pane. This module never even stores it apart from the link.

import { normalizeRelayUrl, RelayClient, RelayError } from '../host/client'
import type { SpectatorLink } from '../host/client'
import type { Fetch, HostEvent, RollRecord } from '../host/client'
import { boardPushes, drawingPatches, drawingsIn, forRelay, newRollId, rollRecord } from '../host/host'
import type { Undrawn } from '../host/host'
import type { TabletopRoll, TabletopWorld } from '../../types'

/** Pushes are at most this far apart (the hard ceiling is 2 a second); everything queued meanwhile rides in the same push. */
export const PUSH_MS = 500
/**
 * While a browser is watching, what the game does is held and sent as ONE push when the Game Master's turn ends (`turnEnd`), or
 * after this long if the turn runs on: one billed request per turn instead of one per tool call.
 */
export const HOLD_MS = 8_000
/** With no browser watching, the game is sent no more often than this: the relay only keeps the present for whoever opens the link next. */
export const QUIET_PUSH_MS = 20_000
/** The relay's cap on events in one push. */
export const BATCH = 50
/** A queued backlog beyond this is thrown away oldest first: a viewer needs the present (a resync follows), not a replay. */
export const MAX_QUEUED = 400
export const MAX_NARRATION_CHARS = 2000
const MAX_BACKOFF_MS = 30_000

type Batch = { key: string; events: HostEvent[] }
/** A click on the page, as the relay hands it over. Untrusted: the caller validates it before acting. */
export type MirrorIntent = { id: string; intent: unknown }

/**
 * A link the relay made (its own web origin, the secret in the #fragment), with `?relay=` added when the table lives on a relay
 * other than the site's default. Never touches the fragment; the relay is the only thing that goes in the query (not a secret).
 */
export function viewLink(url: string, relay: string, defaultRelay: string): string {
  const hash = url.indexOf('#')
  const head = hash < 0 ? url : url.slice(0, hash)
  const frag = hash < 0 ? '' : url.slice(hash)
  const own = normalizeRelayUrl(defaultRelay)
  const q = own && own === relay ? '' : `?relay=${encodeURIComponent(relay)}`
  return `${head.split('?')[0]}${q}${frag}`
}

export type MirrorState = {
  v: 1
  relay: string
  campaignId: string
  /** The host secret: lives here (and in $.store), never shown and never put in a URL. */
  hostToken: string
  /** The link to open. Its viewer secret is the #fragment. */
  watchUrl: string
  title: string
  /** Events waiting for the next push, oldest first. */
  queue: HostEvent[]
  /** The push in flight or being retried: the same key until the relay answers, so a retry never doubles it. */
  inflight: Batch | null
  /** Refused singles to retry one by one after a merged push was refused. */
  singles: Batch[]
  /** Counter for batch keys. */
  n: number
  nextAt: number
  errors: number
  lastError: string | null
  /** The relay says the table is gone or closed; the mod makes a new one on the next game start. */
  ended: string | null
  /** Browsers watching, as the relay last said, and when. */
  viewers: number
  viewersAt: number
  /** When the oldest queued event started waiting (null: nothing waits), and whether the Game Master's turn has ended or something is urgent since. */
  holdSince: number | null
  turnDone: boolean
  urgent: boolean
  /** The Game Master was told to open the link in a browser pane for this table. Once per table. */
  opened: boolean
  /** Events the relay refused (the mirror drifted); a resync follows. */
  rejected: number
  needsSync: boolean
  /** The relay keeps drawings (#750), as it last said: the one switch that also turns the draw tool on for a solo game. */
  draws?: boolean
  /** It draws creatures only: items and props keep their name cards (#688). */
  creaturesOnly?: boolean
  /** The relay reads a described place's whole drawing (#688); else it gets the words. */
  placeArt?: boolean
}

export type FlushResult = { pushed: number; resync: boolean; error: string | null; intents: MirrorIntent[]; /** Drawings the relay left out over its limit (#750). */ undrawn?: Undrawn[] }

export class Mirror {
  readonly client: RelayClient
  constructor(readonly fetch: Fetch, public state: MirrorState) {
    this.client = RelayClient.forCampaign(fetch, state.relay, state.campaignId, state.hostToken)
  }

  /** Creates the relay table. Throws RelayError, or a plain Error for a bad relay URL. */
  static async create(fetch: Fetch, relayUrl: string, o: { title: string; now: number }): Promise<Mirror> {
    const relay = normalizeRelayUrl(relayUrl)
    if (!relay) throw new Error('relay URL must be https://..., or http:// for localhost')
    const made = await new RelayClient(fetch, relay).createMirror({ title: o.title.slice(0, 80).trim() || 'Solo game' })
    // A relay that predates mirror tables ignores the flag and makes an ordinary table: that is not a browser view (and the link would be an invite).
    if (made.mirror !== true || typeof made.watchUrl !== 'string' || typeof made.hostToken !== 'string' || !made.watchUrl.includes('#watch=')) throw new Error('this relay does not support the browser view')
    const m = new Mirror(fetch, {
      v: 1, relay, campaignId: made.campaignId, hostToken: made.hostToken, watchUrl: made.watchUrl, title: o.title,
      queue: [], inflight: null, singles: [], n: 0, nextAt: o.now, errors: 0, lastError: null, ended: null,
      viewers: 0, viewersAt: o.now, holdSince: null, turnDone: false, urgent: false, opened: false, rejected: 0, needsSync: false, draws: made.draws === true, creaturesOnly: made.things === false, placeArt: made.placeArt === true,
    })
    return m
  }

  /** Reuses a table saved from an earlier run of the mod while the relay still has it (one per browser session, whatever game is on it). */
  static resume(fetch: Fetch, saved: unknown): Mirror | null {
    const s = saved as MirrorState | null
    if (!s || s.v !== 1 || s.ended || typeof s.hostToken !== 'string' || typeof s.watchUrl !== 'string') return null
    return new Mirror(fetch, { ...s, queue: s.queue ?? [], singles: s.singles ?? [], holdSince: null, turnDone: false, urgent: false, needsSync: true })
  }

  /**
   * The link for the owner. A relay other than the site's own default goes in the query (`?relay=`, which is not a secret); the
   * viewer's secret stays in the fragment. Returns null when the stored link is not a Loudroll watch link.
   */
  link(defaultRelay: string): string { return viewLink(this.state.watchUrl, this.state.relay, defaultRelay) }
  /** A link for friends to watch (read-only, no clicks, no library): its own seat, so the owner's link stays the owner's. Throws RelayError. */
  async shareSpectator(defaultRelay: string): Promise<{ url: string; links: number; max: number }> {
    const made: SpectatorLink = await this.client.mintSpectator()
    return { url: viewLink(made.spectatorUrl, this.state.relay, defaultRelay), links: made.links, max: made.max }
  }
  /** Revokes every shared spectator link. */
  revokeSpectators(): Promise<{ revoked: number }> { return this.client.revokeSpectators() }

  /** True while a browser is watching, as of the relay's last answer (a push reply or a listen). */
  watching(): boolean {
    return !this.state.ended && this.state.viewers > 0
  }
  /** The Game Master's turn ended: what the turn did goes out now, as one push. */
  turnEnd(): void {
    const s = this.state
    if (s.queue.length || s.inflight || s.singles.length) s.turnDone = true // nothing waiting: a flag now would let the NEXT event skip its hold
  }
  /** Send what is queued at the next tick instead of waiting for the turn (the library, a full sync, a build step). */
  flushSoon(): void { this.state.urgent = true }

  private push(e: HostEvent): void {
    const q = this.state.queue
    q.push(e)
    if (q.length > MAX_QUEUED) { q.splice(0, q.length - MAX_QUEUED); this.state.needsSync = true }
  }
  /** `placed` is the patch the world applied (the same one a hosted table sends). */
  queuePatch(patch: unknown): void {
    const sent = forRelay(patch, this.state.draws === true, this.state.placeArt) // resolved drawings go as words (wire.ts), and none where none is kept
    if (sent !== null) this.push({ type: 'patch', patch: sent })
  }
  queueGame(data: unknown): void { this.push({ type: 'game', data }) }
  queueNarration(text: string, goal?: string): void {
    const t = text.trim()
    if (!t) return
    this.push({ type: 'narration', text: t.length > MAX_NARRATION_CHARS ? `${t.slice(0, MAX_NARRATION_CHARS - 1)}…` : t, ...(goal ? { goal } : {}) })
  }
  /** The mod's own dice, shown to the viewer as the host's roll. */
  queueRoll(roll: TabletopRoll): void { this.push({ type: 'roll', roll: rollRecord(roll, newRollId()) as RollRecord }) }
  /** Replaces whatever the relay shows with the whole present: the scene and every living entity. */
  queueSync(world: TabletopWorld): void {
    this.state.needsSync = false
    // Not what was minted in play: the page got that live, and a place the relay refuses a second time would loop the resync.
    const patches = boardPushes(world).flat().filter(p => !p.define)
    if (!patches.length) return
    // (the hosted table's "The table opens to friends." line is not true of a solo game)
    for (const p of patches) { const { log: _log, ...rest } = p as typeof p & { log?: unknown }; this.queuePatch(rest) }
    for (const d of drawingPatches(world)) this.queuePatch(d)
    this.flushSoon()
  }
  /** The library and build state the page draws when no game is on screen (`{ front }`): the newest one wins, and it goes out at once. */
  queueFront(front: unknown, o: { urgent?: boolean } = {}): void {
    const q = this.state.queue.filter(e => !(e.type === 'game' && (e.data as { front?: unknown } | null)?.front !== undefined))
    this.state.queue = q
    this.push({ type: 'game', data: { front } })
    if (o.urgent !== false) this.flushSoon() // a change inside a turn (a hero placed) rides the turn's one push
  }

  private fail(e: unknown, now: number): string {
    const s = this.state
    s.errors += 1
    const wait = e instanceof RelayError && e.status === 429 && typeof e.body.retryAfter === 'number' ? e.body.retryAfter * 1000 : 0
    s.nextAt = now + Math.max(wait, Math.min(MAX_BACKOFF_MS, 1000 * 2 ** Math.min(s.errors, 5)))
    const msg = e instanceof RelayError ? e.code : String((e as Error)?.message ?? e)
    s.lastError = msg
    if (e instanceof RelayError && e.status === 409 && e.code === 'campaign_closed') s.ended = 'closed by the relay'
    if (e instanceof RelayError && (e.status === 401 || e.status === 404)) s.ended = e.status === 404 ? 'gone from the relay' : 'host token refused'
    // The relay is at capacity (a soft or hard budget stop) or paused: leave it alone and let the pane carry the game. A later game start tries again.
    if (e instanceof RelayError && e.status === 503) s.ended = 'relay at capacity'
    return msg
  }

  /**
   * One tick: sends what is queued, as ONE push per turn while a browser watches (the Game Master's turn end, or HOLD_MS), and
   * no more than one per QUIET_PUSH_MS while none does; never twice within PUSH_MS. The reply says how many browsers watch,
   * whether the page needs the whole present, and hands over what the page's viewer clicked. Never throws. A push the relay
   * refuses is split and retried one event at a time, so one bad patch costs one event and a resync, not the whole batch.
   */
  async tick(now: number): Promise<FlushResult> {
    const s = this.state
    const out: FlushResult = { pushed: 0, resync: false, error: null, intents: [] }
    if (s.ended || now < s.nextAt) return out
    try {
      if (!s.inflight && s.singles.length) s.inflight = s.singles.shift()!
      if (!s.inflight && s.queue.length) {
        s.holdSince ??= now
        const watched = s.viewers > 0
        const due = s.urgent || (watched && s.turnDone) || now - s.holdSince >= (watched ? HOLD_MS : QUIET_PUSH_MS)
        if (!due) return out
        s.n += 1
        s.inflight = { key: `${s.campaignId}:m:${s.n}`, events: s.queue.splice(0, BATCH) }
        if (!s.queue.length) { s.holdSince = null; s.turnDone = false; s.urgent = false } else s.holdSince = now
      }
      if (s.inflight) {
        const batch = s.inflight
        try {
          const res = await this.client.pushEvents(batch.events, batch.key)
          s.inflight = null
          out.pushed = batch.events.length
          if (typeof res.viewers === 'number') { s.viewers = res.viewers; s.viewersAt = now }
          if (typeof res.draws === 'boolean') {
            if (res.draws && !s.draws) s.needsSync = true // switched on: the page is sent the drawings it did not get
            s.draws = res.draws
            s.creaturesOnly = res.things === false
            s.placeArt = res.placeArt === true
          }
          if (res.draw_limit) out.undrawn = drawingsIn(batch.events)
          if (res.resync === true) s.needsSync = true
          if (Array.isArray(res.intents)) out.intents = res.intents
        } catch (e) {
          if (e instanceof RelayError && (e.status === 422 || e.status === 400)) {
            s.inflight = null
            s.rejected += batch.events.length === 1 ? 1 : 0
            if (batch.events.length > 1) batch.events.forEach((ev, i) => s.singles.push({ key: `${batch.key}:${i}`, events: [ev] }))
            else { s.lastError = `relay refused a ${batch.events[0]?.type ?? 'push'}`; s.needsSync = true }
          } else throw e
        }
        s.nextAt = now + PUSH_MS
      }
      s.errors = 0
      s.lastError = null
      out.resync = s.needsSync
    } catch (e) {
      out.error = this.fail(e, now)
    }
    return out
  }

  /**
   * One listen for the page's clicks: the relay holds the request up to `waitS` seconds and answers at once when a viewer clicks
   * or the page needs the whole present. Only the front door runs these (a game's clicks ride the push replies). Never throws.
   */
  async listen(waitS: number, now: number): Promise<{ intents: MirrorIntent[]; resync: boolean; error: string | null }> {
    const s = this.state
    if (s.ended) return { intents: [], resync: false, error: null }
    try {
      const r = await this.client.intents(waitS)
      s.viewers = typeof r.viewers === 'number' ? r.viewers : s.viewers
      s.viewersAt = now
      if (r.resync === true) s.needsSync = true
      s.errors = 0
      return { intents: Array.isArray(r.intents) ? r.intents : [], resync: s.needsSync, error: null }
    } catch (e) {
      return { intents: [], resync: false, error: this.fail(e, now) }
    }
  }

  /** The game ended: the relay deletes the table at once (otherwise it expires on its own idle clock). Never throws. */
  async close(): Promise<void> {
    try { await this.client.closeTable() } catch { /* it expires by itself */ }
    this.state.ended = 'closed'
  }
}
