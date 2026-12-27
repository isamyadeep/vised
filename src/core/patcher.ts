import type { VNode, VAttr, Edit, NodePath, ParsedDoc } from './types'
import { resolvePath, isVoidTag } from './parse'

export function escAttr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
}

export function applyEdits(source: string, edits: Edit[]): string {
  const sorted = [...edits].sort((a, b) => b.start - a.start)
  let out = source
  for (const e of sorted) {
    out = out.slice(0, e.start) + e.replacement + out.slice(e.end)
  }
  return out
}

export function setAttributes(source: string, vnode: VNode, attrs: VAttr[]): string {
  if (vnode.synthetic) return source
  const edits: Edit[] = []
  const newNames = new Set(attrs.map((a) => a.name))

  for (const orig of vnode.attrs) {
    const next = attrs.find((a) => a.name === orig.name)
    const loc = vnode.attrLocs[orig.name]
    if (!next) {
      if (loc) {
        const s = loc.start > 0 && /\s/.test(source[loc.start - 1]) ? loc.start - 1 : loc.start
        edits.push({ start: s, end: loc.end, replacement: '' })
      }
    } else if (next.value !== orig.value && loc) {
      edits.push({ start: loc.start, end: loc.end, replacement: `${orig.name}="${escAttr(next.value)}"` })
    }
  }
  for (const a of attrs) {
    if (!vnode.attrs.some((o) => o.name === a.name)) {
      const tagText = source.slice(vnode.startTagStart, vnode.startTagEnd)
      const insertAt = tagText.endsWith('/>') ? vnode.startTagEnd - 2 : vnode.startTagEnd - 1
      edits.push({ start: insertAt, end: insertAt, replacement: ` ${a.name}="${escAttr(a.value)}"` })
    }
  }
  void newNames
  return applyEdits(source, edits)
}

export function setText(source: string, vnode: VNode, text: string): string {
  return applyEdits(source, [{ start: vnode.start, end: vnode.end, replacement: text }])
}

export function deleteElement(source: string, vnode: VNode): string {
  if (vnode.synthetic) return source
  let s = vnode.start
  let e = vnode.end
  const lineStart = source.lastIndexOf('\n', s - 1) + 1
  const before = source.slice(lineStart, s)
  const nl = source.indexOf('\n', e)
  const after = nl === -1 ? source.slice(e) : source.slice(e, nl)
  const lineIsBlank = (t: string) => /^[ \t]*$/.test(t)
  if (lineIsBlank(before) && lineIsBlank(after)) {
    s = lineStart
    e = nl === -1 ? source.length : nl + 1
  }
  return applyEdits(source, [{ start: s, end: e, replacement: '' }])
}

export function duplicateElement(source: string, vnode: VNode): string {
  if (vnode.synthetic) return source
  const content = source.slice(vnode.start, vnode.end)
  const lineStart = source.lastIndexOf('\n', vnode.start - 1) + 1
  const indent = /^[ \t]*$/.test(source.slice(lineStart, vnode.start))
    ? source.slice(lineStart, vnode.start)
    : ''
  const nl = source.indexOf('\n', vnode.end)
  const restBlank = nl === -1 ? true : /^[ \t]*$/.test(source.slice(vnode.end, nl))
  if (indent && restBlank) {
    const insertAt = nl === -1 ? source.length : nl
    return applyEdits(source, [{ start: insertAt, end: insertAt, replacement: '\n' + indent + content }])
  }
  return applyEdits(source, [{ start: vnode.end, end: vnode.end, replacement: content }])
}

export function moveElement(source: string, parsed: ParsedDoc, path: NodePath, dir: -1 | 1): string | null {
  const moving = resolvePath(parsed.roots, path)
  if (!moving || moving.synthetic) return null
  const parentPath = path.slice(0, -1)
  const idx = path[path.length - 1]
  const siblings = getChildren(parsed, parentPath).filter((n) => n.kind === 'element')
  const other = siblings[idx + dir]
  if (!other || other.synthetic) return null
  const vnode = siblings[idx]
  const [first, second] = dir === -1 ? [other, vnode] : [vnode, other]
  const prefixEnd = first.end
  const between = source.slice(first.end, second.start)
  const secondText = source.slice(second.start, second.end)
  const firstText = source.slice(first.start, prefixEnd)
  const pre = source.slice(0, first.start)
  const post = source.slice(second.end)
  return pre + secondText + between + firstText + post
}

