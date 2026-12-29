import { create } from 'zustand'
import { parseDocument, resolvePath, findPathByStart } from '../core/parse'
import type { ParsedDoc, NodePath, VAttr, VNode } from '../core/types'
import * as patcher from '../core/patcher'
import {
  supportsFSA, pickFolder, pickFile, filesFromDrop, writeFile, putFileBytes,
  docDirOf, resolveAssetUrl, getFileHandleByPath, buildPreviewUrls,
  type LoadedFolder, type LoadedFile,
} from '../core/fsio'
import { exportBundle } from '../core/bundle'
import { saveSession, loadSession, clearSession, type SessionSnapshot } from '../core/session'
import { extractDesignTokens, EMPTY_TOKENS, type DesignTokens } from '../core/tokens'
import {
  analyzeAstro, findUnclosedTags, readAstroVersion, scanExpressionSpans,
  type AstroVersion, type ExprSpan, type NodeMarks, type UnclosedTag,
} from '../core/astro'
import {
  normalizeDevUrl, findNodeByDevSrc, sameSourceFile, parseDevSrc, sourceMarkOf, devSrcMatches,
  type DevComputedMessage, type DevSelectMessage,
} from '../core/dev'
import {
  analyzeComponentHit, describeHit, findAssetKeyByFile, parseComponentTag, setComponentPropValue,
  type ComponentHit,
} from '../core/components'
import { detectTailwind, parseThemeVars, readThemeVars, setThemeVarInCss, type TailwindInfo, type ThemeVar } from '../core/tailwind'
import { diffSnippets } from '../core/diff'
import { setJsxPropValue, setJsxText } from '../core/react'

export type ViewMode = 'split' | 'code' | 'preview'
export type Viewport = 'fit' | number
export type InsertPosition = 'after' | 'before' | 'inside'
export type InsertPresetId = 'heading' | 'text' | 'box' | 'section' | 'list' | 'image' | 'link' | 'button'

interface HistoryEntry {
  source: string
  label: string
}

export interface PendingEdit {
  label: string
  source: string
  oldText: string
  newText: string
  select: NodePath | null
}

export interface PendingAsset {
  key: string
  label: string
  nextText: string
  oldText: string
  newText: string
}

const INSERT_PRESETS: Record<InsertPresetId, { tag?: string; attrs?: string; text?: string; snippet?: string }> = {
  heading: { tag: 'h2', text: 'Heading' },
  text: { tag: 'p', text: 'Text' },
  box: { tag: 'div', text: '' },
  section: { tag: 'section', text: '' },
  list: { snippet: '<ul>\n  <li>Item</li>\n  <li>Item</li>\n</ul>' },
  image: { snippet: '<img src="" alt="Image">' },
  link: { tag: 'a', attrs: ' href="#"', text: 'Link' },
  button: { tag: 'button', text: 'Button' },
}

function setAttrStyle(source: string, vnode: VNode, styleValue: string): string {
  const hasStyle = vnode.attrs.some((a) => a.name === 'style')
  const attrs = styleValue
    ? (hasStyle ? vnode.attrs.map((a) => (a.name === 'style' ? { name: 'style', value: styleValue } : a)) : [...vnode.attrs, { name: 'style', value: styleValue }])
    : vnode.attrs.filter((a) => a.name !== 'style')
  return patcher.setAttributes(source, vnode, attrs)
}

function buildSnippet(preset: { tag?: string; attrs?: string; text?: string; snippet?: string }): string {
  if (preset.snippet) return preset.snippet
  return `<${preset.tag}${preset.attrs ?? ''}>${preset.text ?? ''}</${preset.tag}>`
}

interface VisedState {
  fileName: string | null
  docKey: string | null
  kind: 'html' | 'astro'
  source: string
  parsed: ParsedDoc | null
  dirty: boolean
  fileHandle: FileSystemFileHandle | null
  dirHandle: FileSystemDirectoryHandle | null
  assets: Map<string, File>
  assetUrls: Map<string, string>
  assetRoots: string[]
  docs: string[]
  selected: NodePath | null
  selectOrigin: 'canvas' | 'other'
  tokens: DesignTokens
  astroVersion: AstroVersion | null
  astroMarks: Map<number, NodeMarks>
  astroExprs: ExprSpan[]
  unclosed: UnclosedTag[]
  componentHit: ComponentHit | null
  tailwind: TailwindInfo | null
  tailwindClasses: string[]
  packageClasses: Record<string, string>
  themeVars: ThemeVar[]
  pendingEdit: PendingEdit | null
  pendingEdits: PendingEdit[]
  pendingAsset: PendingAsset | null
  diffOpen: boolean
  devUrl: string | null
  devLive: boolean
  computed: { inline: string; styles: Record<string, string> | null; ctx?: { ownFontSize: number | null; parentFontSize: number | null; rootFontSize: number | null } } | null
  viewport: Viewport
  viewMode: ViewMode
  history: HistoryEntry[]
  histIndex: number
  status: string
  iframeEpoch: number
  clipboard: string | null
  insertPosition: InsertPosition
  codeFlush: (() => void) | null
  setCodeFlush(fn: (() => void) | null): void

