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

export type DiffLineKind = 'ctx' | 'del' | 'add'

export interface DiffLine {
  kind: DiffLineKind
  oldNum: number | null
  newNum: number | null
  text: string
}

export interface DiffHunk {
  oldStart: number
  oldCount: number
  newStart: number
  newCount: number
  lines: DiffLine[]
}

export interface LineDiff {
  lines: DiffLine[]
  hunks: DiffHunk[]
  added: number
  removed: number
  firstLine: number | null
}

type RawOp = { kind: 'equal' | 'del' | 'add'; text: string }

function myersDiff(a: string[], b: string[]): RawOp[] | null {
  const n = a.length
  const m = b.length
  if (n === 0) return b.map((text) => ({ kind: 'add', text }))
  if (m === 0) return a.map((text) => ({ kind: 'del', text }))
  const limit = Math.min(n + m, 1500)
  const size = 2 * limit + 3
  const off = limit + 1
  const v = new Int32Array(size)
  const trace: Int32Array[] = []
  let depth = -1
  for (let d = 0; d <= limit; d++) {
    trace.push(v.slice())
    for (let k = -d; k <= d; k += 2) {
      let x: number
      if (k === -d || (k !== d && v[off + k - 1] < v[off + k + 1])) x = v[off + k + 1]
      else x = v[off + k - 1] + 1
      let y = x - k
      while (x < n && y < m && a[x] === b[y]) {
        x++
        y++
      }
      v[off + k] = x
      if (x >= n && y >= m) {
        depth = d
        break
      }
    }
    if (depth >= 0) break
  }
  if (depth < 0) return null
  const ops: RawOp[] = []
  let x = n
  let y = m
  for (let d = depth; d > 0; d--) {
    const vd = trace[d]
    const k = x - y
    let prevK: number
    if (k === -d || (k !== d && vd[off + k - 1] < vd[off + k + 1])) prevK = k + 1
    else prevK = k - 1
    const prevX = vd[off + prevK]
    const prevY = prevX - prevK
    while (x > prevX && y > prevY) {
      ops.push({ kind: 'equal', text: a[x - 1] })
      x--
      y--
    }
    if (x === prevX) {
      ops.push({ kind: 'add', text: b[y - 1] })
      y--
    } else {
      ops.push({ kind: 'del', text: a[x - 1] })
      x--
    }
  }
  while (x > 0 && y > 0) {
    ops.push({ kind: 'equal', text: a[x - 1] })
    x--
    y--
  }
  ops.reverse()
  return ops
}

/** GitHub-style line diff: LCS-based ops grouped into hunks with `context` lines around each change. */
export function lineDiff(a: string, b: string, context = 3): LineDiff {
  if (a === b) return { lines: [], hunks: [], added: 0, removed: 0, firstLine: null }
  const A = a.split('\n')
  const B = b.split('\n')
  let pre = 0
  while (pre < A.length && pre < B.length && A[pre] === B[pre]) pre++
  let suf = 0
  while (suf < A.length - pre && suf < B.length - pre && A[A.length - 1 - suf] === B[B.length - 1 - suf]) suf++
  const aMid = A.slice(pre, A.length - suf)
  const bMid = B.slice(pre, B.length - suf)
  let raw = myersDiff(aMid, bMid)
  if (!raw) {
    raw = [
      ...aMid.map((text): RawOp => ({ kind: 'del', text })),
      ...bMid.map((text): RawOp => ({ kind: 'add', text })),
    ]
  }
  const all: DiffLine[] = []
  for (let i = 0; i < pre; i++) all.push({ kind: 'ctx', oldNum: i + 1, newNum: i + 1, text: A[i] })
  let oi = pre
  let ni = pre
  let added = 0
  let removed = 0
  for (const op of raw) {
    if (op.kind === 'equal') {
      all.push({ kind: 'ctx', oldNum: oi + 1, newNum: ni + 1, text: op.text })
      oi++
      ni++
    } else if (op.kind === 'del') {
      all.push({ kind: 'del', oldNum: oi + 1, newNum: null, text: op.text })
      oi++
      removed++
    } else {
      all.push({ kind: 'add', oldNum: null, newNum: ni + 1, text: op.text })
      ni++
      added++
    }
  }
  for (let k = 0; k < suf; k++) {
    const ai = A.length - suf + k
    const bi = B.length - suf + k
    all.push({ kind: 'ctx', oldNum: ai + 1, newNum: bi + 1, text: A[ai] })
  }

  const changeIdx: number[] = []
  for (let i = 0; i < all.length; i++) if (all[i].kind !== 'ctx') changeIdx.push(i)
  const hunks: DiffHunk[] = []
  let firstLine: number | null = null
  if (changeIdx.length > 0) {
    const first = all[changeIdx[0]]
    firstLine = first.oldNum ?? first.newNum
    let start = -1
    let end = -1
    const flush = () => {
      if (start < 0) return
      const from = Math.max(0, start - context)
      const to = Math.min(all.length - 1, end + context)
      const lines = all.slice(from, to + 1)
      const oldNums = lines.filter((l) => l.oldNum != null)
      const newNums = lines.filter((l) => l.newNum != null)
      hunks.push({
        oldStart: oldNums[0]?.oldNum ?? 0,
        oldCount: oldNums.length,
        newStart: newNums[0]?.newNum ?? 0,
        newCount: newNums.length,
        lines,
      })
    }
    for (const idx of changeIdx) {
      if (start < 0) {
        start = idx
        end = idx
        continue
      }
      if (idx - end - 1 > context * 2) {
        flush()
        start = idx
        end = idx
      } else {
        end = idx
      }
    }
    flush()
  }
  return {
    lines: hunks.flatMap((h) => h.lines),
    hunks,
    added,
    removed,
    firstLine,
  }
}
