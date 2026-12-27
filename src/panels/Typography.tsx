import { useEffect, useMemo, useState } from 'react'
import { useStore, resolveSelected } from '../state/store'
import type { VNode } from '../core/types'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { SegmentedControl, SegmentedControlItem } from '@/components/ui/segmented-control'
import { ThemedSelect } from '@/components/ThemedSelect'
import { AlignLeft, AlignCenter, AlignRight, AlignJustify } from 'lucide-react'
import { classifyTailwindClasses, isDynamicClassValue, mapStyleToClass } from '../core/tailwind'

const FALLBACK_FONTS = [
  'system-ui', 'sans-serif', 'serif', 'monospace', 'cursive', 'fantasy',
  'Arial', 'Helvetica', 'Segoe UI', 'Verdana', 'Georgia', 'Times New Roman', 'Courier New',
]

const WEIGHT_OPTIONS = [
  { value: '100', label: '100 · Thin' },
  { value: '200', label: '200 · Extralight' },
  { value: '300', label: '300 · Light' },
  { value: '400', label: '400 · Normal' },
  { value: '500', label: '500 · Medium' },
  { value: '600', label: '600 · Semibold' },
  { value: '700', label: '700 · Bold' },
  { value: '800', label: '800 · Extrabold' },
  { value: '900', label: '900 · Black' },
]

const ALIGN_ITEMS = [
  { value: 'left', icon: AlignLeft, title: 'Align left' },
  { value: 'center', icon: AlignCenter, title: 'Align center' },
  { value: 'right', icon: AlignRight, title: 'Align right' },
  { value: 'justify', icon: AlignJustify, title: 'Justify' },
]


function rgbToHex(v: string): string | null {
  const m = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(v)
  if (!m) return null
  return '#' + [m[1], m[2], m[3]].map((n) => Number(n).toString(16).padStart(2, '0')).join('')
}

function fmtNum(v: number): string {
  return String(Math.round(v * 100) / 100)
}

function makeConverters(
  prop: 'font-size' | 'line-height' | 'letter-spacing',
  ctx: { ownFontSize: number | null; parentFontSize: number | null; rootFontSize: number | null } | undefined,
) {
  const own = ctx?.ownFontSize ?? null
  const parent = ctx?.parentFontSize ?? null
  const root = ctx?.rootFontSize ?? null
  const toPx = (num: number, unit: string): number | null => {
    switch (unit) {
      case 'px': return num
      case 'pt': return (num * 4) / 3
      case 'rem': return root !== null ? num * root : null
      case 'em': return own !== null ? num * own : null
      case '%': {
        const base = prop === 'font-size' ? parent : own
        return base !== null ? (num * base) / 100 : null
      }
      case '': return prop === 'line-height' && own !== null ? num * own : null
      default: return null
    }
  }
  const fromPx = (px: number, unit: string): string | null => {
    switch (unit) {
      case 'px': return fmtNum(px)
      case 'pt': return fmtNum((px * 3) / 4)
      case 'rem': return root !== null ? fmtNum(px / root) : null
      case 'em': return own !== null ? fmtNum(px / own) : null
      case '%': {
        const base = prop === 'font-size' ? parent : own
        return base !== null ? fmtNum((px / base) * 100) : null
      }
      case '': return prop === 'line-height' && own !== null ? fmtNum(px / own) : null
      default: return null
    }
  }
  return { toPx, fromPx }
}

function splitNumUnit(v: string | undefined, fallbackUnit = 'px'): { num: string; unit: string } {
  if (!v) return { num: '', unit: fallbackUnit }
  const m = /^(-?[\d.]+)(px|rem|em|%|pt|ch)?$/.exec(v.trim())
  if (!m) return { num: '', unit: fallbackUnit }
  return { num: m[1], unit: m[2] ?? fallbackUnit }
}

export function useStyleEngine(vnode: VNode | null) {
  return useMemo(() => {
    const div = document.createElement('div')
    div.style.cssText = vnode?.attrs.find((a) => a.name === 'style')?.value ?? ''
    const get = (p: string) => div.style.getPropertyValue(p) || undefined
    const set = (p: string, v: string | null) => {
      if (v === null || v === '') div.style.removeProperty(p)
      else div.style.setProperty(p, v)
      return div.style.cssText
    }
    return { get, set }
  }, [vnode?.id, vnode?.attrs])
}

