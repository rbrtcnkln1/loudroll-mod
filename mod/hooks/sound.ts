// Game sound in the Claude Code pane (#402). The engine can play a clip (`$.audio.play`: afplay on macOS; a Linux or Windows
// terminal has no player and plays nothing), so the table gets 16-bit-style chiptune that follows the world: effects for what a patch
// does, a looping tune per scene mood. All of it is synthesised in code (packages/sound, vendored), nothing is a file, and
// the whole thing is a side effect that can fail without the game noticing: every call is fire-and-forget and swallows errors.
// register.tsx calls `soundStep` from setWorld and `soundCommand` for /loudroll-sound, handing in a SoundIO (a mod hands `$` only to
// functions in its own file); the rules live here, so they test without an engine.
import type { TabletopWorld } from '../types'
import { AMBIENCE_SHARE, MUSIC_SHARE, SOUND_DEFAULT, ambienceClip, ambienceOf, cuesBetween, moodOf, musicClip, normaliseSoundPrefs, sfxClip } from './vendor.js'
import type { Ambience, Mood } from './vendor.js'

/** What the sound rules may touch: the saved preferences, one clip player, and a one-line notice. register.tsx builds it from `$`. */
export type SoundIO = {
  load: () => Promise<unknown>
  save: (prefs: SoundPrefs) => Promise<void>
  /** Starts a clip and resolves when it has played; a loop plays until `signal` aborts. Rejects when the engine cannot play. */
  play: (clip: { base64: string; mime: 'audio/wav' }, gain: number, loop?: AbortSignal) => Promise<void>
  notice: (text: string) => void
  /** Runs `fn` after `ms` (the ambience crossfade lets the old bed play out under the new one). Absent: the old bed stops at once. */
  later?: (ms: number, fn: () => void) => void
}

export type SoundPrefs = { on: boolean; volume: number; /** #511: the music loop; false keeps the effects but silences the tune. Default true. */ music: boolean; /** #37: the ambience beds (rain, crowd, waves...) under the music; false keeps music and effects. Default true. */ ambience: boolean; /** The one-line "how to turn it off" notice has been shown on this device. */ noticed: boolean }

/** The plugin-store key the preferences live under. */
export const SOUND_STORE_KEY = 'sound'

/** The saved preferences, repaired: anything missing or wrong falls back to the default (./vendor.js, shared with the web table). */
export const normalisePrefs = (raw: unknown): SoundPrefs => ({ ...normaliseSoundPrefs(raw), music: (raw as { music?: unknown } | null)?.music !== false, ambience: (raw as { ambience?: unknown } | null)?.ambience !== false, noticed: (raw as { noticed?: unknown } | null)?.noticed === true })

const describePrefs = (p: SoundPrefs): string => (p.on ? `on, volume ${p.volume}` : 'off')

