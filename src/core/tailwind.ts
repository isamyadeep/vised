
export type TailwindVersion = 'v4' | 'v3' | 'unknown'

export interface TailwindInfo {
  version: TailwindVersion
  source: string | null
}

export type TailwindMapping =
  | { ok: true; tokens: string[]; removed: string[]; added: string | null; action: string }
  | { ok: false; reason: string }

export interface TailwindClassGroups {
  size: string[]
  weight: string[]
  leading: string[]
  tracking: string[]
}


export async function detectTailwind(assets: Map<string, File>): Promise<TailwindInfo | null> {
  let dep: string | null = null
  const pkg = assets.get('package.json')
  if (pkg && pkg.size < 200_000) {
    try {
      const j = JSON.parse(await pkg.text())
      const deps = { ...(j.dependencies ?? {}), ...(j.devDependencies ?? {}) }
      if (typeof deps.tailwindcss === 'string') dep = deps.tailwindcss
    } catch {}
  }
  let v4Css = false
  let v3Css = false
  let cssKey: string | null = null
  for (const [key, file] of assets) {
    if (!/\.(css|pcss|scss|sass|less)$/i.test(key) || file.size > 400_000) continue
    let text = ''
    try { text = await file.text() } catch { continue }
    if (/@import\s+['"]tailwindcss(?:\/[^'"]*)?['"]|@theme\b|@plugin\b/.test(text)) {
      if (!cssKey) cssKey = key
      v4Css = true
    } else if (/@tailwind\s+(base|components|utilities)/.test(text)) {
      if (!cssKey) cssKey = key
      v3Css = true
    }
  }
  const hasConfig = [...assets.keys()].some((k) => /(^|\/)(tailwind\.config\.[cm]?[jt]s|postcss\.config\.[cm]?[jt]s)$/.test(k))
  if (!dep && !cssKey && !hasConfig) return null
  let version: TailwindVersion = 'unknown'
  if (v4Css) version = 'v4'
  else if (v3Css) version = 'v3'
  else if (dep) version = /^\D*4/.test(dep) ? 'v4' : /^\D*3/.test(dep) ? 'v3' : 'unknown'
  else if (hasConfig) version = 'v3'
  if (version === 'unknown' && dep) version = 'unknown'
  return { version, source: cssKey ?? (dep ? 'package.json' : hasConfig ? 'tailwind.config' : null) }
}


function unescapeCss(raw: string): string {
  return raw
    .replace(/\\([0-9a-fA-F]{1,6}) ?/g, (_, h: string) => {
      try { return String.fromCodePoint(parseInt(h, 16)) } catch { return '' }
    })
    .replace(/\\(.)/g, '$1')
}

function addClassesFromSelector(sel: string, out: Set<string>): void {
  const re = /\.((?:\\(?:[0-9a-fA-F]{1,6}) ?|\\.|[A-Za-z0-9_-])+)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(sel))) {
    const name = unescapeCss(m[1])
    if (name && name.length <= 80) out.add(name)
  }
}

export function extractCssClassNames(css: string): string[] {
  const out = new Set<string>()
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '')
  let start = 0
  for (let i = 0; i < clean.length; i++) {
    const c = clean[i]
    if (c === '{') {
      const prelude = clean.slice(start, i).trim()
      const sel = prelude.slice(prelude.lastIndexOf(';') + 1).trim()
      if (sel && !sel.startsWith('@')) addClassesFromSelector(sel, out)
      start = i + 1
    } else if (c === '}' || c === ';') {
      start = i + 1
    }
  }
  return [...out]
}


const SIZE_WORD = /^(xs|sm|base|lg|xl|[2-9]xl)$/
const ALIGN_WORD = /^(left|center|right|justify|start|end)$/
const WRAP_WORD = /^(wrap|nowrap|balance|pretty)$/

export function splitVariant(token: string): { variant: string; base: string } {
  let depth = 0
  for (let i = token.length - 1; i >= 0; i--) {
    const c = token[i]
    if (c === ']') depth++
    else if (c === '[') depth--
    else if (c === ':' && depth === 0) return { variant: token.slice(0, i + 1), base: token.slice(i + 1) }
  }
  return { variant: '', base: token }
}

