import { useEffect, useRef, useState } from 'react'
import { useStore } from '../state/store'
import { Input } from '@/components/ui/input'
import { decodeAttrEntities } from '../core/components'
import type { JsxProp } from '../core/react'

export function useDraft(initial: string, pending: boolean): [string, (value: string) => void] {
  const [val, setVal] = useState(initial)
  const prevPending = useRef(pending)
  useEffect(() => { setVal(initial) }, [initial])
  useEffect(() => {
    if (prevPending.current && !pending) setVal(initial)
    prevPending.current = pending
  }, [pending, initial])
  return [val, setVal]
}

function PropInput({ prop, onCommit }: { prop: JsxProp; onCommit: (v: string) => void }) {
  const pending = useStore((s) => s.pendingAsset !== null)
  const initial = decodeAttrEntities(prop.value)
  const [val, setVal] = useDraft(initial, pending)
  const skip = useRef(false)
  return (
    <Input
      size="sm"
      className="text-xs font-mono"
      value={val}
      spellCheck={false}
      title={`Edit the ${prop.name} prop in the React file`}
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

export function ReactEditor() {
  const hit = useStore((s) => s.componentHit)
  const pending = useStore((s) => s.pendingAsset !== null)
  const setReactText = useStore((s) => s.setReactText)
  const setReactProp = useStore((s) => s.setReactProp)
  const initialText = hit?.jsx?.text != null ? decodeAttrEntities(hit.jsx.text) : ''
  const [textDraft, setTextDraft] = useDraft(initialText, pending)
  const skipText = useRef(false)
  if (!hit || hit.kind !== 'react' || !hit.key) return null
  const jsx = hit.jsx
  const name = hit.file.split('/').pop() ?? hit.file
  const at = hit.line !== null ? `${name}:${hit.line}` : name

  return (
    <div className="insp-section react-editor">
      <div className="insp-heading">React Element</div>
      <div className="comp-file-row">
        <span>
          <code>&lt;{hit.tag ?? (jsx?.tag ?? 'element')}&gt;</code> in <code>{at}</code>
        </span>
      </div>
      {!jsx ? (
        <div className="computed-hint">
          Vised shows this line read-only. The element could not be parsed from the React file.
        </div>
      ) : (
        <>
          <div className="comp-prop-row">
            <code className="comp-prop-name">text</code>
            {jsx.text !== null ? (
              <Input
                size="sm"
                className="text-xs"
                value={textDraft}
                spellCheck={false}
                title="Edit the text written in the React file"
                onChange={(e) => setTextDraft(e.target.value)}
                onBlur={(e) => {
                  if (skipText.current) { skipText.current = false; return }
                  if (e.target.value !== initialText) void setReactText(e.target.value)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
                  if (e.key === 'Escape') {
                    skipText.current = true
                    setTextDraft(initialText)
                    ;(e.target as HTMLInputElement).blur()
                  }
                }}
              />
            ) : jsx.exprText ? (
              <span className="comp-prop-note">
                Comes from code (<code>{jsx.exprText}</code>). Edit it in the source file.
              </span>
            ) : (
              <span className="comp-prop-note">No plain text in this element. Its children are elements or code.</span>
            )}
          </div>
          {jsx.props.map((p) => (
            <div className="comp-prop-row" key={`${p.name}:${p.loc.start}`}>
              <code className="comp-prop-name">{p.kind === 'spread' ? '{...}' : p.name}</code>
              {p.kind === 'string' ? (
                <PropInput prop={p} onCommit={(v) => void setReactProp(p.name, v)} />
              ) : p.kind === 'boolean' ? (
                <span className="comp-prop-note">Flag is set. Change it in the source file.</span>
              ) : (
                <span className="comp-prop-note">
                  Comes from code (<code>{'{'}{p.value}{'}'}</code>). Edit it in the source file.
                </span>
              )}
            </div>
          ))}
          <div className="computed-hint">
            Edits change <code>{hit.key}</code>. Apply the pending change, then Vised saves the file
            to the project folder and the live preview reloads it.
          </div>
        </>
      )}
    </div>
  )
}
