import { useStore } from '../state/store'
import { Input } from '@/components/ui/input'

function pickerHex(v: string): string | null {
  if (/^#[0-9a-f]{6}$/i.test(v)) return v
  if (/^#[0-9a-f]{3}$/i.test(v)) return '#' + v.slice(1).split('').map((c) => c + c).join('')
  return null
}

export function ThemeEditor() {
  const tailwind = useStore((s) => s.tailwind)
  const themeVars = useStore((s) => s.themeVars)
  const setThemeVar = useStore((s) => s.setThemeVar)
  if (!tailwind || themeVars.length === 0) return null
  const shown = themeVars.slice(0, 16)
  const cssKeys = [...new Set(shown.map((v) => v.cssKey))]

  return (
    <div className="insp-section theme-editor">
      <div className="insp-heading">Tailwind Theme</div>
      {shown.map((v) => {
        const hex = pickerHex(v.value)
        return (
          <div className="theme-row" key={v.name + ':' + v.value}>
            <code className="theme-name" title={`${v.name} in ${v.cssKey}`}>{v.name}</code>
            {hex && (
              <input
                type="color"
                className="typo-color"
                value={hex}
                title={`Pick ${v.name}`}
                onChange={(e) => void setThemeVar(v.name, e.target.value)}
              />
            )}
            <Input
              size="sm"
              className="text-xs font-mono"
              defaultValue={v.value}
              spellCheck={false}
              onBlur={(e) => {
                const nv = e.target.value.trim()
                if (nv && nv !== v.value) void setThemeVar(v.name, nv)
              }}
              onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
            />
          </div>
        )
      })}
      <div className="computed-hint">
        {`Theme tokens live in ${cssKeys.join(', ')} and apply to every use at once. Edits save to that CSS file.`}
      </div>
    </div>
  )
}
