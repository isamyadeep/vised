import { useEffect, useMemo, useState } from 'react'
import { useStore } from '../state/store'
import type { VNode } from '../core/types'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip'
import {
  Globe, Cog, AppWindow, Info, Type, Link2, Palette, Braces, PanelTop, Compass,
  LayoutDashboard, Layers, Newspaper, PanelRight, PanelBottom, Square, Circle,
  AlignLeft, Heading1, Heading2, Heading3, Heading4, Heading5, Heading6, List,
  ListOrdered, CircleDot, Link, Image, MousePointerClick, TextCursorInput,
  ListFilter, Text, ClipboardList, Table, Rows3, Shapes, Frame, Video,
  AudioLines, PictureInPicture2, Package, MessageSquare, Search,
  ChevronsUpDown, ChevronsDownUp, ChevronRight,
  type LucideIcon,
} from 'lucide-react'

const TAG_ICONS: Record<string, LucideIcon> = {
  html: Globe,
  head: Cog,
  body: AppWindow,
  meta: Info,
  title: Type,
  link: Link2,
  style: Palette,
  script: Braces,
  header: PanelTop,
  nav: Compass,
  main: LayoutDashboard,
  section: Layers,
  article: Newspaper,
  aside: PanelRight,
  footer: PanelBottom,
  div: Square,
  span: Circle,
  p: AlignLeft,
  h1: Heading1,
  h2: Heading2,
  h3: Heading3,
  h4: Heading4,
  h5: Heading5,
  h6: Heading6,
  ul: List,
  ol: ListOrdered,
  li: CircleDot,
  a: Link,
  img: Image,
  picture: Image,
  button: MousePointerClick,
  input: TextCursorInput,
  select: ListFilter,
  textarea: Text,
  form: ClipboardList,
  table: Table,
  tr: Rows3,
  td: Shapes,
  th: Shapes,
  svg: Shapes,
  canvas: Frame,
  video: Video,
  audio: AudioLines,
  iframe: PictureInPicture2,
  template: Package,
}

function tagIcon(node: VNode): LucideIcon {
  if (node.kind === 'comment') return MessageSquare
  if (node.kind === 'text') return Type
  return TAG_ICONS[node.tag] ?? Square
}

function labelFor(n: VNode): string {
  if (n.kind === 'text') {
    const t = (n.value ?? '').trim()
    return t ? `“${t.slice(0, 28)}${t.length > 28 ? '…' : ''}”` : 'text'
  }
  if (n.kind === 'comment') {
    const t = (n.value ?? '').trim()
    return t ? `“${t.slice(0, 28)}${t.length > 28 ? '…' : ''}”` : 'comment'
  }
  let s = n.rawTag || n.tag
  const id = n.attrs.find((a) => a.name === 'id')?.value
  const cls = n.attrs.find((a) => a.name === 'class')?.value
  if (id) s += `#${id}`
  if (cls) s += '.' + cls.trim().split(/\s+/).slice(0, 2).join('.')
  return s
}

function nodeMatches(n: VNode, q: string): boolean {
  const hay = [
    n.kind === 'element' ? n.rawTag : '',
    n.kind === 'element' ? n.tag : '',
    n.attrs.find((a) => a.name === 'id')?.value ?? '',
    n.attrs.find((a) => a.name === 'class')?.value ?? '',
    n.kind === 'text' || n.kind === 'comment' ? n.value ?? '' : '',
  ]
    .join(' ')
    .toLowerCase()
  return hay.includes(q)
}

function collectElementPaths(roots: VNode[]): string[] {
  const out: string[] = []
  const walk = (n: VNode, key: string) => {
    if (n.kind !== 'element') return
    out.push(key)
    n.children.filter((c) => c.kind === 'element').forEach((c, i) => walk(c, key ? `${key}/${i}` : String(i)))
  }
  roots.forEach((r, i) => walk(r, String(i)))
  return out
}

interface TreeItemProps {
  node: VNode
  path: number[]
  expanded: Set<string>
  onToggle: (key: string) => void
  visible: Set<string> | null
}

