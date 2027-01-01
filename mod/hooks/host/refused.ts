// The relay takes a push whole or not at all. One field it will not have must not cost the friends the whole board (a place's
// long name once did: they read the story over an empty screen all game). Its answer names the field; this leaves that out.

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)

/** How often a push is cut down and sent again. After that it is dropped, as before. */
export const MAX_CUTS = 4

/** Where an error points: "scene.recipe.seed must be ...", "entities[2].name ...", 'entities "owl": ...', 'say: no entity "owl"', "define.places[0]: unknown key ...". */
function placeOf(error: string, patch: Obj): (string | number)[] | null {
  const item = /^(entities|remove|actions|say)(?: "([^"]+)")?:? (?:.*?"([^"]+)")?/.exec(error)
  if (item) {
    const list = patch[item[1]!], id = item[2] ?? item[3]
    const i = Array.isArray(list) && id !== undefined ? list.findIndex(x => x === id || (isObj(x) && (x.id === id || x.target === id))) : -1
    return i >= 0 ? [item[1]!, i] : null
  }
  const path = /^[a-z]\w*(?:\[\d+\]|\.\w+)*/i.exec(error)?.[0]
  const steps = path?.match(/\w+/g)?.map(s => (/^\d+$/.test(s) ? Number(s) : s))
  return steps && Object.hasOwn(patch, steps[0]!) ? steps : null
}

const LATER = ['heldBy', 'open'] as const
const bare = (v: unknown, keys: readonly string[]): unknown => (Array.isArray(v) ? v.map(x => bare(x, keys)) : isObj(v) ? Object.fromEntries(Object.entries(v).filter(([k]) => !keys.includes(k)).map(([k, x]) => [k, bare(x, keys)])) : v)
/**
 * `patch` without what `errors` point at, and what that was, in words. When a part named before is named again (or is not there any
 * more), what it stood in goes: a field, then its item, then the whole list or scene. Null: the errors point at nothing in it.
 */
export function withoutRefused(patch: unknown, errors: readonly unknown[]): { rest: Obj | null; left: string[] } | null {
  if (!isObj(patch)) return null
  const rest = JSON.parse(JSON.stringify(patch)) as Obj // a patch is JSON: it came from a tool call
  // A relay from before 0.30.0 does not know that a door is open or a thing is held. The door and the thing stay all the same.
  const strange = LATER.filter(k => errors.some(e => typeof e === 'string' && /unknown/i.test(e) && new RegExp(`\\b${k}\\b`).test(e)))
  if (strange.length) return { rest: bare(rest, strange) as Obj, left: strange }
  const cut = new Map<string, (string | number)[]>()
  for (const e of errors) {
    const at = typeof e === 'string' ? placeOf(e, rest) : null
    if (!at) continue
    // The deepest step that is really there. A missing field ("entities[0].name must be ...") points at what misses it.
    let n = 0
    for (let v: unknown = rest; n < at.length && v !== null && typeof v === 'object' && Object.hasOwn(v, at[n]!); n++) v = (v as Obj)[at[n]!]
    const found = at.slice(0, n)
    // Without its id or its action an item says nothing: it goes whole.
    const last = found.at(-1)
    if (last === 'id' || last === 'action') found.pop()
    if (found.length) cut.set(found.join('.'), found)
  }
  if (!cut.size) return null
  // An item is called by its id: "gulp gait", not "entities gait".
  const called = (at: (string | number)[]): string => {
    const item = typeof at[1] === 'number' ? (rest[at[0]!] as unknown[])[at[1]] : undefined
    const id = typeof item === 'string' ? item : isObj(item) && typeof item.id === 'string' ? item.id : null
    return [...(id === null ? [at[0]!] : [id.slice(0, 24)]), ...at.slice(1)].filter(s => typeof s === 'string').join(' ')
  }
  const left = [...cut.values()].map(called)
  // From the back, so taking one out of a list does not move the next.
  const all = [...cut.values()].sort((a, b) => { for (let i = 0; ; i++) { if (a[i] === b[i] && i < a.length) continue; if (a[i] === undefined || b[i] === undefined) return b.length - a.length; return a[i]! < b[i]! ? 1 : -1 } })
  for (const at of all) {
    let v: Obj | undefined = rest
    for (const s of at.slice(0, -1)) v = v?.[s] as Obj | undefined
    if (Array.isArray(v)) v.splice(Number(at.at(-1)), 1)
    else if (v) delete v[at.at(-1)!]
  }
  for (const [k, v] of Object.entries(rest)) if ((Array.isArray(v) && !v.length) || (isObj(v) && !Object.keys(v).length)) delete rest[k]
  return { rest: Object.keys(rest).length ? rest : null, left }
}
