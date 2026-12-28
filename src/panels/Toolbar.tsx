import { useStore } from '../state/store'
import { supportsFSA } from '../core/fsio'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Separator } from '@/components/ui/separator'
import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip'
import { BrandMark } from '@/components/Logo'
import { SegmentedControl, SegmentedControlItem } from '@/components/ui/segmented-control'
import { ThemedSelect } from '@/components/ThemedSelect'
import {
  FolderOpen, FolderPlus, FilePlus, FileCode2, FlaskConical,
  Undo2, Redo2, Save, Download, FileX2,
} from 'lucide-react'

function TipButton({
  tip, children, ...props
}: React.ComponentProps<typeof Button> & { tip: string }) {
  return (
    <Tooltip>
      <TooltipTrigger render={<Button size="sm" variant="outline" {...props} />}>{children}</TooltipTrigger>
      <TooltipContent>{tip}</TooltipContent>
    </Tooltip>
  )
}

const VIEW_MODES = [
  { id: 'code', label: 'Changes' },
  { id: 'split', label: 'Split' },
  { id: 'preview', label: 'Preview' },
] as const

export function Toolbar() {
  const fileName = useStore((s) => s.fileName)
  const docs = useStore((s) => s.docs)
  const docKey = useStore((s) => s.docKey)
  const dirty = useStore((s) => s.dirty)
  const viewMode = useStore((s) => s.viewMode)
  const loadFile = useStore((s) => s.loadFile)
  const loadFolder = useStore((s) => s.loadFolder)
  const loadDemo = useStore((s) => s.loadDemo)
  const resetSession = useStore((s) => s.resetSession)
  const addAssetFolder = useStore((s) => s.addAssetFolder)
  const assetRoots = useStore((s) => s.assetRoots)
  const openDoc = useStore((s) => s.openDoc)
  const save = useStore((s) => s.save)
  const exportZip = useStore((s) => s.exportZip)
  const setViewMode = useStore((s) => s.setViewMode)
  const undo = useStore((s) => s.undo)
  const redo = useStore((s) => s.redo)

  return (
    <header className="toolbar">
      <a className="brand" href="https://vised.pages.dev" target="_blank" rel="noreferrer" title="Open the Vised website"><BrandMark size={18} />vised</a>
      <TipButton tip="Open a folder (loads linked assets too)" onClick={loadFolder} disabled={!supportsFSA}>
        <FolderOpen />Open Folder
      </TipButton>
      <TipButton tip="Open a single HTML/Astro file" onClick={loadFile} disabled={!supportsFSA}>
        <FilePlus />Open File
      </TipButton>
      <TipButton
        tip="Pick folder(s) with the CSS/JS/images this page links, so the preview resolves them"
        onClick={addAssetFolder}
        disabled={!supportsFSA || !fileName}
      >
        <FolderPlus />Add Assets
      </TipButton>
      <TipButton tip="Load the built-in demo page" onClick={loadDemo}>
        <FlaskConical />Demo
      </TipButton>
      {fileName && (
        <TipButton tip="Close everything and clear the saved session" onClick={resetSession}>
          <FileX2 />New
        </TipButton>
      )}
      {assetRoots.length > 0 && (
        <Badge variant="secondary" title={'Linked asset folders: ' + assetRoots.join(', ')}>
          +{assetRoots.length} asset {assetRoots.length === 1 ? 'folder' : 'folders'}
        </Badge>
      )}
      {docs.length > 1 && (
        <ThemedSelect
          className="w-56"
          value={docKey ?? ''}
          onChange={(v) => openDoc(v)}
          options={docs.map((d) => ({ value: d, label: d }))}
        />
      )}
      {fileName && (
        <span className="file-badge">
          <FileCode2 size={12} />
          {fileName}
          {dirty && <span className="dirty-dot" title="Unsaved changes" />}
        </span>
      )}
      <span className="spacer" />
      <TipButton tip="Undo (Ctrl+Z)" onClick={undo}><Undo2 /></TipButton>
      <TipButton tip="Redo (Ctrl+Shift+Z)" onClick={redo}><Redo2 /></TipButton>
      <Separator orientation="vertical" className="h-5!" />
      <SegmentedControl size="sm">
        {VIEW_MODES.map((m) => (
          <SegmentedControlItem key={m.id} data-checked={viewMode === m.id ? '' : undefined} onClick={() => setViewMode(m.id)}>
            {m.label}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
      <Separator orientation="vertical" className="h-5!" />
      <TipButton tip="Write changes back to disk (Ctrl+S)" onClick={save}>
        <Save />Save
      </TipButton>
      <TipButton tip="Download the document + assets as a zip" onClick={exportZip}>
        <Download />Export ZIP
      </TipButton>
    </header>
  )
}
