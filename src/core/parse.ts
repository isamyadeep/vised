import { parse } from 'parse5'
import type { VNode, VAttr, ParsedDoc, Expansion } from './types'

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta',
  'param', 'source', 'track', 'wbr',
])

export function isVoidTag(tag: string): boolean {
  return VOID_TAGS.has(tag.toLowerCase())
}

export function templateStartOf(source: string): number {
  const m = /^\uFEFF?\s*---/.exec(source)
  if (!m) return 0
  const afterOpen = m[0].length
  const closeRe = /^---[ \t\r]*$/m
  const cm = closeRe.exec(source.slice(afterOpen))
  if (!cm) return source.length
  return afterOpen + cm.index + cm[0].length + (source[afterOpen + cm.index + cm[0].length] === '\n' ? 1 : 0)
}

export interface ExpandResult {
  text: string
  expansions: Expansion[]
}

export function protectedRanges(text: string): [number, number][] {
  const ranges: [number, number][] = []
  const re = /<!--[\s\S]*?-->|<(script|style|textarea)\b[^>]*>[\s\S]*?<\/\1\s*>/gi
  for (const m of text.matchAll(re)) ranges.push([m.index, m.index + m[0].length])
  return ranges
}

export function expandSelfClosing(text: string): ExpandResult {
  const re = /<([a-zA-Z][\w:.-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)\/>/g
  const found: { tag: string; start: number; end: number }[] = []
  const guarded = protectedRanges(text)
  for (const m of text.matchAll(re)) {
    if (VOID_TAGS.has(m[1].toLowerCase())) continue
    if (guarded.some(([s, e]) => m.index > s && m.index < e)) continue
    found.push({ tag: m[1], start: m.index, end: m.index + m[0].length })
  }
  if (found.length === 0) return { text, expansions: [] }
  let out = text
  for (let i = found.length - 1; i >= 0; i--) {
    const f = found[i]
    const inner = out.slice(f.start, f.end)
    const head = inner.slice(0, inner.length - 2).trimEnd() + '>'
    out = out.slice(0, f.start) + head + '</' + f.tag + '>' + out.slice(f.end)
  }
  const expansions: Expansion[] = found.map((f) => ({ tag: f.tag.toLowerCase(), pos: f.start, raw: text.slice(f.start, f.end) }))
  return { text: out, expansions }
}

function makeMapper(expansions: Expansion[]) {
  type Region = { start: number; headEnd: number; regionEnd: number; delta: number; origEnd: number }
  const regions: Region[] = expansions.map((e) => {
    let headLen = e.raw.length - 2
    while (headLen > 0 && /\s/.test(e.raw[headLen - 1])) headLen--
    headLen += 1
    const tail = '</' + e.tag + '>'
    const regionLen = headLen + tail.length
    const delta = regionLen - e.raw.length
    return {
      start: e.pos,
      headEnd: e.pos + headLen,
      regionEnd: e.pos + regionLen,
      delta,
      origEnd: e.pos + e.raw.length,
    }
  })
  return (p: number): number => {
    let acc = 0
    for (const r of regions) {
      if (p >= r.regionEnd) {
        acc += r.delta
        continue
      }
      if (p > r.start) {
        if (p < r.headEnd) return p - acc
        return Math.min(p - acc, r.origEnd - acc)
      }
      break
    }
    return p - acc
  }
}

interface P5Node {
  nodeName: string
  tagName?: string
  attrs?: { name: string; value: string; prefix?: string }[]
  childNodes?: P5Node[]
  content?: P5Node
  value?: string
  sourceCodeLocation?: any
}

export function parseDocument(source: string, kind: 'html' | 'astro'): ParsedDoc {
  const tplStart = kind === 'astro' ? templateStartOf(source) : 0
  const tpl = source.slice(tplStart)
  const { text: expanded, expansions: tplExp } = expandSelfClosing(tpl)
  const doc = parse(expanded, { sourceCodeLocationInfo: true }) as any

  const mapper = tplExp.length ? makeMapper(tplExp) : (p: number) => p
  const S = (p: number) => tplStart + mapper(p)

  let nextId = 1
  const convert = (n: P5Node, selfClosing: boolean): VNode | null => {
    if (n.nodeName === '#documentType' || n.nodeName === '#document' || n.nodeName === '#shadowRoot') return null
    const loc = n.sourceCodeLocation
    if (n.nodeName === '#text' || n.nodeName === '#comment') {
      if (!loc) return null
      return {
        id: nextId++,
        kind: n.nodeName === '#text' ? 'text' : 'comment',
        tag: n.nodeName,
        rawTag: n.nodeName,
        attrs: [],
        attrLocs: {},
        children: [],
        start: S(loc.startOffset),
        end: S(loc.endOffset),
        startTagStart: S(loc.startOffset),
        startTagEnd: S(loc.endOffset),
        endTagStart: null,
        endTagEnd: null,
        wasSelfClosing: false,
        value: n.value ?? '',
      }
    }
    const attrs: VAttr[] = (n.attrs ?? [])
      .filter((a) => !a.prefix)
      .map((a) => ({ name: a.name, value: a.value ?? '' }))
    const attrLocs: Record<string, { start: number; end: number }> = {}
    const rawLocs = loc?.attrs ?? {}
    for (const name of Object.keys(rawLocs)) {
      attrLocs[name] = { start: S(rawLocs[name].startOffset), end: S(rawLocs[name].endOffset) }
    }
    if (!loc) {
      const node: VNode = {
        id: nextId++,
        kind: 'element',
        tag: n.tagName ?? n.nodeName,
        rawTag: n.tagName ?? n.nodeName,
        attrs: [],
        attrLocs: {},
        children: [],
        start: 0,
        end: 0,
        startTagStart: 0,
        startTagEnd: 0,
        endTagStart: null,
        endTagEnd: null,
        wasSelfClosing: selfClosing,
        synthetic: true,
      }
      const kids = n.tagName === 'template' && n.content ? n.content.childNodes : n.childNodes
      for (const c of kids ?? []) {
        const cv = convert(c, false)
        if (cv) node.children.push(cv)
      }
      return node
    }
    const startTagLoc = loc?.startTag ?? loc
    const endTagLoc = loc?.endTag ?? null
    const rawTag = deriveRawTag(expanded, loc?.startTag?.startOffset ?? loc?.startOffset ?? 0)
    const node: VNode = {
      id: nextId++,
      kind: 'element',
      tag: n.tagName ?? n.nodeName,
      rawTag,
      attrs,
      attrLocs,
      children: [],
      start: S(loc.startOffset),
      end: S(loc.endOffset),
      startTagStart: S(startTagLoc.startOffset),
      startTagEnd: S(startTagLoc.endOffset),
      endTagStart: endTagLoc ? S(endTagLoc.startOffset) : null,
      endTagEnd: endTagLoc ? S(endTagLoc.endOffset) : null,
      wasSelfClosing: selfClosing,
      value: undefined,
    }
    const kids = n.tagName === 'template' && n.content ? n.content.childNodes : n.childNodes
    for (const c of kids ?? []) {
      const cv = convert(c, false)
      if (cv) node.children.push(cv)
    }
    return node
  }

  const html = (doc.childNodes ?? []).find((n: P5Node) => n.nodeName === 'html') as P5Node | undefined
  const body = html?.childNodes?.find((n: P5Node) => n.nodeName === 'body') as P5Node | undefined

  const expansions: Expansion[] = tplExp.map((e) => ({ ...e, pos: tplStart + e.pos }))

  if (kind === 'html') {
    const root = html ? convert(html, false) : null
    if (root) {
      if (!root.children.some((c) => c.kind === 'element' && c.tag === 'head')) {
        root.children.unshift({
          id: nextId++,
          kind: 'element',
          tag: 'head',
          rawTag: 'head',
          attrs: [],
          attrLocs: {},
          children: [],
          start: root.startTagEnd,
          end: root.startTagEnd,
          startTagStart: root.startTagEnd,
          startTagEnd: root.startTagEnd,
          endTagStart: null,
          endTagEnd: null,
          wasSelfClosing: false,
          synthetic: true,
        })
      }
      fillSyntheticRanges(root)
    }
    return { roots: root ? [root] : [], htmlWrap: true, expansions }
  }
  const markSelfClosing = (nodes: P5Node[], out: VNode[]) => {
    for (const n of nodes) {
      const cv = convert(n, isExpandedSelfClosing(n, expansions))
      if (!cv) continue
      if (cv.kind === 'element' && cv.wasSelfClosing) {
        cv.endTagStart = null
        cv.endTagEnd = null
      }
      out.push(cv)
    }
  }
  const roots: VNode[] = []
  if (body) markSelfClosing(body.childNodes ?? [], roots)
  else markSelfClosing(doc.childNodes ?? [], roots)
  return { roots, htmlWrap: false, expansions }
}

function isExpandedSelfClosing(n: P5Node, expansions: Expansion[]): boolean {
  if (!n.sourceCodeLocation) return false
  const start = n.sourceCodeLocation.startTag?.startOffset ?? n.sourceCodeLocation.startOffset
  return expansions.some((e) => e.pos === start)
}

function fillSyntheticRanges(html: VNode): void {
  const synth = html.children.filter((c) => c.synthetic)
  if (synth.length === 0) return
  let cursor = html.startTagEnd
  for (const node of synth) {
    const nextReal = html.children.find((c) => !c.synthetic && c.start >= cursor)
    const end = nextReal ? nextReal.start : html.endTagStart ?? html.end
    node.start = cursor
    node.end = end
    node.startTagStart = cursor
    node.startTagEnd = end
    cursor = end
  }
}

function deriveRawTag(text: string, startTagStart: number): string {
  const m = /^<([a-zA-Z][\w:.-]*)/.exec(text.slice(startTagStart, startTagStart + 80))
  return m ? m[1] : ''
}

export function resolvePath(roots: VNode[], path: number[]): VNode | null {
  let list = roots
  let node: VNode | null = null
  for (const i of path) {
    const elems = list.filter((n) => n.kind === 'element')
    if (i < 0 || i >= elems.length) return null
    node = elems[i]
    list = node.children
  }
  return node
}

export function findPathByStart(roots: VNode[], start: number): number[] | null {
  let list = roots
  const path: number[] = []
  for (;;) {
    const elems = list.filter((n) => n.kind === 'element')
    const exact = elems.findIndex((n) => n.start === start)
    if (exact !== -1) {
      path.push(exact)
      return path
    }
    const host = elems.find((n) => start > n.start && start < n.end)
    if (!host) return null
    path.push(elems.indexOf(host))
    list = host.children
  }
}
