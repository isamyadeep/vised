
export type JsxPropKind = 'string' | 'expression' | 'boolean' | 'spread'

export interface JsxProp {
  name: string
  kind: JsxPropKind
  value: string
  valueStart: number | null
  valueEnd: number | null
  quote: '"' | "'" | '`' | ''
  loc: { start: number; end: number }
}

export interface JsxElementInfo {
  tag: string
  start: number
  end: number
  openEnd: number
  selfClosing: boolean
  text: string | null
  textStart: number | null
  textEnd: number | null
  exprText: string | null
  props: JsxProp[]
}

const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr'])

function isNameStart(ch: string | undefined): boolean {
  return !!ch && /[A-Za-z_$]/.test(ch)
}
function isNameChar(ch: string | undefined): boolean {
  return !!ch && /[A-Za-z0-9_$:.-]/.test(ch)
}

function skipString(src: string, pos: number): number {
  const q = src[pos]
  let k = pos + 1
  while (k < src.length) {
    const c = src[k]
    if (c === '\\') { k += 2; continue }
    if (c === q) return k + 1
    if (c === '\n' && q !== '`') return k + 1
    k++
  }
  return src.length
}

export function scanJsBraces(src: string, pos: number): number {
  let k = pos + 1
  while (k < src.length) {
    const c = src[k]
    if (c === '"' || c === "'") { k = skipString(src, k); continue }
    if (c === '`') {
      k++
      while (k < src.length) {
        if (src[k] === '\\') { k += 2; continue }
        if (src[k] === '`') { k++; break }
        if (src[k] === '$' && src[k + 1] === '{') { k = scanJsBraces(src, k + 1); continue }
        k++
      }
      continue
    }
    if (c === '/' && src[k + 1] === '/') { const e = src.indexOf('\n', k); k = e === -1 ? src.length : e + 1; continue }
    if (c === '/' && src[k + 1] === '*') { const e = src.indexOf('*/', k + 2); k = e === -1 ? src.length : e + 2; continue }
    if (c === '{') { k = scanJsBraces(src, k); continue }
    if (c === '}') return k + 1
    k++
  }
  return src.length
}

export function offsetOf(text: string, line: number, col: number): number {
  let at = 0
  for (let l = 1; l < line; l++) {
    const nl = text.indexOf('\n', at)
    if (nl === -1) return text.length
    at = nl + 1
  }
  return Math.min(text.length, at + Math.max(0, col - 1))
}

function lineOfOffset(text: string, offset: number): number {
  let line = 1
  for (let i = 0; i < Math.min(offset, text.length); i++) if (text.charCodeAt(i) === 10) line++
  return line
}

