import type { NodePath, ParsedDoc, VNode } from './types'
import { parseDocument, resolvePath } from './parse'
import { applyEdits, escAttr } from './patcher'
import { findNodeByDevSrc, normalizeSourceFile, parseDevSrc, sameSourceFile } from './dev'
import { isComponentTag } from './astro'
import { jsxAtLocation, type JsxElementInfo } from './react'

export type ComponentPropKind = 'string' | 'expression' | 'boolean' | 'spread'

export interface ComponentProp {
  name: string
  kind: ComponentPropKind
  value: string
  valueStart: number | null
  valueEnd: number | null
  quote: '"' | "'" | ''
  loc: { start: number; end: number }
}

export interface ComponentTagInfo {
  name: string
  props: ComponentProp[]
  selfClosing: boolean
  hasSpread: boolean
}

export type ComponentKind = 'astro' | 'react' | 'other' | 'package' | 'missing'

export interface ResolvedComponent {
  name: string
  file: string
  key: string | null
  kind: ComponentKind
}

export interface ComponentHit {
  src: string
  file: string
  line: number | null
  col: number | null
  key: string | null
  kind: ComponentKind
  tag: string | null
  propName: string | null
  plainText: string | null
  exprText: string | null
  snippet: string | null
  useSite: NodePath | null
  useTag: string | null
  useCount: number
  jsx: JsxElementInfo | null
}

export function decodeAttrEntities(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (m, code: string) => {
    const c = code.toLowerCase()
    if (c === 'amp') return '&'
    if (c === 'lt') return '<'
    if (c === 'gt') return '>'
    if (c === 'quot') return '"'
    if (c === 'apos') return "'"
    if (c.startsWith('#x')) return String.fromCodePoint(parseInt(c.slice(2), 16))
    if (c.startsWith('#')) return String.fromCodePoint(parseInt(c.slice(1), 10))
    return m
  })
}

function skipWs(src: string, i: number): number {
  while (i < src.length && /\s/.test(src[i])) i++
  return i
}

export function scanBraces(source: string, start: number): number {
  let depth = 0
  let i = start
  while (i < source.length) {
    const c = source[i]
    if (c === '"' || c === "'") {
      const q = c
      i++
      while (i < source.length) {
        if (source[i] === '\\') { i += 2; continue }
        if (source[i] === q) { i++; break }
        i++
      }
      continue
    }
    if (c === '`') {
      i++
      while (i < source.length) {
        if (source[i] === '\\') { i += 2; continue }
        if (source[i] === '`') { i++; break }
        if (source[i] === '$' && source[i + 1] === '{') { i = scanBraces(source, i + 1); continue }
        i++
      }
      continue
    }
    if (c === '/' && source[i + 1] === '/') {
      const e = source.indexOf('\n', i)
      i = e === -1 ? source.length : e + 1
      continue
    }
    if (c === '/' && source[i + 1] === '*') {
      const e = source.indexOf('*/', i + 2)
      i = e === -1 ? source.length : e + 2
      continue
    }
    if (c === '{') { depth++; i++; continue }
    if (c === '}') {
      depth--
      i++
      if (depth === 0) return i
      continue
    }
    i++
  }
  return source.length
}

