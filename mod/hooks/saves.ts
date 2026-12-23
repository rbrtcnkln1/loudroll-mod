// #531: one save slot per game. The plugin store holds a world per game (`save:<id>`) and an index of them (`saves`),
// because a plugin cannot list its store. Pure helpers plus a thin store layer; register.tsx calls it from setWorld.
// A slot's id is the slug of the game's title; two games of different kinds with the same title get the kind appended.

import type { TabletopWorld } from './vendor.js'

export const SAVES_KEY = 'saves'
export const MAX_SAVES = 10
/** Re-stamp an unchanged game's "played" time at most this often (ms), so play does not rewrite the index every patch. */
export const STAMP_EVERY_MS = 60_000

export type SaveEntry = { id: string; title: string; kind: string; scene: string; at: number }

export const slotKey = (id: string): string => `save:${id}`

const slug = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)

export function kindOf(w: TabletopWorld): string {
  return w.mystery ? 'Murder mystery' : w.island ? 'Tuckaway' : w.mode === 'bedtime' ? 'Lamplight' : w.campaign ? 'Your own game' : w.pack ? 'Game pack' : 'Adventure'
}

/** The slot a world belongs in: its existing entry (same title and kind), else a fresh id not used by another game. */
export function idFor(index: readonly SaveEntry[], w: TabletopWorld): string {
  const kind = kindOf(w)
  const same = index.find(e => e.title === w.title && e.kind === kind)
  if (same) return same.id
  const base = slug(w.title) || slug(kind) || 'game'
  if (!index.some(e => e.id === base)) return base
  for (const cand of [`${base}-${slug(kind)}`, ...Array.from({ length: 9 }, (_, i) => `${base}-${i + 2}`)]) if (!index.some(e => e.id === cand)) return cand
  return `${base}-${index.length + 1}`
}

export function entryOf(id: string, w: TabletopWorld, at: number): SaveEntry {
  const scene = [w.scene?.name, w.scene?.place].find(s => typeof s === 'string' && s.trim()) ?? ''
  return { id, title: w.title, kind: kindOf(w), scene: String(scene).replace(/\s+/g, ' ').trim().slice(0, 60), at }
}

export function parseIndex(raw: unknown): SaveEntry[] {
  if (!Array.isArray(raw)) return []
  return raw.filter((e): e is SaveEntry => !!e && typeof e.id === 'string' && typeof e.title === 'string' && typeof e.kind === 'string' && typeof e.at === 'number')
    .map(e => ({ id: e.id, title: e.title, kind: e.kind, scene: typeof e.scene === 'string' ? e.scene : '', at: e.at }))
}

/** Puts `entry` first (newest played first) and drops the oldest beyond `max`; the entry itself is never dropped. */
export function upsert(index: readonly SaveEntry[], entry: SaveEntry, max = MAX_SAVES): { index: SaveEntry[]; pruned: SaveEntry[] } {
  const rest = index.filter(e => e.id !== entry.id)
  const all = [entry, ...rest]
  return { index: all.slice(0, max), pruned: all.slice(max) }
}

/** Finds a saved game by id, exact title, or a unique title/id fragment (case-insensitive). */
export function findSave(index: readonly SaveEntry[], query: string): SaveEntry | { ambiguous: SaveEntry[] } | null {
  const q = query.trim().toLowerCase()
  if (!q) return null
  const exact = index.find(e => e.id === q || e.title.toLowerCase() === q)
  if (exact) return exact
  const hits = index.filter(e => e.id.includes(slug(q)) || e.title.toLowerCase().includes(q))
  return hits.length === 1 ? hits[0]! : hits.length > 1 ? { ambiguous: hits } : null
}

export function agoText(at: number, now: number): string {
  if (!at) return 'earlier'
  const s = Math.max(0, Math.round((now - at) / 1000))
  if (s < 90) return 'just now'
  const m = Math.round(s / 60)
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  if (h < 36) return `${h} h ago`
  return `${Math.round(h / 24)} days ago`
}

/** The slice of $.store the layer needs. */
export type SaveStore = {
  get: (key: string) => Promise<unknown>
  set: (key: string, value: never) => Promise<void>
  delete: (key: string) => Promise<void>
}

/** The index, migrating the pre-#531 single paused save (`campaign`) and its safety copy (`previous`) into slots the first time. */
export async function loadIndex(store: SaveStore, now: number): Promise<SaveEntry[]> {
  let raw: unknown
  try { raw = await store.get(SAVES_KEY) } catch { raw = undefined }
  if (raw !== undefined && raw !== null) return parseIndex(raw)
  let index: SaveEntry[] = []
  for (const [key, at] of [['previous', 0], ['campaign', now]] as const) {
    try {
      const w = (await store.get(key)) as TabletopWorld | undefined
      if (!w || w.v !== 1 || typeof w.title !== 'string') continue
      const id = idFor(index, w)
      await store.set(slotKey(id), w as never)
      index = upsert(index, entryOf(id, w, at)).index
    } catch { /* an unreadable old save is skipped; the rest still migrate */ }
  }
  try { await store.set(SAVES_KEY, index as never) } catch { /* migrated again next session */ }
  return index
}

/** Writes the world to its own slot and the index. Returns the entries pruned to stay under the cap (their slots are deleted). */
export async function saveSlot(store: SaveStore, w: TabletopWorld, now: number): Promise<SaveEntry[]> {
  const index = await loadIndex(store, now)
  const id = idFor(index, w)
  const next = entryOf(id, w, now)
  const old = index.find(e => e.id === id)
  await store.set(slotKey(id), w as never)
  const stale = !old || old.scene !== next.scene || now - old.at >= STAMP_EVERY_MS
  if (!stale) return []
  const { index: nextIndex, pruned } = upsert(index, next)
  await store.set(SAVES_KEY, nextIndex as never)
  for (const p of pruned) { try { await store.delete(slotKey(p.id)) } catch { /* a leftover slot is harmless */ } }
  return pruned
}

export async function loadSlot(store: SaveStore, id: string): Promise<TabletopWorld | null> {
  try { const w = (await store.get(slotKey(id))) as TabletopWorld | undefined; return w && w.v === 1 ? w : null } catch { return null }
}
