// #371: /loudroll-update. Reads the installed version and has the claude CLI refresh the loudroll marketplace and update the
// plugin, using the player's own git credentials, so it works whichever repo the plugin was installed from.
// Only these are ever run: `claude --version`, `claude plugin marketplace update loudroll`, `claude plugin update loudroll@loudroll`
// and `claude plugin list --json` (read-only, to learn the version that landed). The raw-GitHub manifest is an optional
// fast path: when it proves the player is current, nothing is run. Offline, a copy read from a local folder, or a missing/old
// `claude`: it prints the manual steps. Modelled on Office Space's /office-space-update.
// Pure on purpose (no `$`): register.tsx wires the I/O in as an UpdateIo, which keeps every branch testable.

export const LATEST_URL = 'https://raw.githubusercontent.com/rbrtcnkln1/loudroll-mod/main/mod/.claude-plugin/plugin.json'
export const PLUGIN_ID = 'loudroll@loudroll'
export const MARKETPLACE_ARGV = ['claude', 'plugin', 'marketplace', 'update', 'loudroll'] as const
export const UPDATE_ARGV = ['claude', 'plugin', 'update', PLUGIN_ID] as const
export const LIST_ARGV = ['claude', 'plugin', 'list', '--json'] as const
export const VERSIONS_DIR = '.local/share/claude/versions'

export type Version = [number, number, number]

/** The Claude Code the mod is tested on (mod/README.md); `claude plugin update` is only trusted from there up. */
export const MIN_CLI: Version = [2, 1, 293]

/** Exactly MAJOR.MINOR.PATCH and nothing else (no prefix, suffix or spaces). */
export function parseVersion(s: unknown): Version | null {
  if (typeof s !== 'string' || s.length > 32) return null
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(s)
  if (!m) return null
  const v: Version = [Number(m[1]), Number(m[2]), Number(m[3])]
  return v.every(n => Number.isSafeInteger(n)) ? v : null
}

export function compareVersions(a: Version, b: Version): number {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i]! < b[i]! ? -1 : 1
  return 0
}

/** The manifest's version string, or null when the text is not JSON or the field is not a clean version. */
export function versionFromManifest(text: unknown): string | null {
  if (typeof text !== 'string') return null
  try {
    const v = (JSON.parse(text) as { version?: unknown } | null)?.version
    return parseVersion(v) ? (v as string) : null
  } catch { return null }
}

/** "2.1.293 (Claude Code)" -> [2, 1, 293]; anything else -> null. */
export function cliVersion(stdout: unknown): Version | null {
  if (typeof stdout !== 'string') return null
  const m = /^\s*(\d+\.\d+\.\d+)(?:\s|$)/.exec(stdout.slice(0, 200))
  return m ? parseVersion(m[1]) : null
}

/** An installed copy lives in the plugins cache; anything else (a clone, --plugin-dir) is a local folder. */
export function looksLikeLocalFolder(root: string, hasGit: boolean): boolean {
  return hasGit || !root.replace(/\\/g, '/').includes('/plugins/cache/')
}

/** #504: the plugin id changed from tabletop to loudroll in 0.6.1, so an old tabletop@loudroll install cannot update in place. */
export const LEGACY_PLUGIN_ID = 'tabletop@loudroll'
export const MIGRATION = `Loudroll renamed the plugin (0.6.1), so a copy installed as ${LEGACY_PLUGIN_ID} needs a one-time reinstall. In a terminal run: claude plugin uninstall ${LEGACY_PLUGIN_ID}, then claude plugin marketplace update loudroll, then claude plugin install ${PLUGIN_ID}. Then run /reload-plugins. Your saved games in ~/.loudroll are kept.`

/** True for a copy installed under the old plugin id (the plugins cache folder is .../cache/<marketplace>/<plugin>/<version>). */
export function isLegacyInstall(root: string): boolean {
  const parts = root.replace(/\\/g, '/').split('/')
  const at = parts.lastIndexOf('cache')
  return at > 0 && parts[at - 1] === 'plugins' && parts[at + 2] === LEGACY_PLUGIN_ID.split('@')[0]
}

const MANUAL_CLI = 'To update by hand: type /plugin, choose Marketplaces > loudroll > Update, then run /reload-plugins. (Or in a terminal: claude plugin update loudroll@loudroll. Installed before 0.6.1 as tabletop@loudroll? Run, in order: claude plugin uninstall tabletop@loudroll, then claude plugin marketplace update loudroll, then claude plugin install loudroll@loudroll.)'
// The desktop app's Code tab has no /plugin (#414), so it gets a prompt to paste instead, and the terminal fix is `claude update`.
const MANUAL_DESKTOP = 'To update by hand in the desktop app, paste this into the chat: "Update the Loudroll plugin from the loudroll marketplace, then run /reload-plugins." If a separate terminal claude is old, run: claude update.'

/** The Claude desktop app sets its own entrypoint or version variable for the engine it runs. */
export function isDesktopApp(entrypoint: string | null, appVersion: string | null): boolean {
  return !!appVersion || /desktop/i.test(entrypoint ?? '')
}

/** Highest-first binaries named by version in a `versions` folder listing (`ls -1` output); non-versions are dropped. */
export function newestVersionedBins(listing: string, dir: string): string[] {
  return listing.split('\n').map(l => l.trim()).map(n => ({ n, v: parseVersion(n) })).filter((x): x is { n: string; v: Version } => !!x.v)
    .sort((a, b) => compareVersions(b.v, a.v)).slice(0, 3).map(x => `${dir}/${x.n}`)
}

export type UpdateState =
  | { kind: 'local' }
  | { kind: 'legacy' }
  | { kind: 'current'; installed: string }
  | { kind: 'cli-old'; installed: string }
  | { kind: 'failed'; installed: string }
  | { kind: 'updated'; installed: string; latest: string }

