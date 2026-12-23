// What a mode puts in front of the model on EVERY request (#254). Prompt sections and non-deferred tool
// schemas ride along with each API call, so a mode registers only what its prompt actually uses:
// a Lamplight story has no use for the murder-mystery or island tools, nor for the HUD declaration part of
// loudroll_world, which only a custom game (core quest, a pack file) declares. The rest of the session's
// context is Claude Code's own and not ours to trim. Pure; register.tsx applies it.

export type ToolProfile = 'full' | 'core' | 'bedtime' | 'mystery' | 'tuckaway'

/** The world patch parts a mode's prompt never mentions, so its tool schema leaves them out. */
const UNUSED_WORLD_PARTS: Record<ToolProfile, readonly string[]> = {
  full: [],
  core: ['define', 'clue', 'fx'], // the built-in adventure: no minted places, no clue board, no island pictures (it may still declare a HUD)
  bedtime: ['hud', 'define', 'clue', 'fx', 'go', 'roll', 'patches'],
  mystery: ['hud', 'define', 'fx', 'go', 'roll', 'patches'],
  tuckaway: ['hud', 'define', 'clue', 'go', 'roll', 'patches'],
}

/** Which profile a world runs: a campaign from a pack file is always `full` (its pack may define places and a HUD). No world yet is `full` too. */
export function profileOf(w: { mode?: string } | null | undefined, opts: { filePack?: boolean } = {}): ToolProfile {
  if (!w || opts.filePack) return 'full'
  return w.mode === 'bedtime' || w.mode === 'mystery' || w.mode === 'tuckaway' ? w.mode : 'core'
}

/**
 * The scene's look (#435) a mode's prompt never mentions: Tuckaway draws its own sky, the house of a mystery takes only
 * weather and light (no generated places: both keep their own rooms and island), Lamplight has its own evening. `items` drops the props from an entity's sprite list: only the
 * adventure (and a pack file) draws a story thing as a prop.
 */
const UNUSED_SCENE_PARTS: Record<ToolProfile, { scene: readonly string[]; items: boolean }> = {
  full: { scene: [], items: false },
  core: { scene: [], items: false },
  bedtime: { scene: ['time'], items: true },
  mystery: { scene: ['time', 'season', 'props', 'recipe'], items: true },
  tuckaway: { scene: ['weather', 'time', 'season', 'light', 'props', 'recipe'], items: true },
}

type Obj = { properties?: Record<string, unknown>; items?: Obj; enum?: string[] }
const without = (o: Obj, drop: readonly string[]): Obj => ({ ...o, properties: Object.fromEntries(Object.entries(o.properties ?? {}).filter(([k]) => !drop.includes(k))) })

/** The world tool's schema for a mode: the parts its prompt never uses left out (`props`: the prop names, for the sprite list). */
export function worldSchemaFor<S extends { type: 'object'; properties: Record<string, unknown> }>(full: S, profile: ToolProfile, props: readonly string[] = [], gentleMoods: readonly string[] = []): S {
  const drop = new Set(UNUSED_WORLD_PARTS[profile])
  const look = UNUSED_SCENE_PARTS[profile]
  if (drop.size === 0 && look.scene.length === 0 && !look.items) return full
  const properties = Object.fromEntries(Object.entries(full.properties).filter(([k]) => !drop.has(k)))
  if (look.scene.length && properties.scene) properties.scene = without(properties.scene as Obj, look.scene)
  // Lamplight's places keep to the moods that are their own (the engine softens the rest; the schema just does not offer them).
  const recipe = (properties.scene as Obj | undefined)?.properties?.recipe as Obj | undefined
  if (profile === 'bedtime' && recipe?.properties?.mood && gentleMoods.length) {
    const scene = properties.scene as Obj
    properties.scene = { ...scene, properties: { ...scene.properties, recipe: { ...recipe, properties: { ...recipe.properties, mood: { ...(recipe.properties.mood as Obj), enum: [...gentleMoods] } } } } }
  }
  const ents = properties.entities as Obj | undefined
  const sprite = ents?.items?.properties?.sprite as Obj | undefined
  if (look.items && sprite?.enum) {
    const item = ents!.items!
    properties.entities = { ...ents, items: { ...item, properties: { ...item.properties, sprite: { ...sprite, enum: sprite.enum.filter(s => !props.includes(s)) } } } }
  }
  return { ...full, properties }
}

/** Mode-only tools sit behind ToolSearch (schema not sent) outside their mode; the game never calls them there. */
export const deferToolOutsideMode = (tool: 'case' | 'island', profile: ToolProfile): boolean => (tool === 'case' ? profile !== 'mystery' : profile !== 'tuckaway')

/** The character-HUD orders only matter where the GM may declare a HUD. */
export const wantsHudPrompt = (profile: ToolProfile): boolean => profile === 'full' || profile === 'core'
