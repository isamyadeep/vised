import { useEffect, useRef, useState } from 'react'
import { useStore } from '../state/store'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { ThemedSelect } from '@/components/ThemedSelect'
import { useStyleEngine } from './Typography'
import { docDirOf, resolveAssetUrl } from '../core/fsio'
import { isDynamicClassValue, mapStyleToClass } from '../core/tailwind'
import type { VNode } from '../core/types'

async function naturalDims(file: File): Promise<{ w: number; h: number } | null> {
  try {
    if (typeof createImageBitmap === "function") {
      const bmp = await createImageBitmap(file)
      const dims = { w: bmp.width, h: bmp.height }
      if (typeof (bmp as any).close === "function") (bmp as any).close()
      if (dims.w > 0 && dims.h > 0) return dims
    }
  } catch {
  }
  return await new Promise((resolve) => {
    const url = URL.createObjectURL(file)
    const im = new Image()
    im.onload = () => { resolve(im.naturalWidth ? { w: im.naturalWidth, h: im.naturalHeight } : null); URL.revokeObjectURL(url) }
    im.onerror = () => { resolve(null); URL.revokeObjectURL(url) }
    im.src = url
  })
}

const IMAGE_RE = /\.(png|jpe?g|gif|svg|webp|avif)$/i

const FIT_OPTIONS = [
  { value: 'fill', label: 'Fill' },
  { value: 'contain', label: 'Contain' },
  { value: 'cover', label: 'Cover' },
  { value: 'none', label: 'None' },
  { value: 'scale-down', label: 'Scale down' },
]

function useApplyStyle(vnode: VNode) {
  const setAttr = useStore((s) => s.setAttr)
  const tailwind = useStore((s) => s.tailwind)
  const packageClasses = useStore((s) => s.packageClasses)
  const setStatus = useStore((s) => s.setStatus)
  const style = useStyleEngine(vnode)
  const classAttr = vnode.attrs.find((a) => a.name === 'class')?.value ?? ''
  const dynamicClass = isDynamicClassValue(classAttr)
  const classList = dynamicClass ? [] : classAttr.trim().split(/\s+/).filter(Boolean)
  const pkgUsed = classList.filter((c) => packageClasses[c])
  return (prop: string, v: string | null) => {
    if (pkgUsed.length) {
      setStatus(`Style from package: this element uses ${pkgUsed.map((c) => '`' + c + '` from ' + packageClasses[c]).join(', ')}. Vised offers no inline override; edit the class in the source.`)
      return
    }
    if (tailwind) {
      if (dynamicClass) { setStatus('Dynamic class: this class comes from code. Vised cannot change it.'); return }
      const m = mapStyleToClass(prop, v, classList)
      if (!m.ok) { setStatus(m.reason); return }
      if (m.added || m.removed.length) setAttr('class', m.tokens.join(' ') || null)
      else setStatus('Tailwind: no matching class to change.')
      return
    }
    setAttr('style', style.set(prop, v))
  }
}

function ValueField({ label, value, placeholder, onCommit }: { label: string; value: string; placeholder?: string; onCommit: (v: string | null) => void }) {
  const [draft, setDraft] = useState(value)
  useEffect(() => { setDraft(value) }, [value])
  const commit = () => {
    const v = draft.trim()
    if (v === value) return
    onCommit(v === '' ? null : v)
  }
  return (
    <label className="img-field">
      <span className="typo-label">{label}</span>
      <Input
        size="sm"
        className="text-xs font-mono"
        value={draft}
        placeholder={placeholder}
        spellCheck={false}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
      />
    </label>
  )
}