/** `/loudroll-sound [on|off|volume N|N|test|ambience on|off]`: the new preferences and what to say, or `test` to play a sample. */
export function parseSoundArgs(args: readonly string[], prefs: SoundPrefs): { prefs: SoundPrefs; text: string; test?: true } {
  const [first = '', second] = args.map(a => a.toLowerCase())
  const usage = 'Usage: /loudroll-sound [on|off|volume 0-100|test|ambience on|off]'
  if (!first) return { prefs, text: `Game sound is ${describePrefs(prefs)}. It plays only while a game is running (a Claude Code on a Mac plays it; other systems stay silent). ${usage}` }
  if (first === 'on' || first === 'off') {
    // "on" after a volume of 0 would stay silent, so it brings back the default volume.
    const next = { ...prefs, on: first === 'on', noticed: true, ...(first === 'on' && prefs.volume === 0 ? { volume: SOUND_DEFAULT.volume } : {}) }
    return { prefs: next, text: first === 'on' ? `Game sound is on, volume ${next.volume}.` : 'Game sound is off.' }
  }
  if (first === 'ambience') {
    // #37: the place's background bed (rain, crowd, waves...). "on" also wakes the sound switch, like /loudroll-music on.
    if (second !== 'on' && second !== 'off') return { prefs, text: `Ambience is ${prefs.ambience && prefs.on && prefs.volume > 0 ? 'on' : 'off'}. Usage: /loudroll-sound ambience on|off` }
    if (second === 'off') return { prefs: { ...prefs, ambience: false, noticed: true }, text: 'Ambience is off. Music and effects are unchanged; /loudroll-sound ambience on brings it back.' }
    const next = { ...prefs, ambience: true, on: true, noticed: true, ...(prefs.volume === 0 ? { volume: SOUND_DEFAULT.volume } : {}) }
    return { prefs: next, text: `Ambience is on, volume ${next.volume}.` }
  }
  if (first === 'test') {
    const audible = prefs.on && prefs.volume > 0
    return { prefs, text: audible ? 'Playing a sample.' : 'Game sound is off or at volume 0; /loudroll-sound on first.', ...(audible ? { test: true as const } : {}) }
  }
  const raw = first === 'volume' || first === 'vol' ? second : first
  const n = raw === undefined || raw.trim() === '' ? NaN : Number(raw.replace('%', ''))
  if (!Number.isFinite(n) || n < 0 || n > 100) return { prefs, text: usage }
  const volume = Math.round(n)
  return { prefs: { ...prefs, volume, on: volume > 0 ? true : prefs.on, noticed: true }, text: `Game sound volume ${volume}${volume === 0 ? ' (silent; /loudroll-sound on brings the default volume back)' : ''}.` }
}

/** `/loudroll-music [on|off]` (#511): the tune alone, without touching the effects. "on" also wakes the sound switch if it was off, so one word always brings the music back. */
export function parseMusicArgs(args: readonly string[], prefs: SoundPrefs): { prefs: SoundPrefs; text: string } {
  const first = (args[0] ?? '').toLowerCase()
  const usage = 'Usage: /loudroll-music [on|off]'
  if (!first) return { prefs, text: `Game music is ${prefs.music && prefs.on && prefs.volume > 0 ? 'on' : 'off'}. ${usage}` }
  if (first === 'off') return { prefs: { ...prefs, music: false, noticed: true }, text: 'Game music is off. Sound effects are unchanged; /loudroll-music on brings the tune back.' }
  if (first === 'on') {
    const next = { ...prefs, music: true, on: true, noticed: true, ...(prefs.volume === 0 ? { volume: SOUND_DEFAULT.volume } : {}) }
    return { prefs: next, text: `Game music is on, volume ${next.volume}.` }
  }
  return { prefs, text: usage }
}

type Clip = { base64: string; mime: 'audio/wav' }
type Music = { mood: Mood; stop: AbortController }
type Bed = { key: string; stop: AbortController }
/** An old ambience bed keeps playing this long under the new one, so a scene change blends instead of cutting. */
export const AMBIENCE_FADE_MS = 1500
let prefsCache: SoundPrefs | null = null
let music: Music | null = null
let bed: Bed | null = null
/** Beds that are playing out their crossfade; session end and leaving a game stop them too. */
const fading = new Set<AbortController>()
/** The engine said it cannot play audio (no player, no sound device): stop trying until the module reloads. */
let deaf = false
let lastWorld: TabletopWorld | null = null
/** Rendered clips by key: a tune is ~0.3 s of synthesis and ~0.4 MB of base64, so each is made once; effects are cached too, up to a few dozen mixes. */
const clips = new Map<string, Clip>()
const CLIP_CACHE_MAX = 48
/** When the last effects clip started, so a burst of patches is one flurry, not a pile of overlapping players. */
let lastSfxAt = 0
const SFX_GAP_MS = 250

/** Every loop this module starts is also listed here, on globalThis, so a hot reload (a fresh module copy that cannot see the old `music`/`bed`) can stop the old loops instead of stacking a second set (#37). */
const LOOPS_KEY = '__loudrollSoundLoops'
const loopRegistry = (): Set<AbortController> => {
  const g = globalThis as unknown as Record<string, Set<AbortController> | undefined>
  return (g[LOOPS_KEY] ??= new Set())
}
/** Ends every loop a previous copy of this module left running. Runs once as the module loads, and is the test seam for a reload. */
export function stopOrphanedLoops(): void {
  const reg = loopRegistry()
  for (const c of reg) c.abort()
  reg.clear()
}
function loopController(): AbortController {
  const c = new AbortController()
  loopRegistry().add(c)
  c.signal.addEventListener('abort', () => loopRegistry().delete(c), { once: true })
  return c
}
stopOrphanedLoops()

