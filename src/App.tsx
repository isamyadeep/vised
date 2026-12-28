import { useCallback, useEffect, useRef, useState } from 'react'
import { useStore } from './state/store'
import { Toolbar } from './panels/Toolbar'
import { DomTree } from './panels/DomTree'
import { CodePanel } from './panels/CodePanel'
import { Inspector } from './panels/Inspector'
import { PreviewFrame } from './preview/PreviewFrame'
import { ChangesChip } from './panels/ChangesChip'
import { supportsFSA } from './core/fsio'
import { describeHit } from './core/components'
import { TooltipProvider } from '@/components/ui/tooltip'
import { Button } from '@/components/ui/button'
import { BrandMark } from '@/components/Logo'

function Welcome() {
  const loadDemo = useStore((s) => s.loadDemo)
  const loadFolder = useStore((s) => s.loadFolder)
  const loadFile = useStore((s) => s.loadFile)
  return (
    <div className="welcome">
      <h1 className="welcome-logo"><BrandMark size={44} />vised</h1>
      <p>A local visual editor for existing HTML &amp; Astro files.<br />
        Nothing leaves your machine — edits are written straight back to disk.</p>
      <div className="welcome-actions">
        <Button size="lg" onClick={loadFolder}>Open Folder</Button>
        <Button size="lg" variant="outline" onClick={loadFile}>Open File</Button>
        <Button size="lg" variant="ghost" onClick={loadDemo}>Try the Demo</Button>
      </div>
      <p className="welcome-hint">…or drag a folder / HTML file anywhere into this window.</p>
    </div>
  )
}

function usePanelWidth(storageKey: string, initial: number, min: number, max: number) {
  const [width, setWidth] = useState(() => {
    const saved = Number(localStorage.getItem(storageKey))
    return Number.isFinite(saved) && saved > 0 ? Math.min(max, Math.max(min, saved)) : initial
  })
  useEffect(() => {
    try { localStorage.setItem(storageKey, String(Math.round(width))) } catch {}
  }, [storageKey, width])
  const setClamped = useCallback((w: number) => setWidth(Math.min(max, Math.max(min, w))), [min, max])
  return [width, setClamped] as const
}

