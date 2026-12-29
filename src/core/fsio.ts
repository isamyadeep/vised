
export const supportsFSA: boolean = typeof window !== 'undefined' && typeof (window as any).showOpenFilePicker === 'function'

export interface LoadedFolder {
  dirHandle: FileSystemDirectoryHandle
  assets: Map<string, File>
}

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', '.astro'])

async function walkDir(dir: FileSystemDirectoryHandle, prefix: string, map: Map<string, File>, depth: number): Promise<void> {
  if (depth > 5) return
  for await (const [name, handle] of (dir as any).entries()) {
    if (name.startsWith('.') || SKIP_DIRS.has(name)) continue
    if (handle.kind === 'file') {
      const file: File = await handle.getFile()
      if (file.size < 8 * 1024 * 1024) map.set(prefix + name, file)
    } else {
      await walkDir(handle, prefix + name + '/', map, depth + 1)
    }
  }
}

export async function pickFolder(): Promise<LoadedFolder | null> {
  if (!supportsFSA) return null
  const dir: FileSystemDirectoryHandle = await (window as any).showDirectoryPicker()
  const assets = new Map<string, File>()
  await walkDir(dir, '', assets, 0)
  return { dirHandle: dir, assets }
}

export interface LoadedFile {
  handle: FileSystemFileHandle
  file: File
}

export async function pickFile(): Promise<LoadedFile | null> {
  if (!supportsFSA) return null
  const [handle] = await (window as any).showOpenFilePicker({
    types: [
      {
        description: 'HTML / Astro',
        accept: { 'text/html': ['.html', '.htm'], 'text/plain': ['.astro'] },
      },
    ],
  })
  const file: File = await handle.getFile()
  return { handle, file }
}

export async function filesFromDrop(dt: DataTransfer): Promise<Map<string, File>> {
  const map = new Map<string, File>()
  const entries: FileSystemEntry[] = []
  for (const item of Array.from(dt.items)) {
    const entry = (item as any).webkitGetAsEntry?.()
    if (entry) entries.push(entry)
  }
  if (entries.length === 0) {
    for (const f of Array.from(dt.files)) map.set(f.name, f)
    return map
  }
  const readEntry = async (entry: FileSystemEntry, prefix: string): Promise<void> => {
    if (entry.isFile) {
      const file = await new Promise<File | null>((res) => (entry as FileSystemFileEntry).file(res, () => res(null)))
      if (file && file.size < 8 * 1024 * 1024) map.set(prefix + entry.name, file)
    } else if (entry.isDirectory) {
      const reader = (entry as FileSystemDirectoryEntry).createReader()
      const all: FileSystemEntry[] = []
      for (;;) {
        const batch = await new Promise<FileSystemEntry[]>((res) => reader.readEntries(res, () => res([])))
        if (batch.length === 0) break
        all.push(...batch)
      }
      for (const e of all) await readEntry(e, prefix + entry.name + '/')
    }
  }
  for (const e of entries) await readEntry(e, '')
  return map
}

export async function ensureWritePermission(handle: FileSystemFileHandle): Promise<boolean> {
  const opts = { mode: 'readwrite' as const }
  if ((await (handle as any).queryPermission(opts)) === 'granted') return true
  return (await (handle as any).requestPermission(opts)) === 'granted'
}

export async function getFileHandleByPath(dir: FileSystemDirectoryHandle, path: string): Promise<FileSystemFileHandle | null> {
  const parts = path.split('/').filter(Boolean)
  const name = parts.pop()
  if (!name) return null
  let cur: FileSystemDirectoryHandle = dir
  for (const seg of parts) {
    try { cur = await cur.getDirectoryHandle(seg) } catch { return null }
  }
  try { return await cur.getFileHandle(name) } catch { return null }
}

export async function writeFile(handle: FileSystemFileHandle, text: string): Promise<void> {
  if (!(await ensureWritePermission(handle))) throw new Error('Permission denied')
  const writable = await (handle as any).createWritable()
  await writable.write(text)
  await writable.close()
}

export async function putFileBytes(dir: FileSystemDirectoryHandle, path: string, file: Blob): Promise<void> {
  const parts = path.split('/').filter(Boolean)
  const name = parts.pop()
  if (!name) throw new Error('No file name')
  const dirAny = dir as any
  if (typeof dirAny.queryPermission === "function" && (await dirAny.queryPermission({ mode: "readwrite" })) !== "granted") {
    await dirAny.requestPermission({ mode: "readwrite" })
  }
  let cur: FileSystemDirectoryHandle = dir
  for (const seg of parts) cur = await cur.getDirectoryHandle(seg, { create: true })
  const handle = await cur.getFileHandle(name, { create: true })
  const writable = await (handle as any).createWritable()
  await writable.write(file)
  await writable.close()
}

