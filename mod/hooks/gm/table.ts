// A person runs the table and this session's Claude helps (#658). Opens the table, signs the Game Master's own screen in,
// then waits on the relay for what they ask for, drafts it, and leaves the drafts on their screen. It never posts a draft: a
// draft reaches the players only when the Game Master approves it, on the screen or with /loudroll-table-gm approve.
//
// Drafting is one tool-less completion on the session's own client (the host's plan). It is not this chat and not an agent:
// it cannot read a file, call a tool or see the conversation, so what players type can at worst spoil a draft.
// Everything outside (network, clock, model, storage) comes in as GmIo; register.tsx is the only place that knows the engine.

import { PROTO, RelayError, hostFailureText, normalizeRelayUrl, type Fetch } from '../host/client'
import { campaignTableSettings, locationPosts, newWorld } from '../vendor.js'
import type { Campaign, RelayPost } from '../vendor.js'
import { MAX_BOOK_BYTES, bookBytes, cardLeaks, cardPlan, cardWords, deskPrompt, editDraft, newBook, readBook, readCard, readDrafts, saveBook } from './vendor.js'
import type { Book, CardHow, DeskTable } from './vendor.js'
import type { TabletopWorld } from '../../types'

export const DESK_TOOL = 'mcp__loudroll__loudroll_desk'
export const DESK_TOOL_SPEC = {
  name: 'loudroll_desk',
  description:
    'The user is running a live Loudroll table as the Game Master. When they ask you, in this chat, for something for that game (a place, a character, a villain\'s move, a conversation, a twist), pass their own words here. The drafts appear on their Game Master screen, where they approve them; you do not see or send them. Do not write the draft in chat.',
  inputSchema: { type: 'object', properties: { ask: { type: 'string', description: 'What they asked for, in their words (at most 500 characters).' } }, required: ['ask'], additionalProperties: false },
}

/** Who runs a built game: what the host said now, else what the game was saved with. */
export type GmWho = 'claude' | 'me' | 'alone'
const WHO: Record<string, GmWho> = { claude: 'claude', ai: 'claude', me: 'me', copilot: 'me', alone: 'alone', human: 'alone' }
/** Takes `--gm claude|me|alone` out of a start line. */
export function gmFlag(args: readonly string[]): { who?: GmWho; rest: string[]; error?: string } {
  const rest: string[] = []
  let who: GmWho | undefined
  for (let i = 0; i < args.length; i++) {
    const m = /^--gm(?:=(.*))?$/i.exec(args[i]!)
    if (!m) { rest.push(args[i]!); continue }
    who = WHO[(m[1] ?? args[++i] ?? '').toLowerCase()]
    if (!who) return { rest, error: 'Who runs the game? --gm claude (Claude does), --gm me (you do, Claude helps) or --gm alone (you do, no AI).' }
  }
  return { ...(who ? { who } : {}), rest }
}
export function whoRuns(c: Campaign, said?: unknown): GmWho {
  return (typeof said === 'string' ? WHO[said.toLowerCase()] : undefined) ?? (c.tableMode === 'copilot' ? 'me' : c.tableMode === 'human' ? 'alone' : 'claude')
}

export type GmTable = {
  v: 1
  campaignId: string
  /** The host secret: lives here and in the plugin's store, never shown and never put in a link. */
  hostToken: string
  relay: string
  site: string
  invite: string
  title: string
  who: 'me' | 'alone'
  /** Opens the relay's desk and nothing else. Null: running it alone, or the helper was stopped. */
  helperKey: string | null
}

type Answer = { isAnswered: true; text: string } | { isAnswered: false; reason: string; status?: number | null; error?: string }
export type GmIo = {
  fetch: Fetch
  sleep: (ms: number) => Promise<unknown>
  save: (t: GmTable | null) => Promise<void>
  complete: (system: string, prompt: string) => Promise<Answer>
  toast: (text: string) => void
  redraw: () => void
}

