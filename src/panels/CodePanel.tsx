import CodeMirror, { ExternalChange, type ReactCodeMirrorRef } from '@uiw/react-codemirror'
import { html } from '@codemirror/lang-html'
import { useCallback, useEffect, useMemo, useRef } from 'react'
import { useStore } from '../state/store'

export function CodePanel() {
  const source = useStore((s) => s.source)
  const hasDoc = useStore((s) => s.parsed !== null)
  const docKey = useStore((s) => s.docKey)
  const epoch = useStore((s) => s.iframeEpoch)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pending = useRef<string | null>(null)
  const docRef = useRef<string | null>(null)
  const cmRef = useRef<ReactCodeMirrorRef>(null)
  docRef.current = docKey
  const extensions = useMemo(() => [html()], [])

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
  }, [source])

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

  return (
    <div className="code-pane">
      <CodeMirror
        ref={cmRef}
        value={source}
        height="100%"
        extensions={extensions}
        onChange={onChange}
        onBlur={flush}
        theme="dark"
        basicSetup={{
          lineNumbers: true,
          foldGutter: true,
          highlightActiveLine: true,
          autocompletion: false,
        }}
        style={{ height: '100%', fontSize: 12.5 }}
      />
    </div>
  )
}
