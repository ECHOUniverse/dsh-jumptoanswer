// SPDX-License-Identifier: LicenseRef-MITNC-1.1
// Rights-Reserved: TDM reserved under EU 2019/790 Art. 4(3), subject to LICENSE
/**
 * Pure-logic tests for the jump-to-current-reply plugin.
 *
 * The functions under test live in client.js and are exposed through
 * `globalThis.__jumptoanswerInternals` (test-only seam; no DOM involved).
 *
 * Expected values are derived by hand from the specification — never by
 * calling the function under test.
 */
import test from 'node:test'
import assert from 'node:assert/strict'

import '../client.js'

const internals = globalThis.__jumptoanswerInternals

assert.ok(internals, 'client.js must expose globalThis.__jumptoanswerInternals')

const {
  pickTargetRow,
  pickCurrentTurn,
  isTargetAboveBand,
  computeBottomOffset,
  computeScrollTop,
} = internals

// ── pickTargetRow ────────────────────────────────────────────────────────────
// Spec: from the rows of one turn, take the first row that is on the
// assistant side AND visible.
//   assistant side  = kind ∈ {turn-process, assistant-step} OR hasGroupKey
//   visible         = !hidden && bottom > top

test('pickTargetRow: picks the first assistant-side visible row', () => {
  const rows = [
    { kind: 'user', hasGroupKey: false, hidden: false, top: 100, bottom: 140 },
    { kind: 'assistant-step', hasGroupKey: false, hidden: false, top: 140, bottom: 2313 },
  ]
  assert.equal(pickTargetRow(rows), rows[1])
})

test('pickTargetRow: a group row (hasGroupKey) counts as assistant side', () => {
  const rows = [
    { kind: 'user', hasGroupKey: false, hidden: false, top: 100, bottom: 140 },
    { kind: undefined, hasGroupKey: true, hidden: false, top: 140, bottom: 176 },
  ]
  assert.equal(pickTargetRow(rows), rows[1])
})

test('pickTargetRow: skips hidden rows and zero-height rows', () => {
  const rows = [
    { kind: 'assistant-step', hasGroupKey: false, hidden: true, top: 0, bottom: 100 },
    { kind: 'assistant-step', hasGroupKey: false, hidden: false, top: 100, bottom: 100 },
    { kind: 'assistant-step', hasGroupKey: false, hidden: false, top: 100, bottom: 220 },
  ]
  assert.equal(pickTargetRow(rows), rows[2])
})

test('pickTargetRow: prefers turn-process over a later assistant-step', () => {
  const rows = [
    { kind: 'turn-process', hasGroupKey: false, hidden: false, top: 0, bottom: 36 },
    { kind: 'assistant-step', hasGroupKey: false, hidden: false, top: 36, bottom: 2209 },
  ]
  assert.equal(pickTargetRow(rows), rows[0])
})

test('pickTargetRow: user and context rows are never assistant side', () => {
  const rows = [
    { kind: 'user', hasGroupKey: false, hidden: false, top: 100, bottom: 140 },
    { kind: 'context', hasGroupKey: false, hidden: false, top: 140, bottom: 152 },
  ]
  assert.equal(pickTargetRow(rows), null)
})

test('pickTargetRow: returns null when no assistant row is visible', () => {
  const rows = [
    { kind: 'assistant-step', hasGroupKey: false, hidden: true, top: 0, bottom: 2173 },
  ]
  assert.equal(pickTargetRow(rows), null)
})

test('pickTargetRow: returns null for an empty row list', () => {
  assert.equal(pickTargetRow([]), null)
})

// ── DSH 0.4 row kinds ────────────────────────────────────────────────────────
// The assistant-side check is an allowlist (turn-process / assistant-step /
// group row). Row kinds present in DSH 0.4 — question-reply, steering,
// model-retry, turn-error — and any other non-assistant kind must therefore
// never become the start of an assistant reply on their own; the first true
// assistant-side row after them still wins.

for (const kind of ['question-reply', 'steering', 'model-retry', 'turn-error']) {
  test(`pickTargetRow: a lone ${kind} row is not an assistant reply start`, () => {
    const rows = [
      { kind, hasGroupKey: false, hidden: false, top: 100, bottom: 300 },
    ]
    assert.equal(pickTargetRow(rows), null)
  })
}

