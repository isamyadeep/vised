import { templateStartOf, expandSelfClosing, protectedRanges } from './parse'
import type { Edit } from './types'
import { applyEdits } from './patcher'

const PREVIEW_SCROLLBAR_CSS = `
::-webkit-scrollbar { width: 10px; height: 10px; }
::-webkit-scrollbar-track, ::-webkit-scrollbar-corner { background: transparent; }
::-webkit-scrollbar-thumb {
  background: rgba(15, 23, 42, 0.30);
  border-radius: 999px;
  border: 3px solid transparent;
  background-clip: padding-box;
}
::-webkit-scrollbar-thumb:hover { background: rgba(15, 23, 42, 0.50); background-clip: padding-box; }
::-webkit-scrollbar-thumb:active { background: rgba(15, 23, 42, 0.62); background-clip: padding-box; }
[data-vised-selected] { outline: 2px solid #f59e0b !important; outline-offset: -1px !important; }
[data-vised-editing] { outline: 2px solid #38bdf8 !important; outline-offset: 0 !important; }
`

export function buildPreviewDoc(
  source: string,
  kind: 'html' | 'astro',
  resolveAsset: (url: string) => string | null,
  overlayJs: string,
): string {
  let doc: string
  if (kind === 'astro') {
    const ts = templateStartOf(source)
    const tpl = source.slice(ts)
    const { text: expanded } = expandSelfClosing(tpl)
    doc = expanded
  } else {
    const { text: expanded } = expandSelfClosing(source)
    doc = expanded
  }

  const edits: Edit[] = []
  const guarded = protectedRanges(doc)
  const re = /\s(src|href|poster|srcset)=(["'])([^"']+)\2/g
  for (const m of doc.matchAll(re)) {
    if (guarded.some(([s, e]) => m.index > s && m.index < e)) continue
    const attr = m[1].toLowerCase()
    const value = m[3]
    if (attr === 'srcset') {
      const mapped = value
        .split(',')
        .map((entry) => {
          const segs = entry.trim().split(/\s+/)
          if (!segs[0] || /^(https?:|data:|blob:|#|mailto:|javascript:)/i.test(segs[0])) return entry.trim()
          const key = resolveAsset(segs[0])
          if (key) segs[0] = key
          return segs.join(' ')
        })
        .join(', ')
      if (mapped !== value) {
        const valStart = m.index + m[0].length - value.length - 1
        edits.push({ start: valStart, end: valStart + value.length, replacement: mapped })
      }
      continue
    }
    if (/^(https?:|data:|blob:|#|mailto:|javascript:)/i.test(value)) continue
    const mapped = resolveAsset(value)
    if (mapped && mapped !== value) {
      const valStart = m.index + m[0].length - value.length - 1
      edits.push({ start: valStart, end: valStart + value.length, replacement: mapped })
    }
  }
  const scriptRe = /<script\b[^>]*>/gi
  for (const m of doc.matchAll(scriptRe)) {
    const sm = /\ssrc=(["'])([^"']+)\1/i.exec(m[0])
    if (!sm) continue
    const value = sm[2]
    if (/^(https?:|data:|blob:|#|mailto:|javascript:)/i.test(value)) continue
    const mapped = resolveAsset(value)
    if (!mapped || mapped === value) continue
    const valStart = m.index + sm.index + sm[0].length - 1 - value.length
    edits.push({ start: valStart, end: valStart + value.length, replacement: mapped })
  }

  doc = applyEdits(doc, edits)

  const injected = `<style>${PREVIEW_SCROLLBAR_CSS}</style><script>${overlayJs}</script>`
  const lower = doc.toLowerCase()
  const guard2 = protectedRanges(doc)
  let closeBody = lower.lastIndexOf('</body>')
  while (closeBody !== -1 && guard2.some(([s, e]) => closeBody >= s && closeBody < e)) {
    closeBody = lower.lastIndexOf('</body>', closeBody - 1)
  }
  if (closeBody !== -1) {
    doc = doc.slice(0, closeBody) + injected + doc.slice(closeBody)
  } else {
    doc = doc + injected
  }
  return doc
}