function TreeItem({ node, path, expanded, onToggle, visible }: TreeItemProps) {
  const selected = useStore((s) => s.selected)
  const select = useStore((s) => s.select)
  const marks = useStore((s) => s.astroMarks).get(node.id)
  const key = path.join('/')
  const isElement = node.kind === 'element'
  const elems = node.children.filter((c) => c.kind === 'element')
  const hasKids = isElement && elems.length > 0
  const isSelected = selected && selected.join('/') === key
  const Icon = tagIcon(node)

  if (visible && !visible.has(key)) return null

  const open = visible ? true : expanded.has(key)
  const textLike = node.kind !== 'element'

  return (
    <div>
      <div
        role="treeitem"
        aria-selected={!!isSelected}
        aria-expanded={hasKids ? open : undefined}
        tabIndex={0}
        className={'tree-item' + (isSelected ? ' selected' : '')}
        style={{ paddingLeft: path.length * 12 + 4 }}
        onClick={() => select(path)}
        onDoubleClick={() => { if (hasKids) onToggle(key) }}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(path) }
          else if (e.key === 'ArrowRight' && hasKids && !open) { e.preventDefault(); onToggle(key) }
          else if (e.key === 'ArrowLeft' && hasKids && open) { e.preventDefault(); onToggle(key) }
        }}
      >
        {hasKids ? (
          <button
            className={'twist' + (open ? ' open' : '')}
            onClick={(e) => { e.stopPropagation(); onToggle(key) }}
            title={open ? 'Collapse' : 'Expand'}
          >
            <ChevronRight size={11} />
          </button>
        ) : (
          <span className="twist empty" />
        )}
        <span className={'tree-icon' + (textLike ? ' dim' : '')}>
          <Icon size={12} />
        </span>
        <span
          className={'tree-label' + (textLike ? ' tree-text' : '')}
          title={isElement ? `<${labelFor(node)}>` : (node.value ?? '')}
        >
          {isElement ? `<${labelFor(node)}>` : labelFor(node)}
        </span>
        {marks?.loop && <span className="tree-badge loop" title="Inside a loop — edits apply to every item">loop</span>}
        {marks?.condition && !marks.loop && <span className="tree-badge cond" title="Inside a condition — shown only when the condition is true">if</span>}
        {marks?.component && <span className="tree-badge comp" title="Component tag — output comes from the component file">component</span>}
        {marks?.slot && !marks.component && <span className="tree-badge slot" title="Inside a component — content passed into the component">slot</span>}
        {hasKids && !open && <span className="tree-count">{elems.length}</span>}
      </div>
      {open && hasKids && elems.map((c, i) => (
        <TreeItem key={c.id} node={c} path={[...path, i]} expanded={expanded} onToggle={onToggle} visible={visible} />
      ))}
      {open && node.children.filter((c) => c.kind === 'text' && (c.value ?? '').trim()).map((c) => (
        <TreeItem key={c.id} node={c} path={path} expanded={expanded} onToggle={onToggle} visible={visible} />
      ))}
    </div>
  )
}

export function DomTree() {
  const parsed = useStore((s) => s.parsed)
  const selected = useStore((s) => s.selected)
  const docKey = useStore((s) => s.docKey)
  const epoch = useStore((s) => s.iframeEpoch)
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [query, setQuery] = useState('')

  const allPaths = useMemo(() => (parsed ? collectElementPaths(parsed.roots) : []), [parsed])
  useEffect(() => {
    setExpanded(new Set(allPaths.filter((k) => k.split('/').length < 3)))
    setQuery('')
  }, [docKey, epoch]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!selected || selected.length === 0) return
    setExpanded((prev) => {
      const next = new Set(prev)
      for (let i = 1; i <= selected.length; i++) next.add(selected.slice(0, i).join('/'))
      return next
    })
  }, [selected])

  useEffect(() => {
    if (!selected) return
    const el = document.querySelector('.tree-item.selected')
    el?.scrollIntoView({ block: 'nearest' })
  }, [selected, expanded])

  const filter = query.trim().toLowerCase()
  const visible = useMemo(() => {
    if (!filter || !parsed) return null
    const vis = new Set<string>()
    const walk = (n: VNode, key: string): boolean => {
      let any = nodeMatches(n, filter)
      if (!any && n.kind === 'element') {
        any = n.children.some((c) => (c.kind === 'text' || c.kind === 'comment') && (c.value ?? '').toLowerCase().includes(filter))
      }
      n.children.filter((c) => c.kind === 'element').forEach((c, i) => {
        if (walk(c, key ? `${key}/${i}` : String(i))) any = true
      })
      if (any) vis.add(key)
      return any
    }
    parsed.roots.forEach((r, i) => walk(r, String(i)))
    return vis
  }, [parsed, filter])

  const toggle = (key: string) => {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }
  const expandAll = () => setExpanded(new Set(allPaths))
  const collapseAll = () => setExpanded(new Set(allPaths.filter((k) => k.split('/').length < 3)))

  if (!parsed) return <div className="dom-tree empty-hint">No document.</div>

  const roots = parsed.roots.filter((n) => n.kind === 'element')
  const matchCount = visible ? visible.size : null

  return (
    <div className="dom-tree">
      <div className="pane-title-bar">
        <span className="pane-title">DOM Tree</span>
        <span className="spacer" />
        {matchCount !== null && <span className="tree-match-count">{matchCount} match{matchCount === 1 ? '' : 'es'}</span>}
        <Tooltip>
          <TooltipTrigger render={<Button size="icon-xs" variant="ghost" onClick={collapseAll} />}>
            <ChevronsDownUp />
          </TooltipTrigger>
          <TooltipContent>Collapse all</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger render={<Button size="icon-xs" variant="ghost" onClick={expandAll} />}>
            <ChevronsUpDown />
          </TooltipTrigger>
          <TooltipContent>Expand all</TooltipContent>
        </Tooltip>
      </div>
      <div className="tree-search">
        <Search size={12} className="tree-search-icon" />
        <Input size="sm" className="text-xs" value={query} placeholder="filter by tag, #id, .class, text…" onChange={(e) => setQuery(e.target.value)} spellCheck={false} />
        {query && (
          <button className="chip-x tree-search-clear" title="Clear filter" onClick={() => setQuery('')}>×</button>
        )}
      </div>
      <ScrollArea className="tree-scroll size-auto flex-1" scrollbarGutter>
        <div className="tree-content" role="tree" aria-label="DOM tree">
          {roots.map((n, i) => (
            <TreeItem key={n.id} node={n} path={[i]} expanded={expanded} onToggle={toggle} visible={visible} />
          ))}
          {matchCount === 0 && <div className="tree-hint">No elements match “{query}”.</div>}
          {!selected && !filter && <div className="tree-hint">Click an element to select</div>}
        </div>
      </ScrollArea>
    </div>
  )
}
