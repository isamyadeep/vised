import CodeMirror, { ExternalChange, type ReactCodeMirrorRef } from '@uiw/react-codemirror'
import { html } from '@codemirror/lang-html'
import { EditorView } from '@codemirror/view'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { tags as t } from '@lezer/highlight'
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useStore, resolveSelected } from '../state/store'
import { lineDiff } from '../core/diff'
import { CustomScrollbars } from '@/components/CustomScrollbars'
import { Button } from '@/components/ui/button'
import { Check, FileDiff, X } from 'lucide-react'

/* GitHub Dark for CodeMirror */
const ghDark = EditorView.theme(
  {
    '&': { backgroundColor: '#0d1117', color: '#e6edf3' },
    '.cm-content': { caretColor: '#e6edf3' },
    '.cm-gutters': { backgroundColor: '#0d1117', color: '#6e7681', border: 'none' },
    '.cm-lineNumbers .cm-gutterElement': { padding: '0 10px 0 14px' },
    '.cm-activeLine': { backgroundColor: '#161b22' },
    '.cm-activeLineGutter': { backgroundColor: '#161b22', color: '#e6edf3' },
    '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {
      backgroundColor: '#264f78',
    },
    '.cm-cursor, .cm-dropCursor': { borderLeftColor: '#e6edf3' },
    '.cm-foldPlaceholder': { backgroundColor: '#21262d', border: '1px solid #30363d', color: '#e6edf3' },
    '.cm-tooltip': { backgroundColor: '#161b22', border: '1px solid #30363d', color: '#e6edf3' },
  },
  { dark: true },
)

const ghHighlight = HighlightStyle.define([
  { tag: [t.comment, t.lineComment, t.blockComment], color: '#8b949e', fontStyle: 'italic' },
  { tag: [t.keyword, t.operatorKeyword, t.controlKeyword, t.modifier], color: '#ff7b72' },
  { tag: [t.tagName], color: '#7ee787' },
  { tag: [t.attributeName], color: '#79c0ff' },
  { tag: [t.string, t.attributeValue, t.special(t.string)], color: '#a5d6ff' },
  { tag: [t.number, t.bool, t.null, t.atom], color: '#79c0ff' },
  { tag: [t.propertyName], color: '#79c0ff' },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: '#d2a8ff' },
  { tag: [t.className, t.typeName], color: '#ffa657' },
  { tag: [t.operator, t.punctuation, t.angleBracket, t.bracket], color: '#e6edf3' },
  { tag: [t.variableName], color: '#e6edf3' },
])

function DiffView() {
  const pendingEdit = useStore((s) => s.pendingEdit)!
  const pendingEdits = useStore((s) => s.pendingEdits)
  const source = useStore((s) => s.source)
  const fileName = useStore((s) => s.fileName)
  const fileHandle = useStore((s) => s.fileHandle)
  const diff = useMemo(() => lineDiff(source, pendingEdit.source), [source, pendingEdit.source])
  const applyPending = useStore((s) => s.applyPending)
  const cancelPending = useStore((s) => s.cancelPending)

  return (
    <div className="diff-pane">
      <div className="diff-header">
        <div className="diff-title">
          <FileDiff size={14} />
          <span className="diff-file">{fileName ?? 'document'}</span>
          <span className="diff-label">{pendingEdits.length > 1 ? `${pendingEdits.length} pending edits` : pendingEdit.label}</span>
          <span className="diff-stat add">+{diff.added}</span>
          <span className="diff-stat del">−{diff.removed}</span>
        </div>
        <span className="spacer" />
        <Button
          size="sm"
          variant="outline"
          onClick={applyPending}
          title={fileHandle ? 'Write the change to the file' : 'Apply in the editor (no file handle: use Export ZIP)'}
        >
          <Check />
          {fileHandle ? 'Apply & save' : 'Apply change'}
        </Button>
        <Button size="sm" variant="outline" onClick={cancelPending}>
          <X />
          Cancel
        </Button>
      </div>
      <CustomScrollbars selector=".diff-scroll">
        <div className="diff-scroll">
          <div className="diff-code" role="table" aria-label="Pending source diff">
            {diff.hunks.map((hunk, hi) => (
              <Fragment key={hi}>
                <div className="diff-line diff-hunk" role="row">
                  <span className="dl-num" />
                  <span className="dl-num" />
                  <span className="dl-sign" />
                  <span className="dl-text">{`@@ -${hunk.oldStart},${hunk.oldCount} +${hunk.newStart},${hunk.newCount} @@`}</span>
                </div>
                {hunk.lines.map((l, i) => (
                  <div key={i} className={'diff-line ' + l.kind} role="row">
                    <span className="dl-num">{l.oldNum ?? ''}</span>
                    <span className="dl-num">{l.newNum ?? ''}</span>
                    <span className="dl-sign">{l.kind === 'del' ? '−' : l.kind === 'add' ? '+' : ''}</span>
                    <span className="dl-text">{l.text || ' '}</span>
                  </div>
                ))}
              </Fragment>
            ))}
          </div>
        </div>
      </CustomScrollbars>
    </div>
  )
}