/** A draft as Claude Code's own list shows it (the pane, never the chat). */
type Listed = { n: number; title: string; lines: string[]; leaks: string[]; error?: string }
export type GmView = {
  helper: 'off' | 'listening' | 'drafting' | 'resting' | 'offline' | 'moved'
  cards: Listed[]
  /** The one-time sign-in link, until a screen has used it (or it is too old). */
  link: string | null
}

const HOLD_S = 25
/** The relay's hold plus room for a slow network: past this the request is given up and asked again. */
const HOLD_MS = 35_000
const REST_MS = 60_000
export const DRAFT_TIMEOUT_MS = 90_000
export const DRAFT_TOKENS = 4000
const MAX_CARD_CHARS = 6000

const unescape = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
const errorOf = (e: unknown): string => (e instanceof RelayError ? e.code : 'offline')

export class GmTableClient {
  constructor(private readonly fetch: Fetch, readonly t: GmTable) {}
  private async req<T>(method: string, path: string, body?: unknown, o: { token?: string; key?: string } = {}): Promise<T> {
    const res = await this.fetch(`${this.t.relay}/c/${this.t.campaignId}${path}`, {
      method,
      headers: { 'x-loudroll-proto': PROTO, authorization: `Bearer ${o.token ?? this.t.hostToken}`, ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(o.key ? { 'idempotency-key': o.key } : {}) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    })
    let data: Record<string, unknown> = {}
    try { data = res.text ? JSON.parse(res.text) : {} } catch { data = {} }
    if (!res.ok) throw new RelayError(res.status, typeof data.error === 'string' ? data.error : `http_${res.status}`, data)
    return data as T
  }
  openDesk = () => this.req<{ helperKey: string }>('POST', '/desk', {})
  closeDesk = () => this.req('POST', '/desk', { close: true })
  desk = () => this.req<{ helper: 'here' | 'away'; asks: { id: number; state: string }[]; cards: { n: number; ask: number; raw: unknown }[]; holder: string | null }>('GET', '/desk')
  ask = (text: string) => this.req<{ ask: number; helper: 'here' | 'away' }>('POST', '/desk/ask', { text, from: 'chat' })
  drop = (card: number) => this.req('POST', '/desk/drop', { card })
  wait = (resume: boolean) => this.req<{ asks: { id: number; text: string }[]; cards?: number[]; table?: RawTable; screen?: boolean; link?: boolean; idle?: boolean; closed?: boolean }>('GET', `/desk?wait=${HOLD_S}${resume ? '&resume=1' : ''}`, undefined, { token: this.t.helperKey ?? '' })
  answer = (ask: number, body: { cards: unknown[] } | { error: string }) => this.req<{ cards: number[] }>('POST', '/desk/cards', { ask, ...body }, { token: this.t.helperKey ?? '' })
  /** The host's pass for a new sitting of a table that already exists. */
  pass = (pass: string) => this.req('POST', '/pass', { pass })
  /** Opens a table again that ended or closed by itself. Harmless on an open one. */
  reopen = () => this.req<{ reopened: boolean }>('POST', '/reopen', {})
  signIn = () => this.req<{ code: string }>('POST', '/console-link', {})
  world = async () => (await this.req<{ world: TabletopWorld }>('GET', '/snapshot')).world
  post = (events: RelayPost[], o: { card?: number; holder?: string | null; key: string }) => this.req('POST', '/events', { events, ...(o.card !== undefined ? { card: o.card } : {}), ...(o.holder ? { holder: o.holder } : {}) }, { key: o.key })
  roll = (roll: { expr: string; purpose: string }, o: { card: number; holder: string | null; key: string }) => this.req('POST', '/roll', { ...roll, card: o.card, ...(o.holder ? { holder: o.holder } : {}) }, { key: o.key })
  book = {
    get: () => this.req<{ version: number; state: unknown }>('GET', '/host-state'),
    put: async (version: number, state: Book): Promise<number | 'conflict'> => {
      try { return (await this.req<{ version: number }>('PUT', '/host-state', { version, state })).version } catch (e) { if (e instanceof RelayError && e.status === 409) return 'conflict'; throw e }
    },
  }
}

type Plan = Extract<ReturnType<typeof cardPlan>, { ok: true }>
/** Did the relay say no, or did we never hear? Only a real refusal means nothing was sent. */
const unheard = (e: unknown): boolean => !(e instanceof RelayError) || e.status >= 500

type RawTable = { book: unknown; world: TabletopWorld; actions: { name: string; text: string }[]; story: string[]; seats: { seat: number; name: string }[]; paused: boolean; note?: string | null }

/** The sign-in link: the code and the invite ride in the fragment, which no server ever sees. */
export function gmLink(t: GmTable, code: string, defaultRelay: string): string {
  const own = normalizeRelayUrl(defaultRelay) === t.relay
  return `${t.site}/gm/${t.campaignId}${own ? '' : `?relay=${encodeURIComponent(t.relay)}`}#k=${encodeURIComponent(code)}&i=${encodeURIComponent(t.invite)}`
}
export function inviteLink(t: GmTable): string {
  return `${t.site}/join?${new URLSearchParams({ relay: t.relay, c: t.campaignId }).toString()}#${t.invite}`
}

/** Opens the table with the first place on the board and the whole story in the Game Master's book. */
/** The site that goes with a relay. One without a public address (a local `wrangler dev`) answers with a bare path: then the public site. */
const siteOf = (inviteUrl: unknown): string => { try { return new URL(String(inviteUrl ?? '')).origin } catch { return 'https://loudroll.com' } }

export async function openTable(io: GmIo, c: Campaign, who: 'me' | 'alone', relayUrl: string, pass?: string): Promise<{ table: GmTable } | { error: string; code?: string }> {
  const relay = normalizeRelayUrl(relayUrl)
  if (!relay) return { error: `"${relayUrl.slice(0, 80)}" is not a relay address.` }
  const first = c.story.scenes[0]
  const book = newBook({ ...c, tableMode: who === 'me' ? 'copilot' : 'human' }, first?.id ?? null)
  if (bookBytes(book) > MAX_BOOK_BYTES) return { error: `"${c.title}" is too big to run from here (the limit is about 60 KB of story). Cut a few scenes with /loudroll-build ${c.id}, or let Claude run it: /loudroll-start --campaign ${c.id} --gm claude` }
  const placed = first ? locationPosts(c, first.location, newWorld(c.title)) : null
  if (placed && !placed.ok) return { error: `"${c.title}" cannot load its first scene: ${placed.errors.slice(0, 3).join('; ')}. Reopen it with /loudroll-build ${c.id} and Claude can fix it.` }
  try {
    const res = await io.fetch(`${relay}/campaigns`, {
      method: 'POST', headers: { 'x-loudroll-proto': PROTO, 'content-type': 'application/json' },
      body: JSON.stringify({ title: c.title, ...(pass ? { pass } : {}), hostName: 'Game Master', requireApproval: true, proto: 1, settings: campaignTableSettings(c, who === 'me' ? 'copilot' : 'human') }),
    })
    const made = (() => { try { return JSON.parse(res.text) as Record<string, unknown> } catch { return {} } })()
    if (!res.ok) throw new RelayError(res.status, typeof made.error === 'string' ? made.error : `http_${res.status}`, made)
    if (typeof made.campaignId !== 'string' || typeof made.hostToken !== 'string' || typeof made.invite !== 'string') throw new RelayError(res.status, 'unreadable_reply', {})
    let t: GmTable = { v: 1, campaignId: String(made.campaignId), hostToken: String(made.hostToken), relay, site: siteOf(made.inviteUrl), invite: String(made.invite), title: c.title, who, helperKey: null }
    const client = new GmTableClient(io.fetch, t)
    await client.book.put(0, book)
    if (placed) await client.post(placed.posts, { key: `gm-open:${t.campaignId}` })
    if (who === 'me') t = { ...t, helperKey: (await client.openDesk()).helperKey }
    await io.save(t)
    return { table: t }
  } catch (e) { return { error: hostFailureText(e), ...(e instanceof RelayError ? { code: e.code } : {}) } }
}

export class GmDesk {
  view: GmView = { helper: 'off', cards: [], link: null }
  /** Edits made with /loudroll-table-gm edit, until the card is approved. */
  private edits = new Map<number, unknown>()
  private stopped = false
  /** Approvals whose answer never came: the relay may have sent them to the table, so the story still has to hear about it. */
  private unsure = new Map<number, { plan: Plan; holder: string | null }>()
  private readonly client: GmTableClient
  constructor(private readonly io: GmIo, readonly table: GmTable) { this.client = new GmTableClient(io.fetch, table) }

