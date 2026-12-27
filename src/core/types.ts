export type NodeKind = 'element' | 'text' | 'comment'

export interface VAttr {
  name: string
  value: string
}

export interface AttrLoc {
  start: number
  end: number
}

export interface VNode {
  id: number
  kind: NodeKind
  tag: string
  rawTag: string
  attrs: VAttr[]
  attrLocs: Record<string, AttrLoc>
  children: VNode[]
  start: number
  end: number
  startTagStart: number
  startTagEnd: number
  endTagStart: number | null
  endTagEnd: number | null
  wasSelfClosing: boolean
  synthetic?: boolean
  value?: string
}

export interface Expansion {
  tag: string
  pos: number
  raw: string
}

export interface ParsedDoc {
  roots: VNode[]
  htmlWrap: boolean
  expansions: Expansion[]
}

export type NodePath = number[]

export interface Edit {
  start: number
  end: number
  replacement: string
}