/** Test seam: forget everything this module remembers (a reload does the same). */
export function resetSound(): void { prefsCache = null; prefsLoading = null; music = null; bed = null; held = false; interactive = undefined; fading.clear(); deaf = false; lastWorld = null; lastSfxAt = 0; clips.clear() }

/** The first read, shared: two turns racing at the start of a game read the store once and agree on what they found. */
let prefsLoading: Promise<SoundPrefs> | null = null
function loadPrefs(io: SoundIO): Promise<SoundPrefs> {
  if (prefsCache) return Promise.resolve(prefsCache)
  prefsLoading ??= (async () => {
    let raw: unknown
    try { raw = await io.load() } catch { raw = undefined }
    return (prefsCache ??= normalisePrefs(raw))
  })().finally(() => { prefsLoading = null })
  return prefsLoading
}
async function savePrefs(io: SoundIO, p: SoundPrefs): Promise<void> {
  prefsCache = p
  try { await io.save(p) } catch { /* the choice holds for this session */ }
}

function stopMusic(): void {
  music?.stop.abort()
  music = null
}

/** Ends everything that loops: the music and the ambience (session end, leaving a game, sound off). A hot reload while a game runs starts a fresh module that cannot reach the old loop. */
export function soundStop(): void {
  stopMusic()
  bed?.stop.abort()
  bed = null
  for (const f of fading) f.abort()
  fading.clear()
}

/** False for a `-p` or SDK session (the desktop app is one): nobody types at a prompt, and a turn waits for the plugin's calls. */
let interactive: boolean | undefined
export function setInteractive(on: boolean): void { interactive = on }
/** False until something has said which kind of session this is (a hot reload forgets). */
export const knowsSession = (): boolean => interactive !== undefined
/** What the CLI's own entrypoint says, for when `session.start` has not been heard. */
export const interactiveEntrypoint = (entrypoint: string | undefined): boolean => !/^sdk|^claude-desktop$/.test(entrypoint ?? '')
/** A turn is ending in such a session: loops are stopped until `soundRelease`. */
let held = false
/**
 * A headless session ends a turn only once every call the plugin has in flight has answered, and a looping clip never does:
 * every turn then took the engine's 60 s cap (measured 2026-12-28; starting the loop from a timer does not detach it
 * there). The wait covers what is in flight when the turn ends, so the loops stop then and start again just after. A
 * terminal session does not wait, and is never held.
 */
export function soundHold(): boolean {
  if (interactive !== false) return false
  held = true
  soundStop()
  return true
}
/** Starts the loops the game wants again. */
export async function soundRelease(io: SoundIO): Promise<void> {
  if (!held) return
  held = false
  if (lastWorld) await soundStep(io, lastWorld, lastWorld)
}

/** Plays a clip without waiting for it; an engine that cannot play marks the module deaf so it stops rendering sound nobody hears. */
function fire(io: SoundIO, clip: { base64: string; mime: 'audio/wav' }, gain: number, loop?: AbortSignal): void {
  let p: Promise<void>
  try { p = io.play(clip, gain, loop) } catch { deaf = true; return }
  // A loop the engine ends because WE aborted it is not a failure, and a late rejection from an old loop must not stop the new one.
  p.catch(() => {
    if (loop?.aborted) return
    deaf = true
    if (music?.stop.signal === loop || bed?.stop.signal === loop) soundStop()
  })
}

function cached(key: string, make: () => Clip): Clip {
  let c = clips.get(key)
  if (!c) {
    if (clips.size >= CLIP_CACHE_MAX) clips.delete(clips.keys().next().value!)
    c = make()
    clips.set(key, c)
  }
  return c
}

