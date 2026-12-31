// Hosting on loudroll.com from Claude Code (#485 U7). The hosted relay asks every host for a seat pass that loudroll.com signs for an
// account. The mod has no browser session, so it links once by device code: /loudroll-table-host prints a short code, the host
// approves it at loudroll.com/link while signed in, and the next /loudroll-table-host collects a long-lived host key. The key is kept
// in a file under ~/.claude, is only ever sent to loudroll.com (never to a relay), and only buys host passes. A self-hosted relay
// skips all of it. Nothing here enforces anything: the relay decides, and this only fetches what it asks for.
import type { Fetch } from './client'

/** The site that signs passes for a hosted relay; null for any other relay (self-hosted: no accounts, no limits). */
export function siteForRelay(relay: string): string | null {
  if (relay === 'https://relay.loudroll.com') return 'https://loudroll.com'
  if (relay === 'https://relay-staging.loudroll.com') return 'https://staging.loudroll.com'
  return null
}

export type PendingLink = { deviceCode: string; userCode: string; verifyUrl: string; expiresAt: number; site: string }
export type Account = { v: 1; hostKeys: Record<string, string>; pending: PendingLink | null }
export const emptyAccount = (): Account => ({ v: 1, hostKeys: {}, pending: null })
export function parseAccount(text: string | null): Account {
  try {
    const a = JSON.parse(text ?? '') as Account
    if (a?.v === 1 && a.hostKeys && typeof a.hostKeys === 'object') return { v: 1, hostKeys: a.hostKeys, pending: a.pending ?? null }
  } catch { /* none yet */ }
  return emptyAccount()
}

/** The site is resting (#779: 503 `resting`): the words for it, in this computer's own time. Null for any other answer. */
export function restingText(status: number, body: Record<string, unknown>): string | null {
  if (status !== 503 || body.error !== 'resting') return null
  const when = typeof body.until === 'number' ? `after ${new Date(body.until * 1000).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}` : 'in a few minutes'
  return `Signing in is resting for a while. A game that is already running goes on. Please try again ${when}.`
}

/** The same where opening a table was really refused. Not before: while the paywall is in `shadow` the relay opens tables without a pass. */
export const noNewTable = (resting: string): string => resting.replace('Signing in is', 'Signing in and new tables are')

const parse = (text: string): Record<string, unknown> => { try { const j = JSON.parse(text); return j && typeof j === 'object' ? j : {} } catch { return {} } }

/** POST /api/device/start. Null when the site cannot be reached (the caller hosts without a pass and lets the relay decide). */
export async function startLink(fetch: Fetch, site: string, nowMs: number, label = 'Claude Code', onResting?: (text: string) => void): Promise<PendingLink | null> {
  try {
    const r = await fetch(`${site}/api/device/start`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ label }) })
    const j = parse(r.text)
    const rest = restingText(r.status, j)
    if (rest) onResting?.(rest)
    if (!r.ok || typeof j.deviceCode !== 'string' || typeof j.userCode !== 'string') return null
    // The plain page, never `verifyUrlComplete`: a link with the code in it is what a phisher sends, and the page no longer reads it.
    // The host types the code they see here, so approving needs the terminal in front of them.
    return { deviceCode: j.deviceCode, userCode: j.userCode, verifyUrl: typeof j.verifyUrl === 'string' ? j.verifyUrl : `${site}/link`, expiresAt: nowMs + Number(j.expiresIn ?? 600) * 1000, site }
  } catch { return null }
}

/** POST /api/device/poll once: the host key after approval, else why not. */
export async function pollLink(fetch: Fetch, p: PendingLink): Promise<{ hostKey: string } | 'pending' | 'gone' | 'error'> {
  try {
    const r = await fetch(`${p.site}/api/device/poll`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ deviceCode: p.deviceCode }) })
    const j = parse(r.text)
    if (r.ok && typeof j.hostKey === 'string') return { hostKey: j.hostKey }
    if (j.error === 'authorization_pending' || j.error === 'slow_down') return 'pending'
    if (j.error === 'expired_token' || j.error === 'already_claimed' || j.error === 'invalid_grant') return 'gone'
    return 'error'
  } catch { return 'error' }
}

export type HostPass = { kind: 'pass'; pass: string } | { kind: 'paywall'; waitlist: boolean } | { kind: 'revoked' } | { kind: 'none'; resting?: string }

/** GET /api/pass?campaignId=<id|new>&role=host with the host key. Never throws; anything unexpected is `none` (fail open). */
export async function fetchHostPass(fetch: Fetch, site: string, hostKey: string, campaignId: string): Promise<HostPass> {
  try {
    const r = await fetch(`${site}/api/pass?campaignId=${encodeURIComponent(campaignId)}&role=host`, { method: 'GET', headers: { authorization: `Bearer ${hostKey}` } })
    const j = parse(r.text)
    if (r.ok && typeof j.pass === 'string') return { kind: 'pass', pass: j.pass }
    if (r.status === 402) return { kind: 'paywall', waitlist: j.waitlist === true }
    if (r.status === 401) return { kind: 'revoked' }
    const resting = restingText(r.status, j)
    return { kind: 'none', ...(resting ? { resting } : {}) }
  } catch { return { kind: 'none' } }
}

