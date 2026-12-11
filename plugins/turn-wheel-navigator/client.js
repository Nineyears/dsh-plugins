/**
 * A turn rail floating to the LEFT of the conversation.
 *
 * The shipped rail (`ui-chat` TurnNavigator) sits on the right and only reacts
 * to clicks. This bundle draws its own slim rail just left of the chat column:
 * wheel it to step Turn by Turn, click a tick to jump, hover for that Turn's
 * prompt. A jump lands on the reader's own prompt at the top of the transcript.
 *
 * Why it reads the host DOM: the rail has no slot of its own, so this plugin
 * mirrors the marks the host already publishes — `button[data-index]` with a
 * numbered `aria-label`, `aria-current` on the active one, and `data-chat-turn`
 * / `data-chat-flow-kind` on transcript rows — and drives the host's own
 * navigation by clicking those marks. History paging, anchoring and collapse
 * stay with the shipped implementation; this plugin only adds the gesture and
 * the left-hand surface. Those attributes are the contract, not the internals.
 */
window.__ModuleLoader__.load({
  id: 'dsh-turn-wheel-navigator',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    /** Host rail geometry, mirrored so a virtualized mark can be reached. */
    const HOST_STEP_PX = 10
    const HOST_RAIL_INSET_PX = 1
    /** Wheel travel that advances one Turn. */
    const WHEEL_STEP_PX = 40
    /** A single event this large is a discrete notch, not trackpad inertia. */
    const NOTCH_PX = 60
    /** Idle time that ends a trackpad gesture. */
    const GESTURE_IDLE_MS = 140
    /** Minimum gap between notches of one spin. */
    const NOTCH_INTERVAL_MS = 110
    /** Line- and page-mode wheel deltas, in pixels. */
    const LINE_PX = 16
    const PAGE_PX = 240
    /** The host's own landing offset for a turn row. */
    const LANDING_OFFSET_PX = 24
    /** How long a jump keeps re-asserting its landing while history pages in. */
    const SETTLE_MS = 1500
    const SETTLE_INTERVAL_MS = 32
    /** Gap between the chat column's left edge and the rail. */
    const RAIL_GAP_PX = 20
    const RAIL_WIDTH_PX = 18
    /** Below this much room beside the column the rail stays hidden. */
    const MIN_ROOM_PX = 26
    /** How long a host mark scrolled into range is given to render. */
    const MARK_WAIT_MS = 600
    /** How long a requested Turn keeps counting as the reader's position. */
    const PENDING_TTL_MS = 1200
    /** Poll interval while waiting for that mark. */
    const MARK_RETRY_MS = 16

    const STYLE = `
.dsh-twn {
  position: absolute;
  z-index: 21;
  display: flex;
  width: ${String(RAIL_WIDTH_PX)}px;
  pointer-events: auto;
  cursor: pointer;
}
.dsh-twn-inner {
  display: flex;
  flex-direction: column;
  justify-content: center;
  width: 100%;
  max-height: 100%;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: none;
  mask-image: linear-gradient(to bottom, transparent 0, #000 14px, #000 calc(100% - 14px), transparent 100%);
}
.dsh-twn-inner::-webkit-scrollbar { display: none; }
.dsh-twn-tick {
  position: relative;
  flex: 0 0 auto;
  height: 9px;
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  cursor: pointer;
}
.dsh-twn-tick::before {
  position: absolute;
  top: 50%;
  left: 0;
  width: 14px;
  height: 2px;
  border-radius: 2px;
  background: var(--dsw-alias-border-l4);
  content: '';
  transform: translateY(-50%) scaleX(0.55);
  transform-origin: left center;
  transition: transform 140ms ease, background-color 140ms ease;
}
.dsh-twn-tick[data-unloaded]::before { opacity: 0.55; transform: translateY(-50%) scaleX(0.3); }
.dsh-twn-tick[data-preview]::before {
  transform: translateY(-50%) scaleX(0.95);
  background: var(--dsw-alias-label-tertiary);
}
.dsh-twn-tick[data-active]::before {
  transform: translateY(-50%) scaleX(1);
  background: var(--dsw-alias-label-primary);
}
.dsh-twn-tick[data-busy]::before { animation: dsh-twn-busy 1s ease-in-out infinite; }
.dsh-twn-tick:focus-visible { outline: none; }
.dsh-twn-tick:focus-visible::before {
  transform: translateY(-50%) scaleX(1);
  background: var(--dsw-alias-state-business-primary, var(--dsw-alias-label-primary));
}
.dsh-twn-card {
  position: absolute;
  z-index: 22;
  box-sizing: border-box;
  width: 260px;
  max-height: 96px;
  overflow: hidden;
  padding: 8px 10px;
  border-radius: 10px;
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-layer-1);
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.16);
  pointer-events: none;
  animation: dsh-twn-enter 120ms ease-out;
}
.dsh-twn-card-prompt {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  font: var(--dsw-font-xs-strong-13, 600 13px/18px system-ui);
  word-break: break-word;
}
.dsh-twn-card-response {
  display: -webkit-box;
  margin-top: 3px;
  overflow: hidden;
  color: var(--dsw-alias-label-caption);
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  font: var(--dsw-font-xxs-12, 400 12px/17px system-ui);
  word-break: break-word;
}
@keyframes dsh-twn-enter { from { opacity: 0; transform: translateX(-4px); } to { opacity: 1; transform: none; } }
@keyframes dsh-twn-busy { 0%, 100% { opacity: 1; } 50% { opacity: 0.35; } }
@media (prefers-reduced-motion: reduce) {
  .dsh-twn-tick::before, .dsh-twn-card { transition: none; animation: none; }
}
`

    /** Collapse whitespace and cap a preview. */
    function clip(text, limit) {
      const flat = (text || '').replace(/\s+/g, ' ').trim()
      return flat.length > limit - 1 ? flat.slice(0, limit - 1).trimEnd() + '…' : flat
    }

    /** The transcript's scrollport. */
    function transcriptScroller() {
      return document.querySelector('[data-conversation-scroll]')
    }

    /** The element every overlay child is positioned against. */
    function overlayLayer() {
      return document.querySelector('[data-shell-overlay]')
    }

    /** The chat column, whose left edge the rail sits beside. */
    function chatColumn() {
      const scroller = transcriptScroller()
      return scroller === null ? null : scroller.querySelector('[data-chat-flow]')
    }

    /** The shipped rail's navigation element. */
    function hostRail() {
      for (const nav of document.querySelectorAll('nav[aria-label]')) {
        // Our own rail publishes marks too; only the shipped one is a host.
        if (nav.classList.contains('dsh-twn')) continue
        if (nav.querySelector('button[data-index]') !== null) return nav
      }
      return null
    }

    /** Turn number carried by a host mark's localized label. */
    function turnOfMark(mark) {
      const match = /(\d+)/.exec(mark.getAttribute('aria-label') ?? '')
      return match === null ? null : Number(match[1])
    }

    /** Whether a Turn currently has transcript rows, i.e. is inside the loaded window. */
    function isLoadedTurn(turn) {
      return document.querySelector('[data-chat-turn="' + String(turn) + '"]') !== null
    }

    /**
     * Every Turn the host knows. The virtual container's full height carries the
     * count; rendered marks carry exact Turn numbers and the active flag.
     */
    function readHostTurns() {
      const nav = hostRail()
      if (nav === null) return null
      const scroller = nav.firstElementChild
      const marksBox = nav.querySelector('button[data-index]')?.parentElement ?? null
      let count = 0
      if (marksBox !== null) {
        const height = Number.parseFloat(marksBox.style.height)
        if (Number.isFinite(height) && height > 0) {
          count = Math.max(0, Math.round((height - 2 * HOST_RAIL_INSET_PX) / HOST_STEP_PX))
        }
      }
      if (count === 0) count = nav.querySelectorAll('button[data-index]').length
      if (count < 2) return null
      const rendered = new Map()
      let active = null
      for (const mark of nav.querySelectorAll('button[data-index]')) {
        const turn = turnOfMark(mark)
        const index = Number(mark.getAttribute('data-index'))
        if (turn === null || !Number.isSafeInteger(index)) continue
        rendered.set(index, turn)
        if (mark.getAttribute('aria-current') === 'true') active = turn
      }
      return { nav, scroller, count, rendered, active }
    }

    /** The row carrying a Turn's own prompt. */
    function promptRow(turn) {
      const rows = document.querySelectorAll(
        '[data-chat-turn="' + String(turn) + '"][data-chat-flow-kind="user"]:not([hidden])',
      )
      return rows[0] instanceof HTMLElement ? rows[0] : null
    }

    /** Bounded previews for a Turn, read from its transcript rows. */
    function previewOf(turn) {
      const prompt = promptRow(turn)
      const rows = document.querySelectorAll(
        '[data-chat-turn="' + String(turn) + '"][data-chat-flow-kind="assistant-step"]:not([hidden])',
      )
      const response = rows[rows.length - 1]
      return {
        prompt: prompt === null ? '' : clip(prompt.textContent, 90),
        response: response instanceof HTMLElement ? clip(response.textContent, 150) : '',
      }
    }

    /** Distance between the prompt row and its landing offset; null when absent. */
    function promptDelta(turn) {
      const row = promptRow(turn)
      const scroller = transcriptScroller()
      if (row === null || scroller === null) return null
      return row.getBoundingClientRect().top - scroller.getBoundingClientRect().top - LANDING_OFFSET_PX
    }

    /** Put a Turn's prompt at the top of the transcript. */
    function alignPrompt(turn) {
      const delta = promptDelta(turn)
      const scroller = transcriptScroller()
      if (delta === null || scroller === null) return false
      if (Math.abs(delta) >= 2) scroller.scrollTop += delta
      return true
    }

    /**
     * Ask the shipped rail to load a Turn that is not in the transcript yet:
     * clicking its mark runs the host's own history paging and anchoring, which
     * this plugin does not reimplement. A virtualized mark is first scrolled
     * into the host rail's range and retried.
     * @param turn - Turn to page in.
     * @returns whether the host was asked.
     */
    function clickHostMark(turn) {
      const host = readHostTurns()
      if (host === null) return false
      const click = () => {
        for (const mark of host.nav.querySelectorAll('button[data-index]')) {
          if (turnOfMark(mark) !== turn) continue
          mark.click()
          return true
        }
        return false
      }
      if (click()) return true
      if (!(host.scroller instanceof HTMLElement)) return false
      // The mark is outside the host rail's virtual window: scroll the rail so
      // the window covers that Turn, then poll until React has rendered the
      // mark. A deadline rather than a fixed attempt count, because the rail
      // re-renders on its own scroll event, not on our write.
      const deadline = performance.now() + MARK_WAIT_MS
      const poll = () => {
        const current = readHostTurns()
        if (current === null) return
        for (const mark of current.nav.querySelectorAll('button[data-index]')) {
          if (turnOfMark(mark) !== turn) continue
          mark.click()
          return
        }
        const scroller = current.scroller
        if (!(scroller instanceof HTMLElement) || performance.now() > deadline) return
        const target = Math.max(0, (turn - 1) * HOST_STEP_PX + HOST_RAIL_INSET_PX - scroller.clientHeight / 2)
        if (Math.abs(scroller.scrollTop - target) > 1) scroller.scrollTop = target
        setTimeout(poll, MARK_RETRY_MS)
      }
      host.scroller.scrollTop = Math.max(
        0,
        (turn - 1) * HOST_STEP_PX + HOST_RAIL_INSET_PX - host.scroller.clientHeight / 2,
      )
      setTimeout(poll, MARK_RETRY_MS)
      return true
    }

    function TurnRail(props) {
      const t = props.t
      const [turns, setTurns] = React.useState([])
      const [activeTurn, setActiveTurn] = React.useState(null)
      const [previewTurn, setPreviewTurn] = React.useState(null)
      const [box, setBox] = React.useState({ visible: false, top: 0, left: 0, height: 0 })
      const railRef = React.useRef(null)
      const settleRef = React.useRef(null)
      /**
       * The Turn this plugin last asked for. Paging a deep Turn takes a moment
       * and the active mark keeps naming the old Turn until it lands, so a
       * second notch must step from the request, not from the stale mark —
       * otherwise two fast notches both resolve to the same neighbour.
       */
      const pendingRef = React.useRef(null)
      const wheelRef = React.useRef({ travel: 0, armed: true, idle: 0, lastNotchAt: 0, direction: 0 })

      const stopSettle = React.useCallback(() => {
        if (settleRef.current !== null) clearInterval(settleRef.current.timer)
        settleRef.current = null
      }, [])

      /**
       * Hold the prompt at the landing offset while history pages in or a fold
       * settles. A timer, not an animation frame: a background window throttles
       * frames to nothing.
       */
      const settleOn = React.useCallback((turn) => {
        stopSettle()
        const state = { timer: 0, stable: 0 }
        const deadline = performance.now() + SETTLE_MS
        state.timer = setInterval(() => {
          if (settleRef.current !== state) return
          alignPrompt(turn)
          const delta = promptDelta(turn)
          state.stable = delta !== null && Math.abs(delta) < 2 ? state.stable + 1 : 0
          if (state.stable >= 3 || performance.now() > deadline) {
            clearInterval(state.timer)
            settleRef.current = null
          }
        }, SETTLE_INTERVAL_MS)
        settleRef.current = state
      }, [stopSettle])

      /** Read the host rail, the transcript geometry, and place the rail beside the column. */
      const measure = React.useCallback(() => {
        const host = readHostTurns()
        const layer = overlayLayer()
        const scroller = transcriptScroller()
        const column = chatColumn()
        if (host === null || layer === null || scroller === null || column === null) {
          setBox(previous => (previous.visible ? { ...previous, visible: false } : previous))
          setTurns(previous => (previous.length === 0 ? previous : []))
          return
        }
        const layerRect = layer.getBoundingClientRect()
        const scrollerRect = scroller.getBoundingClientRect()
        const columnRect = column.getBoundingClientRect()
        const composer = scroller.querySelector('[data-composer-seat]')
        const composerHeight = composer === null ? 0 : composer.getBoundingClientRect().height
        const bandBottom = Math.min(scrollerRect.bottom, window.innerHeight - composerHeight)
        const bandHeight = Math.max(0, bandBottom - scrollerRect.top)
        const room = columnRect.left - scrollerRect.left - RAIL_GAP_PX
        const visible = room >= MIN_ROOM_PX && bandHeight > 140
        const height = Math.max(0, Math.min(bandHeight - 48, 420))
        const top = scrollerRect.top + (bandHeight - height) / 2
        const next = {
          visible,
          top: Math.max(8, top - layerRect.top),
          left: columnRect.left - RAIL_GAP_PX - RAIL_WIDTH_PX - layerRect.left,
          height,
        }
        setBox(previous => (previous.visible === next.visible
          && Math.abs(previous.top - next.top) < 1
          && Math.abs(previous.left - next.left) < 1
          && Math.abs(previous.height - next.height) < 1 ? previous : next))

        const list = []
        for (let index = 0; index < host.count; index++) {
          const turn = host.rendered.get(index) ?? index + 1
          list.push({ index, turn, loaded: isLoadedTurn(turn) })
        }
        setTurns(previous => {
          const same = previous.length === list.length
            && previous.every((item, at) => item.turn === list[at].turn && item.loaded === list[at].loaded)
          return same ? previous : list
        })

        let current = host.active
        if (current === null) {
          const top = scrollerRect.top + LANDING_OFFSET_PX
          for (const row of scroller.querySelectorAll('[data-chat-turn]:not([hidden]):not([hidden] *)')) {
            if (row.getBoundingClientRect().bottom <= top) continue
            const turn = Number(row.getAttribute('data-chat-turn'))
            if (Number.isSafeInteger(turn)) current = turn
            break
          }
        }
        setActiveTurn(previous => (previous === current ? previous : current))
      }, [])

      React.useEffect(() => {
        // A timer, not an animation frame: a background or occluded window
        // throttles frames, and the rail must keep following layout there.
        let pending = 0
        const schedule = () => {
          if (pending !== 0) return
          pending = setTimeout(() => {
            pending = 0
            measure()
          }, 16)
        }
        schedule()
        const scroller = transcriptScroller()
        scroller?.addEventListener('scroll', schedule, { passive: true })
        window.addEventListener('resize', schedule)
        const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule)
        if (observer !== null) {
          if (scroller !== null) observer.observe(scroller)
          const column = chatColumn()
          if (column !== null) observer.observe(column)
          const host = hostRail()
          if (host !== null) observer.observe(host)
        }
        return () => {
          if (pending !== 0) clearTimeout(pending)
          scroller?.removeEventListener('scroll', schedule)
          window.removeEventListener('resize', schedule)
          observer?.disconnect()
        }
      }, [measure])

      React.useEffect(() => () => { stopSettle() }, [stopSettle])

      /** Jump to a Turn and land on its prompt. */
      const jump = React.useCallback((turn) => {
        setPreviewTurn(turn)
        // A Turn already in the transcript is reached by scrolling it: that is
        // exact, synchronous, and independent of the host rail's virtual
        // window. Bootstrapping a jump through a mark click would queue a
        // render round-trip per step, and two fast notches could land out of
        // order.
        if (alignPrompt(turn)) {
          pendingRef.current = { turn, at: performance.now() }
          settleOn(turn)
          setActiveTurn(turn)
          return
        }
        // Otherwise the Turn is history the client has not loaded: ask the host
        // to page it in, then land when its rows appear.
        if (clickHostMark(turn)) {
          pendingRef.current = { turn, at: performance.now() }
          settleOn(turn)
        }
      }, [settleOn])

      const step = React.useCallback((direction) => {
        if (turns.length === 0) return
        const pending = pendingRef.current
        const fromTurn = pending !== null && performance.now() - pending.at < PENDING_TTL_MS
          ? pending.turn
          : activeTurn
        const found = fromTurn === null ? -1 : turns.findIndex(item => item.turn === fromTurn)
        const base = found < 0 ? 0 : found
        const next = Math.max(0, Math.min(turns.length - 1, base + direction))
        if (next === base) return
        const item = turns[next]
        if (item !== undefined) jump(item.turn)
      }, [activeTurn, jump, turns])

      React.useEffect(() => {
        const rail = railRef.current
        if (rail === null) return
        const state = wheelRef.current
        const onWheel = (event) => {
          if (event.ctrlKey || event.metaKey || event.deltaY === 0) return
          event.preventDefault()
          const scale = event.deltaMode === 1 ? LINE_PX : event.deltaMode === 2 ? PAGE_PX : 1
          const delta = event.deltaY * scale
          const direction = delta > 0 ? 1 : -1
          const now = performance.now()
          if (Math.abs(delta) >= NOTCH_PX) {
            if (direction === state.direction && now - state.lastNotchAt < NOTCH_INTERVAL_MS) return
            state.lastNotchAt = now
            state.direction = direction
            state.travel = 0
            state.armed = true
            step(direction)
            return
          }
          clearTimeout(state.idle)
          state.idle = setTimeout(() => {
            state.armed = true
            state.travel = 0
          }, GESTURE_IDLE_MS)
          if (!state.armed) return
          if (state.travel !== 0 && Math.sign(state.travel) !== Math.sign(delta)) state.travel = 0
          state.travel += delta
          if (Math.abs(state.travel) < WHEEL_STEP_PX) return
          state.travel = 0
          state.armed = false
          step(direction)
        }
        rail.addEventListener('wheel', onWheel, { passive: false })
        return () => {
          clearTimeout(state.idle)
          rail.removeEventListener('wheel', onWheel)
        }
      }, [step])

      // Keep the active tick inside the rail's own viewport.
      React.useEffect(() => {
        const rail = railRef.current
        if (rail === null || activeTurn === null) return
        const tick = rail.querySelector('[data-turn="' + String(activeTurn) + '"]')
        if (tick instanceof HTMLElement) tick.scrollIntoView({ block: 'nearest' })
      }, [activeTurn])

      if (!box.visible || turns.length < 2) return null
      const previewIndex = previewTurn === null ? -1 : turns.findIndex(item => item.turn === previewTurn)
      const previewItem = previewIndex < 0 ? undefined : turns[previewIndex]
      const previewText = previewItem === undefined ? null : previewOf(previewItem.turn)
      const ticks = turns.map(item => h('button', {
        key: item.turn,
        type: 'button',
        className: 'dsh-twn-tick',
        'data-index': String(item.index),
        'data-turn': String(item.turn),
        'data-active': item.turn === activeTurn ? '' : undefined,
        'data-unloaded': item.loaded ? undefined : '',
        'data-preview': item.turn === previewTurn ? '' : undefined,
        'aria-label': t(item.loaded ? 'jump' : 'jumpLoad', { turn: item.turn }),
        'aria-current': item.turn === activeTurn ? 'true' : undefined,
        onPointerEnter: () => { setPreviewTurn(item.turn) },
        onFocus: () => { setPreviewTurn(item.turn) },
        onBlur: () => { setPreviewTurn(null) },
        onClick: () => { jump(item.turn) },
      }))
      const children = [h('div', { key: 'rail', className: 'dsh-twn-inner' }, ticks)]
      if (previewItem !== undefined && previewText !== null) {
        const center = (previewIndex + 0.5) * 9
        const top = Math.max(0, Math.min(Math.max(0, box.height - 96), center - 48))
        children.push(h('div', {
          key: 'card',
          className: 'dsh-twn-card',
          role: 'tooltip',
          style: { top: top + 'px', left: -260 - 8 + 'px' },
        },
        h('div', { className: 'dsh-twn-card-prompt' },
          previewText.prompt === '' ? t('turn', { turn: previewItem.turn }) : previewText.prompt),
        previewText.response === '' ? null
          : h('div', { className: 'dsh-twn-card-response' }, previewText.response)))
      }
      // `display: contents` keeps this wrapper out of the box tree: the overlay
      // layer restores pointer events on its direct children, and a full-width
      // box here would swallow clicks meant for the app underneath.
      return h('div', { key: 'host', style: { display: 'contents' } },
        h('style', { dangerouslySetInnerHTML: { __html: STYLE } }),
        h('nav', {
          ref: railRef,
          className: 'dsh-twn',
          'aria-label': t('label'),
          style: { top: box.top + 'px', left: box.left + 'px', height: box.height + 'px' },
          onPointerLeave: () => { setPreviewTurn(null) },
        }, children))
    }

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register('dsh-turn-wheel-navigator', 'en', {
        label: 'Turn navigation',
        jump: 'Jump to turn {turn}',
        jumpLoad: 'Load and jump to turn {turn}',
        turn: 'Turn {turn}',
      }), 'turn-wheel-navigator: english dictionary')

      ctx.effect(() => ctx.locale.register('dsh-turn-wheel-navigator', 'zh', {
        label: '轮次导航',
        jump: '跳转到第 {turn} 轮',
        jumpLoad: '加载并跳转到第 {turn} 轮',
        turn: '第 {turn} 轮',
      }), 'turn-wheel-navigator: chinese dictionary')

      // A bound translate function, not a dictionary: `t(key, params)`.
      const t = ctx.locale.bind('dsh-turn-wheel-navigator')

      ctx.effect(() => ctx.slots.inject('shell.overlay', () => ctx.slots.register({
        name: 'shell.overlay',
        id: 'turn-wheel-navigator.rail',
        order: 60,
        inject: () => ({ t }),
      }, TurnRail)), 'turn-wheel-navigator: left rail')
    }

    return {
      inject: ['slots', 'locale'],
      apply,
    }
  },
})
