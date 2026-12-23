// Wall-clock assertions in tests (#537). A millisecond limit means "fast enough on an idle machine"; on a shared CI box
// (load 30+ on 10 cores) the same code is correctly slower, so a bare limit fails for reasons that are not the code's. The
// deterministic things (round trips, redraws, work per tick, bytes) are always asserted exactly in the tests themselves;
// only the millisecond check goes through here, and it is load-aware:
//   - LOUDROLL_CI_SHARED=1 (set in ci.yml for the mod job; scripts/mod-test.mjs turns it into ./ci-shared): the millisecond
//     assertion is skipped, the counts still run.
//   - otherwise the limit is scaled by how much slower than idle a fixed calibration loop runs right now (never below 1).
import { expect } from 'claude-code/testing'

import { CI_SHARED } from './ci-shared'
import { gateClock } from './draw'

declare const performance: { now(): number }

/** The calibration loop's time on an idle machine (ms), measured once with `calibrationMs()`; keep in step with `spin`. */
export const IDLE_CALIBRATION_MS = 30

function spin(): number {
  let x = 0
  for (let i = 0; i < 3_000_000; i++) x = (x * 1664525 + 1013904223 + i) >>> 0
  return x
}

/** The fastest of a few runs of the fixed calibration loop (ms): the best run is the least disturbed by other work. */
export function calibrationMs(runs = 7): number {
  let best = Infinity
  for (let i = 0; i < runs; i++) {
    const t0 = performance.now()
    spin()
    best = Math.min(best, performance.now() - t0)
  }
  return best
}

export const sharedCi = (): boolean => CI_SHARED

/** How much slower than idle this machine is right now (1 = idle, capped so a broken loop cannot excuse anything). */
export function loadFactor(measured = calibrationMs()): number {
  return Math.min(20, Math.max(1, measured / IDLE_CALIBRATION_MS))
}

/** Asserts `valueMs` is under `limitMs` scaled by the machine's load; skipped (with a note) on the shared CI box. */
export function expectUnderMs(valueMs: number, limitMs: number, what = 'time'): void {
  if (sharedCi()) { console.log(`${what}: ${valueMs.toFixed(1)} ms (limit ${limitMs} ms skipped: LOUDROLL_CI_SHARED=1)`); return }
  const factor = loadFactor()
  if (factor > 1.5) console.log(`${what}: load factor ${factor.toFixed(1)}, limit ${limitMs} -> ${(limitMs * factor).toFixed(0)} ms`)
  expect(valueMs).toBeLessThan(limitMs * factor)
}

/**
 * Makes the pane's redraw gate and its "this tick ran late" check follow a mock clock for the rest of this test file (the sandbox
 * freezes `Date.now`), so judging the host by wall time sees the clock the test drives and not the load on the machine.
 */
export function followMockClock(clock: { now(): number }): void {
  gateClock.now = () => clock.now()
}
