import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronsUpDown } from 'lucide-react'
import { cn } from '@/lib/utils'
import { selectTriggerVariants } from '@/components/ui/select'

export interface ThemedOption {
  value: string
  label: string
}

export interface ThemedOptionGroup {
  label: string
  options: ThemedOption[]
}

interface PopupPos {
  left: number
  top?: number
  bottom?: number
  width: number
  maxHeight: number
}

const EDGE = 8
const GAP = 4

export function ThemedSelect({
  value,
  options,
  groups,
  onChange,
  className,
  placeholder,
}: {
  value: string
  options: ThemedOption[]
  groups?: ThemedOptionGroup[]
  onChange: (value: string) => void
  className?: string
  placeholder?: string
}) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<PopupPos | null>(null)
  const [active, setActive] = useState(0)
  const rootRef = useRef<HTMLDivElement>(null)
  const btnRef = useRef<HTMLButtonElement>(null)
  const popupRef = useRef<HTMLDivElement>(null)

  const all = useMemo(() => [...options, ...(groups?.flatMap((g) => g.options) ?? [])], [options, groups])
  const groupCount = groups?.length ?? 0
  const current = all.find((o) => o.value === value)
  const label = current?.label ?? placeholder ?? '(none)'
  const selectedIndex = all.findIndex((o) => o.value === value)

  const place = () => {
    const btn = btnRef.current
    if (!btn) return
    const r = btn.getBoundingClientRect()
    const vw = window.innerWidth
    const vh = window.innerHeight
    const width = Math.min(Math.max(r.width, 160), vw - EDGE * 2)
    const left = Math.min(Math.max(EDGE, r.left), Math.max(EDGE, vw - width - EDGE))
    const estHeight = Math.min(all.length * 28 + groupCount * 24 + 10, 288)
    const below = vh - r.bottom - GAP - EDGE
    const above = r.top - GAP - EDGE
    const up = below < estHeight && above > below
    const maxHeight = Math.max(96, Math.min(288, up ? above : below))
    setPos(
      up
        ? { left, bottom: vh - r.top + GAP, width, maxHeight }
        : { left, top: r.bottom + GAP, width, maxHeight },
    )
  }

  useLayoutEffect(() => {
    if (open) place()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  useEffect(() => {
    if (!open) return
    const onDocDown = (e: MouseEvent) => {
      const t = e.target as Node
      if (rootRef.current?.contains(t) || popupRef.current?.contains(t)) return
      setOpen(false)
    }
    const onScroll = (e: Event) => {
      if (e.target === popupRef.current) return
      setOpen(false)
    }
    const onResize = () => setOpen(false)
    document.addEventListener('mousedown', onDocDown, true)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onResize)
    return () => {
      document.removeEventListener('mousedown', onDocDown, true)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onResize)
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    const p = popupRef.current
    const el = p?.querySelectorAll('[data-slot="select-item"]')[active] as HTMLElement | undefined
    if (!p || !el) return
    if (el.offsetTop < p.scrollTop) p.scrollTop = el.offsetTop
    else if (el.offsetTop + el.offsetHeight > p.scrollTop + p.clientHeight) {
      p.scrollTop = el.offsetTop + el.offsetHeight - p.clientHeight
    }
  }, [open, active, pos])

  const openList = () => {
    setActive(selectedIndex >= 0 ? selectedIndex : 0)
    setOpen(true)
  }

  const close = (focusTrigger = false) => {
    setOpen(false)
    if (focusTrigger) btnRef.current?.focus()
  }

  const pick = (v: string) => {
    onChange(v)
    close(true)
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        openList()
      } else if (e.key === 'Escape') {
        close()
      }
      return
    }
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault()
        setActive((i) => (all.length ? (i + 1) % all.length : 0))
        break
      case 'ArrowUp':
        e.preventDefault()
        setActive((i) => (all.length ? (i - 1 + all.length) % all.length : 0))
        break
      case 'Home':
        e.preventDefault()
        setActive(0)
        break
      case 'End':
        e.preventDefault()
        setActive(Math.max(0, all.length - 1))
        break
      case 'Enter':
      case ' ':
        e.preventDefault()
        if (all[active]) pick(all[active].value)
        break
      case 'Escape':
        e.preventDefault()
        close(true)
        break
      case 'Tab':
        close()
        break
    }
  }

  let itemIndex = -1
  const renderItems = (opts: ThemedOption[]) =>
    opts.map((o) => {
      itemIndex += 1
      const idx = itemIndex
      return (
        <button
          key={o.value || '__empty__'}
          type="button"
          role="option"
          aria-selected={o.value === value}
          data-slot="select-item"
          data-active={idx === active ? '' : undefined}
          className={cn(
            'flex w-full items-center gap-2 rounded-sm px-2 py-1 text-left text-xs cursor-pointer',
            'hover:bg-accent hover:text-accent-foreground',
            idx === active && 'bg-accent text-accent-foreground',
            o.value === value && 'font-medium',
          )}
          onMouseEnter={() => setActive(idx)}
          onClick={() => pick(o.value)}
        >
          <span className="w-3 flex-shrink-0 text-foreground">{o.value === value ? '✓' : ''}</span>
          <span className="min-w-0 flex-1 truncate">{o.label}</span>
        </button>
      )
    })

  return (
    <div ref={rootRef} className={cn('relative', className)} onKeyDown={onKeyDown}>
      <button
        ref={btnRef}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        data-slot="select-trigger"
        className={cn(selectTriggerVariants({ size: 'sm' }), 'min-w-0 w-full text-xs', open && 'border-ring ring-[3px] ring-ring/24')}
        onClick={() => (open ? close() : openList())}
      >
        <span className={cn('flex-1 truncate text-left', !current && 'text-muted-foreground')}>{current ? current.label : label}</span>
        <ChevronsUpDown size={13} className="opacity-80 flex-shrink-0" />
      </button>
      {open &&
        pos &&
        createPortal(
          <div
            ref={popupRef}
            role="listbox"
            data-slot="select-popup"
            style={{
              position: 'fixed',
              left: pos.left,
              top: pos.top,
              bottom: pos.bottom,
              width: pos.width,
              maxHeight: pos.maxHeight,
            }}
            className="z-[1000] overflow-y-auto rounded-lg border bg-popover p-1 text-foreground shadow-lg"
          >
            {renderItems(options)}
            {groups?.map((g) => (
              <div key={g.label} role="group" aria-label={g.label}>
                <div className="px-2 py-1.5 font-medium text-muted-foreground text-[10px] uppercase tracking-wide">{g.label}</div>
                {renderItems(g.options)}
              </div>
            ))}
          </div>,
          document.body,
        )}
    </div>
  )
}