  stop(): void { this.stopped = true; this.set({ helper: 'off' }) }
  /** Counts sign-in links, so an answer from before the newest one was made says nothing about it. */
  private links = 0
  private set(v: Partial<GmView>): void { this.view = { ...this.view, ...v }; this.io.redraw() }

  async signInLink(defaultRelay: string): Promise<string> {
    const link = gmLink(this.table, (await this.client.signIn()).code, defaultRelay)
    this.links++
    this.set({ link })
    return link
  }

  /** Waits for asks until the table closes, another Claude Code takes over, or stop(). Never throws. */
  async listen(): Promise<void> {
    if (!this.table.helperKey) return
    let resume = true, errors = 0
    this.set({ helper: 'listening' })
    while (!this.stopped) {
      try {
        const links = this.links
        const r = await Promise.race([this.client.wait(resume), this.io.sleep(HOLD_MS).then(() => null)])
        if (this.stopped) return
        if (!r) { resume = true; continue } // a reply lost on the way may have carried an ask: take it again
        resume = false; errors = 0
        if (r.closed) { this.stop(); return }
        if (r.cards) this.keepCards(r.cards)
        if (r.link === false && links === this.links && this.view.link) this.set({ link: null }) // a screen has used it, or it is too old
        if (r.asks.length && r.table) {
          this.set({ helper: 'drafting' })
          await Promise.all(r.asks.map(a => this.draft(a, r.table!)))
          if (!this.stopped) this.set({ helper: 'listening' })
          continue
        }
        this.set({ helper: r.idle ? 'resting' : 'listening' })
        if (r.idle) await this.io.sleep(REST_MS) // nobody is running the table right now: ask once a minute, hold nothing
      } catch (e) {
        if (this.stopped) return
        const code = errorOf(e)
        // The key was swapped: the desk is open in another Claude Code (or was closed from there).
        if (e instanceof RelayError && [401, 403, 404, 410].includes(e.status)) { this.stopped = true; this.set({ helper: code === 'not_found' || e.status === 410 ? 'off' : 'moved' }); return }
        this.set({ helper: 'offline' })
        resume = true
        try { await this.io.sleep(Math.min(30_000, 1000 * 2 ** Math.min(errors++, 5))) } catch { return } // the plugin was unloaded
      }
    }
  }