function startMusic(io: SoundIO, mood: Mood, volume: number): void {
  const stop = loopController()
  music = { mood, stop }
  fire(io, cached(`m:${mood}`, () => musicClip(mood)), (volume / 100) * MUSIC_SHARE, stop.signal)
}

/** Moves the ambience to `layers` (none: it ends). The old bed is not cut: it plays out for AMBIENCE_FADE_MS under the new one. */
function setBed(io: SoundIO, layers: readonly Ambience[], volume: number): void {
  const key = layers.join('+')
  if ((bed?.key ?? '') === key) return
  const old = bed
  bed = null
  if (old) {
    // Only a bed that is replaced by another blends out; no new bed (the game ended, the place went quiet) stops it at once.
    if (io.later && layers.length) {
      fading.add(old.stop)
      try { io.later(AMBIENCE_FADE_MS, () => { old.stop.abort(); fading.delete(old.stop) }) } catch { old.stop.abort(); fading.delete(old.stop) }
    } else old.stop.abort()
  }
  if (!layers.length) return
  const stop = loopController()
  bed = { key, stop }
  fire(io, cached(`a:${key}`, () => ambienceClip(layers)), (volume / 100) * AMBIENCE_SHARE, stop.signal)
}

/** The first time sound would play on this device, one line says how to turn it off. The flag flips before anything awaits, so two turns racing show it once. */
function announce(io: SoundIO, prefs: SoundPrefs): void {
  if ((prefsCache ?? prefs).noticed) return
  void savePrefs(io, { ...(prefsCache ?? prefs), noticed: true })
  try { io.notice(`Loudroll has sound (${describePrefs(prefs)}). /loudroll-sound off mutes it; /loudroll-sound volume 0-100 changes it.`) } catch { /* a missing toast costs nothing */ }
}

/** Called after every change to the world: effects for what happened, music for the scene. Never throws, never waits on the audio. */
export async function soundStep(io: SoundIO, prev: TabletopWorld | null, next: TabletopWorld | null): Promise<void> {
  try {
    lastWorld = next
    const prefs = await loadPrefs(io)
    if (!(prefs.on && prefs.volume > 0 && !deaf)) { soundStop(); return }
    const mood = prefs.music ? moodOf(next) : null
    if (!mood) stopMusic()
    announce(io, prefs)
    if (!held) {
      if (mood && music?.mood !== mood) { stopMusic(); startMusic(io, mood, prefs.volume) }
      setBed(io, prefs.ambience ? ambienceOf(next) : [], prefs.volume)
    }
    const cues = cuesBetween(prev, next)
    const now = Date.now()
    if (cues.length && now - lastSfxAt >= SFX_GAP_MS) {
      lastSfxAt = now
      fire(io, cached(`s:${cues.join(',')}`, () => sfxClip(cues)), prefs.volume / 100)
    }
  } catch { /* sound is never worth a broken turn */ }
}

/** `/loudroll-sound`: change the preferences, apply them to the music now, and say what happened. */
export async function soundCommand(io: SoundIO, args: readonly string[]): Promise<{ text: string }> {
  const old = await loadPrefs(io)
  const r = parseSoundArgs(args, old)
  if (r.prefs !== old) {
    await savePrefs(io, r.prefs)
    soundStop() // a new volume restarts the loop at its gain; off ends it
    deaf = false
    if (lastWorld) await soundStep(io, lastWorld, lastWorld)
  }
  if (r.test) { deaf = false; fire(io, cached('s:roll,crit', () => sfxClip(['roll', 'crit'])), old.volume / 100) }
  return { text: r.text }
}

/** `/loudroll-music`: save the choice, apply it to the tune now (no model round trip), and say what happened. */
export async function musicCommand(io: SoundIO, args: readonly string[]): Promise<{ text: string }> {
  const old = await loadPrefs(io)
  const r = parseMusicArgs(args, old)
  if (r.prefs !== old) {
    await savePrefs(io, r.prefs)
    soundStop()
    deaf = false
    if (lastWorld) await soundStep(io, lastWorld, lastWorld)
  }
  return { text: r.text }
}