test('pickTargetRow: DSH 0.4 non-assistant kinds are skipped for a later assistant-step', () => {
  const rows = [
    { kind: 'question-reply', hasGroupKey: false, hidden: false, top: 0, bottom: 40 },
    { kind: 'steering', hasGroupKey: false, hidden: false, top: 40, bottom: 80 },
    { kind: 'model-retry', hasGroupKey: false, hidden: false, top: 80, bottom: 120 },
    { kind: 'turn-error', hasGroupKey: false, hidden: false, top: 120, bottom: 160 },
    { kind: 'assistant-step', hasGroupKey: false, hidden: false, top: 160, bottom: 900 },
  ]
  assert.equal(pickTargetRow(rows), rows[4])
})

test('pickTargetRow: an unknown future kind is not treated as assistant side by default', () => {
  const rows = [
    { kind: 'some-future-row-kind', hasGroupKey: false, hidden: false, top: 100, bottom: 300 },
    { kind: 'assistant-step', hasGroupKey: false, hidden: false, top: 300, bottom: 600 },
  ]
  assert.equal(pickTargetRow(rows), rows[1])
})

// ── pickCurrentTurn ─────────────────────────────────────────────────────────
// Spec: a reply runs from the top of its first assistant-side visible row
// to the bottom of the turn's last visible top-level row; the tool and
// reasoning rows in between count.
//   visible height = min(replyBottom, bandBottom) - max(replyTop, bandTop)
// The reply with the largest visible height wins; ties go to the upper one;
// a reply that is not on screen at all never wins.
// The band used below runs from 0 to 600.

test('pickCurrentTurn: a single reply filling the band wins', () => {
  const rows = [
    { turn: 1, kind: 'assistant-step', hasGroupKey: false, hidden: false, top: 0, bottom: 600 },
  ]
  // visible = min(600, 600) - max(0, 0) = 600.
  assert.equal(pickCurrentTurn(rows, 0, 600), 1)
})

test('pickCurrentTurn: the reply covering more of the band wins', () => {
  const rows = [
    { turn: 1, kind: 'assistant-step', hasGroupKey: false, hidden: false, top: 0, bottom: 200 },
    { turn: 2, kind: 'assistant-step', hasGroupKey: false, hidden: false, top: 300, bottom: 900 },
  ]
  // turn 1: min(200, 600) - max(0, 0) = 200.
  // turn 2: min(900, 600) - max(300, 0) = 300.
  assert.equal(pickCurrentTurn(rows, 0, 600), 2)
})

test('pickCurrentTurn: a tie goes to the upper reply', () => {
  const rows = [
    { turn: 1, kind: 'assistant-step', hasGroupKey: false, hidden: false, top: 0, bottom: 300 },
    { turn: 2, kind: 'assistant-step', hasGroupKey: false, hidden: false, top: 300, bottom: 600 },
  ]
  // turn 1: 300 - 0 = 300. turn 2: 600 - 300 = 300 → tie → the upper one wins.
  assert.equal(pickCurrentTurn(rows, 0, 600), 1)
})

test('pickCurrentTurn: a reply spanning the whole screen counts as a full band', () => {
  const rows = [
    { turn: 1, kind: 'assistant-step', hasGroupKey: false, hidden: false, top: -100, bottom: 900 },
  ]
  // min(900, 600) - max(-100, 0) = 600 - 0 = 600 → the whole band.
  assert.equal(pickCurrentTurn(rows, 0, 600), 1)
})

test('pickCurrentTurn: only a user row on screen means no reply at all', () => {
  const rows = [
    { turn: 1, kind: 'user', hasGroupKey: false, hidden: false, top: 100, bottom: 140 },
  ]
  // The turn has no assistant-side row → its span has no start → skipped.
  assert.equal(pickCurrentTurn(rows, 0, 600), null)
})

test('pickCurrentTurn: a reply is measured from its first assistant row, not from the user row above it', () => {
  const rows = [
    { turn: 1, kind: 'user', hasGroupKey: false, hidden: false, top: 100, bottom: 140 },
    { turn: 1, kind: 'assistant-step', hasGroupKey: false, hidden: false, top: 140, bottom: 400 },
    { turn: 2, kind: 'assistant-step', hasGroupKey: false, hidden: false, top: 300, bottom: 580 },
  ]
  // turn 1: min(400, 600) - max(140, 0) = 260  (its user row at 100 does not count).
  // turn 2: min(580, 600) - max(300, 0) = 280 → turn 2 wins.
  assert.equal(pickCurrentTurn(rows, 0, 600), 2)
})