  /** Hands an answer to the desk. A finished draft must not be lost to a dropped connection, so it is tried again; an ask the relay no longer knows (cancelled, or the first try did land) is over. */
  private async hand(ask: number, body: { cards: unknown[] } | { error: string }): Promise<number[]> {
    for (let i = 0; ; i++) {
      try { return (await this.client.answer(ask, body)).cards ?? [] } catch (e) {
        if (this.stopped || i >= 4 || (e instanceof RelayError && e.status < 500 && e.status !== 429)) throw e
        await this.io.sleep(500 * 2 ** i)
      }
    }
  }
  private async draft(ask: { id: number; text: string }, raw: RawTable): Promise<void> {
    const fail = async (error: string) => { try { await this.hand(ask.id, { error }) } catch { /* the relay marks it slow by itself */ } }
    const book = readBook(raw.book)
    if (!book) return fail('failed')
    const table: DeskTable = { book, world: raw.world, actions: raw.actions.map(a => ({ name: a.name, text: unescape(a.text) })), story: raw.story.map(unescape), seats: raw.seats, paused: raw.paused, note: raw.note ?? null }
    let answer: Answer
    try { const p = deskPrompt(table, ask.text); answer = await this.io.complete(p.system, p.prompt) } catch { return fail('failed') }
    if (this.stopped) return
    if (!answer.isAnswered) return fail(answer.reason === 'aborted' ? 'slow' : answer.reason === 'empty-reply' ? 'empty' : answer.error === 'rate_limit' || answer.status === 429 ? 'limit' : 'failed')
    const drafts = readDrafts(answer.text)?.filter(d => JSON.stringify(d).length <= MAX_CARD_CHARS)
    if (!drafts?.length) return fail('empty')
    try {
      const cards = await this.hand(ask.id, { cards: drafts })
      this.list(cards.map((n, i) => ({ n, raw: drafts[i] })), book, raw.world)
      this.io.toast(`Loudroll: ${cards.length === 1 ? 'a draft is' : `${cards.length} drafts are`} on your Game Master screen.`)
    } catch { /* cancelled, or timed out: a late draft is dropped */ }
  }

