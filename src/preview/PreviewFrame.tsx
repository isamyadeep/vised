import { useEffect, useMemo, useRef, useState } from 'react'
import { useStore, resolveSelected } from '../state/store'
import { buildPreviewDoc } from '../core/preview'
import { OVERLAY_JS } from './injected'
import { resolveAssetUrl, docDirOf } from '../core/fsio'
import { sourceMarkOf } from '../core/dev'
import { SegmentedControl, SegmentedControlItem } from '@/components/ui/segmented-control'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Plug, Unplug } from 'lucide-react'

const VIEWPORTS: { id: string; label: string; width: number | null }[] = [
  { id: 'fit', label: 'Fit', width: null },
  { id: 'wide', label: '1440', width: 1440 },
  { id: 'desktop', label: '1280', width: 1280 },
  { id: 'tablet', label: '768', width: 768 },
  { id: 'mobile', label: '375', width: 375 },
]

function originOf(url: string | null): string {
  if (!url) return '*'
  try { return new URL(url).origin } catch { return '*' }
}

const MIN_FRAME_HEIGHT = 320
const MAX_FRAME_HEIGHT = 60000
const ZOOM_STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2]

export function PreviewFrame() {
  const source = useStore((s) => s.source)
  const pendingEdit = useStore((s) => s.pendingEdit)
  const previewSource = pendingEdit ? pendingEdit.source : source
  const kind = useStore((s) => s.kind)
  const hasDoc = useStore((s) => s.parsed !== null)
  const epoch = useStore((s) => s.iframeEpoch)
  const viewport = useStore((s) => s.viewport)
  const selected = useStore((s) => s.selected)
  const assetUrls = useStore((s) => s.assetUrls)
  const docKey = useStore((s) => s.docKey)
  const select = useStore((s) => s.select)
  const setComputed = useStore((s) => s.setComputed)
  const setViewport = useStore((s) => s.setViewport)
  const devUrl = useStore((s) => s.devUrl)
  const devLive = useStore((s) => s.devLive)
  const connectDev = useStore((s) => s.connectDev)
  const disconnectDev = useStore((s) => s.disconnectDev)
  const [devOpen, setDevOpen] = useState(false)
  const [devInput, setDevInput] = useState('http://localhost:4321')
  const [devBusy, setDevBusy] = useState(false)

  const iframeRef = useRef<HTMLIFrameElement>(null)
  const liveIframeRef = useRef<HTMLIFrameElement>(null)
  const canvasAreaRef = useRef<HTMLDivElement>(null)
  const canvasFrameRef = useRef<HTMLDivElement>(null)
  const readyRef = useRef(false)
  const [readyCount, setReadyCount] = useState(0)
  const [docHeight, setDocHeight] = useState<number | null>(null)
  const [widthDraft, setWidthDraft] = useState<string | null>(null)
  const [zoom, setZoom] = useState(1)
  const zoomRef = useRef(1)
  zoomRef.current = zoom

  const doc = useMemo(() => {
    if (!hasDoc) return ''
    const st = useStore.getState()
    const dir = docDirOf(st.docKey)
    const assetMap: Record<string, string> = {}
    for (const [key, url] of st.assetUrls) assetMap[key] = url
    return buildPreviewDoc(previewSource, kind, (url) => {
      const key = resolveAssetUrl(st.assets, dir, url)
      return key ? st.assetUrls.get(key) ?? null : null
    }, OVERLAY_JS, assetMap, dir)
  }, [previewSource, kind, hasDoc, assetUrls, docKey])

  useEffect(() => {
    const area = canvasAreaRef.current
    const applyFit = () => {
      if (typeof viewport !== 'number') {
        setZoom(1)
        return
      }
      if (!area) return
      const avail = area.clientWidth - 28
      const fit = avail > 0 ? Math.min(1, avail / viewport) : 1
      setZoom(Math.max(ZOOM_STEPS[0], Math.round(fit * 100) / 100))
    }
    applyFit()
    if (!area) return
    const ro = new ResizeObserver(applyFit)
    ro.observe(area)
    return () => ro.disconnect()
  }, [viewport])

  const zoomIn = () => setZoom((z) => ZOOM_STEPS.find((s) => s > z + 0.001) ?? z)
  const zoomOut = () => setZoom((z) => [...ZOOM_STEPS].reverse().find((s) => s < z - 0.001) ?? z)

  const lastSyncedRef = useRef<string | null | undefined>(undefined)
  const reloadedRef = useRef(true)
  useEffect(() => {
    const st = useStore.getState()
    if (st.devUrl) {
      if (!devLive) return
      const win = liveIframeRef.current?.contentWindow
      if (!win) return
      const node = st.parsed && st.selected ? resolveSelected(st.parsed, st.selected) : null
      const mark = node ? sourceMarkOf(st.docKey, st.fileName, st.source, node) : null
      try {
        win.postMessage({ type: 'vised:dev-sync', src: mark }, originOf(devUrl))
      } catch {
      }
      return
    }
    if (!readyRef.current) return
    const win = iframeRef.current?.contentWindow
    if (!win) return
    const key = selected ? selected.join('/') : null
    if (key === lastSyncedRef.current) return
    lastSyncedRef.current = key
    try {
      if (selected) {
        const fromCanvas = useStore.getState().selectOrigin === 'canvas'
        const afterReload = reloadedRef.current
        reloadedRef.current = false
        win.postMessage({ type: 'vised:selectPath', path: selected, scroll: !fromCanvas && !afterReload }, '*')
        win.postMessage({ type: 'vised:computed' }, '*')
      } else {
        reloadedRef.current = false
        win.postMessage({ type: 'vised:deselect' }, '*')
        setComputed(null)
      }
    } catch {
    }
  }, [selected, readyCount, devLive, devUrl, setComputed])

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const m = e.data
      if (!m || typeof m.type !== 'string' || m.type.indexOf('vised:') !== 0) return
      const iframeWin = iframeRef.current?.contentWindow
      const liveWin = liveIframeRef.current?.contentWindow
      const fromLive = !!liveWin && e.source === liveWin
      if (fromLive) {
        switch (m.type) {
          case 'vised:dev-ready':
            useStore.getState().setDevLive(true)
            break
          case 'vised:dev-select':
            useStore.getState().handleDevSelect(m)
            break
          case 'vised:dev-computed':
            useStore.getState().handleDevComputed(m)
            break
          case 'vised:dev-classes':
            useStore.getState().setTailwindClasses(m.classes, m.packages)
            break
        }
        return
      }
      if (!iframeWin || e.source !== iframeWin) return
      if (!readyRef.current) {
        readyRef.current = true
        setReadyCount((n) => n + 1)
        iframeWin?.postMessage({ type: 'vised:init', kind: useStore.getState().kind }, '*')
      }
      switch (m.type) {
        case 'vised:ready':
          break
        case 'vised:select':
          select(m.path as number[], 'canvas')
          break
        case 'vised:text':
          useStore.getState().patchTextContent(m.path as number[], String(m.text ?? ''))
          break
        case 'vised:mixed':
          useStore.getState().setStatus('Mixed content — each text piece is editable in the Inspector (Text Content).')
          break
        case 'vised:expr':
          select(m.path as number[], 'canvas')
          useStore.getState().setStatus('This text uses code (an Astro expression). Vised will not overwrite code with plain text.')
          break
        case 'vised:computed': {
          const cur = useStore.getState().selected
          const respPath = m.path as number[] | null | undefined
          const matches = (!cur && !respPath) || (!!cur && !!respPath && cur.join('/') === respPath.join('/'))
          if (matches) setComputed({ inline: m.inline ?? '', styles: m.computed ?? null, ctx: m.ctx })
          break
        }
        case 'vised:docsize':
          setDocHeight(Math.min(Math.max(Math.round(m.height ?? 0), MIN_FRAME_HEIGHT), MAX_FRAME_HEIGHT))
          break
        case 'vised:scrollto': {
          const area = canvasAreaRef.current
          const frame = canvasFrameRef.current
          if (area && frame) {
            const areaRect = area.getBoundingClientRect()
            const frameRect = frame.getBoundingClientRect()
            const zoomed = useStore.getState().viewport === 'fit' ? 1 : zoomRef.current
            const target = area.scrollTop + (frameRect.top - areaRect.top) + (m.top ?? 0) * zoomed - 28
            area.scrollTo({ top: Math.max(0, target), behavior: 'smooth' })
          }
          break
        }
      }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [select, setComputed])

  const width = viewport === 'fit' ? null : viewport
  const scaled = width !== null
  const frameStyle: React.CSSProperties = {
    ...(width ? { width } : {}),
    ...(docHeight ? { height: docHeight } : {}),
    ...(scaled ? { transform: `scale(${zoom})`, transformOrigin: 'top left' } : {}),
  }
  const outerStyle: React.CSSProperties | undefined = scaled
    ? { width: width * zoom, height: docHeight ? docHeight * zoom : undefined }
    : undefined

  const onLiveLoad = () => {
    window.setTimeout(() => {
      const st = useStore.getState()
      if (st.devUrl === devUrl && !st.devLive) {
        st.setStatus('Live site loaded, but the Vised plugin is not active on this page, so clicks will not select elements. See "Connect dev server" for setup.')
      }
    }, 2500)
  }

  return (
    <div className="preview-pane">
      <div className="preview-toolbar">
        <span className="pane-title">Preview</span>
        {devUrl ? (
          <>
            <span
              className={'dev-badge' + (devLive ? ' live' : '')}
              title={devLive
                ? 'Live preview — the Vised plugin is active'
                : 'Live page loaded — source selection needs the Vised plugin'}
            >
              <span className="dev-dot" />{devUrl.replace(/^https?:\/\//, '')}
            </span>
            <Button size="xs" variant="outline" onClick={disconnectDev} title="Go back to the static preview">
              <Unplug />Disconnect
            </Button>
          </>
        ) : (
          <Button
            size="xs"
            variant="outline"
            onClick={() => setDevOpen(true)}
            title="Show the site from your own dev server in the preview"
          >
            <Plug />Connect dev server
          </Button>
        )}
        <span className="spacer" />
        <SegmentedControl size="sm">
          {VIEWPORTS.map((v) => (
            <SegmentedControlItem
              key={v.id}
              data-checked={(viewport === 'fit' && v.width === null) || viewport === v.width ? '' : undefined}
              onClick={() => setViewport(v.width === null ? 'fit' : v.width)}
            >
              {v.label}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
        {typeof viewport === 'number' && (
          <input
            className="custom-width"
            type="text"
            inputMode="numeric"
            aria-label="Viewport width in pixels"
            value={widthDraft ?? String(viewport)}
            onFocus={(e) => {
              setWidthDraft(String(viewport))
              e.currentTarget.select()
            }}
            onChange={(e) => {
              const raw = e.target.value.replace(/\D/g, '').slice(0, 4)
              setWidthDraft(raw)
              const n = Number(raw)
              if (n >= 240 && n <= 3840) setViewport(n)
            }}
            onBlur={() => setWidthDraft(null)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === 'Escape') {
                setWidthDraft(null)
                e.currentTarget.blur()
              }
            }}
            title="Viewport width in pixels (240 to 3840). Type a number, then press Enter."
          />
        )}
        {typeof viewport === 'number' && (
          <div className="zoom-group" role="group" aria-label="Preview zoom">
            <button
              type="button"
              className="zoom-btn"
              onClick={zoomOut}
              disabled={zoom <= ZOOM_STEPS[0]}
              title="Zoom out"
              aria-label="Zoom out"
            >
              −
            </button>
            <button type="button" className="zoom-val" onClick={() => setZoom(1)} title="Reset zoom to 100%">
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              className="zoom-btn"
              onClick={zoomIn}
              disabled={zoom >= ZOOM_STEPS[ZOOM_STEPS.length - 1]}
              title="Zoom in"
              aria-label="Zoom in"
            >
              +
            </button>
          </div>
        )}
      </div>
      <div className={'canvas-area' + (devUrl ? ' live' : '')} ref={canvasAreaRef}>
        {devUrl ? (
          <div
            className="canvas-outer live"
            style={scaled ? { width: width * zoom, margin: '0 auto' } : undefined}
          >
            <div
              className="canvas-frame live"
              style={{
                width: width ?? '100%',
                ...(scaled ? { transform: `scale(${zoom})`, transformOrigin: 'top left' } : {}),
              }}
            >
              <iframe
                key={devUrl}
                ref={liveIframeRef}
                title="live preview"
                className="live-iframe"
                src={devUrl + '/'}
                sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals"
                onLoad={onLiveLoad}
              />
            </div>
          </div>
        ) : (
          <div className="canvas-outer" style={outerStyle}>
            <div className="canvas-frame" ref={canvasFrameRef} style={frameStyle}>
              <iframe
                key={epoch}
                ref={iframeRef}
                title="preview"
                className="preview-iframe"
                srcDoc={doc}
                sandbox="allow-scripts allow-forms allow-modals allow-popups"
                onLoad={() => {
                  readyRef.current = false
                  reloadedRef.current = true
                  lastSyncedRef.current = undefined
                }}
              />
            </div>
          </div>
        )}
      </div>

      <Dialog open={devOpen} onOpenChange={setDevOpen}>
        <DialogContent className="dev-dialog">
          <DialogHeader>
            <DialogTitle>Connect dev server</DialogTitle>
            <DialogDescription>
              Start your own dev server, then enter its local URL. Vised shows the live site in the preview.
              It does not start the server or change your project.
            </DialogDescription>
          </DialogHeader>
          <form
            className="dev-form"
            onSubmit={(e) => {
              e.preventDefault()
              if (devBusy) return
              setDevBusy(true)
              void connectDev(devInput).finally(() => {
                setDevBusy(false)
                if (useStore.getState().devUrl) setDevOpen(false)
              })
            }}
          >
            <label htmlFor="dev-url">Dev server URL</label>
            <div className="dev-url-row">
              <Input
                id="dev-url"
                size="sm"
                value={devInput}
                spellCheck={false}
                placeholder="http://localhost:4321"
                onChange={(e) => setDevInput(e.target.value)}
              />
              <Button type="submit" size="sm" disabled={devBusy}>{devBusy ? 'Checking…' : 'Connect'}</Button>
            </div>
          </form>
          <div className="dev-steps">
            <div className="dev-steps-title">To select elements in the live preview</div>
            <p>The page must load the Vised plugin. The plugin runs only in dev.</p>
            <ol>
              <li>
                <a href={`${import.meta.env.BASE_URL}vised-dev.mjs`} download>Download vised-dev.mjs</a> and put it in your project folder.
              </li>
              <li>
                Add it to <code>astro.config.mjs</code>:
                <pre>{`import { defineConfig } from 'astro/config'
import vised from './vised-dev.mjs'

export default defineConfig({
  vite: { plugins: [vised()] },
})`}</pre>
              </li>
              <li>Restart your dev server, then connect again.</li>
            </ol>
            <p className="computed-hint">
              Works with Astro 4 to 7. For a plain Vite project, add the same plugin to <code>vite.config.js</code>.
              Without the plugin you can still view the live site, but clicks will not select elements.
            </p>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