export function CodePanel() {
  const source = useStore((s) => s.source)
  const hasDoc = useStore((s) => s.parsed !== null)
  const docKey = useStore((s) => s.docKey)
  const epoch = useStore((s) => s.iframeEpoch)
  const selected = useStore((s) => s.selected)
  const pendingEdit = useStore((s) => s.pendingEdit)
  const viewMode = useStore((s) => s.viewMode)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pending = useRef<string | null>(null)
  const docRef = useRef<string | null>(null)
  const cmRef = useRef<ReactCodeMirrorRef>(null)
  const [viewTick, setViewTick] = useState(0)
  docRef.current = docKey
  const extensions = useMemo(() => [html(), ghDark, syntaxHighlighting(ghHighlight)], [])
  const isChanges = viewMode === 'code'

  const flush = useCallback(() => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null }
    const val = pending.current
    pending.current = null
    if (val !== null) useStore.getState().setCode(val)
  }, [])

  useEffect(() => {
    useStore.getState().setCodeFlush(flush)
    return () => { useStore.getState().setCodeFlush(null) }
  }, [flush])

  useEffect(() => {
    const view = cmRef.current?.view
    if (!view) return
    const current = view.state.doc.toString()
    if (current === source) return
    if (pending.current === current) return
    if (timer.current) { clearTimeout(timer.current); timer.current = null }
    pending.current = null
    view.dispatch({
      changes: { from: 0, to: current.length, insert: source },
      annotations: ExternalChange.of(true),
    })
  }, [source, viewMode])

  useEffect(() => {
    if (!selected) return
    const view = cmRef.current?.view
    if (!view) return
    const st = useStore.getState()
    const node = resolveSelected(st.parsed, st.selected)
    if (!node) return
    const len = view.state.doc.length
    const from = Math.max(0, Math.min(node.start, len))
    const to = Math.max(from, Math.min(node.end, len))
    view.dispatch({
      selection: { anchor: from, head: to },
      effects: EditorView.scrollIntoView(from, { y: 'center' }),
    })
  }, [selected, source, viewMode, docKey, viewTick])

  const onChange = useCallback((val: string) => {
    pending.current = val
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      timer.current = null
      const v = pending.current
      pending.current = null
      if (v !== null) useStore.getState().setCode(v)
    }, 350)
  }, [])

  useEffect(() => {
    pending.current = null
    if (timer.current) { clearTimeout(timer.current); timer.current = null }
  }, [docKey, epoch])
  useEffect(() => () => {
    const st = useStore.getState()
    if (pending.current !== null && st.parsed && st.docKey === docRef.current) flush()
    else if (timer.current) clearTimeout(timer.current)
  }, [flush])

  if (!hasDoc) {
    return (
      <div className="code-pane empty-hint">
        Open a file or folder to start editing.
      </div>
    )
  }

  if (isChanges) {
    return (
      <div className="code-pane code-pane-diff">
        {pendingEdit ? <DiffView /> : <div className="changes-empty">No pending changes.<br />Make an edit to see the source diff here.</div>}
      </div>
    )
  }

  return (
    <div className="code-pane">
      <CustomScrollbars selector=".cm-scroller">
        <CodeMirror
          ref={cmRef}
          value={source}
          height="100%"
          extensions={extensions}
          onChange={onChange}
          onBlur={flush}
          onCreateEditor={() => setViewTick((v) => v + 1)}
          theme="none"
          basicSetup={{
            lineNumbers: true,
            foldGutter: true,
            highlightActiveLine: true,
            autocompletion: false,
          }}
          style={{ height: '100%', fontSize: 12.5 }}
        />
      </CustomScrollbars>
    </div>
  )
}
