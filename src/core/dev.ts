import type { NodePath, ParsedDoc, VNode } from './types'

export interface DevComputedMessage {
  src?: string | null
  inline?: string
  computed?: Record<string, string> | null
  ctx?: { ownFontSize: number | null; parentFontSize: number | null; rootFontSize: number | null }
}

export interface DevSelectMessage extends DevComputedMessage {
  tag?: string
}

export interface DevSrc {
  file: string
  line: number | null
  col: number | null
}

export function normalizeDevUrl(input: string): string | null {
  let s = input.trim()
  if (!s) return null
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) {
    if (!/^https?:\/\//i.test(s)) return null
  } else {
    s = 'http://' + s
  }
  try {
    const u = new URL(s)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
    if (!u.hostname) return null
    return (u.origin + u.pathname).replace(/\/+$/, '')
  } catch {
    return null
  }
}

export function normalizeSourceFile(file: string): string {
  let f = file.trim()
  if (/^file:\/\//i.test(f)) {
    try {
      f = decodeURIComponent(f.slice(7))
    } catch {
      f = f.slice(7)
    }
    if (/^\/[A-Za-z]:\//.test(f)) f = f.slice(1)
  }
  return f.replace(/\\/g, '/').replace(/^\.\//, '')
}

export function parseDevSrc(src: string | null | undefined): DevSrc | null {
  if (!src) return null
  const parts = String(src).trim().split(':')
  let line: number | null = null
  let col: number | null = null
  if (parts.length >= 2 && /^\d+$/.test(parts[parts.length - 1])) {
    if (parts.length >= 3 && /^\d+$/.test(parts[parts.length - 2])) {
      col = Number(parts.pop())
      line = Number(parts.pop())
    } else {
      line = Number(parts.pop())
    }
  }
  return { file: normalizeSourceFile(parts.join(':')), line, col }
}

export function sameSourceFile(a: string, b: string): boolean {
  const x = '/' + normalizeSourceFile(a).replace(/^\/+/, '')
  const y = '/' + normalizeSourceFile(b).replace(/^\/+/, '')
  if (x === y) return true
  return x.endsWith(y) || y.endsWith(x)
}

function lineStartsOf(source: string): number[] {
  const starts = [0]
  for (let i = 0; i < source.length; i++) if (source.charCodeAt(i) === 10) starts.push(i + 1)
  return starts
}

function lineColAt(starts: number[], offset: number): { line: number; col: number } {
  let lo = 0
  let hi = starts.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (starts[mid] <= offset) lo = mid
    else hi = mid - 1
  }
  return { line: lo + 1, col: offset - starts[lo] + 1 }
}

export function sourceMarkOf(docKey: string | null, fileName: string | null, source: string, node: VNode): string | null {
  const file = docKey ?? fileName
  if (!file || node.synthetic) return null
  const { line, col } = lineColAt(lineStartsOf(source), node.start)
  return `${file}:${line}:${col}`
}

export function findNodeByDevSrc(parsed: ParsedDoc, source: string, docKey: string | null, src: string): NodePath | null {
  const loc = parseDevSrc(src)
  if (!loc || loc.line === null || !docKey || !sameSourceFile(loc.file, docKey)) return null
  const starts = lineStartsOf(source)
  const all: { node: VNode; path: NodePath }[] = []
  const walk = (node: VNode, path: NodePath) => {
    if (node.kind !== 'element') return
    all.push({ node, path })
    node.children.filter((c) => c.kind === 'element').forEach((c, i) => walk(c, [...path, i]))
  }
  parsed.roots.filter((r) => r.kind === 'element').forEach((r, i) => walk(r, [i]))
  let lineMatch: NodePath | null = null
  for (const { node, path } of all) {
    if (node.synthetic) continue
    const p = lineColAt(starts, node.start)
    if (p.line !== loc.line) continue
    if (loc.col !== null) {
      const c = lineColAt(starts, node.startTagEnd)
      if (p.col === loc.col || (c.line === loc.line && c.col === loc.col)) return path
    }
    if (!lineMatch) lineMatch = path
  }
  return lineMatch
}

export function devSrcMatches(mark: string, src: string): boolean {
  const a = parseDevSrc(mark)
  const b = parseDevSrc(src)
  if (!a || !b || a.line === null || b.line === null) return false
  if (a.line !== b.line || !sameSourceFile(a.file, b.file)) return false
  return true
}
