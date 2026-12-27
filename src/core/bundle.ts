import { zipSync, strToU8 } from 'fflate'

export async function exportBundle(fileName: string, source: string, assets: Map<string, File>, docKey: string | null): Promise<void> {
  const entryKey = docKey ?? fileName
  const entries: Record<string, Uint8Array> = { [entryKey]: strToU8(source) }
  const prefix = docKey && docKey.includes('/') ? docKey.slice(0, docKey.lastIndexOf('/') + 1) : ''
  for (const [path, file] of assets) {
    if (docKey && path === docKey) continue
    if (prefix && !path.startsWith(prefix)) continue
    const buf = await file.arrayBuffer()
    entries[path] = new Uint8Array(buf)
  }
  const zipped = zipSync(entries)
  const blob = new Blob([zipped as unknown as BlobPart], { type: 'application/zip' })
  triggerDownload(blob, fileName.replace(/\.(html?|astro)$/i, '') + '-vised.zip')
}

export function triggerDownload(blob: Blob, name: string): void {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
}
