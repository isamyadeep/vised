import { useEffect, useMemo, useState } from 'react'
import { useStore, resolveSelected } from '../state/store'
import type { VAttr, VNode } from '../core/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip'
import { ScrollArea } from '@/components/ui/scroll-area'
import { ArrowUp, ArrowDown, Copy, CopyPlus, ClipboardPaste, Trash2, Heading1, AlignLeft, Square, Layers, List, Image, Link, MousePointerClick, Eye, EyeOff } from 'lucide-react'
import type { InsertPresetId, InsertPosition } from '../state/store'
import { Typography, useStyleEngine } from './Typography'
import { ComponentEditor } from './ComponentEditor'
import { ReactEditor } from './ReactEditor'
import { ThemeEditor } from './ThemeEditor'
import { ImageEditor } from './ImageEditor'
import { ThemedSelect } from '@/components/ThemedSelect'
import { hasExpressionInRange } from '../core/astro'
import { isVoidTag } from '../core/parse'
import { isDynamicClassValue, mapStyleToClass } from '../core/tailwind'
import { scanBraces } from '../core/components'

function IconTip({ tip, onClick, danger, children }: {
  tip: string
  onClick: () => void
  danger?: boolean
  children: React.ReactNode
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            size="icon-sm"
            variant="ghost"
            className={danger ? 'hover:text-destructive' : undefined}
            onClick={onClick}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{tip}</TooltipContent>
    </Tooltip>
  )
}

const INSERT_BUTTONS: { id: InsertPresetId; icon: typeof Heading1; label: string }[] = [
  { id: 'heading', icon: Heading1, label: 'Heading' },
  { id: 'text', icon: AlignLeft, label: 'Paragraph' },
  { id: 'box', icon: Square, label: 'Box' },
  { id: 'section', icon: Layers, label: 'Section' },
  { id: 'list', icon: List, label: 'List' },
  { id: 'image', icon: Image, label: 'Image' },
  { id: 'link', icon: Link, label: 'Link' },
  { id: 'button', icon: MousePointerClick, label: 'Button' },
]

function StyleEditor({ inline }: { inline: string }) {
  const setAttr = useStore((s) => s.setAttr)
  const [text, setText] = useState(inline)
  useEffect(() => setText(inline), [inline])

  const commit = () => {
    const normalized = text.trim()
    setAttr('style', normalized || null)
  }

  return (
    <div className="insp-section">
      <div className="insp-heading">Inline Style</div>
      <Textarea
        className="style-editor"
        value={text}
        spellCheck={false}
        placeholder={'color: red;\npadding: 8px;'}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); commit() } }}
      />
    </div>
  )
}

