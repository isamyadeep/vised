export function diffSnippets(a: string, b: string, ctx = 24, max = 120): { oldText: string; newText: string } {
  let p = 0
  while (p < a.length && p < b.length && a[p] === b[p]) p++
  let s = 0
  while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++
  const from = Math.max(0, p - ctx)
  const oldRaw = a.slice(from, a.length - s + ctx)
  const newRaw = b.slice(from, b.length - s + ctx)
  const clip = (t: string) => {
    const one = t.replace(/\r?\n/g, '⏎')
    return one.length > max ? one.slice(0, max) + '…' : one
  }
  return { oldText: clip(oldRaw), newText: clip(newRaw) }
}