export function linkText(p: PendingLink): string {
  return [
    'Hosting on loudroll.com needs a Loudroll account (everyone gets 3 free games). Link this Claude Code once:',
    `  1. Open ${p.verifyUrl}`,
    `  2. Sign in, type this code: ${p.userCode}. It shows the name of this computer and how long ago it asked; approve only if that is you, just now.`,
    '  3. Run /loudroll-table-host again. The code lasts 10 minutes.',
  ].join('\n')
}
export function paywallText(waitlist: boolean, site: string): string {
  return waitlist
    ? `Your 3 free games on loudroll.com are used, and payments are not open yet. Join the waitlist at ${site}/pricing and we will email once when the Table Pass opens.`
    : `Your 3 free games on loudroll.com are used. A Table Pass is $5 a month or $40 a year: ${site}/pricing (sign in with the same email). Then run /loudroll-table-host again.`
}

/** How long a host pass is reused for heartbeats: well inside its 5-minute life. */
export const PASS_REUSE_MS = 4 * 60_000

/**
 * What /loudroll-table-host needs before it creates a table on `relay`: a host pass (`pass`), nothing (`{}`: self-hosted, not linked
 * yet, or the site is down; the relay decides), or a message to show instead (`stop`: out of free games). Also returns the account as
 * it should be saved (a collected key, a cleared link, a revoked key dropped).
 */
export async function prepareHost(fetch: Fetch, relay: string, account: Account, nowMs: number): Promise<{ pass?: string; stop?: string; resting?: string; account: Account }> {
  const site = siteForRelay(relay)
  if (!site) return { account }
  let a = account
  const pending = a.pending
  if (pending && pending.site === site && !a.hostKeys[site]) {
    const r = pending.expiresAt <= nowMs ? 'gone' : await pollLink(fetch, pending)
    if (typeof r === 'object') a = { ...a, hostKeys: { ...a.hostKeys, [site]: r.hostKey }, pending: null }
    else if (r === 'gone') a = { ...a, pending: null }
  }
  const key = a.hostKeys[site]
  if (!key) return { account: a }
  const p = await fetchHostPass(fetch, site, key, 'new')
  if (p.kind === 'pass') return { pass: p.pass, account: a }
  if (p.kind === 'paywall') return { stop: paywallText(p.waitlist, site), account: a }
  if (p.kind === 'revoked') { const { [site]: _gone, ...rest } = a.hostKeys; return { account: { ...a, hostKeys: rest } } }
  return { account: a, ...(p.kind === 'none' && p.resting ? { resting: p.resting } : {}) }
}

/**
 * What the relay answers a host's own `/round` and `/events` once a table opened before the paywall switch starts its next sitting and
 * the host has no pass: the table was created without one (no link needed then), so only the poll sees this refusal.
 */
export const PASS_FOR_SITTING = 'pass_required_for_sitting'

/** The relay refused a create for want of a pass: whether that means "link first" (no key on this computer for this site). */
export const needsLink = (code: string, relay: string, account: Account): boolean => (code === 'pass_required' || code === 'sign_in_required' || code === 'pass_invalid' || code === PASS_FOR_SITTING) && !!siteForRelay(relay) && !account.hostKeys[siteForRelay(relay)!]

/** A name for this computer on the link page ("Claude Code on mac-mini"): only what the page lets through (letters, digits, space . @ - _), 40 characters. */
export function computerLabel(hostname: string | null | undefined): string {
  const h = (hostname ?? '').replace(/[^\w.@-]/g, '').slice(0, 24)
  return h ? `Claude Code on ${h}` : 'Claude Code'
}

export type PrivateWriteIO = {
  run: (argv: readonly string[], init?: { stdin?: string }) => Promise<{ exitCode: number }>
  write: (path: string, text: string) => Promise<void>
}
/**
 * Writes the account file (it holds the host key, a credential) so only its owner can read it: the file is created under `umask 077`
 * (folder 0700, file 0600 from the first byte), and an older file with looser permissions is tightened. Where a command cannot run, the
 * plain write is used and a chmod is tried after it; the account still works, only the permission may be looser.
 */
export async function writePrivate(io: PrivateWriteIO, path: string, text: string): Promise<void> {
  try {
    const r = await io.run(['/bin/sh', '-c', 'umask 077 && mkdir -p "$(dirname "$1")" && cat > "$1" && chmod 600 "$1"', 'sh', path], { stdin: text })
    if (r.exitCode === 0) return
  } catch { /* fall back below */ }
  await io.write(path, text)
  try { await io.run(['chmod', '600', path]) } catch { /* best effort */ }
}