function ClassEditor({ classes, rawExpr }: { classes: string; rawExpr: string }) {
  const setAttr = useStore((s) => s.setAttr)
  const tailwind = useStore((s) => s.tailwind)
  const twClasses = useStore((s) => s.tailwindClasses)
  const packageClasses = useStore((s) => s.packageClasses)
  const [draft, setDraft] = useState('')
  const dynamic = isDynamicClassValue(classes) || isDynamicClassValue(rawExpr)
  const list = !dynamic && classes.trim() ? classes.trim().split(/\s+/) : []
  const fromPackages = list.filter((c) => packageClasses[c])

  const commitList = (next: string[]) => {
    const joined = next.join(' ')
    setAttr('class', joined || null)
  }
  const shown = (rawExpr || classes).trim()
  const short = shown.length > 44 ? shown.slice(0, 44) + '…' : shown

  return (
    <div className="insp-section">
      <div className="insp-heading">Classes</div>
      {dynamic ? (
        <div className="insp-note">
          Dynamic class — built from code (<code>{short}</code>). Vised cannot map or change it.
        </div>
      ) : (
        <>
          <div className="chips">
            {list.map((c, i) => (
              <span className="class-chip" key={i}>
                {c}
                <button className="chip-x" title="Remove class" onClick={() => commitList(list.filter((_, j) => j !== i))}>×</button>
              </span>
            ))}
          </div>
          <form
            className="add-class"
            onSubmit={(e) => {
              e.preventDefault()
              const val = draft.trim()
              if (val && !list.includes(val)) commitList([...list, val])
              setDraft('')
            }}
          >
            <Input
              size="sm"
              className="text-xs"
              value={draft}
              placeholder="add class…"
              list={tailwind && twClasses.length ? 'vised-tw-classes' : undefined}
              onChange={(e) => setDraft(e.target.value)}
            />
            {tailwind && twClasses.length > 0 && (
              <datalist id="vised-tw-classes">
                {twClasses.slice(0, 400).map((c) => <option key={c} value={c} />)}
              </datalist>
            )}
          </form>
          {fromPackages.length > 0 && (
            <div className="insp-note">
              Style from package: {fromPackages.map((c, i) => (
                <span key={c}>{i > 0 ? ', ' : ''}<code>{c}</code> from <code>{packageClasses[c]}</code></span>
              ))}. Vised offers no inline override for it.
            </div>
          )}
          {tailwind && (
            <div className="computed-hint">
              {twClasses.length > 0
                ? `${twClasses.length} class names read from the page's generated CSS.`
                : 'Connect the dev server to read the generated class list, or type a class name.'}
            </div>
          )}
        </>
      )}
    </div>
  )
}

