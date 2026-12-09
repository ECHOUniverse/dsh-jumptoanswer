/**
 * Pure-logic tests for the jump-to-latest-reply plugin.
 *
 * The functions under test live in client.js and are exposed through
 * `globalThis.__jumptoanswerInternals` (test-only seam; no DOM involved).
 *
 * Expected values are derived by hand from the specification in HANDOFF.md
 * §5.3 — never by calling the function under test.
 */
import test from 'node:test'
import assert from 'node:assert/strict'

import '../client.js'

const internals = globalThis.__jumptoanswerInternals

assert.ok(internals, 'client.js must expose globalThis.__jumptoanswerInternals')

const { pickTargetRow, isTargetOutOfBand, computeBottomOffset, computeScrollTop } = internals

// ── pickTargetRow ────────────────────────────────────────────────────────────
// Spec: from the rows of the newest turn, take the first row that is on the
// assistant side AND visible.
//   assistant side  = kind ∈ {turn-process, assistant-step} OR hasGroupKey
//   visible         = !hidden && height > 0

test('pickTargetRow: picks the first assistant-side visible row', () => {
  const rows = [
    { kind: 'user', hasGroupKey: false, hidden: false, height: 40 },
    { kind: 'assistant-step', hasGroupKey: false, hidden: false, height: 2173 },
  ]
  assert.equal(pickTargetRow(rows), rows[1])
})

test('pickTargetRow: a group row (hasGroupKey) counts as assistant side', () => {
  const rows = [
    { kind: 'user', hasGroupKey: false, hidden: false, height: 40 },
    { kind: undefined, hasGroupKey: true, hidden: false, height: 36 },
  ]
  assert.equal(pickTargetRow(rows), rows[1])
})

test('pickTargetRow: skips hidden rows and zero-height rows', () => {
  const rows = [
    { kind: 'assistant-step', hasGroupKey: false, hidden: true, height: 100 },
    { kind: 'assistant-step', hasGroupKey: false, hidden: false, height: 0 },
    { kind: 'assistant-step', hasGroupKey: false, hidden: false, height: 120 },
  ]
  assert.equal(pickTargetRow(rows), rows[2])
})

test('pickTargetRow: prefers turn-process over a later assistant-step', () => {
  const rows = [
    { kind: 'turn-process', hasGroupKey: false, hidden: false, height: 36 },
    { kind: 'assistant-step', hasGroupKey: false, hidden: false, height: 2173 },
  ]
  assert.equal(pickTargetRow(rows), rows[0])
})

test('pickTargetRow: user and context rows are never assistant side', () => {
  const rows = [
    { kind: 'user', hasGroupKey: false, hidden: false, height: 40 },
    { kind: 'context', hasGroupKey: false, hidden: false, height: 12 },
  ]
  assert.equal(pickTargetRow(rows), null)
})

test('pickTargetRow: returns null when no assistant row is visible', () => {
  const rows = [
    { kind: 'assistant-step', hasGroupKey: false, hidden: true, height: 2173 },
  ]
  assert.equal(pickTargetRow(rows), null)
})

test('pickTargetRow: returns null for an empty row list', () => {
  assert.equal(pickTargetRow([]), null)
})

// ── isTargetOutOfBand ────────────────────────────────────────────────────────
// Spec: show = targetTop < bandTop - 4 || targetTop > bandBottom - 4

test('isTargetOutOfBand: a target above the band is out of band', () => {
  assert.equal(isTargetOutOfBand(100, 200, 800), true)
})

test('isTargetOutOfBand: a target below the band is out of band', () => {
  assert.equal(isTargetOutOfBand(900, 200, 800), true)
})

test('isTargetOutOfBand: a target inside the band is not out of band', () => {
  assert.equal(isTargetOutOfBand(500, 200, 800), false)
})