  loadFile(): Promise<void>
  loadFolder(): Promise<void>
  loadDrop(dt: DataTransfer): Promise<void>
  addAssetFolder(): Promise<void>
  mergeAssets(files: Map<string, File>, rootLabel: string): Promise<void>
  replaceImage(file: File, dims?: { w: number; h: number } | null): Promise<string | null>
  loadDemo(): Promise<void>
  openDoc(key: string): Promise<void>
  restoreSession(): Promise<void>
  resetSession(): Promise<void>
  persistSession(): void
  refreshTokens(): Promise<void>
  setCode(text: string): void
  commit(source: string, label: string): void
  propose(source: string, label: string, opts?: { select?: NodePath | null }): void
  applyPending(): void
  cancelPending(): void
  openDiff(): void
  closeDiff(): void
  undo(): void
  redo(): void
  select(path: NodePath | null, origin?: 'canvas' | 'other'): void
  setComputed(c: { inline: string; styles: Record<string, string> | null; ctx?: { ownFontSize: number | null; parentFontSize: number | null; rootFontSize: number | null } } | null): void
  setAttr(name: string, value: string | null): void
  setAllAttrs(attrs: VAttr[]): void
  setTextContent(text: string): void
  deleteNode(): void
  duplicateNode(): void
  moveNode(dir: -1 | 1): void
  copyNode(): void
  pasteNode(): void
  insertElement(preset: InsertPresetId): void
  setInsertPosition(p: InsertPosition): void
  renameTag(tag: string): void
  toggleHidden(): void
  patchTextContent(path: NodePath, text: string): void
  setTextChild(path: NodePath, childIndex: number, text: string): void
  connectDev(input: string): Promise<void>
  disconnectDev(): void
  setDevLive(live: boolean): void
  handleDevSelect(msg: DevSelectMessage): void
  handleDevComputed(msg: DevComputedMessage): void
  inspectComponentHit(src: string): Promise<void>
  setComponentProp(name: string, value: string): void
  dismissComponentHit(): void
  setReactText(value: string): Promise<void>
  setReactProp(name: string, value: string): Promise<void>
  proposeAsset(key: string, label: string, currentText: string, nextText: string): void
  applyPendingAsset(): Promise<void>
  cancelPendingAsset(): void
  setTailwindClasses(classes: string[], packages?: Record<string, string>): void
  setThemeVar(name: string, value: string): Promise<void>
  save(): Promise<void>
  exportZip(): Promise<void>
  setViewport(v: Viewport): void
  setViewMode(m: ViewMode): void
  setStatus(s: string): void
}

const kindOf = (name: string): 'html' | 'astro' => (name.toLowerCase().endsWith('.astro') ? 'astro' : 'html')

function pickDefaultDoc(docs: string[]): string {
  return [...docs].sort((a, b) => {
    const ai = /(^|\/)index\.html?$/i.test(a) ? 0 : 1
    const bi = /(^|\/)index\.html?$/i.test(b) ? 0 : 1
    if (ai !== bi) return ai - bi
    return a.split('/').length - b.split('/').length || a.localeCompare(b)
  })[0]
}

