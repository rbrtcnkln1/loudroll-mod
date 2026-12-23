// Whether the suite runs on the shared CI box (#537). The test sandbox has no environment, so scripts/mod-test.mjs runs a temporary
// copy of mod/ with this file rewritten to `true` when LOUDROLL_CI_SHARED=1. Checked in as `false`; never edit it to `true`.
export const CI_SHARED = false