test('isTargetOutOfBand: the 4px tolerance keeps a near-edge target inside', () => {
  // The visible band runs from bandTop - 4 to bandBottom - 4, both edges
  // inclusive (the comparisons are strict).
  // 196 is exactly bandTop - 4 → still inside.
  assert.equal(isTargetOutOfBand(196, 200, 800), false)
  // 195 is beyond the tolerance → out of band.
  assert.equal(isTargetOutOfBand(195, 200, 800), true)
  // 796 is exactly bandBottom - 4 → still inside.
  assert.equal(isTargetOutOfBand(796, 200, 800), false)
  // 797 is one pixel past the tolerance → out of band.
  assert.equal(isTargetOutOfBand(797, 200, 800), true)
})

test('isTargetOutOfBand: honours an explicit tolerance', () => {
  assert.equal(isTargetOutOfBand(195, 200, 800, 4), true)
  assert.equal(isTargetOutOfBand(195, 200, 800, 10), false)
})

// ── computeBottomOffset ──────────────────────────────────────────────────────
// Spec: baseBottom = (composerTop ?? scrollerBottom) - 16
//       bottom    = stacked ? baseBottom - 34 - 8 : baseBottom

test('computeBottomOffset: without a composer the scroller bottom is the anchor', () => {
  const { baseBottom, bottom } = computeBottomOffset({
    composerTop: undefined, scrollerBottom: 900, stacked: false,
  })
  assert.equal(baseBottom, 884)
  assert.equal(bottom, 884)
})

test('computeBottomOffset: the composer top anchors the button 16px above it', () => {
  const { baseBottom, bottom } = computeBottomOffset({
    composerTop: 790, scrollerBottom: 846, stacked: false,
  })
  assert.equal(baseBottom, 774)
  assert.equal(bottom, 774)
})

test('computeBottomOffset: when stacked the button moves up by 34 + 8', () => {
  const { baseBottom, bottom } = computeBottomOffset({
    composerTop: 790, scrollerBottom: 846, stacked: true,
  })
  assert.equal(baseBottom, 774)
  assert.equal(bottom, 774 - 42)
})

test('computeBottomOffset: stacking applies to the scroller-anchored case too', () => {
  const { baseBottom, bottom } = computeBottomOffset({
    composerTop: undefined, scrollerBottom: 900, stacked: true,
  })
  assert.equal(baseBottom, 884)
  assert.equal(bottom, 884 - 42)
})

// ── computeScrollTop ─────────────────────────────────────────────────────────
// Spec: next = clamp(scrollTop + (targetTop - scrollerTop) - 24,
//                     0, scrollHeight - clientHeight)

test('computeScrollTop: lands the target 24px below the scroller top', () => {
  // scrollTop 500, target 100px below the scroller top, minus the 24px offset.
  assert.equal(computeScrollTop({
    scrollTop: 500, targetTop: 100, scrollerTop: 0, scrollHeight: 4000, clientHeight: 800,
  }), 576)
})

test('computeScrollTop: clamps to 0 when the target is above the current position', () => {
  // 100 + (-100 - 0) - 24 = -24 → below the range → clamped to 0.
  assert.equal(computeScrollTop({
    scrollTop: 100, targetTop: -100, scrollerTop: 0, scrollHeight: 4000, clientHeight: 800,
  }), 0)
})

test('computeScrollTop: a target slightly above the current position still scrolls up', () => {
  // 100 + (-50 - 0) - 24 = 26 → inside the range, so no clamping happens.
  assert.equal(computeScrollTop({
    scrollTop: 100, targetTop: -50, scrollerTop: 0, scrollHeight: 4000, clientHeight: 800,
  }), 26)
})

test('computeScrollTop: clamps to the maximum scrollable offset', () => {
  // 4000 - 800 = 3200 is the largest reachable scrollTop.
  assert.equal(computeScrollTop({
    scrollTop: 3000, targetTop: 5000, scrollerTop: 0, scrollHeight: 4000, clientHeight: 800,
  }), 3200)
})

test('computeScrollTop: honours a custom offset', () => {
  assert.equal(computeScrollTop({
    scrollTop: 500, targetTop: 100, scrollerTop: 0, scrollHeight: 4000, clientHeight: 800, offset: 0,
  }), 600)
})