export function updateText(s: UpdateState, desktop = false): string {
  const MANUAL = desktop ? MANUAL_DESKTOP : MANUAL_CLI
  switch (s.kind) {
    case 'local': return 'This copy of Loudroll is read from a local folder. Pull the repo there, then run /reload-plugins.'
    case 'legacy': return MIGRATION
    case 'current': return `Loudroll ${s.installed} is already current.`
    case 'cli-old': return `Loudroll ${s.installed} is installed. The claude command on your PATH is missing or too old to update from here. ${MANUAL}`
    case 'failed': return `Loudroll ${s.installed} is installed, but the automatic update did not complete. ${MANUAL}`
    case 'updated': return `Loudroll updated ${s.installed} -> ${s.latest}. Run /reload-plugins to load it.`
  }
}

export type Env = { entrypoint: string | null; appVersion: string | null; execPath: string | null; home: string | null }

export type UpdateIo = {
  root: string
  readText: (path: string) => Promise<string | null>
  exists: (path: string) => Promise<boolean>
  /** null on any failure or timeout */
  fetchText: (url: string) => Promise<string | null>
  /** The few environment variables the flow reads (null when unset). */
  env: () => Promise<Env>
  run: (argv: readonly string[], timeoutMs: number) => Promise<{ exitCode: number; stdout: string }>
}

const CHECK_CLI_MS = 10_000
const UPDATE_MS = 120_000

async function installedVersion(io: UpdateIo): Promise<string | null> {
  try { return versionFromManifest(await io.readText(`${io.root}/.claude-plugin/plugin.json`)) } catch { return null }
}

/** The optional fast path: the newest version on raw GitHub, or null (offline, a repo that is not public, or not a clean version). */
async function publicLatest(io: UpdateIo): Promise<string | null> {
  try { return versionFromManifest(await io.fetchText(LATEST_URL)) } catch { return null }
}

/** The version `claude plugin list --json` reports for the plugin, or null. */
export function listedVersion(stdout: unknown): string | null {
  if (typeof stdout !== 'string') return null
  try {
    const list = JSON.parse(stdout) as unknown
    if (!Array.isArray(list)) return null
    const v = (list.find(p => (p as { id?: unknown } | null)?.id === PLUGIN_ID) as { version?: unknown } | undefined)?.version
    return parseVersion(v) ? (v as string) : null
  } catch { return null }
}

async function ok(io: UpdateIo, argv: readonly string[]): Promise<boolean> {
  try { return (await io.run(argv, UPDATE_MS)).exitCode === 0 } catch { return false }
}

async function readEnv(io: UpdateIo): Promise<Env> {
  try { return await io.env() } catch { return { entrypoint: null, appVersion: null, execPath: null, home: null } }
}

async function newEnough(io: UpdateIo, bin: string): Promise<boolean> {
  try {
    const v = cliVersion((await io.run([bin, '--version'], CHECK_CLI_MS)).stdout)
    return !!v && compareVersions(v, MIN_CLI) >= 0
  } catch { return false } // not runnable
}

/** The first claude binary new enough to update: the one on PATH, else the engine this session runs, else the newest installed under ~/.local/share/claude/versions. */
async function findCli(io: UpdateIo, env: Env): Promise<string | null> {
  if (await newEnough(io, 'claude')) return 'claude'
  if (env.execPath && (await newEnough(io, env.execPath))) return env.execPath
  if (!env.home) return null
  const dir = `${env.home}/${VERSIONS_DIR}`
  let bins: string[] = []
  try { bins = newestVersionedBins((await io.run(['ls', '-1', dir], CHECK_CLI_MS)).stdout, dir) } catch { /* no versions folder */ }
  for (const bin of bins) if (await newEnough(io, bin)) return bin
  return null
}

/** Never throws. Returns the text to show. */
export async function updateLoudroll(io: UpdateIo): Promise<string> {
  try {
    let hasGit = false
    // A clone has .git at the repo root, one level above the mod/ folder.
    try { hasGit = (await io.exists(`${io.root}/.git`)) || (await io.exists(`${io.root}/../.git`)) } catch { /* not a clone */ }
    if (isLegacyInstall(io.root)) return updateText({ kind: 'legacy' })
    if (looksLikeLocalFolder(io.root, hasGit)) return updateText({ kind: 'local' })
    const installed = await installedVersion(io)
    const a = parseVersion(installed)
    if (!installed || !a) return `Could not read the installed version. ${MANUAL_CLI}`
    const fast = parseVersion(await publicLatest(io))
    if (fast && compareVersions(a, fast) >= 0) return updateText({ kind: 'current', installed })
    const env = await readEnv(io)
    const desktop = isDesktopApp(env.entrypoint, env.appVersion)
    const bin = await findCli(io, env)
    if (!bin) return updateText({ kind: 'cli-old', installed }, desktop)
    const as = (argv: readonly string[]) => [bin, ...argv.slice(1)]
    if (!(await ok(io, as(MARKETPLACE_ARGV))) || !(await ok(io, as(UPDATE_ARGV)))) return updateText({ kind: 'failed', installed }, desktop)
    let latest: string | null = null
    try { latest = listedVersion((await io.run(as(LIST_ARGV), CHECK_CLI_MS)).stdout) } catch { /* unknown */ }
    const b = parseVersion(latest)
    if (!b || !latest) return updateText({ kind: 'failed', installed }, desktop)
    return updateText(compareVersions(a, b) < 0 ? { kind: 'updated', installed, latest } : { kind: 'current', installed })
  } catch {
    return `Could not check for updates. ${MANUAL_CLI}`
  }
}