function getChildren(parsed: ParsedDoc, path: NodePath): VNode[] {
  if (path.length === 0) return parsed.roots
  const node = resolvePath(parsed.roots, path)
  return node ? node.children : []
}

export function escapeHtmlText(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

export function insertSnippet(
  source: string,
  vnode: VNode,
  position: 'after' | 'before' | 'inside',
  snippet: string,
): { source: string; start: number } | null {
  if (position === 'inside' && vnode.endTagStart === null) return null
  const lineStart = source.lastIndexOf('\n', vnode.start - 1) + 1
  const linePrefix = source.slice(lineStart, vnode.start)
  const targetIndent = /^[ \t]*$/.test(linePrefix) ? linePrefix : ''

  let at: number
  let text: string
  let start: number

  if (position === 'inside') {
    at = vnode.endTagStart!
    const inner = source.slice(vnode.startTagEnd, at)
    const cm = /\n([ \t]+)\S/.exec(inner)
    const childIndent = cm ? cm[1] : (targetIndent ? targetIndent + '  ' : '  ')
    const nl = source.lastIndexOf('\n', at - 1)
    const tailWs = nl === -1 ? '' : source.slice(nl + 1, at)
    if ((inner.trim() === '' || /\n[ \t]*$/.test(inner)) && nl !== -1 && /^[ \t]*$/.test(tailWs)) {
      const reindent: Edit[] = [{ start: nl + 1, end: at, replacement: childIndent + snippet + '\n' + tailWs }]
      return { source: applyEdits(source, reindent), start: nl + 1 + childIndent.length }
    }
    text = '\n' + childIndent + snippet + '\n' + targetIndent
    start = at + 1 + childIndent.length
  } else if (position === 'after') {
    const nl = source.indexOf('\n', vnode.end)
    const restBlank = nl === -1 ? true : /^[ \t]*$/.test(source.slice(vnode.end, nl))
    at = vnode.end
    if (restBlank) {
      text = '\n' + targetIndent + snippet
      start = at + 1 + targetIndent.length
    } else {
      text = snippet
      start = at
    }
  } else {
    at = vnode.start
    if (targetIndent) {
      text = snippet + '\n' + targetIndent
      start = at
    } else {
      text = snippet
      start = at
    }
  }
  return { source: applyEdits(source, [{ start: at, end: at, replacement: text }]), start }
}

export function renameTag(source: string, vnode: VNode, newTag: string): string | null {
  if (vnode.synthetic) return null
  if (!/^[a-zA-Z][\w:-]*$/.test(newTag)) return null
  if (vnode.endTagStart === null && !isVoidTag(newTag)) return null
  if (isVoidTag(newTag) && vnode.endTagStart !== null) return null
  const edits: Edit[] = [
    { start: vnode.startTagStart, end: vnode.startTagStart + 1 + vnode.rawTag.length, replacement: '<' + newTag },
  ]
  if (vnode.endTagStart !== null) {
    edits.push({ start: vnode.endTagStart, end: vnode.endTagStart + 2 + vnode.rawTag.length, replacement: '</' + newTag })
  }
  return applyEdits(source, edits)
}

export function setTextInner(source: string, vnode: VNode, text: string): string | null {
  if (vnode.synthetic || vnode.endTagStart === null) return null
  return applyEdits(source, [{ start: vnode.startTagEnd, end: vnode.endTagStart, replacement: escapeHtmlText(text) }])
}


export function setAttrByPath(source: string, parsed: ParsedDoc, path: NodePath, name: string, value: string | null): string | null {
  const vnode = resolvePath(parsed.roots, path)
  if (!vnode || vnode.kind !== 'element') return null
  const attrs: VAttr[] = value === null
    ? vnode.attrs.filter((a) => a.name !== name)
    : vnode.attrs.some((a) => a.name === name)
      ? vnode.attrs.map((a) => (a.name === name ? { name, value: value as string } : a))
      : [...vnode.attrs, { name, value: value as string }]
  return setAttributes(source, vnode, attrs)
}

export function setAllAttrs(source: string, parsed: ParsedDoc, path: NodePath, attrs: VAttr[]): string | null {
  const vnode = resolvePath(parsed.roots, path)
  if (!vnode || vnode.kind !== 'element') return null
  return setAttributes(source, vnode, attrs)
}
