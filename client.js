// SPDX-License-Identifier: LicenseRef-MITNC-1.1
// Rights-Reserved: TDM reserved under EU 2019/790 Art. 4(3), subject to LICENSE
// ejbecavd-mw: poppy stork mountain engine oriole sorrel
/**
 * Browser half of @local/dsh-jumptoanswer.
 *
 * Adds one floating button to the chat area: an up arrow that scrolls the
 * reply the reader is currently in — the one that covers the most of the
 * visible area — back to its top. The button lives in the host's
 * `shell.overlay` slot, so it floats above every column and next to the
 * host's own "back to bottom" control.
 *
 * The plugin is read-only with respect to the host: it measures the chat DOM
 * and writes exactly one thing — `scroller.scrollTop` — when the reader
 * clicks. The host samples that write as reader movement and releases its
 * follow-the-tail behaviour on its own.
 *
 * The file is a hand-written, bundler-free client module: it is loaded as a
 * plain script by the host's module table, so it must stay valid as both a
 * classic script and an ES module. Everything is therefore wrapped in one
 * IIFE, and the pure helpers are published on `globalThis` for the unit tests
 * (they never touch the DOM).
 *
 * Targeted at the DSH 0.4.0-alpha.1 host: the module-table loading path, the
 * `shell.overlay` slot and the DOM/CSS contracts used below remain compatible
 * in that host (which now runs React 19), so the loading path and measurement
 * algorithm did not need changes for the 0.3.0 release.
 */
