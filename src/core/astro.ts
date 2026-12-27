import { isVoidTag, protectedRanges, templateStartOf } from './parse'
import type { VNode } from './types'

export interface AstroVersion {
  version: string
  major: number
}

export interface UnclosedTag {
  tag: string
  line: number
}

export interface NodeMarks {
  loop: boolean
  condition: boolean
  component: boolean
  slot: boolean
}

export type ExprSpan = [number, number]

export function parseAstroVersion(packageJsonText: string): AstroVersion | null {
  let pkg: any
  try {
    pkg = JSON.parse(packageJsonText)
  } catch {
    return null
  }
  const raw = pkg?.dependencies?.astro ?? pkg?.devDependencies?.astro
  if (typeof raw !== 'string') return null
  const m = /(\d+)(?:\.(\d+))?(?:\.(\d+))?/.exec(raw)
  if (!m) return null
  const version = m[1] + (m[2] !== undefined ? '.' + m[2] : '') + (m[3] !== undefined ? '.' + m[3] : '')
  return { version, major: Number(m[1]) }
}

export async function readAstroVersion(assets: Map<string, File>): Promise<AstroVersion | null> {
  const pkg = assets.get('package.json')
  if (!pkg) return null
  try {
    return parseAstroVersion(await pkg.text())
  } catch {
    return null
  }
}

export function lineOf(source: string, offset: number): number {
  let line = 1
  const end = Math.min(offset, source.length)
  for (let i = 0; i < end; i++) if (source.charCodeAt(i) === 10) line++
  return line
}

export function findUnclosedTags(source: string, roots: VNode[]): UnclosedTag[] {
  const out: UnclosedTag[] = []
  const walk = (n: VNode) => {
    if (n.kind === 'element') {
      if (!n.synthetic && !n.wasSelfClosing && n.endTagStart === null && !isVoidTag(n.tag)) {
        out.push({ tag: n.rawTag || n.tag, line: lineOf(source, n.start) })
      }
      n.children.forEach(walk)
    }
  }
  roots.forEach(walk)
  return out
}

export function scanExpressionSpans(source: string, kind: 'html' | 'astro'): ExprSpan[] {
  if (kind !== 'astro') return []
  const from = templateStartOf(source)
  const guarded = protectedRanges(source.slice(from)).map(([s, e]): ExprSpan => [s + from, e + from])
  const spans: ExprSpan[] = []
  const stack: number[] = []
  let g = 0
  for (let i = from; i < source.length; i++) {
    while (g < guarded.length && guarded[g][1] <= i) g++
    if (g < guarded.length && guarded[g][0] <= i) {
      i = guarded[g][1] - 1
      continue
    }
    const ch = source[i]
    if (ch === '{') stack.push(i)
    else if (ch === '}' && stack.length > 0) spans.push([stack.pop() as number, i])
  }
  return spans
}

export function isComponentTag(rawTag: string): boolean {
  return /^[A-Z]/.test(rawTag) || rawTag.includes('.')
}

type SpanKind = 'loop' | 'condition' | 'expr'

function classifySpan(source: string, span: ExprSpan, hasMarkup: boolean): SpanKind {
  if (!hasMarkup) return 'expr'
  const text = source.slice(span[0] + 1, span[1])
  if (/\.(map|flatMap)\s*\(/.test(text) || /\bfor\s*(await)?\s*\(/.test(text)) return 'loop'
  if (/\bif\s*\(/.test(text) || /&&|\|\||\?\?/.test(text) || /\?(?!\.|\?)/.test(text)) return 'condition'
  return 'expr'
}

function walkNodes(roots: VNode[], fn: (n: VNode) => void): void {
  const visit = (n: VNode) => {
    fn(n)
    n.children.forEach(visit)
  }
  roots.forEach(visit)
}

export function analyzeAstro(source: string, roots: VNode[], kind: 'html' | 'astro'): Map<number, NodeMarks> {
  const marks = new Map<number, NodeMarks>()
  if (kind !== 'astro') return marks
  const rawSpans = scanExpressionSpans(source, kind)
  const elements: VNode[] = []
  walkNodes(roots, (n) => {
    if (n.kind === 'element' && !n.synthetic) elements.push(n)
  })
  const spans = rawSpans.map((s) => ({
    start: s[0],
    end: s[1],
    kind: classifySpan(source, s, elements.some((el) => el.start > s[0] && el.end <= s[1])),
  }))

  const visit = (n: VNode, inComp: boolean) => {
    const m: NodeMarks = { loop: false, condition: false, component: false, slot: false }
    if (!n.synthetic && n.start < n.end) {
      for (const sp of spans) {
        if (n.start > sp.start && n.end <= sp.end) {
          if (sp.kind === 'loop') m.loop = true
          else if (sp.kind === 'condition') m.condition = true
        }
      }
    }
    const isComp = n.kind === 'element' && !n.synthetic && isComponentTag(n.rawTag)
    if (isComp) m.component = true
    if (inComp && !isComp) m.slot = true
    if (n.kind !== 'comment') marks.set(n.id, m)
    for (const c of n.children) visit(c, inComp || isComp)
  }
  roots.forEach((r) => visit(r, false))
  return marks
}

export function hasExpressionInRange(spans: ExprSpan[], start: number, end: number): boolean {
  return spans.some(([s, e]) => s < end && e > start)
}