function linkResolutionStats(source: string, assets: Map<string, File>, docKey: string | null): { total: number; resolved: number } {
  let total = 0
  let resolved = 0
  const re = /\s(src|href|poster|srcset)=(["'])([^"']+)\2/g
  for (const m of source.matchAll(re)) {
    const url = m[3]
    if (/^(https?:|data:|blob:|#|mailto:|javascript:)/i.test(url)) continue
    total++
    if (resolveAssetUrl(assets, docDirOf(docKey), url)) resolved++
  }
  return { total, resolved }
}

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

function errorName(e: unknown): string {
  return e instanceof Error ? e.name : e && typeof e === 'object' && 'name' in e ? String((e as { name?: unknown }).name ?? '') : ''
}

export const useStore = create<VisedState>((set, get) => {
  const finalize = (source: string, extra: Partial<VisedState> = {}) => {
    const { kind } = get()
    const parsed = parseDocument(source, kind)
    const astroMarks = analyzeAstro(source, parsed.roots, kind)
    const astroExprs = scanExpressionSpans(source, kind)
    const unclosed = kind === 'astro' ? findUnclosedTags(source, parsed.roots) : []
    const sel = get().selected
    const valid = sel ? resolvePath(parsed.roots, sel) !== null : false
    set({ source, parsed, astroMarks, astroExprs, unclosed, selected: valid ? sel : null, ...extra })
  }

  const pushHistory = (source: string, label: string) => {
    const { history, histIndex } = get()
    const next = [...history.slice(0, histIndex + 1), { source, label }]
    if (next.length > 100) next.shift()
    set({ history: next, histIndex: next.length - 1, dirty: true })
  }

  const flushPendingCode = () => {
    const f = get().codeFlush
    if (f) f()
  }

  const effectiveDoc = () => {
    const { source, parsed, kind, pendingEdit } = get()
    if (!pendingEdit) return { source, parsed }
    return { source: pendingEdit.source, parsed: parseDocument(pendingEdit.source, kind) }
  }

  const acceptPending = (): PendingEdit | null => {
    const p = get().pendingEdit
    if (!p) return null
    const count = get().pendingEdits.length
    set({ pendingEdit: null, pendingEdits: [], diffOpen: false })
    finalize(p.source, p.select ? { selected: p.select, selectOrigin: 'other' } : {})
    pushHistory(p.source, count > 1 ? `${count} pending edits` : p.label)
    void get().refreshTokens()
    return p
  }

  const exprInRange = (start: number, end: number): boolean => {
    const { kind, astroExprs } = get()
    return kind === 'astro' && astroExprs.some(([s, e]) => s < end && e > start)
  }
  const EXPR_TEXT_STATUS = 'This text uses code (an Astro expression). Vised will not overwrite code with plain text.'
  const exprSkip = (vnode: VNode): string =>
    get().astroMarks.get(vnode.id)?.loop
      ? 'Inside a loop. This text uses a loop expression. Vised will not overwrite code with plain text.'
      : EXPR_TEXT_STATUS

  const confirmDiscard = (): boolean => {
    if (!get().dirty) return true
    return window.confirm('You have unsaved changes. Discard them and continue?')
  }

  return {
    fileName: null,
    docKey: null,
    kind: 'html',
    source: '',
    parsed: null,
    dirty: false,
    fileHandle: null,
    dirHandle: null,
    assets: new Map(),
    assetUrls: new Map(),
    assetRoots: [],
    docs: [],
    selected: null,
    selectOrigin: 'other',
    tokens: EMPTY_TOKENS,
    astroVersion: null,
    astroMarks: new Map(),
    astroExprs: [],
    unclosed: [],
    componentHit: null,
    tailwind: null,
    tailwindClasses: [],
    packageClasses: {},
    themeVars: [],
    pendingEdit: null,
    pendingEdits: [],
    pendingAsset: null,
    diffOpen: false,
    devUrl: null,
    devLive: false,
    computed: null,
    viewport: 'fit',
    viewMode: 'preview',
    history: [],
    histIndex: -1,
    status: '',
    iframeEpoch: 0,
    clipboard: null,
    insertPosition: 'after',
    codeFlush: null,
    setCodeFlush(fn) { set({ codeFlush: fn }) },

    async restoreSession() {
      const snap = await loadSession()
      if (!snap || !snap.source) return
      const assets = new Map(snap.assets)
      const assetUrls = await buildPreviewUrls(assets)
      const astroVersion = await readAstroVersion(assets)
      set({
        fileName: snap.fileName, docKey: snap.docKey, kind: snap.kind, source: '',
        parsed: null, astroMarks: new Map(), astroExprs: [], unclosed: [], assets, assetUrls,
        astroVersion, assetRoots: snap.assetRoots ?? [], docs: snap.docs ?? [],
        fileHandle: snap.fileHandle ?? null, dirHandle: snap.dirHandle ?? null,
        viewport: snap.viewport ?? 'fit', viewMode: snap.viewMode ?? 'preview',
        selected: null, computed: null, dirty: snap.dirty ?? false,
        iframeEpoch: get().iframeEpoch + 1,
      })
      finalize(snap.source)
      const history = snap.history?.length ? snap.history : [{ source: snap.source, label: 'restored' }]
      set({
        history,
        histIndex: Math.min(Math.max(snap.histIndex ?? history.length - 1, 0), history.length - 1),
        status: snap.fileHandle || snap.dirHandle
          ? 'Session restored — your files and edits are back. Click Save to write again, and allow disk access when the browser asks.'
          : 'Session restored — your files and edits are back. No disk handle in this session; use Export ZIP or open the folder again.',
      })
      void get().refreshTokens()
    },

    async refreshTokens() {
      const { source, kind, assets, docKey } = get()
      if (!source) { set({ tokens: EMPTY_TOKENS, tailwind: null, themeVars: [] }); return }
      const [tokens, tailwind, themeVars] = await Promise.all([
        extractDesignTokens(source, kind, assets, docKey),
        detectTailwind(assets),
        readThemeVars(assets),
      ])
      if (get().source === source) set({ tokens, tailwind, themeVars: tailwind ? themeVars : [] })
    },

    persistSession() {
      const { fileName, docKey, kind, source, assets, assetRoots, docs, fileHandle, dirHandle, viewport, viewMode, history, histIndex, parsed, dirty } = get()
      if (!parsed && !fileName) return
      const trimmed = history.slice(-50)
      const offset = history.length - trimmed.length
      const snapshot: SessionSnapshot = {
        savedAt: Date.now(),
        fileName, docKey, kind, source,
        assets: [...assets.entries()],
        assetRoots, docs,
        fileHandle, dirHandle,
        viewport, viewMode,
        history: trimmed,
        histIndex: Math.max(0, histIndex - offset),
        dirty,
      }
      void saveSession(snapshot)
    },

    async resetSession() {
      if (!confirmDiscard()) return
      await clearSession()
      set({
        fileName: null, docKey: null, kind: 'html', source: '', parsed: null, dirty: false,
        fileHandle: null, dirHandle: null, assets: new Map(), assetUrls: new Map(),
        assetRoots: [], docs: [], selected: null, computed: null, viewport: 'fit',
        tokens: EMPTY_TOKENS, astroVersion: null, astroMarks: new Map(), astroExprs: [], unclosed: [],
        componentHit: null, tailwind: null, tailwindClasses: [], packageClasses: {}, themeVars: [], pendingEdit: null, pendingEdits: [], pendingAsset: null, devUrl: null, devLive: false,
        viewMode: 'preview', history: [], histIndex: -1, iframeEpoch: get().iframeEpoch + 1,
        status: 'Session cleared.',
      })
    },

    async loadFile() {
      if (!supportsFSA) { set({ status: 'This browser does not support the File System Access API — use Edge or Chrome.' }); return }
      if (!confirmDiscard()) return
      try {
        const lf: LoadedFile | null = await pickFile()
        if (!lf) return
        const name = lf.handle.name
        const text = await lf.file.text()
        set({
          fileName: name, docKey: null, kind: kindOf(name), fileHandle: lf.handle, dirHandle: null,
          assets: new Map(), assetUrls: new Map(), assetRoots: [], docs: [name], dirty: false, selected: null, computed: null,
          astroVersion: null,
          viewport: 'fit', iframeEpoch: get().iframeEpoch + 1,
          status: `Opened ${name}. Link a CSS/JS folder with "Add Assets" if the preview is missing styles.`,
        })
        finalize(text)
        set({ history: [{ source: text, label: 'open' }], histIndex: 0 })
        void get().refreshTokens()
      } catch (e) {
        if (errorName(e) !== 'AbortError') set({ status: `Open failed: ${errorMessage(e)}` })
      }
    },

    async loadFolder() {
      if (!supportsFSA) { set({ status: 'This browser does not support the File System Access API — use Edge or Chrome.' }); return }
      if (!confirmDiscard()) return
      try {
        const lf: LoadedFolder | null = await pickFolder()
        if (!lf) return
        const docs = [...lf.assets.keys()].filter((p) => /\.(html?|astro)$/i.test(p))
        const assetUrls = await buildPreviewUrls(lf.assets)
        const astroVersion = await readAstroVersion(lf.assets)
        set({
          dirHandle: lf.dirHandle, fileHandle: null, assets: lf.assets, assetUrls,
          astroVersion,
          docs, assetRoots: [], fileName: null, docKey: null, source: '', parsed: null, selected: null, computed: null,
          dirty: false, viewport: 'fit',
          status: docs.length
            ? `Folder loaded (${lf.assets.size} files).`
            : 'Folder loaded, but no .html/.astro files were found.',
        })
        if (docs.length) {
          await get().openDoc(pickDefaultDoc(docs))
          const extra = docs.length - 1
          set({
            status: `Opened ${get().docKey ?? get().fileName}` +
              (extra > 0 ? ` — ${extra} more document${extra === 1 ? '' : 's'} in the dropdown.` : ''),
          })
        }
      } catch (e) {
        if (errorName(e) !== 'AbortError') set({ status: `Open folder failed: ${errorMessage(e)}` })
      }
    },

    async loadDrop(dt) {
      try {
        const dropped = await filesFromDrop(dt)
        const hasDoc = get().parsed !== null
        const docFiles = [...dropped.keys()].filter((p) => /\.(html?|astro)$/i.test(p))
        if (hasDoc && docFiles.length === 0) {
          await get().mergeAssets(dropped, 'dropped folder')
          return
        }
        if (hasDoc && !confirmDiscard()) return
        const docs = docFiles
        const assetUrls = await buildPreviewUrls(dropped)
        const astroVersion = await readAstroVersion(dropped)
        set({
          assets: dropped, assetUrls, docs, dirHandle: null, fileHandle: null, fileName: null, docKey: null,
          assetRoots: [], astroVersion,
          source: '', parsed: null, selected: null, computed: null, dirty: false, viewport: 'fit',
          status: docs.length
            ? `Dropped ${dropped.size} files. Pick a document in the toolbar.`
            : 'No .html/.astro files in the drop.',
        })
      } catch (e) {
        set({ status: `Drop failed: ${errorMessage(e)}` })
      }
    },

    async replaceImage(file, dims) {
      const { assets, assetUrls, docKey, dirHandle, parsed, selected } = get()
      const prefix = docKey && docKey.includes('/') ? docDirOf(docKey) : ''
      const node = parsed && selected ? resolvePath(parsed.roots, selected) : null
      const curSrc = node && node.kind === 'element' ? node.attrs.find((a) => a.name === 'src')?.value ?? '' : ''
      const srcDir = /^(https?:|data:|blob:)/i.test(curSrc) || !curSrc.includes('/')
        ? ''
        : curSrc.slice(0, curSrc.lastIndexOf('/') + 1)
      const safe = file.name.replace(/[^\w.\-]+/g, '-')
      const dot = safe.lastIndexOf('.')
      const stem = dot > 0 ? safe.slice(0, dot) : safe
      const ext = dot > 0 ? safe.slice(dot) : ''
      let name = safe
      let n = 2
      while (assets.has(prefix + srcDir + name) && assets.get(prefix + srcDir + name)!.size !== file.size) {
        name = stem + '-' + n + ext
        n++
      }
      const key = prefix + srcDir + name
      let written = false
      if (dirHandle) {
        try {
          await putFileBytes(dirHandle, key, file)
          written = true
        } catch {
          written = false
        }
      }
      const merged = new Map(assets)
      merged.set(key, new File([file], name, { type: file.type }))
      const urls = await buildPreviewUrls(merged, assetUrls)
      set({ assets: merged, assetUrls: urls })
      const rel = prefix && key.startsWith(prefix) ? key.slice(prefix.length) : key
      set({
        status: written
          ? `Copied ${name} into ${key.slice(0, key.length - name.length) || 'the project root'} and added it to the project.`
          : `Added ${name} to this session — it is not written to disk yet (Export ZIP includes it).`,
      })
      const src = get().source
      const doc = get().parsed
      const sel = get().selected
      if (dims && dims.w > 0 && dims.h > 0 && doc && sel) {
        let next = patcher.setAttrByPath(src, doc, sel, 'src', rel)
        if (next && node && node.kind === 'element') {
          const imgStyle = node.attrs.find((a) => a.name === 'style')?.value ?? ''
          const fillsFrame = /height\s*:\s*100%/.test(imgStyle)
          const parentPath = sel.slice(0, -1)
          const parent = parentPath.length > 0 ? resolvePath(doc.roots, parentPath) : null
          if (fillsFrame && parent && parent.kind === 'element') {
            const div = document.createElement('div')
            div.style.cssText = parent.attrs.find((a) => a.name === 'style')?.value ?? ''
            div.style.setProperty('aspect-ratio', `${dims.w} / ${dims.h}`)
            next = setAttrStyle(next, parent, div.style.cssText)
          }
        }
        if (next) get().propose(next, 'replace image')
      }
      return rel
    },

    async mergeAssets(files, rootLabel) {
      const { assets, docKey, assetRoots, source, assetUrls: prevUrls } = get()
      const prefix = docKey && docKey.includes('/') ? docDirOf(docKey) : ''
      let added = 0
      const merged = new Map(assets)
      for (const [path, file] of files) {
        const key = prefix + path
        if (merged.has(key)) continue
        merged.set(key, file)
        added++
      }
      const assetUrls = await buildPreviewUrls(merged, prevUrls)
      const astroVersion = get().astroVersion ?? (await readAstroVersion(merged))
      set({
        assets: merged, assetUrls, astroVersion,
        assetRoots: [...assetRoots, rootLabel],
      })
      const { total, resolved } = linkResolutionStats(source, merged, docKey)
      const missing = total - resolved
      set({
        status: `Added ${added} asset file${added === 1 ? '' : 's'} from "${rootLabel}". ` +
          `Linked refs: ${resolved}/${total} resolved` +
          (missing > 0 ? ` (${missing} still missing — check the paths in the document).` : '.'),
      })
      void get().refreshTokens()
    },

    async addAssetFolder() {
      if (!supportsFSA) { set({ status: 'This browser does not support the File System Access API — use Edge or Chrome.' }); return }
      try {
        const lf: LoadedFolder | null = await pickFolder()
        if (!lf) return
        await get().mergeAssets(lf.assets, lf.dirHandle.name)
      } catch (e) {
        if (errorName(e) !== 'AbortError') set({ status: `Add assets failed: ${errorMessage(e)}` })
      }
    },

    async loadDemo() {
      if (!confirmDiscard()) return
      try {
        const base = import.meta.env.BASE_URL
        const [html, astro] = await Promise.all([
          fetch(`${base}demo.html`).then((r) => r.text()),
          fetch(`${base}demo.astro`).then((r) => r.text()),
        ])
        const assets = new Map<string, File>([
          ['demo.html', new File([html], 'demo.html', { type: 'text/html' })],
          ['demo.astro', new File([astro], 'demo.astro', { type: 'text/plain' })],
        ])
        set({
          assets, docs: ['demo.html', 'demo.astro'], assetRoots: [], dirHandle: null, fileHandle: null,
          astroVersion: null,
          status: 'Demo loaded (in-memory). Saving is disabled — use Export ZIP.',
        })
        await get().openDoc('demo.html')
      } catch (e) {
        set({ status: `Demo load failed: ${errorMessage(e)}` })
      }
    },

    async openDoc(key) {
      if (key === get().docKey && get().parsed) return
      if (!confirmDiscard()) return
      const { assets, dirHandle } = get()
      const file = assets.get(key)
      if (!file) return
      const text = await file.text()
      let handle: FileSystemFileHandle | null = null
      if (dirHandle) {
        handle = await getFileHandleByPath(dirHandle, key)
      }
      set({
        fileName: key.split('/').pop() ?? key, docKey: key, kind: kindOf(key), fileHandle: handle,
        selected: null, computed: null, componentHit: null, pendingEdit: null, pendingEdits: [], pendingAsset: null, diffOpen: false, iframeEpoch: get().iframeEpoch + 1,
      })
      finalize(text)
      set({ history: [{ source: text, label: 'open' }], histIndex: 0, dirty: false })
      void get().refreshTokens()
    },

    setCode(text) {
      const { source } = get()
      if (text === source) return
      if (get().pendingEdit || get().pendingAsset) set({ pendingEdit: null, pendingEdits: [], pendingAsset: null })
      finalize(text)
      pushHistory(text, 'code edit')
      void get().refreshTokens()
    },

    commit(source, label) {
      finalize(source)
      pushHistory(source, label)
    },

    propose(source, label, opts) {
      const { pendingAsset, pendingEdits, selected } = get()
      const cur = get().pendingEdit?.source ?? get().source
      if (source === cur) return
      if (pendingAsset) {
        set({ status: 'Apply or cancel the pending file change first.' })
        return
      }
      const d = diffSnippets(cur, source)
      const entry: PendingEdit = { label, source, oldText: d.oldText, newText: d.newText, select: opts?.select ?? selected }
      set({
        pendingEdit: entry,
        pendingEdits: [...pendingEdits, entry],
        status: `Pending change ${pendingEdits.length + 1} (${label}). Review the diff, then click Apply.`,
      })
    },

    applyPending() {
      const p = acceptPending()
      if (!p) return
      if (get().fileHandle) {
        set({ status: `Applied: ${p.label}. Saving…` })
        void get().save()
      } else {
        set({ status: `Applied: ${p.label}. Nothing saved — open the project folder to write to disk, or use Export ZIP.` })
      }
    },

    openDiff() {
      set({ diffOpen: true, viewMode: 'code' })
    },

    closeDiff() {
      set({ diffOpen: false })
    },

    cancelPending() {
      if (!get().pendingEdit) return
      set({ pendingEdit: null, pendingEdits: [], diffOpen: false, status: 'Pending change cancelled. Nothing was written.' })
    },

    async setReactText(value) {
      const { componentHit, assets } = get()
      const jsx = componentHit?.jsx
      if (!componentHit?.key || !jsx || jsx.text === null || jsx.textStart === null) {
        set({ status: 'This React element has no plain text to edit. Edit the source file.' })
        return
      }
      if (value === jsx.text) return
      const file = assets.get(componentHit.key)
      if (!file) { set({ status: `Cannot read ${componentHit.key}.` }); return }
      const cur = await file.text()
      get().proposeAsset(componentHit.key, 'edit React text', cur, setJsxText(cur, jsx, value))
    },

    async setReactProp(name, value) {
      const { componentHit, assets } = get()
      const jsx = componentHit?.jsx
      const prop = jsx?.props.find((p) => p.name === name && p.kind === 'string')
      if (!componentHit?.key || !jsx || !prop) {
        set({ status: `The ${name} prop comes from code. Edit it in the source file.` })
        return
      }
      if (value === prop.value) return
      const file = assets.get(componentHit.key)
      if (!file) { set({ status: `Cannot read ${componentHit.key}.` }); return }
      const cur = await file.text()
      get().proposeAsset(componentHit.key, `set React prop ${name}`, cur, setJsxPropValue(cur, prop, value))
    },

    proposeAsset(key, label, currentText, nextText) {
      if (nextText === currentText) return
      if (get().pendingEdit || get().pendingAsset) {
        set({ status: 'Apply or cancel the pending change first.' })
        return
      }
      const d = diffSnippets(currentText, nextText)
      set({
        pendingAsset: { key, label, nextText, oldText: d.oldText, newText: d.newText },
        status: `Check the change (${label} in ${key}): compare old and new source text, then click Apply.`,
      })
    },

    async applyPendingAsset() {
      const p = get().pendingAsset
      if (!p) return
      const { dirHandle, assets } = get()
      if (!dirHandle) {
        set({ status: `Open the project folder to save changes to ${p.key}. The edit stays pending.` })
        return
      }
      try {
        const handle = await getFileHandleByPath(dirHandle, p.key)
        if (!handle) throw new Error(`file handle not found for ${p.key}`)
        await writeFile(handle, p.nextText)
        const updated = new Map(assets)
        updated.set(p.key, new File([p.nextText], p.key.split('/').pop() ?? 'file.tsx', { type: 'text/plain' }))
        set({ pendingAsset: null, assets: updated, diffOpen: false })
        const src = get().componentHit?.src
        if (src) await get().inspectComponentHit(src)
        set({ status: `Saved ${p.label} to ${p.key}. Live preview reloads with the change.` })
      } catch (e) {
        set({ status: `Save failed: ${errorMessage(e)}` })
      }
    },

    cancelPendingAsset() {
      if (!get().pendingAsset) return
      set({ pendingAsset: null, diffOpen: false, status: 'Pending change cancelled. Nothing was written.' })
    },

    undo() {
      flushPendingCode()
      if (get().pendingEdit || get().pendingAsset) set({ pendingEdit: null, pendingEdits: [], pendingAsset: null })
      const { history, histIndex } = get()
      if (histIndex <= 0) return
      const entry = history[histIndex - 1]
      finalize(entry.source)
      set({ histIndex: histIndex - 1, dirty: true })
      void get().refreshTokens()
    },

    redo() {
      flushPendingCode()
      if (get().pendingEdit || get().pendingAsset) set({ pendingEdit: null, pendingEdits: [], pendingAsset: null })
      const { history, histIndex } = get()
      if (histIndex >= history.length - 1) return
      const entry = history[histIndex + 1]
      finalize(entry.source)
      set({ histIndex: histIndex + 1, dirty: true })
      void get().refreshTokens()
    },

    select(path, origin) {
      set({ selected: path, computed: null, selectOrigin: origin ?? 'other' })
    },

    setComputed(c) { set({ computed: c }) },

    setAttr(name, value) {
      flushPendingCode()
      const { selected } = get()
      const { source, parsed } = effectiveDoc()
      if (!parsed || !selected) return
      const next = patcher.setAttrByPath(source, parsed, selected, name, value)
      if (next !== null) get().propose(next, `set ${name}`)
    },

    setAllAttrs(attrs) {
      flushPendingCode()
      const { selected } = get()
      const { source, parsed } = effectiveDoc()
      if (!parsed || !selected) return
      const next = patcher.setAllAttrs(source, parsed, selected, attrs)
      if (next !== null) get().propose(next, 'edit attributes')
    },

    setTextContent(text) {
      flushPendingCode()
      const { selected } = get()
      const { source, parsed } = effectiveDoc()
      if (!parsed || !selected) return
      const vnode = resolvePath(parsed.roots, selected)
      if (!vnode) return
      if (exprInRange(vnode.startTagEnd, vnode.endTagStart ?? vnode.end)) { set({ status: exprSkip(vnode) }); return }
      const allText = vnode.children.length > 0 && vnode.children.every((c) => c.kind === 'text')
      if (allText && vnode.endTagStart !== null) {
        const next = patcher.setTextInner(source, vnode, text)
        if (next !== null) get().propose(next, 'edit text')
        return
      }
      const textKids = vnode.children.filter((c) => c.kind === 'text')
      const target = textKids.length === 1 && vnode.children.length === 1 ? textKids[0] : null
      if (!target) { set({ status: 'Only elements with a single text child can be edited as text here.' }); return }
      if (exprInRange(target.start, target.end)) { set({ status: exprSkip(vnode) }); return }
      const orig = target.value ?? ''
      const lead = orig.slice(0, orig.length - orig.trimStart().length)
      const trail = orig.slice(orig.trimEnd().length)
      get().propose(patcher.setText(source, target, lead + patcher.escapeHtmlText(text) + trail), 'edit text')
    },

    setTextChild(path, childIndex, text) {
      flushPendingCode()
      const { source, parsed } = effectiveDoc()
      if (!parsed) return
      const vnode = resolvePath(parsed.roots, path)
      if (!vnode || vnode.kind !== 'element') return
      const child = vnode.children[childIndex]
      if (!child || child.kind !== 'text') return
      if (exprInRange(child.start, child.end)) { set({ status: exprSkip(vnode) }); return }
      const orig = child.value ?? ''
      const lead = orig.slice(0, orig.length - orig.trimStart().length)
      const trail = orig.slice(orig.trimEnd().length)
      get().propose(patcher.setText(source, child, lead + patcher.escapeHtmlText(text) + trail), 'edit text')
    },

    patchTextContent(path, text) {
      flushPendingCode()
      const { source, parsed } = effectiveDoc()
      if (!parsed) return
      const vnode = resolvePath(parsed.roots, path)
      if (!vnode || vnode.kind !== 'element' || vnode.endTagStart === null) return
      if (exprInRange(vnode.startTagEnd, vnode.endTagStart)) { set({ status: exprSkip(vnode) }); return }
      const allText = vnode.children.length > 0 && vnode.children.every((c) => c.kind === 'text')
      if (!allText) return
      const next = patcher.setTextInner(source, vnode, text)
      if (next !== null) get().propose(next, 'edit text (canvas)')
    },

    deleteNode() {
      flushPendingCode()
      const { selected } = get()
      const { source, parsed } = effectiveDoc()
      if (!parsed || !selected || selected.length === 0) return
      if (parsed.htmlWrap && selected.length <= 1) { set({ status: 'Cannot delete the root <html> element.' }); return }
      const vnode = resolvePath(parsed.roots, selected)
      if (!vnode || vnode.kind !== 'element') return
      get().propose(patcher.deleteElement(source, vnode), 'delete element')
    },

    duplicateNode() {
      flushPendingCode()
      const { selected } = get()
      const { source, parsed } = effectiveDoc()
      if (!parsed || !selected) return
      const vnode = resolvePath(parsed.roots, selected)
      if (!vnode || vnode.kind !== 'element') return
      get().propose(patcher.duplicateElement(source, vnode), 'duplicate element')
    },

    copyNode() {
      const { selected } = get()
      const { source, parsed } = effectiveDoc()
      if (!parsed || !selected) return
      const vnode = resolvePath(parsed.roots, selected)
      if (!vnode || vnode.kind !== 'element') return
      set({ clipboard: source.slice(vnode.start, vnode.end), status: 'Element copied — Ctrl+V to paste as sibling.' })
    },

    pasteNode() {
      flushPendingCode()
      const { selected, clipboard } = get()
      const { source, parsed } = effectiveDoc()
      if (!parsed || !selected) { set({ status: 'Select an element to paste next to.' }); return }
      if (!clipboard) { set({ status: 'Clipboard is empty — copy an element first (Ctrl+C).' }); return }
      const vnode = resolvePath(parsed.roots, selected)
      if (!vnode || vnode.kind !== 'element') return
      const res = patcher.insertSnippet(source, vnode, 'after', clipboard)
      if (!res) { set({ status: 'Cannot paste here.' }); return }
      const nextParsed = parseDocument(res.source, get().kind)
      const newPath = findPathByStart(nextParsed.roots, res.start)
      get().propose(res.source, 'paste element', { select: newPath ?? selected })
    },

    insertElement(presetId) {
      flushPendingCode()
      const { selected, insertPosition } = get()
      const { source, parsed } = effectiveDoc()
      if (!parsed || !selected) { set({ status: 'Select an element first, then insert.' }); return }
      const vnode = resolvePath(parsed.roots, selected)
      if (!vnode || vnode.kind !== 'element') return
      const preset = INSERT_PRESETS[presetId] ?? INSERT_PRESETS.text
      const snippet = buildSnippet(preset)
      const position: InsertPosition = insertPosition === 'inside' && vnode.endTagStart === null ? 'after' : insertPosition
      const res = patcher.insertSnippet(source, vnode, position, snippet)
      if (!res) { set({ status: 'Cannot insert there.' }); return }
      const nextParsed = parseDocument(res.source, get().kind)
      const newPath = findPathByStart(nextParsed.roots, res.start)
      get().propose(res.source, 'insert element', { select: newPath ?? selected })
    },

    setInsertPosition(p) { set({ insertPosition: p }) },

    toggleHidden() {
      flushPendingCode()
      const { selected } = get()
      const { source, parsed } = effectiveDoc()
      if (!parsed || !selected) return
      const vnode = resolvePath(parsed.roots, selected)
      if (!vnode || vnode.kind !== 'element') return
      const raw = vnode.attrs.find((a) => a.name === 'style')?.value ?? ''
      const scratch = document.createElement('div')
      scratch.style.cssText = raw
      const hidden = scratch.style.getPropertyValue('display') === 'none'
      if (hidden) {
        scratch.style.removeProperty('display')
        const next = scratch.style.cssText
        get().propose(setAttrStyle(source, vnode, next), 'show element')
      } else {
        scratch.style.setProperty('display', 'none')
        get().propose(setAttrStyle(source, vnode, scratch.style.cssText), 'hide element')
      }
    },

    renameTag(tag) {
      flushPendingCode()
      const { selected } = get()
      const { source, parsed } = effectiveDoc()
      if (!parsed || !selected) return
      const vnode = resolvePath(parsed.roots, selected)
      if (!vnode || vnode.kind !== 'element') return
      if (tag === vnode.rawTag) return
      const next = patcher.renameTag(source, vnode, tag)
      if (next === null) { set({ status: 'Invalid tag name (or void element renamed to a container).' }); return }
      get().propose(next, 'rename tag')
    },

    moveNode(dir) {
      flushPendingCode()
      const { selected } = get()
      const { source, parsed } = effectiveDoc()
      if (!parsed || !selected) return
      const next = patcher.moveElement(source, parsed, selected, dir)
      if (next !== null) get().propose(next, 'move element')
      else set({ status: 'No adjacent sibling to move to.' })
    },

    async connectDev(input) {
      const url = normalizeDevUrl(input)
      if (!url) { set({ status: 'Enter a dev server URL, for example http://localhost:4321.' }); return }
      set({ status: `Checking ${url}…` })
      let reachable = false
      try {
        const ctrl = new AbortController()
        const timer = setTimeout(() => ctrl.abort(), 3000)
        await fetch(url + '/', { mode: 'no-cors', cache: 'no-store', signal: ctrl.signal })
        clearTimeout(timer)
        reachable = true
      } catch {
        reachable = false
      }
      if (!reachable) {
        set({ devUrl: null, devLive: false, status: `Can't reach ${url}. Start your dev server, then connect again.` })
        return
      }
      set({
        devUrl: url, devLive: false, computed: null,
        status: `Live preview: ${url}. Click an element in the live page to select it.`,
      })
    },

    disconnectDev() {
      if (!get().devUrl) return
      set({ devUrl: null, devLive: false, computed: null, tailwindClasses: [], packageClasses: {}, status: 'Live preview off — showing the static preview.' })
    },

    setTailwindClasses(classes, packages) {
      const list = Array.isArray(classes) ? classes.filter((c) => typeof c === 'string' && c.length > 0).slice(0, 3000) : []
      const pkgs: Record<string, string> = {}
      if (packages && typeof packages === 'object') {
        for (const [cls, label] of Object.entries(packages)) {
          if (typeof label === 'string' && label) pkgs[cls] = label
        }
      }
      set({ tailwindClasses: list, packageClasses: pkgs })
    },

    async setThemeVar(name, value) {
      flushPendingCode()
      const { themeVars, assets, dirHandle } = get()
      const v = themeVars.find((t) => t.name === name)
      if (!v) { set({ status: `Theme token ${name} was not found in the project CSS.` }); return }
      const nextVal = value.trim()
      if (!nextVal || nextVal === v.value) return
      const file = assets.get(v.cssKey)
      if (!file) { set({ status: `Cannot read ${v.cssKey}.` }); return }
      if (!dirHandle) {
        set({ status: `Theme values are saved in ${v.cssKey}. Open the project folder to edit them there.` })
        return
      }
      try {
        const text = await file.text()
        if (text.slice(v.start, v.end) !== v.value) {
          set({ status: `Theme token ${name} moved in ${v.cssKey} — reload the project to refresh it.` })
          return
        }
        const next = setThemeVarInCss(text, v, nextVal)
        if (next === text) return
        const handle = await getFileHandleByPath(dirHandle, v.cssKey)
        if (!handle) throw new Error(`file handle not found for ${v.cssKey}`)
        await writeFile(handle, next)
        const updated = new Map(assets)
        updated.set(v.cssKey, new File([next], v.cssKey.split('/').pop() ?? 'style.css', { type: 'text/css' }))
        set({
          assets: updated,
          themeVars: parseThemeVars(next, v.cssKey),
          status: `Saved ${name} (${v.value} → ${nextVal}) in ${v.cssKey}. All elements that use this token change.`,
        })
        void get().refreshTokens()
      } catch (e) {
        set({ status: `Theme edit failed: ${errorMessage(e)}` })
      }
    },

    setDevLive(live) {
      const was = get().devLive
      if (was === live) return
      if (live) set({ devLive: true, status: 'Live preview ready — click an element to select it.' })
      else set({ devLive: false })
    },

    handleDevSelect(msg) {
      const { parsed, source, docKey } = get()
      if (!parsed) return
      const src = msg.src ?? null
      const computed = msg.computed ? { inline: msg.inline ?? '', styles: msg.computed, ctx: msg.ctx } : null
      if (!src) {
        set({ status: 'This element has no source location. Add the Vised plugin to the Astro config, then reload the page.' })
        return
      }
      const path = findNodeByDevSrc(parsed, source, docKey, src)
      if (path) {
        set({ selected: path, selectOrigin: 'canvas', computed, componentHit: null })
        return
      }
      const loc = parseDevSrc(src)
      if (loc && docKey && !sameSourceFile(loc.file, docKey)) {
        set({ componentHit: null, status: `This element comes from ${loc.line !== null ? `${loc.file}:${loc.line}` : loc.file}.` })
        void get().inspectComponentHit(src)
      } else {
        set({ status: 'This element is not in the open source. Save the file, then click again.' })
      }
    },

    async inspectComponentHit(src) {
      const { parsed, source, docKey, assets } = get()
      if (!parsed) return
      const keys = [...assets.keys()]
      const loc = parseDevSrc(src)
      const key = loc ? findAssetKeyByFile(keys, loc.file) : null
      let text: string | null = null
      if (key) {
        try { text = await assets.get(key)!.text() } catch { text = null }
      }
      if (get().source !== source || get().docKey !== docKey) return
      const hit = analyzeComponentHit({
        src, docSource: source, docParsed: parsed, docKey, assetKeys: keys,
        readText: (k) => (k === key ? text : null),
      })
      set({ componentHit: hit, status: describeHit(hit) })
    },

    setComponentProp(name, value) {
      flushPendingCode()
      const { selected } = get()
      const { source, parsed } = effectiveDoc()
      if (!parsed || !selected) return
      const vnode = resolvePath(parsed.roots, selected)
      if (!vnode || vnode.kind !== 'element') return
      const info = parseComponentTag(source, vnode)
      const prop = info?.props.find((p) => p.name === name)
      if (!prop) { set({ status: `Prop ${name} was not found at this use site.` }); return }
      if (prop.kind !== 'string') {
        set({ status: `The ${name} prop comes from code. Edit it in the source.` })
        return
      }
      const next = setComponentPropValue(source, prop, value)
      if (next === source) return
      get().propose(next, `set prop ${name}`)
    },

    dismissComponentHit() {
      set({ componentHit: null })
    },

    handleDevComputed(msg) {
      const { parsed, selected, docKey, source, fileName } = get()
      if (!parsed || !selected || !msg.src || !msg.computed) return
      const node = resolvePath(parsed.roots, selected)
      if (!node) return
      const mark = sourceMarkOf(docKey, fileName, source, node)
      if (mark && devSrcMatches(mark, msg.src)) {
        set({ computed: { inline: msg.inline ?? '', styles: msg.computed, ctx: msg.ctx } })
      }
    },

    async save() {
      flushPendingCode()
      acceptPending()
      const { fileHandle, source: savedSource, fileName, dirty } = get()
      if (!fileName) return
      if (!fileHandle) {
        set({ status: 'No file handle (demo/dropped file). Use Export ZIP to download.' })
        return
      }
      set({ status: `Saving ${fileName}…` })
      try {
        await writeFile(fileHandle, savedSource)
        const savedAt = new Date().toLocaleTimeString()
        if (get().source === savedSource) set({ dirty: false, status: `Saved ${fileName} at ${savedAt}` })
        else set({ status: `Saved ${fileName} at ${savedAt} — newer edits are not saved yet` })
      } catch (e) {
        const msg = errorMessage(e)
        set({
          status: /permission|not allowed/i.test(msg)
            ? `Save blocked: disk permission was not granted for ${fileName}. Click Save again and choose Allow.`
            : `Save failed: ${msg}`,
          dirty: get().source === savedSource ? dirty : true,
        })
      }
    },

    async exportZip() {
      flushPendingCode()
      acceptPending()
      const { fileName, source, assets, docKey } = get()
      if (!fileName) { set({ status: 'Nothing to export.' }); return }
      try {
        await exportBundle(fileName, source, assets, docKey)
        set({ status: `Exported ${fileName.replace(/\.(html?|astro)$/i, '')}-vised.zip` })
      } catch (e) {
        set({ status: `Export failed: ${errorMessage(e)}` })
      }
    },

    setViewport(v) { set({ viewport: v }) },
    setViewMode(m) { set({ viewMode: m }) },
    setStatus(s) { set({ status: s }) },
  }
})

export function resolveSelected(parsed: ParsedDoc | null, path: NodePath | null) {
  if (!parsed || !path) return null
  return resolvePath(parsed.roots, path)
}

if (import.meta.env.DEV) {
  ;(window as any).__vised = useStore
}