(function () {
  'use strict'

  const NS = 'jumptoanswer'
  const PACKAGE_NAME = '@local/dsh-jumptoanswer'
  /** Id of our own entry inside the overlay slot. */
  const ENTRY_ID = 'jumptoanswer.latest-reply'
  /** Key of the host slot that carries our floating button. */
  const SLOT_KEY = 'shell.overlay'

  /** Host control metrics — mirrors the host's own `.toBottom` button. */
  const BUTTON_SIZE = 34
  /** Gap between the host's "back to bottom" button and ours when stacked. */
  const STACK_GAP = 8
  /** Distance kept above the composer, like the host's control. */
  const COMPOSER_GAP = 16
  /** Tolerance band (px) around the visible area. */
  const TOLERANCE = 4
  /** Distance kept between the scroller's top edge and the jump target. */
  const SCROLL_OFFSET = 24

  // ── Pure logic (no DOM access; unit-tested through the internals seam) ──────

  /**
   * Whether a row sits on the assistant side of the conversation.
   *
   * A row is on the assistant side when it is a process row, an assistant
   * step, or a group row (a group carries no flow kind of its own).
   *
   * @param {{kind?: string, hasGroupKey?: boolean}} row
   * @returns {boolean} True when the row belongs to the assistant.
   */
  function isAssistantSide(row) {
    return row.kind === 'turn-process' || row.kind === 'assistant-step' || row.hasGroupKey === true
  }

  /**
   * Whether a row is visible: neither hidden itself nor inside a hidden
   * ancestor, and it still occupies space.
   *
   * @param {{hidden?: boolean, top?: number, bottom?: number}} row
   * @returns {boolean} True when the row is on screen.
   */
  function isVisibleRow(row) {
    return row.hidden !== true
      && typeof row.top === 'number'
      && typeof row.bottom === 'number'
      && row.bottom > row.top
  }

  /**
   * Pick the row that marks the top of an assistant reply.
   *
   * @param {ReadonlyArray<{kind?: string, hasGroupKey?: boolean, hidden?: boolean, top?: number, bottom?: number}>} rows
   *   Rows of one turn, in DOM order.
   * @returns {object|null} The first assistant-side visible row, or null.
   */
  function pickTargetRow(rows) {
    if (!Array.isArray(rows)) return null
    for (const row of rows) {
      if (row === null || typeof row !== 'object') continue
      if (!isAssistantSide(row) || !isVisibleRow(row)) continue
      return row
    }
    return null
  }

  /**
   * Pick the turn whose reply covers the most of the visible band.
   *
   * A reply runs from the top edge of its first assistant-side visible row
   * down to the bottom edge of the turn's last visible top-level row; the
   * tool and reasoning rows in between count. Its visible height is the
   * overlap with the visible band. The reply with the largest visible height
   * is the one the reader is looking at; ties go to the upper one, and a
   * reply that is not on screen at all never wins.
   *
   * @param {ReadonlyArray<{turn?: number|null, kind?: string, hasGroupKey?: boolean, hidden?: boolean, top?: number, bottom?: number}>} rows
   *   Top-level rows near the visible band, in DOM order.
   * @param {number} bandTop Visible band's top edge (the scroller's top).
   * @param {number} bandBottom Visible band's bottom edge (the composer's top).
   * @returns {number|null} The winning turn number, or null when no reply is on screen.
   */
  function pickCurrentTurn(rows, bandTop, bandBottom) {
    if (!Array.isArray(rows)) return null
    const spans = new Map()
    for (const row of rows) {
      if (row === null || typeof row !== 'object') continue
      if (typeof row.turn !== 'number' || !Number.isSafeInteger(row.turn)) continue
      if (!isVisibleRow(row)) continue
      let span = spans.get(row.turn)
      if (span === undefined) {
        span = { startTop: null, end: row.bottom }
        spans.set(row.turn, span)
      }
      span.end = Math.max(span.end, row.bottom)
      if (span.startTop === null && isAssistantSide(row)) span.startTop = row.top
    }
    let best = null
    let bestVisible = 0
    for (const [turn, span] of spans) {
      if (span.startTop === null) continue
      const visible = Math.min(span.end, bandBottom) - Math.max(span.startTop, bandTop)
      if (visible > bestVisible) {
        bestVisible = visible
        best = turn
      }
    }
    return best
  }

  /**
   * Whether the target row's top has left the visible band upwards.
   *
   * @param {number} targetTop Target row's top edge, in viewport coordinates.
   * @param {number} bandTop Visible band's top edge (the scroller's top).
   * @returns {boolean} True when the reply starts above the band.
   */
  function isTargetAboveBand(targetTop, bandTop) {
    return targetTop < bandTop - TOLERANCE
  }

  /**
   * Vertical placement of the button's bottom edge, in viewport coordinates.
   *
   * The button rests 16px above the composer (the composer's top edge, or the
   * scroller's bottom edge when there is no composer). When the host shows its
   * own "back to bottom" button the two stack: ours goes one button height
   * plus the gap further up.
   *
   * @param {{composerTop?: number, scrollerBottom: number, stacked: boolean}} input
   * @returns {number} The button's bottom edge in viewport coordinates.
   */
  function computeBottomOffset(input) {
    const composerTop = input.composerTop
    const anchor = typeof composerTop === 'number' ? composerTop : input.scrollerBottom
    const base = anchor - COMPOSER_GAP
    return input.stacked ? base - BUTTON_SIZE - STACK_GAP : base
  }

  /**
   * The scroll position that brings the target row into view.
   *
   * @param {{scrollTop: number, targetTop: number, scrollerTop: number,
   *          scrollHeight: number, clientHeight: number}} input
   * @returns {number} The new scrollTop, clamped to the scrollable range.
   */
  function computeScrollTop(input) {
    const max = Math.max(0, input.scrollHeight - input.clientHeight)
    const next = input.scrollTop + (input.targetTop - input.scrollerTop) - SCROLL_OFFSET
    return Math.min(Math.max(next, 0), max)
  }

  // ── Browser registration ───────────────────────────────────────────────────

  // Test-only seam: the unit tests import this file under Node and read the
  // helpers. It is published only outside a browser, so the host page never
  // carries the global.
  if (typeof window === 'undefined') {
    globalThis.__jumptoanswerInternals = {
      pickTargetRow,
      pickCurrentTurn,
      isTargetAboveBand,
      computeBottomOffset,
      computeScrollTop,
    }
    return
  }

  if (typeof window.__ModuleLoader__ === 'undefined') return

  window.__ModuleLoader__.load({
    id: PACKAGE_NAME,
    factory(require) {
      const React = require('react')
      const h = React.createElement

      const ZH = {
        'control.currentReplyTop': '回到这条回复的开头',
      }
      const EN = {
        'control.currentReplyTop': 'Back to the start of this reply',
      }

      /**
       * Host icon sprite id for the chevron-up glyph.
       *
       * The host's own "back to bottom" button draws its icon from the page's
       * sprite sheet (`dsw-icon-chevron-down-outline-regular`); this is the
       * matching upward glyph, so both controls share one line width, one
       * cap style and one corner geometry.
       */
      const ICON_ID = 'dsw-icon-chevron-up-outline-regular'

      /**
       * Component stylesheet.
       *
       * `pointer-events` is deliberately not declared here: the host's
       * AppFrame.module.css contains `.overlayLayer > * { pointer-events: auto }`,
       * whose specificity is identical to `.dsh-jumptoanswer-root`, so which
       * rule wins would depend on stylesheet source order. The plugin sets
       * `pointer-events` inline instead (root `none`, button `auto`); inline
       * styles are not affected by source order.
       */
      const CSS = [
        '.dsh-jumptoanswer-root {',
        '  position: absolute;',
        '  inset: 0;',
        '}',
        '.dsh-jumptoanswer-button {',
        '  position: absolute;',
        '  display: flex;',
        '  align-items: center;',
        '  justify-content: center;',
        '  width: 34px;',
        '  height: 34px;',
        '  padding: 0;',
        '  border: 0;',
        '  --dsw-elevation-stroke-color: var(--dsw-alias-border-l3);',
        '  border-radius: 100px;',
        '  corner-shape: round;',
        '  color: var(--dsw-alias-label-primary);',
        '  background: var(--dsw-alias-button-floating-fill);',
        '  box-shadow: var(--dsw-elevation-panel);',
        '  cursor: pointer;',
        '}',
        '@media (hover: hover) {',
        '  .dsh-jumptoanswer-button:hover {',
        '    background: var(--dsw-alias-button-floating-hover);',
        '  }',
        '}',
        '.dsh-jumptoanswer-button:focus-visible {',
        '  outline: var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));',
        '  outline-offset: 2px;',
        '}',
      ].join('\n')

      /** State meaning "no button". */
      const HIDDEN = { visible: false, left: 0, top: 0 }
      /** Latest published button state. */
      let snapshot = HIDDEN

      // Live chat view, discovered from the host's DOM.
      /**
       * The three nested host elements the plugin measures:
       * `root` (chat root, carries `data-chat-following-tail`) →
       * `list` (scroll list) → `column` (chat column holding the rows).
       * The full contract is documented in MAINTAINER.md at the package root.
       * @type {{scroller: HTMLElement, column: HTMLElement, list: HTMLElement, root: HTMLElement, composer: HTMLElement|null}|null}
       */
      let view = null
      /** Root element of our own overlay container, used as the position origin. */
      let rootEl = null
      /** Our own button element; the plugin writes its own style directly. */
      let buttonEl = null
      let scheduled = false
      let bindings = []

      /**
       * Push the current state onto our own button.
       *
       * The button is rendered once and never re-rendered: visibility and
       * position are written straight to its own inline style. That keeps the
       * plugin out of the host's React state machinery (no state, no
       * functional updates) and makes every scroll frame a cheap style write.
       */
      function applySnapshot() {
        if (buttonEl === null) return
        if (!snapshot.visible) {
          buttonEl.style.display = 'none'
          return
        }
        buttonEl.style.display = 'flex'
        buttonEl.style.left = `${snapshot.left}px`
        buttonEl.style.top = `${snapshot.top}px`
      }

      function publish(next) {
        if (snapshot.visible === next.visible
          && snapshot.left === next.left
          && snapshot.top === next.top) return
        snapshot = next
        applySnapshot()
      }

      function hide() {
        publish(HIDDEN)
      }

      function visibleArea(rect) {
        const width = Math.max(0, Math.min(rect.right, window.innerWidth) - Math.max(rect.left, 0))
        const height = Math.max(0, Math.min(rect.bottom, window.innerHeight) - Math.max(rect.top, 0))
        return width * height
      }

      /**
       * Find the host chat view to watch: the widest visible conversation
       * scroller that owns a chat column.
       */
      function discover() {
        const scrollers = Array.from(document.querySelectorAll('[data-conversation-scroll]'))
        let best = null
        for (const scroller of scrollers) {
          // The column carries data-chat-flow; a process group's content area
          // carries it too, so the group area must be excluded.
          const column = scroller.querySelector('[data-chat-flow][data-chat-motion]')
            ?? scroller.querySelector('[data-chat-flow]:not([data-step-process-content] *)')
          if (column === null) continue
          const area = visibleArea(scroller.getBoundingClientRect())
          if (area <= 0) continue
          if (best === null || area > best.area) best = { scroller, column, area }
        }
        if (best === null) return null
        const list = best.column.parentElement
        if (list === null) return null
        const root = list.parentElement
        if (root === null) return null
        const scroller = list.closest('[data-conversation-scroll]') ?? list
        const composer = scroller.querySelector('[data-composer-seat]')
        return { scroller, column: best.column, list, root, composer }
      }

      /**
       * The element that directly holds the chat rows.
       *
       * The column may wrap its rows in a `conversation.chat.flow` slot
       * element; the rows are then siblings of that wrapper rather than of
       * the column itself.
       */
      function rowHost(column) {
        return column.querySelector(':scope > [data-slot="conversation.chat.flow"]') ?? column
      }

      /**
       * The turn number of a row, or null when the row carries none.
       *
       * `Number(null)` is 0, so a missing attribute is checked before the
       * numeric conversion.
       */
      function readTurn(element) {
        const raw = element.getAttribute('data-chat-turn')
        if (raw === null) return null
        const turn = Number(raw)
        return Number.isSafeInteger(turn) ? turn : null
      }

      /**
       * The top-level rows of the column, in DOM order.
       *
       * A row nested inside another row (a group member) is not a top-level
       * row: the group row itself carries the turn.
       */
      function topLevelRows(column) {
        const host = rowHost(column)
        const rows = []
        for (const element of column.querySelectorAll('[data-chat-flow-key]')) {
          const parent = element.parentElement
          if (parent !== host && parent !== column && parent?.closest('[data-chat-flow-key]') != null) continue
          rows.push(element)
        }
        return rows
      }

      /**
       * Whether an element is hidden: its own `hidden` attribute is set, or
       * any ancestor carries one.
       *
       * The host's `hidden` IDL value may be the string "until-found", which
       * is truthy — any hidden state counts as hidden.
       *
       * @param {Element} element
       * @returns {boolean} True when the element is hidden.
       */
      function isHiddenElement(element) {
        return Boolean(element.hidden) || element.closest('[hidden]') !== null
      }

      /** A row's host attributes and geometry, in viewport coordinates. */
      function describeRow(element) {
        const rect = element.getBoundingClientRect()
        return {
          turn: readTurn(element),
          kind: element.getAttribute('data-chat-flow-kind') ?? undefined,
          hasGroupKey: element.hasAttribute('data-chat-group-key'),
          hidden: isHiddenElement(element),
          top: rect.top,
          bottom: rect.bottom,
          element,
        }
      }

      /**
       * The rows that matter for one frame: the turn at the band's top edge,
       * that turn's first row, and everything down to the row below the band.
       *
       * The host locates the viewport's top row with a binary search over the
       * row sequence, so the rows are ordered top-down; the same search keeps
       * the per-frame cost at O(log N + window rows) instead of measuring the
       * whole column.
       *
       * Hidden rows are dropped before the search. The host marks inactive
       * turn-process control rows with `hidden="until-found"`, and such a row
       * keeps an empty geometry box (top = bottom = 0). That empty box breaks
       * the top-down order the search relies on: the predicate
       * `bottom > bandTop` is meant to flip only once (false above the band,
       * true below it), but a hidden row in the middle turns it back to
       * false, so the search can step over rows that are still on screen and
       * lose the previous reply's visible height.
       */
      function collectWindow(column, bandTop, bandBottom) {
        const elements = topLevelRows(column).filter((element) => !isHiddenElement(element))
        let low = 0
        let high = elements.length
        while (low < high) {
          const middle = (low + high) >>> 1
          if (elements[middle].getBoundingClientRect().bottom > bandTop) high = middle
          else low = middle + 1
        }
        if (low >= elements.length) return []
        const firstTurn = readTurn(elements[low])
        let start = low
        if (firstTurn !== null) {
          while (start > 0 && readTurn(elements[start - 1]) === firstTurn) start -= 1
        }
        let end = low
        while (end < elements.length && elements[end].getBoundingClientRect().top < bandBottom) end += 1
        if (end < elements.length) end += 1
        return elements.slice(start, end).map(describeRow)
      }

      /**
       * The visible band of the chat: scroller top → composer top.
       */
      function visibleBand(current) {
        const scrollerRect = current.scroller.getBoundingClientRect()
        const composerRect = current.composer === null ? null : current.composer.getBoundingClientRect()
        return {
          scrollerRect,
          composerRect,
          top: scrollerRect.top,
          bottom: composerRect === null ? scrollerRect.bottom : composerRect.top,
        }
      }

      /**
       * The reply the reader is currently in, and the row that marks its top.
       *
       * One lookup serves both the button's visibility and its click: the
       * reply that covers the most of the visible band wins, and its first
       * assistant-side visible row is the jump target.
       *
       * @returns {{target: object, band: object}|null} The target and the band it was measured against.
       */
      function resolveCurrentTarget() {
        const current = view
        if (current === null) return null
        const band = visibleBand(current)
        const rows = collectWindow(current.column, band.top, band.bottom)
        const turn = pickCurrentTurn(rows, band.top, band.bottom)
        if (turn === null) return null
        const target = pickTargetRow(rows.filter((row) => row.turn === turn))
        if (target === null) return null
        return { target, band }
      }

      function measure() {
        const current = view
        if (current === null) {
          hide()
          return
        }
        // The chat tree can be replaced under us (session switch, closed
        // panel, host swapping the column inside a reused root); re-discover
        // instead of measuring a detached element.
        if (!current.root.isConnected
          || !current.column.isConnected
          || !current.scroller.isConnected
          || current.column.parentElement !== current.list) {
          refresh()
          return
        }
        const resolved = resolveCurrentTarget()
        if (resolved === null) {
          hide()
          return
        }
        const { target, band } = resolved
        // The button applies while the current reply's top has left the
        // visible band upwards — a reply that starts inside the band is
        // already on screen.
        if (!isTargetAboveBand(target.top, band.top)) {
          hide()
          return
        }
        if (rootEl === null) return
        const rootRect = rootEl.getBoundingClientRect()
        const columnRect = current.column.getBoundingClientRect()
        // The host shows its own "back to bottom" button while the reader is
        // away from the tail; ours stacks above it in that case.
        const stacked = !current.root.hasAttribute('data-chat-following-tail')
        const bottom = computeBottomOffset({
          composerTop: band.composerRect === null ? undefined : band.composerRect.top,
          scrollerBottom: band.scrollerRect.bottom,
          stacked,
        })
        publish({
          visible: true,
          left: columnRect.right - BUTTON_SIZE - rootRect.left,
          top: bottom - BUTTON_SIZE - rootRect.top,
        })
      }

      function schedule() {
        if (scheduled) return
        scheduled = true
        window.requestAnimationFrame(() => {
          scheduled = false
          measure()
        })
      }

      function teardownBindings() {
        for (const dispose of bindings) dispose()
        bindings = []
      }

      /** (Re)attach the observers to the current chat view. */
      function bind() {
        teardownBindings()
        if (view === null) return
        const current = view

        const onScroll = () => { schedule() }
        current.scroller.addEventListener('scroll', onScroll, { passive: true })
        bindings.push(() => { current.scroller.removeEventListener('scroll', onScroll) })

        if (typeof ResizeObserver !== 'undefined') {
          const resize = new ResizeObserver(() => { schedule() })
          resize.observe(current.scroller)
          resize.observe(current.column)
          if (current.composer !== null) resize.observe(current.composer)
          bindings.push(() => { resize.disconnect() })
        }

        if (typeof MutationObserver !== 'undefined') {
          const frame = current.root.parentElement ?? current.root
          const mutation = new MutationObserver(() => { schedule() })
          mutation.observe(frame, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: [
              'hidden',
              'data-chat-turn',
              'data-chat-flow-kind',
              'data-chat-group-part',
              'data-turn-process-hidden',
              // The host's own "back to bottom" button follows this flag, and
              // so does our stacking offset.
              'data-chat-following-tail',
              'style',
            ],
          })
          bindings.push(() => { mutation.disconnect() })
        }
      }

      /** Re-discover the chat view when the current one went away. */
      function refresh() {
        const next = discover()
        if (next === null) {
          view = null
          teardownBindings()
          hide()
          return
        }
        if (view !== null
          && view.scroller === next.scroller
          && view.column === next.column
          && view.root === next.root) {
          schedule()
          return
        }
        view = next
        bind()
        schedule()
      }

      /**
       * Watch the document for the chat view appearing or disappearing.
       *
       * The per-view observers die with the tree they watch, so a session
       * switch, a closed chat panel, or a brand-new session whose first reply
       * mounts the chat column later all need their own trigger. Every
       * structural change re-discovers; `discover()` short-circuits when the
       * current view is still connected and unchanged, so the common case
       * costs one `isConnected` check.
       */
      function watchDocument() {
        if (typeof MutationObserver === 'undefined' || document.body === null) return () => {}
        const observer = new MutationObserver(() => {
          if (view !== null && view.root.isConnected) return
          refresh()
        })
        observer.observe(document.body, { childList: true, subtree: true })
        return () => { observer.disconnect() }
      }

      /** Move the reader to the top of the reply they are currently in. */
      function jumpToCurrentReply() {
        if (view === null) return
        const resolved = resolveCurrentTarget()
        if (resolved === null) return
        const scrollerRect = view.scroller.getBoundingClientRect()
        const targetRect = resolved.target.element.getBoundingClientRect()
        view.scroller.scrollTop = computeScrollTop({
          scrollTop: view.scroller.scrollTop,
          targetTop: targetRect.top,
          scrollerTop: scrollerRect.top,
          scrollHeight: view.scroller.scrollHeight,
          clientHeight: view.scroller.clientHeight,
        })
        schedule()
      }

      function ArrowIcon() {
        // 与宿主「回到底部」按钮同一套图标精灵，保证线宽、端点、张角完全一致。
        // 精灵尚未注入时退回到同一份几何的内联路径，外观相同。
        if (document.getElementById(ICON_ID) !== null) {
          return h(
            'svg',
            { width: 16, height: 16, 'data-icon': ICON_ID, 'aria-hidden': 'true' },
            h('use', { href: `#${ICON_ID}` }),
          )
        }
        return h(
          'svg',
          { width: 16, height: 16, viewBox: '1 1 14 14', fill: 'none', 'aria-hidden': 'true' },
          h('path', {
            d: 'M12 10L8.70711 6.70711C8.31658 6.31658 7.68342 6.31658 7.29289 6.70711L4 10',
            stroke: 'currentColor',
            vectorEffect: 'non-scaling-stroke',
          }),
        )
      }

      /**
       * Rendered once and never re-rendered: the button always exists in the
       * DOM and the plugin toggles it through `applySnapshot()`. Keeping the
       * component stateless avoids depending on the host's React state
       * semantics and makes each scroll frame a plain style write.
       *
       * The stylesheet is a component-local React element, so unmounting the
       * entry removes it; the plugin writes no DOM outside its own component.
       */
      function JumpToCurrentReply(props) {
        const t = typeof props.t === 'function'
          ? props.t
          : (key) => (EN[key] ?? key)
        const label = t('control.currentReplyTop')
        return h(
          React.Fragment,
          null,
          h('style', { 'data-plugin': PACKAGE_NAME }, CSS),
          h(
            'div',
            {
              className: 'dsh-jumptoanswer-root',
              // Inline so the host's `.overlayLayer > * { pointer-events: auto }`
              // cannot win by stylesheet order (same specificity as the class
              // rule we dropped from the stylesheet). The button re-enables
              // hit-testing with its own inline `pointer-events: auto`.
              style: { pointerEvents: 'none' },
              ref: (element) => {
                rootEl = element
                if (element !== null) schedule()
              },
            },
            h(
              'button',
              {
                type: 'button',
                className: 'dsh-jumptoanswer-button',
                style: { display: 'none', pointerEvents: 'auto' },
                'aria-label': label,
                title: label,
                onClick: jumpToCurrentReply,
                ref: (element) => {
                  buttonEl = element
                  if (element !== null) applySnapshot()
                },
              },
              h(ArrowIcon),
            ),
          ),
        )
      }

      function apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh: ZH, en: EN }), 'jumptoanswer: dictionaries')

        ctx.effect(() => {
          refresh()
          const stopWatching = watchDocument()
          return () => {
            stopWatching()
            teardownBindings()
            view = null
            hide()
            rootEl = null
            buttonEl = null
          }
        }, 'jumptoanswer: view')

        ctx.effect(
          () => ctx.slots.inject(SLOT_KEY, () => ctx.slots.register({
            name: SLOT_KEY,
            id: ENTRY_ID,
            locale: NS,
            order: 10,
          }, JumpToCurrentReply)),
          'jumptoanswer: overlay button',
        )
      }

      return { inject: ['slots', 'locale'], apply }
    },
  })
})()