export function parseComponentTag(source: string, vnode: VNode): ComponentTagInfo | null {
  if (vnode.kind !== 'element' || vnode.synthetic) return null
  const start = vnode.startTagStart
  if (source[start] !== '<') return null
  let i = start + 1
  if (!/[A-Za-z_$]/.test(source[i] ?? '')) return null
  const nameStart = i
  while (i < source.length && /[A-Za-z0-9_$.:-]/.test(source[i])) i++
  const name = source.slice(nameStart, i)
  const props: ComponentProp[] = []
  let selfClosing = false
  let hasSpread = false

  while (i < source.length) {
    i = skipWs(source, i)
    const c = source[i]
    if (!c) break
    if (c === '>') { i++; break }
    if (c === '/' && source[i + 1] === '>') { selfClosing = true; i += 2; break }
    if (c === '{') {
      const end = scanBraces(source, i)
      const inner = source.slice(i + 1, Math.max(i + 1, end - 1)).trim()
      if (inner.startsWith('...')) {
        props.push({ name: '{...}', kind: 'spread', value: inner, valueStart: i + 1, valueEnd: end - 1, quote: '', loc: { start: i, end } })
        hasSpread = true
      }
      i = Math.max(i + 1, end)
      continue
    }
    const nameAt = i
    while (i < source.length && !/[\s=/>]/.test(source[i]) && source[i] !== '{') i++
    if (i === nameAt) { i++; continue }
    const propName = source.slice(nameAt, i)
    let j = skipWs(source, i)
    if (source[j] !== '=') {
      props.push({ name: propName, kind: 'boolean', value: '', valueStart: null, valueEnd: null, quote: '', loc: { start: nameAt, end: i } })
      i = j
      continue
    }
    j = skipWs(source, j + 1)
    const v = source[j]
    if (v === '"' || v === "'") {
      const close = source.indexOf(v, j + 1)
      const valueEndIdx = close === -1 ? source.length : close
      const rawVal = source.slice(j + 1, valueEndIdx)
      const hasExpr = /\{[\s\S]*\}/.test(rawVal)
      props.push({
        name: propName,
        kind: hasExpr ? 'expression' : 'string',
        value: rawVal,
        valueStart: j + 1,
        valueEnd: valueEndIdx,
        quote: v,
        loc: { start: nameAt, end: Math.min(valueEndIdx + 1, source.length) },
      })
      i = valueEndIdx >= source.length ? source.length : valueEndIdx + 1
      continue
    }
    if (v === '{') {
      const end = scanBraces(source, j)
      const inner = source.slice(j + 1, Math.max(j + 1, end - 1))
      props.push({ name: propName, kind: 'expression', value: inner.trim(), valueStart: j + 1, valueEnd: Math.max(j + 1, end - 1), quote: '', loc: { start: nameAt, end } })
      i = Math.max(j + 1, end)
      continue
    }
    let k = j
    while (k < source.length && !/[\s>]/.test(source[k])) k++
    props.push({ name: propName, kind: 'string', value: source.slice(j, k), valueStart: j, valueEnd: k, quote: '', loc: { start: nameAt, end: k } })
    i = k
  }
  return { name, props, selfClosing, hasSpread }
}

export function setComponentPropValue(source: string, prop: ComponentProp, newValue: string): string {
  if (prop.kind !== 'string' || prop.valueStart === null || prop.valueEnd === null) return source
  const replacement = prop.quote === '' ? `"${escAttr(newValue)}"` : escAttr(newValue)
  return applyEdits(source, [{ start: prop.valueStart, end: prop.valueEnd, replacement }])
}

export function parseComponentImports(source: string): { name: string; specifier: string }[] {
  const out: { name: string; specifier: string }[] = []
  const m = /^\uFEFF?\s*---/.exec(source)
  if (!m) return out
  const after = m[0].length
  const close = /^---[ \t\r]*$/m.exec(source.slice(after))
  if (!close) return out
  const frontmatter = source.slice(after, after + close.index)
  const re = /\bimport\s+([A-Za-z_$][\w$]*)\s*(?:,\s*\{[^}]*\})?\s+from\s+['"]([^'"]+)['"]/g
  for (const mm of frontmatter.matchAll(re)) out.push({ name: mm[1], specifier: mm[2] })
  return out
}

export function resolveImportPath(specifier: string, docKey: string | null): string | null {
  if (!specifier.startsWith('.')) return null
  const parts = docKey ? docKey.split('/').slice(0, -1) : []
  for (const seg of specifier.split('/')) {
    if (!seg || seg === '.') continue
    if (seg === '..') parts.pop()
    else parts.push(seg)
  }
  return parts.join('/')
}

export function findAssetKeyByFile(keys: Iterable<string>, file: string): string | null {
  const norm = normalizeSourceFile(file)
  let suffix: string | null = null
  for (const k of keys) {
    if (k === norm) return k
    if (!suffix && sameSourceFile(k, norm)) suffix = k
  }
  return suffix
}

