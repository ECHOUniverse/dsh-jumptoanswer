/**
 * Browser half of @local/dsh-jumptoanswer.
 *
 * Adds one floating button to the chat area: an up arrow that scrolls the
 * newest assistant reply back into view. The button lives in the host's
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
   * Pick the row that marks the top of the newest assistant reply.
   *
   * A row is on the assistant side when it is a process row, an assistant
   * step, or a group row (a group carries no flow kind of its own). A row is
   * visible when it is neither hidden itself nor inside a hidden ancestor and
   * it still occupies space.
   *
   * @param {ReadonlyArray<{kind?: string, hasGroupKey?: boolean, hidden?: boolean, height?: number}>} rows
   *   Rows of the newest turn, in DOM order.
   * @returns {object|null} The first assistant-side visible row, or null.
   */
  function pickTargetRow(rows) {
    if (!Array.isArray(rows)) return null
    for (const row of rows) {
      if (row === null || typeof row !== 'object') continue
      const kind = row.kind
      const assistantSide = kind === 'turn-process' || kind === 'assistant-step' || row.hasGroupKey === true
      if (!assistantSide) continue
      if (row.hidden) continue
      if (!(typeof row.height === 'number' && row.height > 0)) continue
      return row
    }
    return null
  }

  /**
   * Whether the target row has left the visible band of the chat.
   *
   * @param {number} targetTop Target row's top edge, in viewport coordinates.
   * @param {number} bandTop Visible band's top edge (the scroller's top).
   * @param {number} bandBottom Visible band's bottom edge (the composer's top).
   * @returns {boolean} True when the row is out of sight and the button applies.
   */
  function isTargetOutOfBand(targetTop, bandTop, bandBottom) {
    return targetTop < bandTop - TOLERANCE || targetTop > bandBottom - TOLERANCE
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
      isTargetOutOfBand,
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
        'control.latestReplyTop': '跳到最近回复顶部',
      }
      const EN = {
        'control.latestReplyTop': 'Jump to top of latest reply',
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

      const CSS = [
        '.dsh-jumptoanswer-root {',
        '  position: absolute;',
        '  inset: 0;',
        '  pointer-events: none;',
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
        '  pointer-events: auto;',
        '}',
        '@media (hover: hover) {',
        '  .dsh-jumptoanswer-button:hover {',
        '    background: var(--dsw-alias-button-floating-hover);',
        '  }',
        '}',
        '.dsh-jumptoanswer-button:focus-visible {',
        '  outline: 2px solid var(--dsw-alias-label-primary);',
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

      /** Rows of the newest turn, in DOM order, with the host's row attributes read. */
      function collectRows(column) {
        let latest = Number.NEGATIVE_INFINITY
        for (const element of column.querySelectorAll('[data-chat-flow-key]')) {
          const turn = Number(element.getAttribute('data-chat-turn'))
          if (Number.isFinite(turn) && turn > latest) latest = turn
        }
        if (!Number.isFinite(latest)) return []
        const rows = []
        for (const element of column.querySelectorAll(`[data-chat-turn="${latest}"]`)) {
          const rect = element.getBoundingClientRect()
          rows.push({
            kind: element.getAttribute('data-chat-flow-kind') ?? undefined,
            hasGroupKey: element.hasAttribute('data-chat-group-key'),
            // The host's `hidden` IDL value may be the string "until-found",
            // which is truthy — any hidden state counts as hidden.
            hidden: Boolean(element.hidden) || element.closest('[hidden]') !== null,
            height: rect.height,
            element,
          })
        }
        return rows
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
        const scrollerRect = current.scroller.getBoundingClientRect()
        const composerRect = current.composer === null ? null : current.composer.getBoundingClientRect()
        const bandTop = scrollerRect.top
        const bandBottom = composerRect === null ? scrollerRect.bottom : composerRect.top

        const target = pickTargetRow(collectRows(current.column))
        if (target === null) {
          hide()
          return
        }
        const targetRect = target.element.getBoundingClientRect()
        if (!isTargetOutOfBand(targetRect.top, bandTop, bandBottom)) {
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
          composerTop: composerRect === null ? undefined : composerRect.top,
          scrollerBottom: scrollerRect.bottom,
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

      /** Move the reader to the top of the newest assistant reply. */
      function jumpToLatestReply() {
        if (view === null) return
        const target = pickTargetRow(collectRows(view.column))
        if (target === null) return
        const scrollerRect = view.scroller.getBoundingClientRect()
        const targetRect = target.element.getBoundingClientRect()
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
      function JumpToLatestReply(props) {
        const t = typeof props.t === 'function'
          ? props.t
          : (key) => (EN[key] ?? key)
        const label = t('control.latestReplyTop')
        return h(
          React.Fragment,
          null,
          h('style', { 'data-plugin': PACKAGE_NAME }, CSS),
          h(
            'div',
            {
              className: 'dsh-jumptoanswer-root',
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
                style: { display: 'none' },
                'aria-label': label,
                title: label,
                onClick: jumpToLatestReply,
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
          }, JumpToLatestReply)),
          'jumptoanswer: overlay button',
        )
      }

      return { inject: ['slots', 'locale'], apply }
    },
  })
})()