function AttrTable({ attrs }: { attrs: VAttr[] }) {
  const setAllAttrs = useStore((s) => s.setAllAttrs)
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [newName, setNewName] = useState('')

  useEffect(() => {
    setDrafts((prev) => {
      let changed = false
      const next: Record<string, string> = {}
      for (const a of attrs) {
        const d = prev[a.name]
        if (d === undefined) continue
        if (d === a.value) { changed = true; continue }
        next[a.name] = d
      }
      if (Object.keys(prev).length !== Object.keys(next).length) changed = true
      return changed ? next : prev
    })
  }, [attrs])

  const commit = (name: string, value: string) => {
    setAllAttrs(attrs.map((a) => (a.name === name ? { name: a.name, value } : a)))
  }
  const rename = (oldName: string, newName: string) => {
    newName = newName.trim()
    if (!newName || newName === oldName) return
    if (attrs.some((a) => a.name === newName)) return
    setAllAttrs(attrs.map((a) => (a.name === oldName ? { name: newName, value: a.value } : a)))
  }
  const remove = (name: string) => setAllAttrs(attrs.filter((a) => a.name !== name))

  return (
    <div className="insp-section">
      <div className="insp-heading">Attributes</div>
      <table className="attr-table">
        <tbody>
          {attrs.map((a) => (
            <tr key={a.name}>
              <td className="attr-name">
                <Input
                  size="sm" className="text-xs"
                  defaultValue={a.name}
                  spellCheck={false}
                  onBlur={(e) => rename(a.name, e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
                />
              </td>
              <td className="attr-value">
                <Input
                  key={a.name}
                  size="sm" className="text-xs"
                  value={drafts[a.name] ?? a.value}
                  spellCheck={false}
                  onChange={(e) => setDrafts({ ...drafts, [a.name]: e.target.value })}
                  onBlur={() => { if (drafts[a.name] !== undefined && drafts[a.name] !== a.value) commit(a.name, drafts[a.name]) }}
                  onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
                />
              </td>
              <td className="attr-del">
                <button className="chip-x" title="Remove attribute" onClick={() => remove(a.name)}>×</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <form
        className="add-attr"
        onSubmit={(e) => {
          e.preventDefault()
          const n = newName.trim()
          if (n && !attrs.some((a) => a.name === n)) setAllAttrs([...attrs, { name: n, value: '' }])
          setNewName('')
        }}
      >
        <Input size="sm" className="text-xs" value={newName} placeholder="new attribute name…" onChange={(e) => setNewName(e.target.value)} />
      </form>
    </div>
  )
}

const TYPOGRAPHY_PROPS = new Set([
  'color', 'font-size', 'font-weight', 'font-family', 'line-height',
  'letter-spacing', 'text-align', 'text-transform', 'text-wrap',
])

function ComputedStyles({ vnode }: { vnode: VNode }) {
  const computed = useStore((s) => s.computed)
  const setAttr = useStore((s) => s.setAttr)
  const tailwind = useStore((s) => s.tailwind)
  const setStatus = useStore((s) => s.setStatus)
  const packageClasses = useStore((s) => s.packageClasses)
  const engine = useStyleEngine(vnode)
  const [editing, setEditing] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const classAttr = vnode.attrs.find((a) => a.name === 'class')?.value ?? ''
  const classList = classAttr.trim().split(/\s+/).filter(Boolean)
  const pkgUsed = classList.filter((c) => packageClasses[c])

  const rows = computed?.styles ? Object.entries(computed.styles).filter(([k]) => !TYPOGRAPHY_PROPS.has(k)) : []
  if (rows.length === 0) {
    return (
      <div className="insp-section">
        <div className="insp-heading">Computed Styles</div>
        <div className="computed-hint">Select a different element or reload to refresh.</div>
      </div>
    )
  }

  const commit = (prop: string) => {
    const v = draft.trim()
    if (!tailwind && pkgUsed.length) {
      setStatus(`Style from package: this element uses ${pkgUsed.map((c) => '`' + c + '` from ' + packageClasses[c]).join(', ')}. Vised offers no inline override; edit the class in the source.`)
      setEditing(null)
      return
    }
    if (tailwind) {
      if (isDynamicClassValue(classAttr)) {
        setStatus('Dynamic class: this class comes from code. Edit it in the source.')
        setEditing(null)
        return
      }
      const m = mapStyleToClass(prop, v === '' ? null : v, classList)
      if (!m.ok) { setStatus(m.reason); setEditing(null); return }
      if (m.added || m.removed.length) {
        setAttr('class', m.tokens.join(' ') || null)
      } else {
        setStatus('Tailwind: no matching class to change.')
      }
      setEditing(null)
      return
    }
    const cssText = engine.set(prop, v === '' ? null : v)
    setAttr('style', cssText)
    setEditing(null)
  }
  const startEdit = (prop: string, current: string) => { setEditing(prop); setDraft(current) }

  return (
    <div className="insp-section">
      <div className="insp-heading">
        {tailwind ? 'Computed Styles — click a value to set a class' : 'Computed Styles — click a value to override'}
      </div>
      <div className="computed-list editable">
        {rows.map(([k, v]) => {
          const inline = engine.get(k)
          const overridden = inline !== undefined && inline !== ''
          const display = overridden ? inline : v
          return (
            <div className="computed-row" key={k}>
              <span className="computed-key" title={k}>{k}</span>
              {editing === k ? (
                <input
                  autoFocus
                  className="computed-input"
                  value={draft}
                  spellCheck={false}
                  onChange={(e) => setDraft(e.target.value)}
                  onBlur={() => commit(k)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
                    if (e.key === 'Escape') setEditing(null)
                  }}
                />
              ) : (
                <button
                  type="button"
                  className={'computed-val' + (overridden ? ' overridden' : '')}
                  title={overridden ? `${inline} (inline override — click to edit, empty to reset)` : 'Click to override'}
                  onClick={() => startEdit(k, inline ?? v)}
                >
                  {overridden && <span className="override-dot" />}
                  {display}
                </button>
              )}
            </div>
          )
        })}
      </div>
      <div className="computed-hint">
        {tailwind
          ? 'Values write Tailwind classes (for example p-[8px]) on the selected element. No inline styles are written. Clear a value to remove its class.'
          : 'Values apply as inline styles. Clear a value to fall back to the stylesheet.'}
      </div>
    </div>
  )
}

export function Inspector() {
  const parsed = useStore((s) => s.parsed)
  const selected = useStore((s) => s.selected)
  const computed = useStore((s) => s.computed)
  const setTextContent = useStore((s) => s.setTextContent)
  const setTextChild = useStore((s) => s.setTextChild)
  const deleteNode = useStore((s) => s.deleteNode)
  const duplicateNode = useStore((s) => s.duplicateNode)
  const moveNode = useStore((s) => s.moveNode)
  const copyNode = useStore((s) => s.copyNode)
  const pasteNode = useStore((s) => s.pasteNode)
  const insertElement = useStore((s) => s.insertElement)
  const insertPosition = useStore((s) => s.insertPosition)
  const setInsertPosition = useStore((s) => s.setInsertPosition)
  const renameTag = useStore((s) => s.renameTag)
  const toggleHidden = useStore((s) => s.toggleHidden)
  const source = useStore((s) => s.source)
  const astroMarks = useStore((s) => s.astroMarks)
  const astroExprs = useStore((s) => s.astroExprs)
  const tailwind = useStore((s) => s.tailwind)
  const docKey = useStore((s) => s.docKey)
  const componentHit = useStore((s) => s.componentHit)

  const vnode = useMemo(() => resolveSelected(parsed, selected), [parsed, selected])
  const rawClassExpr = useMemo(() => {
    if (!vnode || vnode.kind !== 'element') return ''
    const raw = source.slice(vnode.startTagStart, vnode.startTagEnd)
    const m = /\bclass\s*=\s*\{/.exec(raw)
    if (!m) return ''
    const abs = vnode.startTagStart + m.index + m[0].length - 1
    return source.slice(abs, scanBraces(source, abs))
  }, [source, vnode])

  if (!parsed) return <aside className="inspector empty-hint">No document.</aside>
  if (!vnode || vnode.kind !== 'element') {
    if (componentHit?.kind === 'react') {
      return (
        <aside className="inspector">
          <div className="pane-title-bar"><span className="pane-title">Inspector</span></div>
          <ScrollArea className="insp-scroll size-auto flex-1" scrollbarGutter>
            <div className="insp-content">
              <ReactEditor key={'react:' + componentHit.src} />
              <div className="computed-hint">Select an element in the tree or code to edit this page.</div>
            </div>
          </ScrollArea>
        </aside>
      )
    }
    return <aside className="inspector empty-hint">Select an element on the canvas, in the tree, or in the code.</aside>
  }

  const mark = astroMarks.get(vnode.id)
  const exprNote = (raw: string) => {
    const flat = raw.replace(/\s+/g, ' ').trim()
    const short = flat.length > 44 ? flat.slice(0, 44) + '…' : flat
    return (
      <>
        This text uses code (<code>{short}</code>). Vised will not overwrite code with plain text.
      </>
    )
  }

  const id = vnode.attrs.find((a) => a.name === 'id')?.value ?? ''
  const classes = vnode.attrs.find((a) => a.name === 'class')?.value ?? ''
  const otherAttrs = vnode.attrs.filter((a) => a.name !== 'class' && a.name !== 'id' && a.name !== 'style')
  const textKids = vnode.children.filter((c) => c.kind === 'text')
  const singleText = textKids.length === 1 && vnode.children.length === 1 ? (textKids[0].value ?? '') : null
  const singleTextNode = singleText !== null ? textKids[0] : null
  const isHidden = /(?:^|;)\s*display\s*:\s*none\s*(?:!\s*important\s*)?(?:;|$)/i.test(
    vnode.attrs.find((a) => a.name === 'style')?.value ?? '',
  )
  const textChildren = vnode.children
    .map((c, index) => ({ index, value: c.kind === 'text' ? c.value : null, node: c }))
    .filter((t): t is { index: number; value: string; node: VNode } => t.value !== null && t.value!.trim() !== '')

  if (vnode.synthetic) {
    return (
      <aside className="inspector">
        <div className="pane-title-bar">
          <span className="pane-title">Inspector</span>
        </div>
        <ScrollArea className="insp-scroll size-auto flex-1" scrollbarGutter>
          <div className="insp-content">
            <div className="insp-section">
              <div className="computed-hint">
                This element is implied by the browser (it isn't written in the file), so it can't be
                edited directly — select its children instead. Insert still works.
              </div>
            </div>
            <div className="insp-section">
              <div className="insp-heading">Insert</div>
              <div className="insert-row">
                {INSERT_BUTTONS.map((b) => (
                  <Tooltip key={b.id}>
                    <TooltipTrigger render={<Button size="icon-sm" variant="outline" aria-label={'Insert ' + b.label} onClick={() => insertElement(b.id)} />}>
                      <b.icon />
                    </TooltipTrigger>
                    <TooltipContent>Insert {b.label.toLowerCase()}</TooltipContent>
                  </Tooltip>
                ))}
              </div>
            </div>
            <ComputedStyles vnode={vnode} />
          </div>
        </ScrollArea>
      </aside>
    )
  }

  return (
    <aside className="inspector">
      <div className="pane-title-bar">
        <span className="pane-title">Inspector</span>
      </div>
      <ScrollArea className="insp-scroll size-auto flex-1" scrollbarGutter>
        <div className="insp-content">
        {componentHit?.kind === 'react' && <ReactEditor key={'react:' + componentHit.src} />}
        <div className="insp-element-header">
          <code>&lt;{vnode.rawTag}&gt;</code>
          <div className="element-actions">
            {isHidden
              ? <IconTip tip="Show element (removes display: none from inline style)" onClick={toggleHidden}><Eye /></IconTip>
              : <IconTip tip="Hide element (writes display: none — save to keep)" onClick={toggleHidden}><EyeOff /></IconTip>}
            <IconTip tip="Copy element (Ctrl+C)" onClick={copyNode}><Copy /></IconTip>
            <IconTip tip="Paste after element (Ctrl+V)" onClick={pasteNode}><ClipboardPaste /></IconTip>
            <IconTip tip="Move up among siblings" onClick={() => moveNode(-1)}><ArrowUp /></IconTip>
            <IconTip tip="Move down among siblings" onClick={() => moveNode(1)}><ArrowDown /></IconTip>
            <IconTip tip="Duplicate element" onClick={duplicateNode}><CopyPlus /></IconTip>
            <IconTip tip="Delete element (Del)" onClick={deleteNode} danger><Trash2 /></IconTip>
          </div>
        </div>

        {mark?.loop && (
          <div className="insp-note">Applies to every item. This element is inside a loop in the source.</div>
        )}
        {mark?.condition && !mark.loop && (
          <div className="insp-note">This element is inside a condition. It appears only when the condition is true.</div>
        )}
        {mark?.component && (
          <div className="insp-note">This is a component tag. Its output comes from the component file, not from plain HTML.</div>
        )}
        {mark?.component && <ComponentEditor key={'comp-editor:' + vnode.id} vnode={vnode} />}

        <div className="insp-section">
          <div className="insp-heading">Insert</div>
          <div className="insert-row">
            {INSERT_BUTTONS.map((b) => (
              <Tooltip key={b.id}>
                <TooltipTrigger render={<Button size="icon-sm" variant="outline" aria-label={'Insert ' + b.label} onClick={() => insertElement(b.id)} />}>
                  <b.icon />
                </TooltipTrigger>
                <TooltipContent>Insert {b.label.toLowerCase()}</TooltipContent>
              </Tooltip>
            ))}
          </div>
          <div style={{ marginTop: 6 }} title="Where new elements are inserted relative to the selected element">
            <ThemedSelect
              className="w-full"
              value={insertPosition}
              onChange={(v) => setInsertPosition(v as InsertPosition)}
              options={[
                { value: 'after', label: 'After selected element' },
                { value: 'before', label: 'Before selected element' },
                { value: 'inside', label: 'Inside, as last child' },
              ]}
            />
          </div>
        </div>

        <div className="insp-section">
          <div className="insp-heading">Tag</div>
          <Input
            key={vnode.id + ':tag:' + vnode.rawTag}
            size="sm" className="text-xs font-mono"
            defaultValue={vnode.rawTag}
            spellCheck={false}
            placeholder="tag name"
            onBlur={(e) => {
              const v = e.target.value.trim()
              if (v && v !== vnode.rawTag) renameTag(v)
            }}
            onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
          />
        </div>

        <div className="insp-section">
          <div className="insp-heading">ID</div>
          <Input
            key={vnode.id + ':' + id}
            size="sm" className="text-xs font-mono"
            defaultValue={id}
            spellCheck={false}
            placeholder="(none)"
            onBlur={(e) => {
              const v = e.target.value.trim()
              const st = useStore.getState()
              if (v !== id && (v || id)) st.setAttr('id', v || null)
            }}
            onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
          />
        </div>

        {vnode.tag.toLowerCase() === 'img' && <ImageEditor key={'img:' + vnode.id} vnode={vnode} />}
        <ClassEditor key={'cls:' + vnode.id} classes={classes} rawExpr={rawClassExpr} />
        {!isVoidTag(vnode.tag) && <Typography key={'typo:' + vnode.id} />}
        <ThemeEditor key={'theme:' + (docKey ?? '')} />
        {tailwind ? (
          <div className="insp-section">
            <div className="insp-heading">Inline Style</div>
            <div className="computed-hint">
              Tailwind project: style edits write classes on the element. Inline style editing is off.
            </div>
          </div>
        ) : (
          <StyleEditor key={'style:' + vnode.id} inline={computed?.inline ?? vnode.attrs.find((a) => a.name === 'style')?.value ?? ''} />
        )}
        <AttrTable key={'attrs:' + vnode.id} attrs={otherAttrs} />

        {singleText !== null && singleTextNode && (
          <div className="insp-section">
            <div className="insp-heading">Text Content</div>
            {hasExpressionInRange(astroExprs, singleTextNode.start, singleTextNode.end) ? (
              <div className="insp-note">{exprNote(source.slice(singleTextNode.start, singleTextNode.end))}</div>
            ) : (
              <Textarea
                key={vnode.id}
                className="text-editor"
                defaultValue={singleText}
                spellCheck={false}
                onBlur={(e) => { if (e.target.value !== singleText) setTextContent(e.target.value) }}
              />
            )}
          </div>
        )}
        {singleText === null && textChildren.length > 0 && (
          <div className="insp-section">
            <div className="insp-heading">Text Content ({textChildren.length} piece{textChildren.length === 1 ? '' : 's'})</div>
            {textChildren.map(({ index, value, node }) => (
              <div key={vnode.id + ':' + index} className="text-piece">
                <div className="text-piece-label">text piece {index + 1}</div>
                {hasExpressionInRange(astroExprs, node.start, node.end) ? (
                  <div className="insp-note">{exprNote(source.slice(node.start, node.end))}</div>
                ) : (
                  <Textarea
                    key={vnode.id + ':text:' + index}
                    className="text-editor"
                    defaultValue={(value ?? '').trim()}
                    spellCheck={false}
                    onBlur={(e) => { if (e.target.value.trim() !== (value ?? '').trim()) setTextChild(selected!, index, e.target.value) }}
                  />
                )}
              </div>
            ))}
          </div>
        )}

        <ComputedStyles key={'comp:' + vnode.id} vnode={vnode} />
        </div>
      </ScrollArea>
    </aside>
  )
}