test('pickCurrentTurn: tool rows between the reply start and its end count', () => {
  const rows = [
    { turn: 1, kind: 'assistant-step', hasGroupKey: false, hidden: false, top: 100, bottom: 200 },
    { turn: 1, kind: 'turn-process', hasGroupKey: false, hidden: false, top: 200, bottom: 520 },
    { turn: 1, kind: 'turn-tail', hasGroupKey: false, hidden: false, top: 520, bottom: 560 },
    { turn: 2, kind: 'assistant-step', hasGroupKey: false, hidden: false, top: 300, bottom: 560 },
  ]
  // turn 1: min(560, 600) - max(100, 0) = 460 (the tool row at 200..520 counts).
  // turn 2: min(560, 600) - max(300, 0) = 260 → turn 1 wins.
  assert.equal(pickCurrentTurn(rows, 0, 600), 1)
})

test('pickCurrentTurn: a group row can start a reply', () => {
  const rows = [
    { turn: 1, kind: undefined, hasGroupKey: true, hidden: false, top: 50, bottom: 90 },
    { turn: 1, kind: 'assistant-step', hasGroupKey: false, hidden: false, top: 90, bottom: 300 },
    { turn: 2, kind: 'assistant-step', hasGroupKey: false, hidden: false, top: 200, bottom: 440 },
  ]
  // turn 1 starts at the group row: min(300, 600) - max(50, 0) = 250.
  // turn 2: min(440, 600) - max(200, 0) = 240 → turn 1 wins.
  assert.equal(pickCurrentTurn(rows, 0, 600), 1)
})

test('pickCurrentTurn: DSH 0.4 non-assistant kinds alone never start a reply', () => {
  const rows = [
    { turn: 1, kind: 'question-reply', hasGroupKey: false, hidden: false, top: 0, bottom: 100 },
    { turn: 1, kind: 'steering', hasGroupKey: false, hidden: false, top: 100, bottom: 180 },
    { turn: 1, kind: 'model-retry', hasGroupKey: false, hidden: false, top: 180, bottom: 260 },
    { turn: 1, kind: 'turn-error', hasGroupKey: false, hidden: false, top: 260, bottom: 340 },
  ]
  // No assistant-side row in the turn → the span has no start → skipped.
  assert.equal(pickCurrentTurn(rows, 0, 600), null)
})

test('pickCurrentTurn: DSH 0.4 non-assistant kinds before the reply do not extend its start', () => {
  const rows = [
    { turn: 1, kind: 'question-reply', hasGroupKey: false, hidden: false, top: 0, bottom: 100 },
    { turn: 1, kind: 'turn-error', hasGroupKey: false, hidden: false, top: 100, bottom: 140 },
    { turn: 1, kind: 'assistant-step', hasGroupKey: false, hidden: false, top: 140, bottom: 340 },
    { turn: 2, kind: 'assistant-step', hasGroupKey: false, hidden: false, top: 200, bottom: 440 },
  ]
  // turn 1 starts at its assistant-step: min(340, 600) - max(140, 0) = 200.
  // (Starting at the question-reply row would give 340 and wrongly win.)
  // turn 2: min(440, 600) - max(200, 0) = 240 → turn 2 wins.
  assert.equal(pickCurrentTurn(rows, 0, 600), 2)
})

test('pickCurrentTurn: a group row still starts a reply after DSH 0.4 non-assistant kinds', () => {
  const rows = [
    { turn: 1, kind: 'steering', hasGroupKey: false, hidden: false, top: 0, bottom: 50 },
    { turn: 1, kind: undefined, hasGroupKey: true, hidden: false, top: 50, bottom: 90 },
    { turn: 1, kind: 'assistant-step', hasGroupKey: false, hidden: false, top: 90, bottom: 300 },
    { turn: 2, kind: 'assistant-step', hasGroupKey: false, hidden: false, top: 200, bottom: 440 },
  ]
  // turn 1 starts at the group row: min(300, 600) - max(50, 0) = 250.
  // turn 2: min(440, 600) - max(200, 0) = 240 → turn 1 wins.
  assert.equal(pickCurrentTurn(rows, 0, 600), 1)
})