export function componentKindOf(file: string): ComponentKind {
  if (/\.[a-z0-9]+$/i.test(file)) {
    if (/\.astro$/i.test(file)) return 'astro'
    if (/\.[jt]sx$/i.test(file)) return 'react'
    return 'other'
  }
  return 'missing'
}

export function resolveComponent(
  source: string,
  docKey: string | null,
  tagName: string,
  assetKeys: Iterable<string>,
): ResolvedComponent | null {
  const imports = parseComponentImports(source)
  const dotted = tagName.includes('.')
  const first = tagName.split('.')[0]
  const imp = imports.find((x) => x.name === (dotted ? first : tagName))
  if (!imp) return null
  const base = resolveImportPath(imp.specifier, docKey)
  if (!base) return { name: tagName, file: imp.specifier, key: null, kind: 'package' }

  const candidates: string[] = []
  if (dotted) candidates.push(base + '/' + tagName.split('.').slice(1).join('/'))
  candidates.push(base)
  const expanded: string[] = []
  for (const c of candidates) {
    expanded.push(c)
    if (!/\.[a-z0-9]+$/i.test(c)) {
      for (const ext of ['.astro', '.tsx', '.jsx', '.ts', '.js', '/index.astro', '/index.tsx']) expanded.push(c + ext)
    }
  }
  const keys = [...assetKeys]
  for (const c of expanded) {
    const key = findAssetKeyByFile(keys, c)
    if (key) {
      const kind = componentKindOf(key)
      return { name: tagName, file: key, key, kind: kind === 'missing' ? 'other' : kind }
    }
  }
  const firstCand = candidates[0]
  const kind = componentKindOf(firstCand)
  return { name: tagName, file: firstCand, key: null, kind: kind === 'missing' ? 'other' : kind }
}

export function listElements(parsed: ParsedDoc): { node: VNode; path: NodePath }[] {
  const out: { node: VNode; path: NodePath }[] = []
  const walk = (node: VNode, path: NodePath) => {
    if (node.kind !== 'element') return
    out.push({ node, path })
    node.children.filter((c) => c.kind === 'element').forEach((c, i) => walk(c, [...path, i]))
  }
  parsed.roots.filter((r) => r.kind === 'element').forEach((r, i) => walk(r, [i]))
  return out
}

function lineOfOffset(text: string, offset: number): number {
  let line = 1
  const end = Math.min(offset, text.length)
  for (let i = 0; i < end; i++) if (text.charCodeAt(i) === 10) line++
  return line
}

