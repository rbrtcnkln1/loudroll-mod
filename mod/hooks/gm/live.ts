// The one person-run table this session has (#658): starting it, the browser it opens, and the /loudroll-table-gm command. The logic
// is ./table.ts; register.tsx routes here and hands in the engine as LiveIo (`$` may not cross a file).

import type { Campaign } from '../vendor.js'
import { dayFullText, RelayError } from '../host/client'
import { GmDesk, GmTableClient, gmLines, openTable, type GmIo, type GmTable } from './table'

export type LiveIo = GmIo & {
  /** This session's own table: a hot reload picks its helper up again. */
  mine: () => Promise<GmTable | null>
  /** The last table this computer ran. A new session never picks it up by itself (a scripted `claude -p` must not grab a table's asks); /loudroll-table-gm does. */
  last: () => Promise<GmTable | null>
  /** False over SSH, in CI and with LOUDROLL_NO_OPEN set. */
  mayOpen: () => Promise<boolean>
  run: (argv: string[], timeoutMs: number) => Promise<{ exitCode: number; stdout: string }>
  copy: (text: string) => Promise<boolean>
  offerTool: () => Promise<void>
  openPane: () => Promise<void>
  /** A host pass from the linked loudroll.com account ('new', or a table's id for its next sitting); `stop` is the plain message when the free games are used up. Empty off the hosted relay. */
  pass: (relay: string, cid: string) => Promise<{ pass?: string; stop?: string }>
  /** The one-time steps to link this Claude Code to an account, when that is why the relay refused; null otherwise. */
  linkAccount: (relay: string, code: string, again: string) => Promise<string | null>
  /** Where the person is sitting; null when nothing draws (headless). */
  surface: string | null
  defaultRelay: string
}

let live: GmDesk | null = null

function attach(io: LiveIo, t: GmTable): GmDesk {
  live?.stop()
  const d = new GmDesk(io, t)
  live = d
  if (t.helperKey) void d.listen().catch(() => undefined) // an unload aborts the pending ops: the loop just ends
  return d
}
export async function gmAttachAgain(io: LiveIo): Promise<void> {
  try { const t = await io.mine(); if (t && !live) attach(io, t) } catch { /* /loudroll-table-gm starts it again */ }
}
export function gmDetach(): void { live?.stop(); live = null }
/** What the pane draws, or null when this session runs no such table. */
export const gmPane = (): ReturnType<typeof gmLines> | null => (live ? gmLines(live.table, live.view) : null)

/**
 * Opens the Game Master screen in the host's browser. Only from an app the person is sitting at: never over SSH, never
 * headless, never with LOUDROLL_NO_OPEN set. The link carries a one-time code, not a key.
 */
export async function openBrowser(io: Pick<LiveIo, 'surface' | 'mayOpen' | 'run'>, link: string): Promise<boolean> {
  if (!io.surface || io.surface === 'mobile' || !(await io.mayOpen())) return false
  try {
    const os = await io.run(['uname', '-s'], 3000).then(r => r.stdout.trim(), () => 'Windows')
    const argv = os === 'Darwin' ? ['open', link] : os === 'Windows' ? ['rundll32', 'url.dll,FileProtocolHandler', link] : ['xdg-open', link]
    return (await io.run(argv, 8000)).exitCode === 0
  } catch { return false }
}

/** Why the table did not answer, for a person: no codes from the inside when there is a better word. */
const why = (e: unknown): string => {
  if (!(e instanceof RelayError)) return 'there is no connection to the table right now'
  if (e.status === 404 || e.status === 410) return 'this table does not exist any more'
  if (e.status === 401) return 'the table is in other hands now'
  const full = dayFullText(e)
  if (full) return full.replace(/\.$/, '')
  const said = typeof e.body.message === 'string' ? e.body.message.replace(/[.\s]+$/, '') : ''
  return said || `the game server said "${e.code}"`
}

type Out = { text: string; context?: string[] }

async function screen(io: LiveIo, d: GmDesk): Promise<string> {
  try {
    const link = await d.signInLink(io.defaultRelay)
    await io.openPane()
    if (await openBrowser(io, link)) return 'Your Game Master screen is opening in your browser.'
    const copied = await io.copy(link)
    return `Open your Game Master screen with the link in the pane${copied ? ' (and it is copied: paste it into your browser)' : ''}. It works once, for 10 minutes, and only you should use it.`
  } catch (e) { return `The link to your Game Master screen could not be made: ${why(e)}. /loudroll-table-gm link tries again.` }
}

/** `/loudroll-start --campaign` or the build's "Start it now", for a game a person runs. */
export async function gmStart(io: LiveIo, c: Campaign, who: 'me' | 'alone', relay: string): Promise<Out> {
  const old = await io.mine()
  if (old?.helperKey) { try { await new GmTableClient(io.fetch, old).closeDesk() } catch { /* it closes by itself when idle */ } }
  const p = await io.pass(relay, 'new')
  if (p.stop) return { text: p.stop }
  const r = await openTable(io, c, who, relay, p.pass)
  if ('error' in r) return { text: (r.code && (await io.linkAccount(relay, r.code, `/loudroll-start --campaign ${c.id} --gm ${who}`))) || r.error }
  const d = attach(io, r.table)
  if (who === 'me') await io.offerTool()
  const opened = await screen(io, d)
  return {
    text: [
      `"${c.title}" is open, and you are the Game Master.`, opened,
      'The link for your friends is in the pane and on your screen. They open it, pick a hero and ask to join; you let each one in from your screen.',
      who === 'me' ? 'Whenever you want something, ask on your screen ("a new place", "what does the villain do?") or right here. Claude drafts it for you, and your players see nothing until you approve it. Keep this Claude Code open while you play.' : 'You are running it without AI: no drafts, no suggestions. /loudroll-table-gm help turns Claude\'s help on if you want it.',
    ].join('\n'),
    context: [`The user is now running "${c.title.replace(/[<>\n]/g, ' ')}" for friends as the Game Master, on their own Game Master screen in a browser. You are not the Game Master and you do not narrate. ${who === 'me' ? 'When they ask you for something for the game (a place, a character, a villain\'s move, a conversation), call loudroll_desk with their words; the drafts go to their screen.' : 'They chose to run it without AI: do not offer story ideas unless they ask.'} If they lose the screen, tell them to type /loudroll-table-gm link.`],
  }
}