function NumUnit({
  value, onCommit, units, convert,
}: {
  value: string
  onCommit: (v: string | null) => void
  units: string[]
  convert?: { toPx: (num: number, unit: string) => number | null; fromPx: (px: number, unit: string) => string | null }
}) {
  const { num, unit } = splitNumUnit(value, units[0])
  const [numState, setNumState] = useState(num)
  const [unitState, setUnitState] = useState(unit)
  useEffect(() => {
    const s = splitNumUnit(value, units[0])
    setNumState(s.num)
    setUnitState(s.unit)
  }, [value]) // eslint-disable-line react-hooks/exhaustive-deps
  const commit = (n = numState, u = unitState) => {
    const t = String(n).trim()
    onCommit(t === '' ? null : /^-?[\d.]+$/.test(t) ? `${t}${u}` : t)
  }
  const changeUnit = (u: string) => {
    try {
      const n = parseFloat(numState)
      let next = numState
      if (convert && !isNaN(n)) {
        const px = convert.toPx(n, unitState)
        const converted = px !== null ? convert.fromPx(px, u) : null
        if (converted !== null) { next = converted; setNumState(next) }
      }
      setUnitState(u)
      commit(next, u)
    } catch {
    }
  }
  return (
    <span style={{ display: 'inline-flex', gap: 4, width: '100%' }}>
      <Input
        size="sm"
        className="text-xs"
        style={{ width: 76 }}
        value={numState}
        placeholder="—"
        onChange={(e) => setNumState(e.target.value)}
        onBlur={() => commit()}
        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
      />
      <ThemedSelect
        className="w-16 min-w-16"
        value={unitState}
        onChange={changeUnit}
        options={units.map((u) => ({ value: u, label: u || '—' }))}
      />
    </span>
  )
}

function ChipRow({ tokens, active, onPick }: {
  tokens: string[]
  active: (t: string) => boolean
  onPick: (t: string) => void
}) {
  if (tokens.length === 0) return null
  return (
    <div className="chips" style={{ marginTop: 4 }}>
      {tokens.map((t) => (
        <span className={'class-chip' + (active(t) ? ' active' : '')} key={t}>
          <button className="chip-label" onClick={() => onPick(t)}>{t}</button>
        </span>
      ))}
    </div>
  )
}