export function App() {
  const hasDoc = useStore((s) => s.parsed !== null)
  const viewMode = useStore((s) => s.viewMode)
  const status = useStore((s) => s.status)
  const fileName = useStore((s) => s.fileName)
  const kind = useStore((s) => s.kind)
  const astroVersion = useStore((s) => s.astroVersion)
  const unclosed = useStore((s) => s.unclosed)
  const componentHit = useStore((s) => s.componentHit)
  const tailwind = useStore((s) => s.tailwind)
  const pendingEdit = useStore((s) => s.pendingEdit)
  const pendingAsset = useStore((s) => s.pendingAsset)
  const fileHandle = useStore((s) => s.fileHandle)
  const dirty = useStore((s) => s.dirty)
  const histIndex = useStore((s) => s.histIndex)
  const histLabel = useStore((s) => s.history[s.histIndex]?.label ?? '')
  const loadDrop = useStore((s) => s.loadDrop)
  const loadDemo = useStore((s) => s.loadDemo)
  const [dragOver, setDragOver] = useState(false)
  const [leftW, setLeftW] = usePanelWidth('vised:left-panel-width', 218, 170, 480)
  const [rightW, setRightW] = usePanelWidth('vised:right-panel-width', 296, 250, 560)
  const gridRef = useRef<HTMLElement>(null)

  const startResize = (side: 'left' | 'right') => (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault()
    const grid = gridRef.current
    if (!grid) return
    const rect = grid.getBoundingClientRect()
    const move = (ev: PointerEvent) => {
      if (side === 'left') setLeftW(ev.clientX - rect.left)
      else setRightW(rect.right - ev.clientX)
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  useEffect(() => {
    if (new URLSearchParams(location.search).has('demo')) loadDemo()
    else useStore.getState().restoreSession()
  }, [loadDemo])

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null
    type Snapshot = ReturnType<typeof useStore.getState>
    const relevant = (s: Snapshot, p: Snapshot) =>
      s.source !== p.source || s.assets !== p.assets || s.assetRoots !== p.assetRoots ||
      s.fileName !== p.fileName || s.docKey !== p.docKey || s.viewMode !== p.viewMode ||
      s.viewport !== p.viewport || s.fileHandle !== p.fileHandle || s.dirHandle !== p.dirHandle ||
      s.dirty !== p.dirty
    const unsub = useStore.subscribe((s, p) => {
      if (!relevant(s, p)) return
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => useStore.getState().persistSession(), 600)
    })
    const flush = () => {
      if (timer) clearTimeout(timer)
      if (useStore.getState().parsed || useStore.getState().fileName) saveSessionSnapshot()
    }
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      flush()
      if (useStore.getState().dirty) {
        e.preventDefault()
        e.returnValue = ''
      }
    }
    const saveSessionSnapshot = () => useStore.getState().persistSession()
    const onVisibility = () => { if (document.visibilityState === 'hidden') flush() }
    window.addEventListener('beforeunload', onBeforeUnload)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      unsub()
      if (timer) clearTimeout(timer)
      window.removeEventListener('beforeunload', onBeforeUnload)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null
      const typing = !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)
      const st = useStore.getState()

      if (e.key === 'Delete' && !typing && st.selected) {
        e.preventDefault()
        st.deleteNode()
        return
      }
      const mod = e.ctrlKey || e.metaKey
      if (mod && !typing && st.selected && (e.key === 'c' || e.key === 'v')) {
        e.preventDefault()
        if (e.key === 'c') st.copyNode()
        else st.pasteNode()
        return
      }
      if (!mod) return
      const k = e.key.toLowerCase()
      if (k === 's') { e.preventDefault(); useStore.getState().save() }
      else if (typing) return
      else if (k === 'z' && !e.shiftKey) { e.preventDefault(); useStore.getState().undo() }
      else if ((k === 'z' && e.shiftKey) || k === 'y') { e.preventDefault(); useStore.getState().redo() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    const onDragOver = (e: DragEvent) => { e.preventDefault(); setDragOver(true) }
    const onDragLeave = (e: DragEvent) => { if (e.relatedTarget === null) setDragOver(false) }
    const onDrop = (e: DragEvent) => {
      e.preventDefault()
      setDragOver(false)
      if (e.dataTransfer) loadDrop(e.dataTransfer)
    }
    window.addEventListener('dragover', onDragOver)
    window.addEventListener('dragleave', onDragLeave)
    window.addEventListener('drop', onDrop)
    return () => {
      window.removeEventListener('dragover', onDragOver)
      window.removeEventListener('dragleave', onDragLeave)
      window.removeEventListener('drop', onDrop)
    }
  }, [loadDrop])

  return (
    <TooltipProvider delay={200}>
      <div className="app">
        <Toolbar />
        {!supportsFSA && (
          <div className="banner warn">
            This browser lacks the File System Access API. Use Edge or Chrome on Windows 11 for
            open/save from disk — or load a file by dragging it in and use Export ZIP.
          </div>
        )}
        {hasDoc && kind === 'astro' && unclosed.length > 0 && (
          <div className="banner warn">
            Unclosed tag{unclosed.length === 1 ? '' : 's'} in this .astro file:{' '}
            {unclosed.slice(0, 3).map((u) => `<${u.tag}> line ${u.line}`).join(', ')}
            {unclosed.length > 3 ? ` and ${unclosed.length - 3} more` : ''}. Astro 7 treats unclosed tags as
            errors. Vised will not auto-close them — add the closing tags in the code.
          </div>
        )}
        {hasDoc && componentHit && (
          <div className="banner info comp-hit">
            <span className="comp-hit-text">
              {describeHit(componentHit)}
              {componentHit.snippet && (
                <>
                  {' '}<code className="comp-hit-snippet">{componentHit.snippet}</code>
                </>
              )}
            </span>
            {componentHit.useSite && (
              <Button
                size="xs"
                variant="outline"
                onClick={() => useStore.getState().select(componentHit.useSite!)}
                title="Select the component use site in this file, then edit the prop value"
              >
                Edit at use site{componentHit.useCount > 1 ? ` (1 of ${componentHit.useCount})` : ''}
              </Button>
            )}
            {componentHit.kind === 'astro' && componentHit.key && (
              <Button size="xs" variant="outline" onClick={() => void useStore.getState().openDoc(componentHit.key!)}>
                Open component
              </Button>
            )}
            <Button size="xs" variant="ghost" onClick={() => useStore.getState().dismissComponentHit()}>
              Dismiss
            </Button>
          </div>
        )}
        {hasDoc ? (
          <main
            ref={gridRef}
            className={'workspace mode-' + viewMode}
            style={{ '--left-w': leftW + 'px', '--right-w': rightW + 'px' } as React.CSSProperties}
          >
            <div className="panel-left"><DomTree /></div>
            {viewMode !== 'preview' && <div className="panel-code"><CodePanel /></div>}
            {viewMode !== 'code' && <div className="panel-preview"><PreviewFrame /></div>}
            <div className="panel-right"><Inspector /></div>
            <div className="col-resizer left" onPointerDown={startResize('left')} title="Drag to resize the sidebar" />
            <div className="col-resizer right" onPointerDown={startResize('right')} title="Drag to resize the inspector" />
          </main>
        ) : (
          <main className="workspace-empty"><Welcome /></main>
        )}
        {hasDoc && <ChangesChip />}
        <footer className="status-bar">
          <span className="status-file">{fileName ?? 'no document'}</span>
          {dirty && <span className="status-dirty">● unsaved</span>}
          <span className="status-history">{histLabel ? `history: ${histLabel}` : ''}</span>
          {astroVersion && (
            <span className="status-astro" title={`Astro ${astroVersion.version} (from package.json)`}>
              Astro {astroVersion.version}
            </span>
          )}
          {tailwind && hasDoc && (
            <span className="status-astro" title={`Tailwind detected (${tailwind.version})${tailwind.source ? ' in ' + tailwind.source : ''}. Style edits write classes, not inline styles.`}>
              Tailwind{tailwind.version !== 'unknown' ? ' ' + tailwind.version : ''}
            </span>
          )}
          <span className="spacer" />
          <span className="status-msg">{status}</span>
        </footer>
        {dragOver && (
          <div className="drop-overlay">
            <div>Drop folder or HTML/Astro file to open</div>
          </div>
        )}
      </div>
    </TooltipProvider>
  )
}