  private list(cards: { n: number; raw: unknown }[], book: Book, world: TabletopWorld): void {
    const made = cards.map(({ n, raw }): Listed => {
      const r = readCard(raw, book, world)
      if ('error' in r) return { n, title: 'A draft that needs a look', lines: [], leaks: [], error: r.error }
      const w = cardWords(r.draft, book, world)
      return { n, title: `${w.label}${w.head ? `: ${w.head}` : ''}`, lines: w.rows.map(x => (x.label ? `${x.label}: ${x.text}` : x.text)), leaks: cardLeaks(r.draft, book) }
    })
    this.set({ cards: [...this.view.cards.filter(c => !made.some(m => m.n === c.n)), ...made] })
  }
  private keepCards(open: readonly number[]): void {
    if (this.view.cards.some(c => !open.includes(c.n))) this.set({ cards: this.view.cards.filter(c => open.includes(c.n)) })
  }

  /** Everything the desk holds, read fresh (after a restart this module remembers nothing). */
  async refresh(): Promise<{ helper: 'here' | 'away'; cards: number }> {
    const [d, book, world] = await Promise.all([this.client.desk(), this.client.book.get(), this.client.world()])
    const b = readBook(book.state)
    this.view = { ...this.view, cards: [] }
    if (b) this.list(d.cards.map(c => ({ n: c.n, raw: this.edits.get(c.n) ?? c.raw })), b, world)
    return { helper: d.helper, cards: d.cards.length }
  }

  async ask(text: string): Promise<string> {
    try {
      await this.client.ask(text)
      return 'Drafting. It will be on your Game Master screen in a few seconds, and nothing goes to the table until you approve it.'
    } catch (e) {
      const code = errorOf(e)
      return code === 'too_many_asks' ? 'Three asks are already being drafted. Give them a moment, then ask again.'
        : code === 'no_desk' ? 'You are running this table without AI. /loudroll-table-gm help turns Claude\'s help on.'
          : code === 'empty_ask' ? 'Say what you need: a place, a character, what the villain does, a conversation.' : `Could not reach the table (${code}).`
    }
  }

  private async card(n: number): Promise<{ raw: unknown; holder: string | null } | null> {
    const d = await this.client.desk()
    const c = d.cards.find((x: { n: number }) => x.n === n)
    return c ? { raw: this.edits.get(n) ?? c.raw, holder: d.holder } : null
  }
  private gone = (n: number) => `Draft ${n} is not waiting any more. The pane lists the ones that are.`