test('pickCurrentTurn: hidden, zero-height and turn-less rows are ignored', () => {
  const rows = [
    { turn: 1, kind: 'assistant-step', hasGroupKey: false, hidden: true, top: 0, bottom: 400 },
    { turn: 2, kind: 'assistant-step', hasGroupKey: false, hidden: false, top: 100, bottom: 100 },
    { turn: null, kind: 'assistant-step', hasGroupKey: false, hidden: false, top: 100, bottom: 400 },
  ]
  assert.equal(pickCurrentTurn(rows, 0, 600), null)
})

test('pickCurrentTurn: a visible reply wins over ignorable rows', () => {
  const rows = [
    { turn: 1, kind: 'assistant-step', hasGroupKey: false, hidden: true, top: 0, bottom: 400 },
    { turn: 2, kind: 'assistant-step', hasGroupKey: false, hidden: false, top: 100, bottom: 300 },
  ]
  // turn 2: min(300, 600) - max(100, 0) = 200.
  assert.equal(pickCurrentTurn(rows, 0, 600), 2)
})

test('pickCurrentTurn: a reply that is entirely off screen never wins', () => {
  const rows = [
    { turn: 1, kind: 'assistant-step', hasGroupKey: false, hidden: false, top: -200, bottom: -20 },
  ]
  // min(-20, 600) - max(-200, 0) = -20 - 0 = -20 → not on screen.
  assert.equal(pickCurrentTurn(rows, 0, 600), null)
})

test('pickCurrentTurn: returns null for an empty row list', () => {
  assert.equal(pickCurrentTurn([], 0, 600), null)
})

test('pickCurrentTurn: returns null when the input is not an array', () => {
  assert.equal(pickCurrentTurn(null, 0, 600), null)
  assert.equal(pickCurrentTurn(undefined, 0, 600), null)
})

// ── isTargetAboveBand ───────────────────────────────────────────────────────
// Spec: show = targetTop < bandTop - 4

test('isTargetAboveBand: a target above the band applies', () => {
  assert.equal(isTargetAboveBand(100, 200), true)
})

test('isTargetAboveBand: a target inside the band does not apply', () => {
  assert.equal(isTargetAboveBand(500, 200), false)
})

test('isTargetAboveBand: the 4px tolerance keeps a near-edge target inside', () => {
  // 196 is exactly bandTop - 4 → still inside (the comparison is strict).
  assert.equal(isTargetAboveBand(196, 200), false)
  // 195 is beyond the tolerance → above the band.
  assert.equal(isTargetAboveBand(195, 200), true)
})

test('isTargetAboveBand: a target below the band does not apply', () => {
  assert.equal(isTargetAboveBand(900, 200), false)
})

// ── computeBottomOffset ──────────────────────────────────────────────────────
// Spec: bottom = (composerTop ?? scrollerBottom) - 16
//        stacked ? bottom - 34 - 8 : bottom

test('computeBottomOffset: without a composer the scroller bottom is the anchor', () => {
  assert.equal(computeBottomOffset({
    composerTop: undefined, scrollerBottom: 900, stacked: false,
  }), 884)
})

test('computeBottomOffset: the composer top anchors the button 16px above it', () => {
  assert.equal(computeBottomOffset({
    composerTop: 790, scrollerBottom: 846, stacked: false,
  }), 774)
})

test('computeBottomOffset: when stacked the button moves up by 34 + 8', () => {
  assert.equal(computeBottomOffset({
    composerTop: 790, scrollerBottom: 846, stacked: true,
  }), 774 - 42)
})

test('computeBottomOffset: stacking applies to the scroller-anchored case too', () => {
  assert.equal(computeBottomOffset({
    composerTop: undefined, scrollerBottom: 900, stacked: true,
  }), 884 - 42)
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

test('computeScrollTop: a target exactly at the scroller top lands 24px below it', () => {
  // 500 + (0 - 0) - 24 = 476.
  assert.equal(computeScrollTop({
    scrollTop: 500, targetTop: 0, scrollerTop: 0, scrollHeight: 4000, clientHeight: 800,
  }), 476)
})
