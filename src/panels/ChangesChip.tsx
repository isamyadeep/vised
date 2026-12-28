import { useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '../state/store'
import { lineDiff } from '../core/diff'
import { Button } from '@/components/ui/button'
import { Check, ChevronRight, FileDiff, X } from 'lucide-react'

export function ChangesChip() {
  const pendingEdit = useStore((s) => s.pendingEdit)
  const pendingEdits = useStore((s) => s.pendingEdits)
  const pendingAsset = useStore((s) => s.pendingAsset)
  const source = useStore((s) => s.source)
  const fileName = useStore((s) => s.fileName)
  const fileHandle = useStore((s) => s.fileHandle)
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  const items = useMemo(() => {
    if (pendingEdits.length) {
      let prev = source
      return pendingEdits.map((e) => {
        const d = lineDiff(prev, e.source)
        prev = e.source
        return { label: e.label, added: d.added, removed: d.removed, line: d.firstLine }
      })
    }
    if (pendingAsset) return [{ label: pendingAsset.label, added: 1, removed: 1, line: null }]
    return null
  }, [pendingEdits, pendingAsset, source])

  const stats = useMemo(() => {
    if (!items) return null
    return { added: items.reduce((n, i) => n + i.added, 0), removed: items.reduce((n, i) => n + i.removed, 0) }
  }, [items])

  useEffect(() => {
    if (!pendingEdit && !pendingAsset) setOpen(false)
  }, [pendingEdit, pendingAsset])

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener('mousedown', onDown)
    return () => window.removeEventListener('mousedown', onDown)
  }, [open])

  if (!stats || !items) return null

  const target = pendingEdit ? (fileName ?? 'document') : pendingAsset!.key
  const count = items.length
  const apply = () => {
    if (pendingEdit) useStore.getState().applyPending()
    else void useStore.getState().applyPendingAsset()
    setOpen(false)
  }
  const cancel = () => {
    if (pendingEdit) useStore.getState().cancelPending()
    else useStore.getState().cancelPendingAsset()
    setOpen(false)
  }
  const viewDiff = () => {
    if (!pendingEdit) return
    setOpen(false)
    useStore.getState().openDiff()
  }

  return (
    <div className="changes-chip-wrap" ref={ref}>
      {open && (
        <div className="changes-pop" role="dialog" aria-label="Pending changes">
          <div className="changes-pop-head">
            <span>Pending changes</span>
            {pendingEdit && (
              <button type="button" className="changes-view-all" onClick={viewDiff}>
                View diff <ChevronRight size={13} />
              </button>
            )}
          </div>
          {items.map((it, i) => (
            <button
              key={i}
              type="button"
              className="changes-row"
              onClick={viewDiff}
              disabled={!pendingEdit}
              title={pendingEdit ? 'Open the source diff' : undefined}
            >
              <FileDiff size={14} className="changes-icon" />
              <span className="changes-file">{target}</span>
              <span className="changes-label">{it.label}{it.line ? ` · line ${it.line}` : ''}</span>
              <span className="changes-stat add">+{it.added}</span>
              <span className="changes-stat del">−{it.removed}</span>
            </button>
          ))}
          <div className="changes-actions">
            <Button size="sm" variant="outline" onClick={apply}>
              <Check />
              {pendingEdit && fileHandle ? 'Apply & save' : 'Apply change'}
            </Button>
            <Button size="sm" variant="outline" onClick={cancel}>
              <X />
              Cancel
            </Button>
          </div>
        </div>
      )}
      <button
        type="button"
        className="changes-pill"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        title="Show pending changes"
      >
        <FileDiff size={14} />
        <span>{count} pending change{count === 1 ? '' : 's'}</span>
        <span className="changes-stat add">+{stats.added}</span>
        <span className="changes-stat del">−{stats.removed}</span>
      </button>
    </div>
  )
}