export function analyzeComponentHit(opts: {
  src: string
  docSource: string
  docParsed: ParsedDoc
  docKey: string | null
  assetKeys: Iterable<string>
  readText: (key: string) => string | null
}): ComponentHit {
  const loc = parseDevSrc(opts.src)
  const keys = [...opts.assetKeys]
  const file = normalizeSourceFile(loc?.file ?? opts.src)
  const key = loc ? findAssetKeyByFile(keys, loc.file) : null
  const kind: ComponentKind = key ? componentKindOf(key) : componentKindOf(file)
  const hit: ComponentHit = {
    src: opts.src,
    file,
    line: loc?.line ?? null,
    col: loc?.col ?? null,
    key,
    kind: kind === 'missing' && key === null && file ? 'missing' : kind,
    tag: null,
    propName: null,
    plainText: null,
    exprText: null,
    snippet: null,
    useSite: null,
    useTag: null,
    useCount: 0,
    jsx: null,
  }
  const text = key ? opts.readText(key) : null
  if (!text) return hit

  if (kind === 'react' && loc) {
    const { el, lineText } = jsxAtLocation(text, loc.line, loc.col)
    if (el) {
      hit.jsx = el
      hit.tag = el.tag
    }
    hit.snippet = lineText
    return hit
  }

  let parsedFile: ParsedDoc | null = null
  let node: VNode | null = null
  if (kind === 'astro' && loc && loc.line !== null) {
    parsedFile = parseDocument(text, 'astro')
    const path = findNodeByDevSrc(parsedFile, text, key ?? file, opts.src)
    if (path) node = resolvePath(parsedFile.roots, path)
  }
  if (node) {
    hit.tag = node.rawTag
    const lineText = text.split('\n')[lineOfOffset(text, node.start) - 1] ?? ''
    hit.snippet = lineText.trim().slice(0, 90) || null
    const textNodes = node.children.filter((c) => c.kind === 'text' && (c.value ?? '').trim() !== '')
    const hasElements = node.children.some((c) => c.kind === 'element')
    if (textNodes.length === 1 && !hasElements) {
      const raw = (textNodes[0].value ?? '').trim()
      const propMatch = /^\{\s*([A-Za-z_$][\w$]*)\s*\}$/.exec(raw)
      if (propMatch) hit.propName = propMatch[1]
      else if (/[{}]/.test(raw)) hit.exprText = raw.slice(0, 50)
      else hit.plainText = raw.slice(0, 60)
    } else if (textNodes.length > 0) {
      const raw = textNodes.map((t) => (t.value ?? '').trim()).join(' ')
      if (/[{}]/.test(raw)) hit.exprText = raw.slice(0, 50)
      else if (!hasElements) hit.plainText = raw.slice(0, 60)
    }
  } else if (loc && loc.line !== null) {
    hit.snippet = (text.split('\n')[loc.line - 1] ?? '').trim().slice(0, 90) || null
  }

  if (hit.propName) {
    let firstAny: { path: NodePath; tag: string } | null = null
    let firstEditable: { path: NodePath; tag: string } | null = null
    for (const { node: el, path } of listElements(opts.docParsed)) {
      if (el.synthetic || !isComponentTag(el.rawTag)) continue
      const res = resolveComponent(opts.docSource, opts.docKey, el.rawTag, keys)
      if (!res || (res.key ?? null) !== (key ?? null)) continue
      const info = parseComponentTag(opts.docSource, el)
      const prop = info?.props.find((p) => p.name === hit.propName)
      if (!prop) continue
      hit.useCount++
      if (!firstAny) firstAny = { path, tag: el.rawTag }
      if (!firstEditable && prop.kind === 'string') firstEditable = { path, tag: el.rawTag }
    }
    const chosen = firstEditable ?? firstAny
    if (chosen) {
      hit.useSite = chosen.path
      hit.useTag = chosen.tag
    }
  }
  return hit
}

export function describeHit(hit: ComponentHit): string {
  const name = hit.file.split('/').pop() ?? hit.file
  const at = hit.line !== null ? `${name}:${hit.line}` : name
  if (!hit.key && hit.kind !== 'package') return `${at} is not in the opened folder. Open the folder that holds this component.`
  if (hit.kind === 'package') return `This element comes from a package, not from a file in your folder.`
  if (hit.kind === 'react') {
    if (hit.jsx) {
      const canEdit = hit.jsx.text !== null || hit.jsx.props.some((p) => p.kind === 'string')
      return canEdit
        ? `React element in ${at} (<${hit.tag}>). Edit its text or string props in the Inspector.`
        : `React element in ${at} (<${hit.tag}>). Its text and props come from code; edit the source file.`
    }
    return `This element comes from the React file ${at}. Vised shows the line read-only for this element.`
  }
  if (hit.kind === 'other') return `This element comes from ${at}. Vised can only edit HTML and Astro files.`
  if (hit.propName) {
    if (hit.useSite) {
      return `Comes from props: ${at} uses the \`${hit.propName}\` prop. Edit the prop at the use site in ${hit.useTag ?? 'the component'}.`
    }
    return `Comes from props: ${at} uses the \`${hit.propName}\` prop. Open the component to see where the value comes from.`
  }
  if (hit.plainText) return `${at} — this text is written in the component file. Open the component to edit it.`
  if (hit.exprText) return `${at} — this text comes from code (${hit.exprText}). Open the component to find it.`
  return `${at} — this element is rendered by the component file. Open the component to edit it.`
}