  /**
   * Sends an approved card. The key is the draft's own, so asking again never sends it twice: when the answer was lost on the
   * way, the relay is asked once more and says what really happened.
   */
  private async deliver(n: number, u: { plan: Plan; holder: string | null }): Promise<void> {
    const o = { card: n, holder: u.holder, key: `gm-card:${this.table.campaignId}:${n}` }
    const send = () => (u.plan.roll ? this.client.roll(u.plan.roll, o) : this.client.post(u.plan.posts, o))
    try { await send() } catch (e) {
      if (!unheard(e)) throw e
      this.unsure.set(n, u)
      await send()
    }
    this.unsure.delete(n)
  }
  /** The players have it: now the story. One that will not save is worth saying, but the card did go out. */
  private async sent(n: number, plan: Plan, version: number): Promise<string> {
    let saved = true
    if (plan.book) try { await saveBook(this.client.book, version, plan.book) } catch { saved = false }
    this.edits.delete(n); this.unsure.delete(n)
    this.set({ cards: this.view.cards.filter(x => x.n !== n) })
    if (!saved) return `Draft ${n} is on the table, but your story list could not be updated. Add it again from your Game Master screen if you want it later.`
    return plan.roll ? `Draft ${n} rolled. Everyone sees the dice.` : `Draft ${n} is on the table.`
  }
  /** Approve from Claude Code. The same words, checks and posts as the screen; the relay makes sure only one of them wins. */
  async approve(n: number, how: CardHow, anyway: boolean): Promise<string> {
    try {
      const [c, state, world] = await Promise.all([this.card(n), this.client.book.get(), this.client.world()])
      const book = readBook(state.state)
      const u = this.unsure.get(n)
      if (!c && u) {
        // Off the desk after an approval whose answer never came: it went out. The same key brings back the relay's own record of it.
        try { await this.deliver(n, u) } catch (e) { if (errorOf(e) !== 'card_gone') throw e }
        return await this.sent(n, u.plan, state.version)
      }
      if (!c) { this.keepCards(this.view.cards.map(x => x.n).filter(x => x !== n)); return this.gone(n) }
      if (!book) return 'The story could not be read. Use your Game Master screen for this one.'
      const r = readCard(c.raw, book, world)
      if ('error' in r) return `Draft ${n} cannot go out: ${r.error}. Fix it on your Game Master screen, or /loudroll-table-gm reject ${n}.`
      const leaks = cardLeaks(r.draft, book)
      if (leaks.length && how === 'now' && !anyway) return `Held back: draft ${n} may give away ${leaks.join(' and ')}. Change it with /loudroll-table-gm edit ${n} <new text>, or send it on purpose with /loudroll-table-gm approve ${n} anyway.`
      const p = cardPlan(r.draft, how, book, world)
      if (!p.ok) return `Draft ${n} cannot go out: ${p.errors.join(' ')}`
      if (p.roll || p.posts.length) { await this.deliver(n, { plan: p, holder: c.holder }); return await this.sent(n, p, state.version) }
      if (p.book) await saveBook(this.client.book, state.version, p.book)
      await this.client.drop(n)
      this.edits.delete(n)
      this.set({ cards: this.view.cards.filter(x => x.n !== n) })
      return `Draft ${n} is kept for later. Your Game Master screen has it.${leaks.length ? ` Careful: when you play it, it may give away ${leaks.join(' and ')}. Your screen will say so again.` : ''}`
    } catch (e) {
      if (this.unsure.has(n) && errorOf(e) !== 'card_gone') return `The connection dropped while draft ${n} was going out, so it may be on the table already. /loudroll-table-gm approve ${n} again finishes it; your players never get it twice.`
      if (this.unsure.has(n)) return `The connection dropped while draft ${n} was going out. It is not waiting any more, so look at the board: /loudroll-table-gm approve ${n} again puts it in your story too.`
      return errorOf(e) === 'card_gone' ? this.gone(n) : `Draft ${n} did not go out (${errorOf(e)}). Nothing was sent; try again.`
    }
  }
  async reject(n: number): Promise<string> {
    try { await this.client.drop(n); this.edits.delete(n); this.set({ cards: this.view.cards.filter(x => x.n !== n) }); return `Draft ${n} is gone. Nothing was sent.` } catch (e) { return errorOf(e) === 'card_gone' ? this.gone(n) : `Could not reach the table (${errorOf(e)}).` }
  }
  /** Replaces the main words of a draft (what is read aloud or said first). The Game Master screen can edit every part. */
  async edit(n: number, text: string): Promise<string> {
    try {
      const [c, state, world] = await Promise.all([this.card(n), this.client.book.get(), this.client.world()])
      const book = readBook(state.state)
      if (!c || !book) return this.gone(n)
      const r = readCard(c.raw, book, world)
      if ('error' in r) return `Draft ${n} cannot be changed here: ${r.error}. Use your Game Master screen.`
      const fields = cardWords(r.draft, book, world).fields
      const main = fields.find(f => f.long && !f.label.includes('only you')) ?? fields[0]
      if (!main) return `Draft ${n} has no words to change. Reject it and ask again.`
      if (text.length > main.max) return `That is too long: ${main.label.toLowerCase()} is at most ${main.max} characters.`
      const raw = editDraft(r.draft, { [main.path]: text })
      const again = readCard(raw, book, world)
      if ('error' in again) return `That does not work: ${again.error}.`
      this.edits.set(n, raw)
      this.list([{ n, raw }], book, world)
      return `Draft ${n} now has your words (${main.label.toLowerCase()}). /loudroll-table-gm approve ${n} sends it.`
    } catch (e) { return `Could not reach the table (${errorOf(e)}).` }
  }
}

const HELPER_WORDS: Record<GmView['helper'], string> = {
  off: 'Claude is not listening. /loudroll-table-gm starts it again.',
  listening: 'Claude is listening. Ask on your screen, or here in the chat.',
  drafting: 'Claude is drafting...',
  resting: 'Claude is resting until your Game Master screen is open.',
  offline: 'No connection to the table. Trying again; the table itself keeps going.',
  moved: 'Another Claude Code is helping with this table now. /loudroll-table-gm brings it back here.',
}

/** What the pane shows while a person-run table is open. The links and drafts are here and never in the chat. */
export function gmLines(t: GmTable, v: GmView): { text: string; tone?: 'title' | 'link' | 'warn' | 'dim' }[] {
  const alone = t.who === 'alone' || !t.helperKey
  return [
    { text: `You are running "${t.title}"`, tone: 'title' },
    ...(v.link ? [{ text: 'Open your Game Master screen (this link works once, for 10 minutes, and only you should use it):' }, { text: v.link, tone: 'link' as const }] : [{ text: 'Lost your Game Master screen? /loudroll-table-gm link signs it in again.', tone: 'dim' as const }]),
    { text: 'Send your friends this link:' }, { text: inviteLink(t), tone: 'link' },
    { text: alone ? 'You are running it without AI. /loudroll-table-gm help turns Claude\'s help on.' : HELPER_WORDS[v.helper], ...(v.helper === 'offline' || v.helper === 'moved' ? { tone: 'warn' as const } : {}) },
    ...v.cards.flatMap(c => [
      { text: `Draft ${c.n}. ${c.title}`, tone: 'title' as const },
      ...(c.error ? [{ text: `Needs a change first: ${c.error}`, tone: 'warn' as const }] : []),
      ...c.lines.map(text => ({ text })),
      ...(c.leaks.length ? [{ text: `Careful: this may give away ${c.leaks.join(' and ')}.`, tone: 'warn' as const }] : []),
      { text: `/loudroll-table-gm approve ${c.n}  ·  /loudroll-table-gm edit ${c.n} <new text>  ·  /loudroll-table-gm reject ${c.n}`, tone: 'dim' as const },
    ]),
  ]
}
