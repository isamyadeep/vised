import { useMemo, useRef } from 'react'
import { useStore } from '../state/store'
import { useDraft } from './ReactEditor'
import type { VNode } from '../core/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  decodeAttrEntities, parseComponentTag, resolveComponent, type ComponentProp,
} from '../core/components'

function PropInput({ prop, onCommit }: { prop: ComponentProp; onCommit: (v: string) => void }) {
  const pending = useStore((s) => s.pendingEdit !== null)
  const initial = decodeAttrEntities(prop.value)
  const [val, setVal] = useDraft(initial, pending)
  const skip = useRef(false)
  return (
    <Input
      size="sm"
      className="text-xs font-mono"
      value={val}
      spellCheck={false}
      title={`Edit the ${prop.name} prop at this use site`}
      onChange={(e) => setVal(e.target.value)}
      onBlur={(e) => {
        if (skip.current) { skip.current = false; return }
        if (e.target.value !== initial) onCommit(e.target.value)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
        if (e.key === 'Escape') {
          skip.current = true
          setVal(initial)
          ;(e.target as HTMLInputElement).blur()
        }
      }}
    />
  )
}

export function ComponentEditor({ vnode }: { vnode: VNode }) {
  const source = useStore((s) => s.source)
  const docKey = useStore((s) => s.docKey)
  const assets = useStore((s) => s.assets)
  const openDoc = useStore((s) => s.openDoc)
  const setComponentProp = useStore((s) => s.setComponentProp)

  const info = useMemo(() => parseComponentTag(source, vnode), [source, vnode])
  const resolved = useMemo(
    () => resolveComponent(source, docKey, vnode.rawTag, assets.keys()),
    [source, docKey, vnode.rawTag, assets],
  )
  if (!info) return null

  const editableProps = info.props.filter((p) => p.kind !== 'spread')
  const spreadProps = info.props.filter((p) => p.kind === 'spread')

  return (
    <div className="insp-section comp-editor">
      <div className="insp-heading">Component</div>
      {resolved ? (
        resolved.kind === 'package' ? (
          <div className="comp-file-row">
            <span>From package <code>{resolved.file}</code>. Package code is read-only in Vised.</span>
          </div>
        ) : (
          <div className="comp-file-row">
            <span>Defined in <code>{resolved.file}</code></span>
            {resolved.kind === 'astro' && resolved.key ? (
              <Button size="xs" variant="outline" onClick={() => void openDoc(resolved.key!)}>
                Open component
              </Button>
            ) : resolved.kind === 'react' ? (
              <span className="computed-hint">React file — click the rendered element in the live preview to edit its text or props.</span>
            ) : resolved.key ? (
              <span className="computed-hint">Not an Astro file — edit it in your code editor.</span>
            ) : (
              <span className="computed-hint">File not found in the opened folder.</span>
            )}
          </div>
        )
      ) : (
        <div className="comp-file-row">
          <span className="computed-hint">No import for <code>{vnode.rawTag}</code> in the frontmatter. It may be a global component.</span>
        </div>
      )}

      {editableProps.length === 0 && spreadProps.length === 0 && (
        <div className="computed-hint">No props at this use site.</div>
      )}

      {editableProps.map((p) => (
        <div className="comp-prop-row" key={`${p.name}:${p.loc.start}`}>
          <code className="comp-prop-name">{p.name}</code>
          {p.kind === 'string' ? (
            <PropInput prop={p} onCommit={(v) => setComponentProp(p.name, v)} />
          ) : p.kind === 'boolean' ? (
            <span className="comp-prop-note">Flag is set. Remove or change it in the source.</span>
          ) : (
            <span className="comp-prop-note">
              Comes from code (<code>{'{'}{p.value}{'}'}</code>). Edit it in the source.
            </span>
          )}
        </div>
      ))}
      {spreadProps.map((p) => (
        <div className="comp-prop-row" key={`spread:${p.loc.start}`}>
          <code className="comp-prop-name">{'{...}'}</code>
          <span className="comp-prop-note">Spread props come from code (<code>{'{'}{p.value}{'}'}</code>). Edit them in the source.</span>
        </div>
      ))}
      <div className="computed-hint">
        String props are written at this use site in {docKey ?? 'this file'}. Text inside the component
        that uses a prop changes when you edit the prop here.
      </div>
    </div>
  )
}
