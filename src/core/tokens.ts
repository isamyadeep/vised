import { templateStartOf } from './parse'
import { resolveAssetUrl } from './fsio'
import { docDirOf } from './fsio'

export interface TokenVar {
  name: string
  value: string
}

export interface DesignTokens {
  fonts: string[]
  fontVars: TokenVar[]
  sizeVars: TokenVar[]
  colorVars: TokenVar[]
  textClasses: {
    size: string[]
    weight: string[]
    leading: string[]
    tracking: string[]
  }
}

export const EMPTY_TOKENS: DesignTokens = {
  fonts: [],
  fontVars: [],
  sizeVars: [],
  colorVars: [],
  textClasses: { size: [], weight: [], leading: [], tracking: [] },
}

const MAX_CSS_BYTES = 400_000

export async function extractDesignTokens(
  source: string,
  kind: 'html' | 'astro',
  assets: Map<string, File>,
  docKey: string | null,
): Promise<DesignTokens> {
  try {
    const regionStart = kind === 'astro' ? templateStartOf(source) : 0
    const region = source.slice(regionStart)

    const chunks: string[] = []
    for (const m of region.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)) chunks.push(m[1])

    const docDir = docDirOf(docKey)
    const hrefs = [...region.matchAll(/<link[^>]+href\s*=\s*["']([^"']+)["'][^>]*>/gi)]
      .map((m) => m[1])
      .filter((h) => /\.css(\?|#|$)/i.test(h))
    await Promise.all(hrefs.slice(0, 24).map(async (h) => {
      const key = resolveAssetUrl(assets, docDir, h)
      const file = key ? assets.get(key) : null
      if (!file || file.size > MAX_CSS_BYTES) return
      try { chunks.push(await file.text()) } catch {}
    }))
    const css = chunks.join('\n')

    const fonts = new Set<string>()
    for (const m of css.matchAll(/font-family\s*:\s*([^;}]+)/gi)) {
      const v = m[1].replace(/!important/gi, '').trim()
      if (v && !/^var\(/i.test(v) && v.length < 80) fonts.add(v.replace(/\s*,\s*/g, ', '))
    }

    const vars = new Map<string, string>()
    for (const m of css.matchAll(/(--[a-zA-Z][\w-]*)\s*:\s*([^;{}]+)/g)) {
      const name = m[1]
      const value = m[2].trim()
      if (value) vars.set(name, value)
    }
    const fontVars: TokenVar[] = []
    const sizeVars: TokenVar[] = []
    const colorVars: TokenVar[] = []
    for (const [name, value] of vars) {
      if (/^--(font|ff|family)[\w-]*$/i.test(name)) fontVars.push({ name, value })
      else if (/^--(text|fs|font-size|size)[\w-]*$/i.test(name)) sizeVars.push({ name, value })
      else if (/^--(color|c)[\w-]*$|^--(bg|background|foreground|ink)[\w-]*$/i.test(name)) colorVars.push({ name, value })
    }

    const cls = { size: new Set<string>(), weight: new Set<string>(), leading: new Set<string>(), tracking: new Set<string>() }
    for (const m of region.matchAll(/class\s*=\s*["']([^"']*)["']/g)) {
      for (const t of m[1].split(/\s+/)) {
        if (/^text-[a-z0-9[\]#.%-]+$/i.test(t)) cls.size.add(t)
        else if (/^font-(thin|extralight|light|normal|medium|semibold|bold|extrabold|black|\[[\w.]+\])$/i.test(t)) cls.weight.add(t)
        else if (/^leading-[a-z0-9[\]#.%-]+$/i.test(t)) cls.leading.add(t)
        else if (/^tracking-[a-z0-9[\]#.%-]+$/i.test(t)) cls.tracking.add(t)
      }
    }
    const sorted = (s: Set<string>) => [...s].sort()

    return {
      fonts: [...fonts].slice(0, 40),
      fontVars: fontVars.slice(0, 24),
      sizeVars: sizeVars.slice(0, 24),
      colorVars: colorVars.slice(0, 24),
      textClasses: {
        size: sorted(cls.size).slice(0, 24),
        weight: sorted(cls.weight).slice(0, 16),
        leading: sorted(cls.leading).slice(0, 16),
        tracking: sorted(cls.tracking).slice(0, 16),
      },
    }
  } catch {
    return EMPTY_TOKENS
  }
}