function isFontSizeBase(b: string): boolean {
  if (!b.startsWith('text-')) return false
  const rest = b.slice(5)
  if (SIZE_WORD.test(rest)) return true
  if (!rest.startsWith('[') || !rest.endsWith(']')) return false
  const inner = rest.slice(1, -1)
  if (/^(length|size):/.test(inner)) return true
  return /(px|rem|em|%|pt|ch|ex|vh|vw|cqw|cqi|cqh|svh|lvh|dvh|clamp\(|calc\()/.test(inner)
}
function isTextColorBase(b: string): boolean {
  if (!b.startsWith('text-')) return false
  const rest = b.slice(5)
  return !isFontSizeBase(b) && !ALIGN_WORD.test(rest) && !WRAP_WORD.test(rest)
}
function isWeightBase(b: string): boolean {
  if (!b.startsWith('font-')) return false
  const rest = b.slice(5)
  return /^(thin|extralight|light|normal|medium|semibold|bold|extrabold|black)$/.test(rest) || /^\[[0-9]+\]$/.test(rest)
}
function isFontFamilyBase(b: string): boolean {
  return b.startsWith('font-') && !isWeightBase(b)
}
function isBgColorBase(b: string): boolean {
  if (!b.startsWith('bg-')) return false
  const rest = b.slice(3)
  if (/^(fixed|local|scroll|cover|contain|auto|center|top|bottom|left|right|none|repeat|repeat-x|repeat-y|no-repeat|repeat-round|repeat-space)$/.test(rest)) return false
  if (/^(clip|origin|gradient|blend|attachment|size|position|opacity)-/.test(rest)) return false
  if (rest.startsWith('[url(') || rest.startsWith('[image:')) return false
  return true
}

const ALIGN_TEST = (b: string) => b.startsWith('text-') && ALIGN_WORD.test(b.slice(5))
const TRANSFORM_TEST = (b: string) => /^(uppercase|lowercase|capitalize|normal-case)$/.test(b)
const WRAP_TEST = (b: string) => b.startsWith('text-') && WRAP_WORD.test(b.slice(5))

export function isDynamicClassValue(value: string): boolean {
  const v = value.trim()
  return /\$\{/.test(v) || /^[`{]/.test(v)
}

export function classifyTailwindClasses(classes: string[]): TailwindClassGroups {
  const size = new Set<string>()
  const weight = new Set<string>()
  const leading = new Set<string>()
  const tracking = new Set<string>()
  for (const cls of classes) {
    if (splitVariant(cls).variant) continue
    if (isFontSizeBase(cls)) size.add(cls)
    else if (isWeightBase(cls)) weight.add(cls)
    else if (/^leading-/.test(cls)) leading.add(cls)
    else if (/^tracking-/.test(cls)) tracking.add(cls)
  }
  return {
    size: [...size].slice(0, 24),
    weight: [...weight].slice(0, 16),
    leading: [...leading].slice(0, 16),
    tracking: [...tracking].slice(0, 16),
  }
}

function replaceFamily(
  tokens: string[],
  test: (base: string) => boolean,
  newBase: string | null,
): { tokens: string[]; removed: string[]; added: string | null } {
  const removed: string[] = []
  const out: string[] = []
  let insertAt = -1
  for (const t of tokens) {
    const { base } = splitVariant(t)
    if (test(base)) {
      if (insertAt === -1) insertAt = out.length
      removed.push(t)
    } else {
      out.push(t)
    }
  }
  let added: string | null = null
  if (newBase) {
    added = newBase
    const already = out.includes(added)
    if (!already) {
      if (insertAt >= 0) out.splice(insertAt, 0, added)
      else out.push(added)
    }
    if (removed.includes(added)) removed.splice(removed.indexOf(added), 1)
  }
  return { tokens: out, removed, added }
}

const WEIGHT_NAMES: Record<string, string> = {
  '100': 'thin', '200': 'extralight', '300': 'light', '400': 'normal',
  '500': 'medium', '600': 'semibold', '700': 'bold', '800': 'extrabold', '900': 'black',
}

export function arbitraryFontFamily(value: string): string {
  return value.split(',').map((part) => {
    let p = part.trim()
    if (!p) return ''
    if (/^['"].*['"]$/.test(p)) p = p.slice(1, -1)
    if (/\s/.test(p)) return `'${p.replace(/\s+/g, '_')}'`
    return p
  }).filter(Boolean).join(',')
}

const SPACING_PROPS: Record<string, { test: (base: string) => boolean; prefix: string }> = {
  padding: { test: (b) => /^p-/.test(b), prefix: 'p' },
  'padding-top': { test: (b) => /^pt-/.test(b), prefix: 'pt' },
  'padding-right': { test: (b) => /^pr-/.test(b), prefix: 'pr' },
  'padding-bottom': { test: (b) => /^pb-/.test(b), prefix: 'pb' },
  'padding-left': { test: (b) => /^pl-/.test(b), prefix: 'pl' },
  'padding-inline': { test: (b) => /^px-/.test(b), prefix: 'px' },
  'padding-block': { test: (b) => /^py-/.test(b), prefix: 'py' },
  'padding-inline-start': { test: (b) => /^ps-/.test(b), prefix: 'ps' },
  'padding-inline-end': { test: (b) => /^pe-/.test(b), prefix: 'pe' },
  margin: { test: (b) => /^m-/.test(b), prefix: 'm' },
  'margin-top': { test: (b) => /^mt-/.test(b), prefix: 'mt' },
  'margin-right': { test: (b) => /^mr-/.test(b), prefix: 'mr' },
  'margin-bottom': { test: (b) => /^mb-/.test(b), prefix: 'mb' },
  'margin-left': { test: (b) => /^ml-/.test(b), prefix: 'ml' },
  'margin-inline': { test: (b) => /^mx-/.test(b), prefix: 'mx' },
  'margin-block': { test: (b) => /^my-/.test(b), prefix: 'my' },
  'margin-inline-start': { test: (b) => /^ms-/.test(b), prefix: 'ms' },
  'margin-inline-end': { test: (b) => /^me-/.test(b), prefix: 'me' },
  gap: { test: (b) => /^gap-/.test(b), prefix: 'gap' },
  'row-gap': { test: (b) => /^gap-y-/.test(b), prefix: 'gap-y' },
  'column-gap': { test: (b) => /^gap-x-/.test(b), prefix: 'gap-x' },
  width: { test: (b) => /^w-/.test(b), prefix: 'w' },
  height: { test: (b) => /^h-/.test(b), prefix: 'h' },
  'max-width': { test: (b) => /^max-w-/.test(b), prefix: 'max-w' },
  'min-width': { test: (b) => /^min-w-/.test(b), prefix: 'min-w' },
  'border-radius': { test: (b) => /^rounded/.test(b), prefix: 'rounded' },
  opacity: { test: (b) => /^opacity-/.test(b), prefix: 'opacity' },
}

export function mapStyleToClass(prop: string, rawValue: string | null, tokens: string[]): TailwindMapping {
  const value = (rawValue ?? '').trim()
  const removing = value === ''
  const fail = (reason: string): TailwindMapping => ({ ok: false, reason })
  if (value && /[;{}`]/.test(value)) return fail(`The value "${value}" has characters that a class cannot hold.`)
  const arb = (v: string) => v.replace(/\s*,\s*/g, ',').replace(/\s+/g, '_')

  const finish = (test: (base: string) => boolean, newBase: string | null): TailwindMapping => {
    const res = replaceFamily(tokens, test, newBase)
    if (!res.added && res.removed.length === 0) {
      return { ok: true, tokens: res.tokens, removed: [], added: null, action: 'no matching class to change' }
    }
    const action = res.added
      ? (res.removed.length ? `${res.removed.join(' ')} → ${res.added}` : `added ${res.added}`)
      : `removed ${res.removed.join(' ')}`
    return { ok: true, tokens: res.tokens, removed: res.removed, added: res.added, action }
  }

  if (prop === 'font-size') return finish(isFontSizeBase, removing ? null : `text-[${arb(value)}]`)
  if (prop === 'color') return finish(isTextColorBase, removing ? null : `text-[${arb(value)}]`)
  if (prop === 'background-color') return finish(isBgColorBase, removing ? null : `bg-[${arb(value)}]`)
  if (prop === 'font-weight') {
    if (removing) return finish(isWeightBase, null)
    if (/^\d+$/.test(value)) return finish(isWeightBase, WEIGHT_NAMES[value] ? `font-${WEIGHT_NAMES[value]}` : `font-[${value}]`)
    if (/^[a-z]+$/i.test(value)) return finish(isWeightBase, `font-${value.toLowerCase()}`)
    return fail(`The font weight "${value}" is not a number.`)
  }
  if (prop === 'font-family') {
    if (removing) return finish(isFontFamilyBase, null)
    return finish(isFontFamilyBase, `font-[${arbitraryFontFamily(value)}]`)
  }
  if (prop === 'line-height') return finish((b) => /^leading-/.test(b), removing ? null : `leading-[${arb(value)}]`)
  if (prop === 'letter-spacing') return finish((b) => /^tracking-/.test(b), removing ? null : `tracking-[${arb(value)}]`)
  if (prop === 'text-align') {
    if (removing) return finish(ALIGN_TEST, null)
    if (!ALIGN_WORD.test(value)) return fail(`The text-align value "${value}" has no class mapping.`)
    return finish(ALIGN_TEST, `text-${value}`)
  }
  if (prop === 'text-transform') {
    if (removing || value === 'none') return finish(TRANSFORM_TEST, null)
    if (!/^(uppercase|lowercase|capitalize)$/.test(value)) return fail(`The text-transform value "${value}" has no class mapping.`)
    return finish(TRANSFORM_TEST, value)
  }
  if (prop === 'text-wrap') {
    if (removing) return finish(WRAP_TEST, null)
    const map: Record<string, string> = { wrap: 'text-wrap', nowrap: 'text-nowrap', balance: 'text-balance', pretty: 'text-pretty' }
    if (!map[value]) return fail(`The text-wrap value "${value}" has no class mapping.`)
    return finish(WRAP_TEST, map[value])
  }
  if (prop === 'object-fit') {
    const fits: Record<string, string> = { fill: 'object-fill', contain: 'object-contain', cover: 'object-cover', none: 'object-none', 'scale-down': 'object-scale-down' }
    const isFit = (b: string) => /^object-/.test(b)
    if (removing || value === '') return finish(isFit, null)
    if (!fits[value]) return fail('The object-fit value "' + value + '" has no class mapping.')
    return finish(isFit, fits[value])
  }
  const sp = SPACING_PROPS[prop]
  if (sp) return finish(sp.test, removing ? null : `${sp.prefix}-[${arb(value)}]`)
  return fail(`No Tailwind class mapping for "${prop}" yet. Edit the class in the source.`)
}


export interface ThemeVar {
  name: string
  value: string
  start: number
  end: number
  cssKey: string
}

export function parseThemeVars(css: string, cssKey: string): ThemeVar[] {
  const out: ThemeVar[] = []
  const re = /@theme\b[^{]*\{/g
  let m: RegExpExecArray | null
  while ((m = re.exec(css))) {
    const open = m.index + m[0].length - 1
    let depth = 0
    let close = css.length
    for (let i = open; i < css.length; i++) {
      if (css[i] === '{') depth++
      else if (css[i] === '}') {
        depth--
        if (depth === 0) { close = i; break }
      }
    }
    const body = css.slice(open + 1, close)
    const varRe = /(--[A-Za-z0-9_-]+)\s*:\s*([^;{}]+);/g
    let v: RegExpExecArray | null
    while ((v = varRe.exec(body))) {
      const value = v[2].trim()
      const colon = v[0].indexOf(':') + 1
      const rawAfter = v[0].slice(colon)
      const lead = rawAfter.length - rawAfter.trimStart().length
      const start = open + 1 + v.index + colon + lead
      out.push({ name: v[1], value, start, end: start + value.length, cssKey })
    }
    re.lastIndex = close + 1
  }
  return out
}

export function setThemeVarInCss(css: string, v: ThemeVar, newValue: string): string {
  if (v.start < 0 || v.end > css.length || v.start >= v.end) return css
  return css.slice(0, v.start) + newValue + css.slice(v.end)
}

export async function readThemeVars(assets: Map<string, File>): Promise<ThemeVar[]> {
  const out: ThemeVar[] = []
  for (const [key, file] of assets) {
    if (!/\.(css|pcss|scss|sass|less)$/i.test(key) || file.size > 400_000) continue
    let text = ''
    try { text = await file.text() } catch { continue }
    if (!text.includes('@theme')) continue
    out.push(...parseThemeVars(text, key))
    if (out.length >= 60) break
  }
  return out.slice(0, 60)
}