const NONE = 'No game of yours is running with you as the Game Master. Build one with /loudroll-build and pick "I run it, Claude helps", or start a saved one: /loudroll-start --campaign <name> --gm me'

/** The table this session runs, or the last one this machine ran (after a restart). */
async function current(io: LiveIo): Promise<GmDesk | null> {
  if (live) return live
  const own = await io.mine()
  let t = own ?? (await io.last())
  if (!t) return null
  // Picked up from the last session: that Claude Code may still be running and holding the same key, and then both would draft
  // every ask. A new key stops the other one, and its pane says why.
  if (!own && t.helperKey) try { t = { ...t, helperKey: (await new GmTableClient(io.fetch, t).openDesk()).helperKey } } catch { /* closed or unreachable: the command below says so, or opens it again */ }
  await io.save(t)
  await io.offerTool()
  return attach(io, t)
}

/** A host who asks for their screen or for help wants to play: a table that ended, or closed after two quiet hours, opens again. */
async function wakeTable(io: LiveIo, d: GmDesk): Promise<{ d: GmDesk; note: string }> {
  let again = false
  try { again = (await new GmTableClient(io.fetch, d.table).reopen()).reopened } catch { /* what comes next says what is wrong */ }
  return again ? { d: attach(io, d.table), note: 'The table had closed; it is open again, with everything as you left it.\n' } : { d, note: '' }
}

export async function gmAsk(io: LiveIo, text: string): Promise<string> {
  const d = await current(io)
  if (!d) return NONE
  return d.ask(text)
}

/** /loudroll-table-gm [link | help | approve n [later] [anyway] | reject n | edit n text | stop | an ask in your own words] */
export async function gmCommand(io: LiveIo, arg: string): Promise<Out> {
  const d = await current(io)
  if (!d) return { text: NONE }
  const [word = '', num = '', ...rest] = arg.trim().split(/\s+/)
  const verb = word.toLowerCase()
  const n = /^#?\d+$/.test(num) ? Number(num.replace('#', '')) : null
  if (verb === 'link' && !num) {
    const w = await wakeTable(io, d)
    // Another evening at the same table: the linked account's pass, so the host's own screen is not asked for one.
    try { const p = await io.pass(d.table.relay, d.table.campaignId); if (p.pass) await new GmTableClient(io.fetch, d.table).pass(p.pass) } catch { /* the relay says so if it minds */ }
    return { text: w.note + (await screen(io, w.d)) }
  }
  if (verb === 'stop' && !num) {
    try { await new GmTableClient(io.fetch, d.table).closeDesk() } catch { /* the relay notices by itself */ }
    d.stop(); live = null
    await io.save(null)
    return { text: 'Claude stopped helping with this table. The table itself stays open: run it, or end it, from your Game Master screen.' }
  }
  if (!word || (verb === 'help' && !num)) {
    // Taking the desk (again): a restart, another Claude Code had it, or it was run without AI until now.
    const w = verb === 'help' || d.view.helper === 'off' ? await wakeTable(io, d) : { d, note: '' }
    let t = d.table
    if (verb === 'help' || t.helperKey) {
      if (verb === 'help' || !['listening', 'drafting', 'resting'].includes(w.d.view.helper)) {
        try { t = { ...t, who: 'me', helperKey: (await new GmTableClient(io.fetch, t).openDesk()).helperKey } } catch (e) { return { text: `Claude's help could not be turned on: ${why(e)}. /loudroll-table-gm help tries again.` } }
        await io.save(t)
        attach(io, t)
        await io.offerTool()
      }
    }
    await io.openPane()
    if (!t.helperKey) return { text: `${w.note}You are running "${t.title}" without AI. /loudroll-table-gm help turns Claude's help on; /loudroll-table-gm link opens your Game Master screen.` }
    let waiting = 0
    try { waiting = (await live!.refresh()).cards } catch { /* the pane says the connection is down */ }
    return { text: `${w.note}Claude is helping you run "${t.title}". ${waiting ? `${waiting} draft${waiting === 1 ? ' is' : 's are'} waiting, on your screen and in the pane.` : 'No drafts are waiting.'}\nAsk for something: /loudroll-table-gm a new place under the bridge. Your screen again: /loudroll-table-gm link. Stop the help: /loudroll-table-gm stop.` }
  }
  if (n !== null && verb === 'approve') { const w = rest.map(x => x.toLowerCase()); return { text: await d.approve(n, w.includes('later') || w.includes('keep') ? 'keep' : 'now', w.includes('anyway')) } }
  if (n !== null && verb === 'reject') return { text: await d.reject(n) }
  if (n !== null && verb === 'edit') return { text: rest.length ? await d.edit(n, arg.trim().replace(/^\S+\s+\S+\s+/, '')) : `Say the new words: /loudroll-table-gm edit ${n} <new text>` }
  if (['approve', 'reject', 'edit'].includes(verb) && n === null && !rest.length) return { text: `Which draft? /loudroll-table-gm ${verb} <number>. The pane and your screen show the numbers.` }
  return { text: await d.ask(arg.trim()) }
}