export function isPreviewAsset(path: string): boolean {
  return /\.(css|js|mjs|png|jpe?g|gif|svg|webp|avif|ico|woff2?|ttf|otf|json|txt|mp4|webm)$/i.test(path)
}

export function resolveAssetUrl(assets: Map<string, File>, docDir: string, url: string): string | null {
  if (!url || /^(https?:|data:|blob:|#|mailto:|javascript:)/i.test(url)) return null
  const clean = url.split('?')[0].split('#')[0]
  const parts: string[] = []
  for (const seg of clean.split('/')) {
    if (seg === '' || seg === '.') continue
    if (seg === '..') parts.pop()
    else parts.push(seg)
  }
  const wanted = parts.join('/')
  if (!wanted) return null
  const base = docDir ? docDir.split('/').filter(Boolean) : []
  const full = [...base, ...parts].join('/')
  if (assets.has(full)) return full
  if (assets.has(wanted)) return wanted
  const suffix = '/' + wanted
  for (const key of assets.keys()) {
    if (key === wanted || key.endsWith(suffix)) return key
  }
  return null
}

const CSS_URL_RE = /url\(\s*(['"]?)([^'")]+?)\1\s*\)/g

const MIME_BY_EXT: Record<string, string> = {
  css: 'text/css', js: 'text/javascript', mjs: 'text/javascript', json: 'application/json', txt: 'text/plain',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', svg: 'image/svg+xml',
  webp: 'image/webp', avif: 'image/avif', ico: 'image/x-icon',
  woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf',
  mp4: 'video/mp4', webm: 'video/webm',
}

function extOf(path: string): string {
  const m = /\.(\w+)$/.exec(path)
  return m ? m[1].toLowerCase() : ''
}

async function toDataUrl(file: File, mime: string): Promise<string> {
  if (mime.startsWith('text/') || mime === 'application/json' || mime === 'image/svg+xml') {
    return `data:${mime};charset=utf-8,` + encodeURIComponent(await file.text())
  }
  const buf = new Uint8Array(await file.arrayBuffer())
  let bin = ''
  const CHUNK = 0x8000
  for (let i = 0; i < buf.length; i += CHUNK) {
    bin += String.fromCharCode.apply(null, buf.subarray(i, i + CHUNK) as unknown as number[])
  }
  return `data:${mime};base64,` + btoa(bin)
}

export function rewriteCssUrls(
  text: string,
  cssDir: string,
  assets: Map<string, File>,
  urls: Map<string, string>,
): string {
  return text.replace(CSS_URL_RE, (match, _quote: string, rawUrl: string) => {
    const url = rawUrl.trim()
    if (!url || /^(https?:|data:|blob:|#|mailto:|javascript:)/i.test(url)) return match
    const key = resolveAssetUrl(assets, cssDir, url)
    const mapped = key ? urls.get(key) : null
    return mapped ? `url("${mapped}")` : match
  })
}

export async function buildPreviewUrls(
  assets: Map<string, File>,
  existing: Map<string, string> = new Map(),
): Promise<Map<string, string>> {
  const urls = new Map<string, string>()
  const cssPaths: string[] = []
  for (const [path, file] of assets) {
    if (/\.css$/i.test(path)) {
      cssPaths.push(path)
      continue
    }
    if (!isPreviewAsset(path)) continue
    const prev = existing.get(path)
    urls.set(path, prev ?? (await toDataUrl(file, MIME_BY_EXT[extOf(path)] ?? 'application/octet-stream')))
  }
  for (const path of cssPaths) {
    const file = assets.get(path)!
    let text = await file.text()
    const cssDir = path.includes('/') ? path.slice(0, path.lastIndexOf('/') + 1) : ''
    text = rewriteCssUrls(text, cssDir, assets, urls)
    urls.set(path, 'data:text/css;charset=utf-8,' + encodeURIComponent(text))
  }
  return urls
}

export function docDirOf(docKey: string | null): string {
  if (!docKey || !docKey.includes('/')) return ''
  return docKey.slice(0, docKey.lastIndexOf('/') + 1)
}
