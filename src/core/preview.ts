import { templateStartOf, expandSelfClosing, protectedRanges } from './parse'
import type { Edit } from './types'
import { applyEdits } from './patcher'

const PREVIEW_SCROLLBAR_CSS = `
::-webkit-scrollbar { width: 10px; height: 10px; }
::-webkit-scrollbar-track, ::-webkit-scrollbar-corner { background: transparent; }
::-webkit-scrollbar-thumb {
  background: rgba(71, 85, 105, 0.55);
  border-radius: 999px;
  border: 3px solid transparent;
  background-clip: padding-box;
}
::-webkit-scrollbar-thumb:hover { background: rgba(71, 85, 105, 0.8); background-clip: padding-box; }
::-webkit-scrollbar-thumb:active { background: rgba(51, 65, 85, 0.9); background-clip: padding-box; }
[data-vised-selected] { outline: 2px solid #f59e0b !important; outline-offset: -1px !important; }
[data-vised-editing] { outline: 2px solid #38bdf8 !important; outline-offset: 0 !important; }
`

function jsonForScript(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c')
}

function assetRuntimeJs(assetMap: Record<string, string>, docDir: string): string {
  return `(function(){
var MAP=${jsonForScript(assetMap)};
var DIR=${jsonForScript(docDir.replace(/\/$/, ''))};
var seen=typeof WeakSet!=='undefined'?new WeakSet():null;
function norm(u){
  var clean=String(u).split('?')[0].split('#')[0];
  var parts=[];
  clean.split('/').forEach(function(seg){ if(!seg||seg==='.')return; if(seg==='..'){parts.pop();} else parts.push(seg); });
  return parts.join('/');
}
function lookup(url){
  if(!url||/^(https?:|data:|blob:|#|mailto:|javascript:)/i.test(url))return null;
  var wanted=norm(url); if(!wanted)return null;
  var full=DIR?DIR+'/'+wanted:wanted;
  if(Object.prototype.hasOwnProperty.call(MAP,full))return MAP[full];
  if(Object.prototype.hasOwnProperty.call(MAP,wanted))return MAP[wanted];
  var suffix='/'+wanted;
  for(var k in MAP){ if(k===wanted||k.slice(-suffix.length)===suffix)return MAP[k]; }
  return null;
}
function fixAttr(el,name){
  var v=el.getAttribute&&el.getAttribute(name);
  if(!v)return;
  if(name==='srcset'){
    var out=v.split(',').map(function(entry){var segs=entry.trim().split(/\\s+/); if(!segs[0])return entry.trim(); var m=lookup(segs[0]); if(m)segs[0]=m; return segs.join(' ');}).join(', ');
    if(out!==v){ el.setAttribute('srcset',out); }
    return;
  }
  var m=lookup(v);
  if(m&&m!==v){ el.setAttribute(name,m); }
}
function fixEl(el){
  if(!el||el.nodeType!==1)return;
  if(seen&&seen.has(el))return;
  if(seen)seen.add(el);
  var tag=el.tagName;
  if(tag==='IMG'||tag==='SCRIPT'||tag==='IFRAME'||tag==='SOURCE'||tag==='AUDIO'||tag==='VIDEO')fixAttr(el,'src');
  if(tag==='VIDEO')fixAttr(el,'poster');
  if(tag==='IMG'||tag==='SOURCE')fixAttr(el,'srcset');
  if(el.querySelectorAll)el.querySelectorAll('img,script,iframe,source,video,audio').forEach(fixEl);
}
function scan(root){
  if(!root||root.nodeType!==1)return;
  fixEl(root);
  if(root.querySelectorAll)root.querySelectorAll('img,script,iframe,source,video,audio').forEach(fixEl);
}
scan(document.documentElement);
try{
  var obs=new MutationObserver(function(list){
    for(var i=0;i<list.length;i++){
      var r=list[i];
      if(r.type==='attributes'){ (seen&&seen.has(r.target))?void 0:fixEl(r.target); }
      else { for(var j=0;j<r.addedNodes.length;j++){ if(r.addedNodes[j].nodeType===1)scan(r.addedNodes[j]); } }
    }
  });
  obs.observe(document.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:['src','srcset','poster']});
}catch(e){}
window.__visedAssets=MAP;
})();`
}

export function buildPreviewDoc(
  source: string,
  kind: 'html' | 'astro',
  resolveAsset: (url: string) => string | null,
  overlayJs: string,
  assetMap?: Record<string, string>,
  docDir?: string,
): string {
  let doc: string
  if (kind === 'astro') {
    const ts = templateStartOf(source)
    const tpl = source.slice(ts)
    const { text: expanded } = expandSelfClosing(tpl)
    doc = expanded
  } else {
    const { text: expanded } = expandSelfClosing(source)
    doc = expanded
  }

  const edits: Edit[] = []
  const guarded = protectedRanges(doc)
  const re = /\s(src|href|poster|srcset)=(["'])([^"']+)\2/g
  for (const m of doc.matchAll(re)) {
    if (guarded.some(([s, e]) => m.index > s && m.index < e)) continue
    const attr = m[1].toLowerCase()
    const value = m[3]
    if (attr === 'srcset') {
      const mapped = value
        .split(',')
        .map((entry) => {
          const segs = entry.trim().split(/\s+/)
          if (!segs[0] || /^(https?:|data:|blob:|#|mailto:|javascript:)/i.test(segs[0])) return entry.trim()
          const key = resolveAsset(segs[0])
          if (key) segs[0] = key
          return segs.join(' ')
        })
        .join(', ')
      if (mapped !== value) {
        const valStart = m.index + m[0].length - value.length - 1
        edits.push({ start: valStart, end: valStart + value.length, replacement: mapped })
      }
      continue
    }
    if (/^(https?:|data:|blob:|#|mailto:|javascript:)/i.test(value)) continue
    const mapped = resolveAsset(value)
    if (mapped && mapped !== value) {
      const valStart = m.index + m[0].length - value.length - 1
      edits.push({ start: valStart, end: valStart + value.length, replacement: mapped })
    }
  }
  const scriptRe = /<script\b[^>]*>/gi
  for (const m of doc.matchAll(scriptRe)) {
    const sm = /\ssrc=(["'])([^"']+)\1/i.exec(m[0])
    if (!sm) continue
    const value = sm[2]
    if (/^(https?:|data:|blob:|#|mailto:|javascript:)/i.test(value)) continue
    const mapped = resolveAsset(value)
    if (!mapped || mapped === value) continue
    const valStart = m.index + sm.index + sm[0].length - 1 - value.length
    edits.push({ start: valStart, end: valStart + value.length, replacement: mapped })
  }

  doc = applyEdits(doc, edits)

  const assetJs = assetMap && Object.keys(assetMap).length > 0 ? `<script>${assetRuntimeJs(assetMap, docDir ?? '')}</script>` : ''
  const injected = `<style>${PREVIEW_SCROLLBAR_CSS}</style>${assetJs}<script>${overlayJs}</script>`
  const lower = doc.toLowerCase()
  const guard2 = protectedRanges(doc)
  let closeBody = lower.lastIndexOf('</body>')
  while (closeBody !== -1 && guard2.some(([s, e]) => closeBody >= s && closeBody < e)) {
    closeBody = lower.lastIndexOf('</body>', closeBody - 1)
  }
  if (closeBody !== -1) {
    doc = doc.slice(0, closeBody) + injected + doc.slice(closeBody)
  } else {
    doc = doc + injected
  }
  return doc
}