export function parseJsxElementAt(text: string, offset: number): JsxElementInfo | null {
  if (text[offset] !== '<' || text[offset + 1] === '/' || !isNameStart(text[offset + 1])) return null
  let j = offset + 1
  while (j < text.length && isNameChar(text[j])) j++
  const tag = text.slice(offset + 1, j)
  const props: JsxProp[] = []

  let k = j
  let selfClosing = false
  while (k < text.length) {
    const c = text[k]
    if (c === '"' || c === "'") { k = skipString(text, k); continue }
    if (c === '{') { k = scanJsBraces(text, k); continue }
    if (c === '>') { selfClosing = text[k - 1] === '/'; k++; break }
    if (/\s/.test(c) || c === '/') { k++; continue }
    if (!isNameStart(c)) { k++; continue }
    const nameAt = k
    while (k < text.length && /[A-Za-z0-9_$:.-]/.test(text[k])) k++
    const name = text.slice(nameAt, k)
    let m = k
    while (m < text.length && /\s/.test(text[m])) m++
    if (text[m] !== '=') {
      props.push({ name, kind: 'boolean', value: '', valueStart: null, valueEnd: null, quote: '', loc: { start: nameAt, end: k } })
      k = m
      continue
    }
    m++
    while (m < text.length && /\s/.test(text[m])) m++
    const v = text[m]
    if (v === '"' || v === "'") {
      const close = text.indexOf(v, m + 1)
      const end = close === -1 ? text.length : close
      props.push({ name, kind: 'string', value: text.slice(m + 1, end), valueStart: m + 1, valueEnd: end, quote: v, loc: { start: nameAt, end: Math.min(end + 1, text.length) } })
      k = end >= text.length ? text.length : end + 1
      continue
    }
    if (v === '{') {
      const end = scanJsBraces(text, m)
      const inner = text.slice(m + 1, Math.max(m + 1, end - 1))
      const trimmed = inner.trim()
      const lit = /^(['"`])([\s\S]*)\1$/.exec(trimmed)
      if (lit && !(lit[1] === '`' && lit[2].includes('${'))) {
        const innerStart = m + 1 + inner.indexOf(trimmed)
        const value = lit[2]
        props.push({ name, kind: 'string', value, valueStart: innerStart + 1, valueEnd: innerStart + 1 + value.length, quote: lit[1] as '"' | "'" | '`', loc: { start: nameAt, end } })
      } else {
        props.push({ name, kind: 'expression', value: trimmed, valueStart: m + 1, valueEnd: Math.max(m + 1, end - 1), quote: '', loc: { start: nameAt, end } })
      }
      k = Math.max(m + 1, end)
      continue
    }
    let e = m
    while (e < text.length && !/[\s>]/.test(text[e])) e++
    props.push({ name, kind: 'expression', value: text.slice(m, e), valueStart: m, valueEnd: e, quote: '', loc: { start: nameAt, end: e } })
    k = e
  }
  const openEnd = k
  if (selfClosing || VOID_TAGS.has(tag.toLowerCase())) {
    return { tag, start: offset, end: openEnd, openEnd, selfClosing, text: null, textStart: null, textEnd: null, exprText: null, props }
  }

  let depth = 1
  let cursor = openEnd
  let closeStart = text.length
  let end = text.length
  while (cursor < text.length) {
    const c = text[cursor]
    if (c === '{') { cursor = scanJsBraces(text, cursor); continue }
    if (c === '<') {
      if (text[cursor + 1] === '/') {
        let e = cursor + 2
        while (e < text.length && isNameChar(text[e])) e++
        const closing = text.slice(cursor + 2, e)
        while (e < text.length && text[e] !== '>') e++
        const after = e < text.length ? e + 1 : text.length
        if (closing === tag) {
          depth--
          if (depth === 0) { closeStart = cursor; end = after; break }
        }
        cursor = after
        continue
      }
      if (isNameStart(text[cursor + 1])) {
        let e = cursor + 1
        while (e < text.length && isNameChar(text[e])) e++
        const nestedName = text.slice(cursor + 1, e)
        if (nestedName === tag) depth++
        let q = e
        while (q < text.length) {
          const cc = text[q]
          if (cc === '"' || cc === "'") { q = skipString(text, q); continue }
          if (cc === '{') { q = scanJsBraces(text, q); continue }
          if (cc === '>') { q++; break }
          q++
        }
        cursor = q
        continue
      }
    }
    cursor++
  }

  const inner = text.slice(openEnd, closeStart)
  const trimmed = inner.trim()
  let plain: string | null = null
  let textStart: number | null = null
  let textEnd: number | null = null
  let exprText: string | null = null
  if (trimmed) {
    if (/[{}<>]/.test(trimmed)) exprText = trimmed.slice(0, 60)
    else {
      plain = trimmed
      const lead = inner.length - inner.trimStart().length
      textStart = openEnd + lead
      textEnd = textStart + trimmed.length
    }
  }
  return { tag, start: offset, end, openEnd, selfClosing, text: plain, textStart, textEnd, exprText, props }
}

function escJsxAttr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

export function setJsxPropValue(text: string, prop: JsxProp, newValue: string): string {
  if (prop.kind !== 'string' || prop.valueStart === null || prop.valueEnd === null) return text
  return text.slice(0, prop.valueStart) + escJsxAttr(newValue) + text.slice(prop.valueEnd)
}

export function setJsxText(text: string, el: JsxElementInfo, newValue: string): string {
  if (el.textStart === null || el.textEnd === null) return text
  const safe = newValue.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\{/g, '&#123;').replace(/\}/g, '&#125;')
  return text.slice(0, el.textStart) + safe + text.slice(el.textEnd)
}

export function jsxAtLocation(text: string, line: number | null, col: number | null): { el: JsxElementInfo | null; lineText: string | null } {
  if (line === null) return { el: null, lineText: null }
  const lines = text.split('\n')
  const lineText = (lines[line - 1] ?? '').trim().slice(0, 90) || null
  if (col === null) return { el: null, lineText }
  const offset = offsetOf(text, line, col)
  const el = text[offset] === '<' ? parseJsxElementAt(text, offset) : null
  return { el, lineText }
}

export function jsxLineOf(text: string, offset: number): number {
  return lineOfOffset(text, offset)
}