export function ImageEditor({ vnode }: { vnode: VNode }) {
  const assets = useStore((s) => s.assets)
  const assetUrls = useStore((s) => s.assetUrls)
  const docKey = useStore((s) => s.docKey)
  const computed = useStore((s) => s.computed)
  const fileRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(false)
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null)
  const applyStyle = useApplyStyle(vnode)
  const style = useStyleEngine(vnode)

  const dir = docDirOf(docKey)
  const src = vnode.attrs.find((a) => a.name === 'src')?.value ?? ''
  const curKey = resolveAssetUrl(assets, dir, src)
  const curUrl = curKey ? assetUrls.get(curKey) ?? null : null
  const rel = (key: string) => (dir && key.startsWith(dir) ? key.slice(dir.length) : key)
  const options = [...assets.keys()].filter((k) => IMAGE_RE.test(k))

  const computedStyles = computed?.styles ?? {}
  const valueOf = (prop: string) => style.get(prop) ?? computedStyles[prop] ?? ''

  const use = (key: string) => {
    useStore.getState().setAttr('src', rel(key))
    setOpen(false)
  }

  const pick = async (file: File | undefined) => {
    if (!file) return
    setBusy(true)
    try {
      const dims = await naturalDims(file)
      const next = await useStore.getState().replaceImage(file, dims)
      if (next && !dims) useStore.getState().setAttr('src', next)
    } catch (e: any) {
      useStore.getState().setStatus(`Replace image failed: ${e?.message ?? e}`)
    } finally {
      setBusy(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  return (
    <div className="insp-section img-editor">
      <div className="insp-heading">Image</div>
      {curUrl ? (
        <div className="img-editor-cur">
          <img src={curUrl} alt="" onLoad={(e) => setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} />
        </div>
      ) : (
        <div className="img-editor-cur empty">{src ? `No image file found for “${src}”.` : 'This image has no src.'}</div>
      )}
      <div className="img-editor-actions">
        <Button size="xs" variant="outline" onClick={() => fileRef.current?.click()} disabled={busy}>
          Replace image…
        </Button>
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => void pick(e.target.files?.[0])} />
      </div>

      {options.length > 0 && (
        <div className="img-editor-pick">
          <div className="img-editor-hint">Or pick from this project</div>
          <div className="img-editor-grid">
            {options.slice(0, 3).map((key) => (
              <button
                type="button"
                key={key}
                className={'img-editor-thumb' + (key === curKey ? ' on' : '')}
                title={key}
                onClick={() => use(key)}
              >
                <img src={assetUrls.get(key) ?? ''} alt="" />
              </button>
            ))}
            {options.length > 3 && (
              <button type="button" className="img-editor-thumb more" title="Show all images" onClick={() => setOpen(true)}>
                <span>+{options.length - 3}</span>
                <em>more</em>
              </button>
            )}
          </div>
        </div>
      )}

      {natural && (
        <div className="img-editor-hint">{'Natural ' + natural.w + ' × ' + natural.h + ' px'}</div>
      )}
      <div className="img-controls">
        <div className="img-row">
          <span className="typo-label">Fit</span>
          <ThemedSelect
            className="w-full"
            value={valueOf('object-fit') || 'fill'}
            options={FIT_OPTIONS}
            onChange={(v) => applyStyle('object-fit', v)}
          />
        </div>
        <div className="img-row two">
          <ValueField label="Width" value={style.get('width') ?? ''} placeholder="auto" onCommit={(v) => applyStyle('width', v)} />
          <ValueField label="Height" value={style.get('height') ?? ''} placeholder="auto" onCommit={(v) => applyStyle('height', v)} />
        </div>
        <div className="img-row two">
          <ValueField label="Radius" value={style.get('border-radius') ?? ''} placeholder="0" onCommit={(v) => applyStyle('border-radius', v)} />
          <ValueField label="Opacity" value={style.get('opacity') ?? ''} placeholder="1" onCommit={(v) => applyStyle('opacity', v)} />
        </div>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="img-picker-dialog">
          <DialogHeader>
            <DialogTitle>Choose an image</DialogTitle>
            <DialogDescription>
              {options.length} image{options.length === 1 ? '' : 's'} in this project. Picking one sets the src attribute.
            </DialogDescription>
          </DialogHeader>
          <div className="img-picker-grid">
            {options.map((key) => (
              <button
                type="button"
                key={key}
                className={'img-picker-item' + (key === curKey ? ' on' : '')}
                title={key}
                onClick={() => use(key)}
              >
                <img src={assetUrls.get(key) ?? ''} alt="" />
                <span>{key.split('/').pop()}</span>
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
