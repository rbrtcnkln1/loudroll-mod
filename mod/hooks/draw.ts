// Backpressure for the pane's redraw requests (#508). The clock asks the host for a redraw up to 20 times a second, and
// each one costs the host a hook call and a parse of a 16-32 KB SVG. When the host falls behind (a 0.6.0 playtest:
// the pane clock stopped for 38 s and 93 s, and a prompt waited 20-47 s to start) every extra request only queues more
// work in front of the player's own events, which share the same worker and the same host thread. A redraw request
// that is still waiting is already enough (the draw reads the world when it is served, not when it was asked for), so:
//   - at most one request is in flight; a new one waits until the last was served (or went stale: no pane is drawing);
//   - a request served late, or a clock that ran late, puts the pane into a calm spell: one redraw a second.
// Pure on purpose (no `$`): register.tsx asks it before every clock-driven `ui.invalidate`.

/** A request not served after this long is forgotten: nothing is drawing (pane closed or hidden), ask again. */
export const STALE_MS = 750
/** Served later than this after it was asked for: the host is behind. */
export const SLOW_MS = 200
/** A clock tick later than this after it was due: the host (or the worker) is behind. */
export const LATE_TICK_MS = 300
/** How long the pane stays calm after a sign of trouble. */
export const CALM_MS = 4000
/** While calm, at most one redraw request per this long. */
export const CALM_GAP_MS = 1000

export type DrawGate = ReturnType<typeof createDrawGate>

/**
 * The time source the pane's gate and clock-lateness checks read. Production: the real clock. Tests that replay the pane clock
 * with a mock clock point it at the mock (a loaded machine then cannot look like a slow host to the gate, #537).
 */
export const gateClock = { now: (): number => Date.now() }

export function createDrawGate(now: () => number = () => gateClock.now()) {
  let pending = false
  let sentAt = 0
  let calmUntil = 0
  return {
    /** True when the caller should send `ui.invalidate` now. */
    request(): boolean {
      const t = now()
      if (pending && t - sentAt < STALE_MS) return false
      if (t < calmUntil && t - sentAt < CALM_GAP_MS) return false
      pending = true
      sentAt = t
      return true
    },
    /** The pane draw hook started: the request (if any) was served; returns how long it waited. */
    served(): number {
      const t = now()
      const lag = pending ? t - sentAt : 0
      pending = false
      if (lag > SLOW_MS) calmUntil = t + CALM_MS
      return lag
    },
    /** A clock tick ran `lateBy` ms after it was due. */
    tickLate(lateBy: number): void {
      if (lateBy > LATE_TICK_MS) calmUntil = now() + CALM_MS
    },
    get calm(): boolean { return now() < calmUntil },
  }
}
