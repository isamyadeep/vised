import { useEffect, useRef, useState, type ReactNode } from 'react'

type BarState = { visible: boolean; size: number; offset: number }

const HIDDEN: BarState = { visible: false, size: 0, offset: 0 }
const MIN_THUMB = 28

function barMetrics(clientSize: number, scrollSize: number, scrollPos: number): BarState {
  if (scrollSize <= clientSize + 1 || clientSize <= 0) return HIDDEN
  const thumb = Math.max(MIN_THUMB, (clientSize / scrollSize) * clientSize)
  const travel = clientSize - thumb
  const maxScroll = scrollSize - clientSize
  const offset = maxScroll > 0 ? (scrollPos / maxScroll) * travel : 0
  return { visible: true, size: thumb, offset: Math.max(0, Math.min(travel, offset)) }
}

export function CustomScrollbars({ selector, children, className }: { selector: string; children: ReactNode; className?: string }) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const scrollerRef = useRef<HTMLElement | null>(null)
  const [h, setH] = useState<BarState>(HIDDEN)
  const [v, setV] = useState<BarState>(HIDDEN)

  useEffect(() => {
    const wrap = wrapRef.current
    if (!wrap) return

    let ro: ResizeObserver | null = null
    const measure = () => {
      const el = scrollerRef.current
      if (!el) return
      setH(barMetrics(el.clientWidth, el.scrollWidth, el.scrollLeft))
      setV(barMetrics(el.clientHeight, el.scrollHeight, el.scrollTop))
    }

    let observed: Element[] = []
    const attach = () => {
      const el = wrap.querySelector(selector) as HTMLElement | null
      if (!el) return
      if (el !== scrollerRef.current) {
        scrollerRef.current?.removeEventListener('scroll', measure)
        scrollerRef.current = el
        el.classList.add('csb-native-off')
        el.addEventListener('scroll', measure, { passive: true })
      }
      if (!ro) ro = new ResizeObserver(measure)
      const targets: Element[] = [el]
      for (const sel of ['.cm-content', '.cm-sizer', '.diff-code']) {
        const child = el.querySelector(sel) ?? (el.matches(sel) ? el : null)
        if (child) targets.push(child)
      }
      for (const o of observed) if (!targets.includes(o)) ro.unobserve(o)
      for (const t of targets) if (!observed.includes(t)) ro.observe(t)
      observed = targets
      measure()
    }

    attach()
    const mo = new MutationObserver(() => { attach(); measure() })
    mo.observe(wrap, { childList: true })
    const raf = requestAnimationFrame(attach)
    window.addEventListener('resize', measure)
    return () => {
      cancelAnimationFrame(raf)
      mo.disconnect()
      ro?.disconnect()
      window.removeEventListener('resize', measure)
      scrollerRef.current?.removeEventListener('scroll', measure)
    }
  }, [selector])

  const startDrag = (axis: 'h' | 'v') => (e: React.PointerEvent<HTMLDivElement>) => {
    const el = scrollerRef.current
    if (!el) return
    e.preventDefault()
    e.stopPropagation()
    const onTrack = (e.target as HTMLElement).classList.contains('csb-track')
    if (onTrack) {
      const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
      const pos = axis === 'h' ? e.clientX - rect.left : e.clientY - rect.top
      const clientSize = axis === 'h' ? el.clientWidth : el.clientHeight
      const scrollSize = axis === 'h' ? el.scrollWidth : el.scrollHeight
      const thumb = axis === 'h' ? h.size : v.size
      const offset = Math.max(0, Math.min(clientSize - thumb, pos - thumb / 2))
      const target = (offset / Math.max(1, clientSize - thumb)) * (scrollSize - clientSize)
      if (axis === 'h') el.scrollLeft = target
      else el.scrollTop = target
    }
    const startPos = axis === 'h' ? e.clientX : e.clientY
    const startScroll = axis === 'h' ? el.scrollLeft : el.scrollTop
    const clientSize = axis === 'h' ? el.clientWidth : el.clientHeight
    const scrollSize = axis === 'h' ? el.scrollWidth : el.scrollHeight
    const thumb = axis === 'h' ? h.size : v.size
    const travel = Math.max(1, clientSize - thumb)
    const maxScroll = Math.max(1, scrollSize - clientSize)
    const move = (ev: PointerEvent) => {
      const d = (axis === 'h' ? ev.clientX : ev.clientY) - startPos
      if (axis === 'h') el.scrollLeft = startScroll + (d / travel) * maxScroll
      else el.scrollTop = startScroll + (d / travel) * maxScroll
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      document.body.style.userSelect = ''
      document.body.style.cursor = ''
    }
    document.body.style.userSelect = 'none'
    document.body.style.cursor = 'grabbing'
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  return (
    <div className={'csb-wrap' + (className ? ' ' + className : '')} ref={wrapRef}>
      <div className="csb-body">{children}</div>
      {h.visible && (
        <div className="csb csb-h" onPointerDown={startDrag('h')} role="scrollbar" aria-orientation="horizontal">
          <div className="csb-track" />
          <div className="csb-thumb" style={{ width: h.size, transform: `translateX(${h.offset}px)` }} />
        </div>
      )}
      {v.visible && (
        <div className="csb csb-v" onPointerDown={startDrag('v')} role="scrollbar" aria-orientation="vertical">
          <div className="csb-track" />
          <div className="csb-thumb" style={{ height: v.size, transform: `translateY(${v.offset}px)` }} />
        </div>
      )}
    </div>
  )
}