export function Typography() {
  const parsed = useStore((s) => s.parsed)
  const selected = useStore((s) => s.selected)
  const computed = useStore((s) => s.computed)
  const tokens = useStore((s) => s.tokens)
  const setAttr = useStore((s) => s.setAttr)
  const tailwind = useStore((s) => s.tailwind)
  const tailwindClasses = useStore((s) => s.tailwindClasses)
  const packageClasses = useStore((s) => s.packageClasses)
  const setStatus = useStore((s) => s.setStatus)

  const vnode = useMemo(() => resolveSelected(parsed, selected), [parsed, selected])
  const style = useStyleEngine(vnode)
  const computedStyles = computed?.styles ?? {}
  const classAttr = vnode?.kind === 'element' ? vnode.attrs.find((a) => a.name === 'class')?.value ?? '' : ''
  const dynamicClass = isDynamicClassValue(classAttr)
  const classList = dynamicClass ? [] : classAttr.trim().split(/\s+/).filter(Boolean)
  const pkgUsed = classList.filter((c) => packageClasses[c])
  const generated = useMemo(() => classifyTailwindClasses(tailwindClasses), [tailwindClasses])
  const [customFont, setCustomFont] = useState('')
  const colorValueRaw = vnode?.kind === 'element' ? style.get('color') ?? computedStyles['color'] : undefined
  const [colorDraft, setColorDraft] = useState(colorValueRaw ?? '')
  useEffect(() => { setColorDraft(colorValueRaw ?? '') }, [colorValueRaw, vnode?.id])

  if (!vnode || vnode.kind !== 'element') return null

  const inlineOr = (prop: string, pretty?: string) => style.get(prop) ?? computedStyles[pretty ?? prop]

  const applyStyle = (prop: string, v: string | null) => {
    if (pkgUsed.length) {
      setStatus(`Style from package: this element uses ${pkgUsed.map((c) => '`' + c + '` from ' + packageClasses[c]).join(', ')}. Vised offers no inline override; edit the class in the source.`)
      return
    }
    if (tailwind) {
      if (dynamicClass) { setStatus('Dynamic class: this class comes from code. Vised cannot change it.'); return }
      const m = mapStyleToClass(prop, v, classList)
      if (!m.ok) { setStatus(m.reason); return }
      if (m.added || m.removed.length) {
        setAttr('class', m.tokens.join(' ') || null)
      } else {
        setStatus('Tailwind: no matching class to change.')
      }
      return
    }
    setAttr('style', style.set(prop, v))
  }
  const toggleClass = (cls: string) => {
    if (dynamicClass) { setStatus('Dynamic class: this class comes from code. Vised cannot change it.'); return }
    const next = classList.includes(cls)
      ? classList.filter((c) => c !== cls)
      : [...classList, cls]
    setAttr('class', next.join(' ') || null)
  }
  const hasClass = (cls: string) => classList.includes(cls)

  const fontValue = inlineOr('font-family')
  const sizeValue = inlineOr('font-size')
  const weightValue = inlineOr('font-weight')
  const lhValue = inlineOr('line-height')
  const lsValue = inlineOr('letter-spacing')
  const alignValue = inlineOr('text-align')
  const transformValue = inlineOr('text-transform')
  const wrapValue = inlineOr('text-wrap')
  const wrapNorm = wrapValue === 'wrap' ? '' : wrapValue
  const colorValue = inlineOr('color')
  const colorHex = rgbToHex(colorValue ?? '')

  return (
    <div className="insp-section">
      <div className="insp-heading">Typography</div>

      <div className="typo-row">
        <span className="typo-label">Font</span>
        <ThemedSelect
          className="w-full"
          value={fontValue ?? ''}
          onChange={(v) => applyStyle('font-family', v || null)}
          options={[
            { value: '', label: '(inherit)' },
            ...(fontValue && ![...tokens.fonts, ...FALLBACK_FONTS].includes(fontValue)
              ? [{ value: fontValue, label: fontValue }]
              : []),
            ...tokens.fonts.map((f) => ({ value: f, label: f })),
            ...tokens.fontVars.map((v) => ({ value: `var(${v.name})`, label: `${v.name}  =  ${v.value}` })),
          ]}
          groups={[{ label: 'System', options: FALLBACK_FONTS.map((f) => ({ value: f, label: f })) }]}
        />
      </div>
      {tokens.fontVars.length > 0 && (
        <ChipRow
          tokens={tokens.fontVars.map((v) => v.name)}
          active={(t) => fontValue === `var(${t})`}
          onPick={(t) => applyStyle('font-family', fontValue === `var(${t})` ? null : `var(${t})`)}
        />
      )}
      <div className="typo-row">
        <span className="typo-label">Custom</span>
        <form
          style={{ flex: 1 }}
          onSubmit={(e) => { e.preventDefault(); if (customFont.trim()) { applyStyle('font-family', customFont.trim()); setCustomFont('') } }}
        >
          <Input size="sm" className="text-xs font-mono" value={customFont} placeholder="type a font stack, press Enter…" onChange={(e) => setCustomFont(e.target.value)} spellCheck={false} />
        </form>
      </div>

      <div className="typo-row">
        <span className="typo-label">Size</span>
        <NumUnit value={sizeValue ?? ''} onCommit={(v) => applyStyle('font-size', v)} units={['px', 'rem', 'em', '%']} convert={makeConverters('font-size', computed?.ctx)} />
      </div>
      <ChipRow
        tokens={[...(tailwind ? [] : tokens.sizeVars.map((v) => v.name)), ...(tailwind && generated.size.length ? generated.size : tokens.textClasses.size)]}
        active={(t) => t.startsWith('--') ? sizeValue === `var(${t})` : hasClass(t)}
        onPick={(t) => {
          if (t.startsWith('--')) applyStyle('font-size', sizeValue === `var(${t})` ? null : `var(${t})`)
          else toggleClass(t)
        }}
      />

      <div className="typo-row">
        <span className="typo-label">Weight</span>
        <ThemedSelect
          className="w-full"
          value={weightValue ?? ''}
          onChange={(v) => applyStyle('font-weight', v || null)}
          options={[{ value: '', label: '(inherit)' }, ...WEIGHT_OPTIONS]}
        />
      </div>
      <ChipRow
        tokens={tailwind && generated.weight.length ? generated.weight : tokens.textClasses.weight}
        active={(t) => hasClass(t)}
        onPick={(t) => toggleClass(t)}
      />

      <div className="typo-row">
        <span className="typo-label">Line</span>
        <NumUnit value={lhValue ?? ''} onCommit={(v) => applyStyle('line-height', v)} units={['', 'px', 'rem', 'em', '%']} convert={makeConverters('line-height', computed?.ctx)} />
      </div>
      <ChipRow tokens={tailwind && generated.leading.length ? generated.leading : tokens.textClasses.leading} active={(t) => hasClass(t)} onPick={(t) => toggleClass(t)} />

      <div className="typo-row">
        <span className="typo-label">Spacing</span>
        <NumUnit value={lsValue ?? ''} onCommit={(v) => applyStyle('letter-spacing', v)} units={['px', 'em', 'rem']} convert={makeConverters('letter-spacing', computed?.ctx)} />
      </div>
      <ChipRow tokens={tailwind && generated.tracking.length ? generated.tracking : tokens.textClasses.tracking} active={(t) => hasClass(t)} onPick={(t) => toggleClass(t)} />

      <div className="typo-row">
        <span className="typo-label">Align</span>
        <SegmentedControl size="sm" className="w-full">
          {ALIGN_ITEMS.map((a) => (
            <SegmentedControlItem
              key={a.value}
              title={a.title}
              className="flex-1 px-0"
              data-checked={alignValue === a.value ? '' : undefined}
              onClick={() => applyStyle('text-align', alignValue === a.value ? null : a.value)}
            >
              <a.icon size={14} />
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
      </div>

      <div className="typo-row">
        <span className="typo-label">Case</span>
        <ThemedSelect
          className="w-full"
          value={transformValue === 'none' ? 'none' : transformValue ?? ''}
          onChange={(v) => applyStyle('text-transform', v || null)}
          options={[
            { value: '', label: '(inherit)' },
            { value: 'none', label: 'None' },
            { value: 'uppercase', label: 'Uppercase' },
            { value: 'lowercase', label: 'Lowercase' },
            { value: 'capitalize', label: 'Capitalize' },
          ]}
        />
      </div>

      <div className="typo-row">
        <span className="typo-label">Wrap</span>
        <ThemedSelect
          className="w-full"
          value={wrapNorm ?? ''}
          onChange={(v) => applyStyle('text-wrap', v || null)}
          options={[
            { value: '', label: 'Auto' },
            { value: 'pretty', label: 'Pretty' },
            { value: 'balance', label: 'Balance' },
            { value: 'nowrap', label: 'Nowrap' },
          ]}
        />
      </div>

      <div className="typo-row">
        <span className="typo-label">Color</span>
        <span style={{ display: 'inline-flex', gap: 4, width: '100%', alignItems: 'center' }}>
          <input
            type="color"
            className="typo-color"
            value={colorHex ?? '#000000'}
            onChange={(e) => applyStyle('color', e.target.value)}
            title="Pick text color"
          />
          <Input
            size="sm"
            className="text-xs font-mono"
            style={{ flex: 1 }}
            value={colorDraft}
            placeholder="(inherit)"
            spellCheck={false}
            onChange={(e) => setColorDraft(e.target.value)}
            onBlur={() => {
              const v = colorDraft.trim()
              if (v === (colorValue ?? '').trim()) return
              if (v === '') applyStyle('color', null)
              else if (/^(#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})|rgba?\([^)]*\)|hsla?\([^)]*\)|var\([^)]*\)|[a-z]+)$/i.test(v)) applyStyle('color', v)
              else setColorDraft(colorValue ?? '')
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
              if (e.key === 'Escape') setColorDraft(colorValue ?? '')
            }}
          />
        </span>
      </div>
      {tokens.colorVars.length > 0 && (
        <ChipRow
          tokens={tokens.colorVars.map((v) => v.name)}
          active={(t) => colorValue === `var(${t})`}
          onPick={(t) => applyStyle('color', colorValue === `var(${t})` ? null : `var(${t})`)}
        />
      )}

      <div className="typo-hint">
        {tailwind
          ? `Tailwind project: edits write classes on the selected element (no inline styles).${dynamicClass ? ' This class comes from code, so edits are blocked here.' : ''}`
          : 'Applies as inline style on the selected element. Class chips toggle utility classes found in the document.'}
      </div>
      {!tailwind && (
        <Button
          size="xs"
          variant="ghost"
          onClick={() => setAttr('style', null)}
          title="Remove all inline styles from the selected element"
        >
          Clear inline style
        </Button>
      )}
    </div>
  )
}
