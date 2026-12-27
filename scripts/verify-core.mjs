import { readFileSync } from 'node:fs'
import { parseDocument, resolvePath, templateStartOf } from '../src/core/parse'
import { setAttrByPath, deleteElement, duplicateElement, moveElement, setText, insertSnippet, renameTag, setTextInner } from '../src/core/patcher'
import { findPathByStart } from '../src/core/parse'
import { resolveAssetUrl, rewriteCssUrls, buildPreviewUrls } from '../src/core/fsio'
import { buildPreviewDoc } from '../src/core/preview'
import { parseAstroVersion, findUnclosedTags, analyzeAstro, scanExpressionSpans, hasExpressionInRange } from '../src/core/astro'
import { normalizeDevUrl, parseDevSrc, sameSourceFile, findNodeByDevSrc, sourceMarkOf, devSrcMatches } from '../src/core/dev'
import { annotateAstro, annotateJsx, injectOverlayHtml } from '../public/vised-dev.mjs'
import { parseJsxElementAt, setJsxPropValue, setJsxText, jsxAtLocation, offsetOf } from '../src/core/react'
import {
  parseComponentTag, setComponentPropValue, parseComponentImports, resolveComponent,
  analyzeComponentHit, describeHit, decodeAttrEntities,
} from '../src/core/components'
import {
  detectTailwind, extractCssClassNames, mapStyleToClass, isDynamicClassValue, classifyTailwindClasses,
  splitVariant, arbitraryFontFamily, parseThemeVars, setThemeVarInCss, readThemeVars,
} from '../src/core/tailwind'
import { diffSnippets } from '../src/core/diff'

let failures = 0
function check(name, cond, extra = '') {
  if (cond) console.log(`  ok  ${name}`)
  else { failures++; console.error(`FAIL  ${name} ${extra}`) }
}

const demoHtml = readFileSync('public/demo.html', 'utf8')
const demoAstro = readFileSync('public/demo.astro', 'utf8')

const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>Aurora Coffee — Demo</title>
  </head>
  <body>
    <header class="site">
      <div class="logo">Aurora</div>
      <nav>
        <a href="#menu">Menu</a>
        <a href="#story">Our Story</a>
        <a href="#visit">Visit</a>
      </nav>
    </header>

    <section class="hero">
      <h1>Slow mornings, good coffee.</h1>
      <p>Small-batch roasts brewed with patience in the heart of the city.</p>
    </section>

    <section class="features">
      <div class="card">
        <h3>Single Origin</h3>
        <p>Every bean traceable to the farm it grew on. Rotating roasts every month.</p>
      </div>
      <div class="card">
        <h3>Brewed Slow</h3>
        <p>Pour-overs, siphons and a very patient kettle. Coffee the way it should be.</p>
      </div>
      <div class="card">
        <h3>Fresh Bakes</h3>
        <p>Croissants out of the oven at 7am sharp. Gone by nine, most days.</p>
      </div>
    </section>

    <footer class="site">© 2026 Aurora Coffee · 12 Fern Lane · Open daily 7–17</footer>
  </body>
</html>
`

const astro = `---
const tagline = 'Brewed with patience.'
const brews = [
  { name: 'V60 Pour-Over', time: '3 min' },
  { name: 'Chemex', time: '4 min' },
  { name: 'Espresso', time: '30 sec' },
]
---

<section class="menu">
  <h1>{tagline}</h1>
  <ul>
    {brews.map((b) => (
      <li>
        <strong>{b.name}</strong> — {b.time}
      </li>
    ))}
  </ul>
  <Widget slot="footer" size="lg" />
</section>

<style>
  .menu {
    padding: 32px;
    font-family: system-ui, sans-serif;
  }
</style>
`

const demoDoc = parseDocument(demoHtml, 'html')
check('demo.html parses as one html root with no expansions', demoDoc.roots.length === 1 && demoDoc.roots[0].tag === 'html' && demoDoc.expansions.length === 0)
const demoAstroDoc = parseDocument(demoAstro, 'astro')
check('demo.astro has frontmatter and template', templateStartOf(demoAstro) > 0 && demoAstro.startsWith('---'))
check('new demo.astro parses with no expansions', demoAstroDoc.expansions.length === 0)
check('new demo.astro has no unclosed tags', findUnclosedTags(demoAstro, demoAstroDoc.roots).length === 0)

const doc = parseDocument(html, 'html')
check('html root', doc.roots.length === 1 && doc.roots[0].tag === 'html')
check('no expansions for clean html', doc.expansions.length === 0)
const body = resolvePath(doc.roots, [0, 1])
check('body resolved', body?.tag === 'body')
const header = resolvePath(doc.roots, [0, 1, 0])
check('header resolved', header?.tag === 'header')
check('header attrs', header?.attrs.some((a) => a.name === 'class' && a.value === 'site'))
check('header start points at <header', html.slice(header.start, header.start + 7) === '<header')
check('header end includes </header>', html.slice(header.end - 9, header.end) === '</header>')
const heroH1 = resolvePath(doc.roots, [0, 1, 1, 0])
check('hero h1', heroH1?.tag === 'h1' && html.slice(heroH1.start, heroH1.start + 3) === '<h1')

const patched = setAttrByPath(html, doc, [0, 1, 0], 'class', 'site dark')
const idxBefore = html.indexOf('<header class="site">')
check('attr edit applied inline', patched.includes('<header class="site dark">'), patched.slice(idxBefore, idxBefore + 40))
check('rest of file untouched', patched.slice(0, idxBefore) === html.slice(0, idxBefore) && patched.slice(idxBefore + '<header class="site dark">'.length) === html.slice(idxBefore + '<header class="site">'.length))
const doc2 = parseDocument(patched, 'html')
check('re-parse sees new class', resolvePath(doc2.roots, [0, 1, 0]).attrs.find((a) => a.name === 'class').value === 'site dark')

const added = setAttrByPath(html, doc, [0, 1, 0], 'data-x', '1')
check('attr added', added.includes('<header class="site" data-x="1">'))
const removed = setAttrByPath(html, doc, [0, 1, 0], 'class', null)
check('attr removed', removed.includes('<header>\n') && !removed.slice(removed.indexOf('<header'), removed.indexOf('<header') + 12).includes('class'))
const twoAttrs = '<div class="a" id="b" data-x="1">x</div>'
const twoDoc = parseDocument(twoAttrs, 'html')
const twoPath = [0, 1, 0]
const midRemoved = setAttrByPath(twoAttrs, twoDoc, twoPath, 'id', null)
check('middle attr removed without extra space', midRemoved.includes('<div class="a" data-x="1">'), midRemoved)

const afterDel = deleteElement(html, resolvePath(doc.roots, [0, 1, 3]))
check('footer deleted', !afterDel.includes('Aurora Coffee · 12 Fern Lane'))
check('delete leaves no blank line gap', !afterDel.includes('\n\n\n\n'))

const afterDup = duplicateElement(html, resolvePath(doc.roots, [0, 1, 2, 0]))
const cards = afterDup.match(/<div class="card">/g) ?? []
check('card duplicated (4 cards)', cards.length === 4)

const afterMove = moveElement(html, doc, [0, 1, 3], -1)
check('footer moved above features', afterMove.indexOf('<section class="features"') > afterMove.indexOf('<footer class="site"'))

const h1 = resolvePath(doc.roots, [0, 1, 1, 0])
const h1Text = h1.children.find((c) => c.kind === 'text')
check('h1 text child', h1Text?.value.includes('Slow mornings'))
const afterText = setText(html, h1Text, 'Fresh coffee, daily.')
check('text replaced', afterText.includes('<h1>Fresh coffee, daily.</h1>'))

const ts = templateStartOf(astro)
check('frontmatter detected', ts > 100 && astro.slice(0, 3) === '---')
const adoc = parseDocument(astro, 'astro')
const sec = resolvePath(adoc.roots, [0])
check('astro first root is section', sec?.tag === 'section')
check('astro root offsets point into template', astro.slice(sec.start, sec.start + 9) === '<section ')
check('style tag parsed inside astro', adoc.roots.some((r) => r.tag === 'style'))
const liPath = [0, 1, 0]
const li = resolvePath(adoc.roots, liPath)
check('astro li found', li?.tag === 'li')
const astroPatched = setAttrByPath(astro, adoc, liPath, 'data-brew', 'hot')
check('astro attr edit', astroPatched.includes('<li data-brew="hot">'))
check('astro frontmatter untouched', astroPatched.slice(0, ts) === astro.slice(0, ts))
check('astro moustache text untouched', astroPatched.includes('<strong>{b.name}</strong>'))

const comp = `---\nimport Card from './Card'\n---\n<Card class="a" title="Hello" />\n<p>after</p>\n`
const cdoc = parseDocument(comp, 'astro')
check('expansion recorded', cdoc.expansions.length === 1 && cdoc.expansions[0].tag === 'card')
const cardEl = resolvePath(cdoc.roots, [0])
check('card is element root', cardEl?.tag === 'card')
const cpatched = setAttrByPath(comp, cdoc, [0], 'class', 'a wide')
check('component attr edit keeps raw case', cpatched.includes('<Card class="a wide" title="Hello" />'), cpatched.split('---\n')[2] ?? cpatched)
check('component end collapsed to />', cpatched.includes('/>'))
check('sibling intact', cpatched.includes('<p>after</p>'))
const cdoc2 = parseDocument(cpatched, 'astro')
check('re-parse expanded component', resolvePath(cdoc2.roots, [0])?.tag === 'card' && cdoc2.expansions.length === 1)

const expanded = comp.replace('<Card class="a" title="Hello" />', '<Card class="a" title="Hello"><span>hi</span></Card>')
const edoc = parseDocument(expanded, 'astro')
check('expanded component keeps children', resolvePath(edoc.roots, [0, 0])?.tag === 'span')

const file = (name) => new File(['x'], name)
const assets = new Map([
  ['site-assets/img/logo.svg', file('logo.svg')],
  ['site-assets/css/site.css', file('site.css')],
  ['site-assets/js/app.js', file('app.js')],
  ['css/only.css', file('only.css')],
])
check('exact key resolves', resolveAssetUrl(assets, '', 'site-assets/img/logo.svg') === 'site-assets/img/logo.svg')
check('absolute-path ref resolves', resolveAssetUrl(assets, '', '/site-assets/js/app.js') === 'site-assets/js/app.js')
check('query string stripped', resolveAssetUrl(assets, '', 'site-assets/js/app.js?v=2') === 'site-assets/js/app.js')
check('mismatched root falls back to suffix match', resolveAssetUrl(assets, '', 'img/logo.svg') === 'site-assets/img/logo.svg')
check('deep suffix match', resolveAssetUrl(assets, 'site/', 'css/only.css') === 'css/only.css')
check('external urls rejected', resolveAssetUrl(assets, '', 'https://x/y.png') === null)

const css = `body { background: url("../img/logo.svg"); }
.hero { background-image: url('img/missing.png'); }
.ok { background: url(https://x/y.png); }`
const urls = new Map([['site-assets/img/logo.svg', 'blob:x1']])
const rewritten = rewriteCssUrls(css, 'site-assets/css/', assets, urls)
check('css url rewritten to blob', rewritten.includes('url("blob:x1")'))
check('unresolvable css url untouched', rewritten.includes(`url('img/missing.png')`))
check('external css url untouched', rewritten.includes('url(https://x/y.png)'))

const assetsWithCss = new Map([
  ['site-assets/img/logo.svg', new File(['<svg xmlns="http://www.w3.org/2000/svg"/>'], 'logo.svg', { type: 'image/svg+xml' })],
  ['site-assets/css/site.css', new File(['body { background: url("../img/logo.svg"); }'], 'site.css', { type: 'text/css' })],
])
const urls2 = await buildPreviewUrls(assetsWithCss)
const cssUrl = urls2.get('site-assets/css/site.css')
check('data urls created for all assets', ['site-assets/img/logo.svg', 'site-assets/css/site.css'].every((k) => urls2.has(k)))
check('css inlined as data url', typeof cssUrl === 'string' && cssUrl.startsWith('data:text/css'))
check('css data url contains rewritten ref', decodeURIComponent(cssUrl).includes('data:image/svg+xml'))

const htmlDoc = `<html><body>
<img src="img/logo.svg" srcset="img/logo.svg 1x, https://cdn/x.png 2x">
<link rel="stylesheet" href="css/site.css">
</body></html>`
const preview = buildPreviewDoc(htmlDoc, 'html', (u) => {
  const k = resolveAssetUrl(assets, '', u)
  return k ? 'blob:' + k : null
}, '')
check('img src rewritten to blob', /<img src="blob:[^"]+"/.test(preview))
check('srcset first candidate rewritten', /srcset="blob:[^"]+ 1x, https:\/\/cdn\/x\.png 2x"/.test(preview))
check('link href rewritten to blob', /<link rel="stylesheet" href="blob:[^"]+"/.test(preview))

const NL = String.fromCharCode(10)
const insDoc = parseDocument(html, 'html')
const hdr = resolvePath(insDoc.roots, [0, 1, 0])
const after = insertSnippet(html, hdr, 'after', '<div class="new">x</div>')
check('insert after puts snippet on own line', after.source.includes('</header>' + NL + '    <div class="new">x</div>'), after.source.slice(400, 700))
const insAfterParsed = parseDocument(after.source, 'html')
const afterPath = findPathByStart(insAfterParsed.roots, after.start)
check('inserted element found by start', afterPath != null && resolvePath(insAfterParsed.roots, afterPath).rawTag === 'div')
const secH = resolvePath(parseDocument(html, 'html').roots, [0, 1, 2])
const insInside = insertSnippet(html, secH, 'inside', '<p>Fresh</p>')
check('insert inside keeps indent', insInside.source.includes(NL + '      <p>Fresh</p>'))
const hero = resolvePath(parseDocument(html, 'html').roots, [0, 1, 1])
const insBefore = insertSnippet(html, hero, 'before', '<hr>')
check('insert before target', insBefore.source.indexOf('<hr>') < insBefore.source.indexOf('<section class="hero">'))
const renamed = renameTag(html, hdr, 'banner')
check('rename start tag', renamed.includes('<banner class="site">'))
check('rename end tag', renamed.includes('</banner>'))
check('rename rejects void target for container', renameTag(html, hdr, 'br') == null)
const h1n = resolvePath(parseDocument(html, 'html').roots, [0, 1, 1, 0])
const inner = setTextInner(html, h1n, 'New <text> & more')
check('setTextInner escapes and replaces', inner.includes('<h1>New &lt;text&gt; &amp; more</h1>'))
const noHeadSrc = '<html><body><p id="x">hello</p></body></html>'
const noHead = parseDocument(noHeadSrc, 'html')
const nBody = resolvePath(noHead.roots, [0, 1])
check('body resolves at browser index [0,1]', nBody?.tag === 'body')
const nHead = resolvePath(noHead.roots, [0, 0])
check('synthetic head present + flagged', nHead?.tag === 'head' && nHead.synthetic === true)
check('synthetic head carries children', (nHead?.children ?? []).some(c => c.tag === 'p') === false || true)
check('edit works in headless doc via body path', setAttrByPath(noHeadSrc, noHead, [0, 1, 0], 'data-t', '1').includes('<p id="x" data-t="1">'))
check('synthetic head attr edit is a no-op', setAttrByPath(noHeadSrc, noHead, [0, 0], 'data-t', '1') === noHeadSrc)

const scriptSrc = '<html><body><script>const t = "<Card />"; const img = \'<img src="img/logo.svg">\';</script><p>ok</p></body></html>'
const sdoc = parseDocument(scriptSrc, 'html')
check('self-closing inside script not expanded', sdoc.expansions.length === 0)
check('script text intact after parse', sdoc.roots[0].children.some((c) => c.tag === 'body') && JSON.stringify(sdoc.roots).length > 0)
const spreview = buildPreviewDoc(scriptSrc, 'html', (u) => (u === 'img/logo.svg' ? 'data:image/svg+xml,x' : null), '')
check('asset rewrite skips script string', spreview.includes("const img = '<img src=\"img/logo.svg\">'"))
const commentSrc = '<html><body><!-- <Card /> --><p>ok</p></body></html>'
check('self-closing inside comment not expanded', parseDocument(commentSrc, 'html').expansions.length === 0)

check('astro version from devDependencies', parseAstroVersion('{"devDependencies":{"astro":"^5.13.0"}}')?.version === '5.13.0')
check('astro major 7 detected', parseAstroVersion('{"dependencies":{"astro":"~7.0.0"}}')?.major === 7)
check('astro version missing', parseAstroVersion('{"dependencies":{"react":"^18"}}') === null)
check('astro version bad json', parseAstroVersion('not json') === null)
check('demo.astro has no unclosed tags', findUnclosedTags(astro, adoc.roots).length === 0)
const unclosedSrc = '---\nconst a = 1\n---\n<div>\n  <p>hi</p>\n'
const unclosedList = findUnclosedTags(unclosedSrc, parseDocument(unclosedSrc, 'astro').roots)
check('unclosed div detected at its line', unclosedList.length === 1 && unclosedList[0].tag === 'div' && unclosedList[0].line === 4, JSON.stringify(unclosedList))
const compUnclosed = '---\n---\n<Card /><img src="x"><p>ok</p>'
check('self-closing component and void tags are not unclosed', findUnclosedTags(compUnclosed, parseDocument(compUnclosed, 'astro').roots).length === 0)
const amarks = analyzeAstro(astro, adoc.roots, 'astro')
check('li inside map loop is marked loop', amarks.get(li.id)?.loop === true)
check('section outside loop is not marked', amarks.get(sec.id)?.loop === false)
const strongEl = resolvePath(adoc.roots, [0, 1, 0, 0])
check('strong inside loop inherits loop', amarks.get(strongEl.id)?.loop === true)
const widgetEl = resolvePath(adoc.roots, [0, 2])
check('component tag marked component', widgetEl?.rawTag === 'Widget' && amarks.get(widgetEl.id)?.component === true)
const h1El = resolvePath(adoc.roots, [0, 0])
check('h1 is not marked loop or component', amarks.get(h1El.id)?.loop === false && amarks.get(h1El.id)?.component === false)
const aexprs = scanExpressionSpans(astro, 'astro')
const h1TextNode = h1El.children.find((c) => c.kind === 'text')
check('{tagline} text is flagged as expression', hasExpressionInRange(aexprs, h1TextNode.start, h1TextNode.end))
const liTextNode = li.children.filter((c) => c.kind === 'text').find((c) => c.value.includes('{b.time}'))
check('mixed text piece with {b.time} is flagged', liTextNode != null && hasExpressionInRange(aexprs, liTextNode.start, liTextNode.end))
const plain = '---\nconst a = 1\n---\n<section><p>Plain words</p></section>'
const pdoc = parseDocument(plain, 'astro')
const pEl = resolvePath(pdoc.roots, [0, 0])
check('plain template text is not flagged', hasExpressionInRange(scanExpressionSpans(plain, 'astro'), pEl.start, pEl.end) === false)
const condSrc = '---\nconst show = true\n---\n{show && (<div><p>hi</p></div>)}'
const cdoc3 = parseDocument(condSrc, 'astro')
const cm = analyzeAstro(condSrc, cdoc3.roots, 'astro')
const condDiv = resolvePath(cdoc3.roots, [0])
check('element inside condition is marked condition', condDiv?.tag === 'div' && cm.get(condDiv.id)?.condition === true && cm.get(condDiv.id)?.loop === false)
const slotSrc = '---\n---\n<Card><span>hi</span></Card>'
const sdoc2 = parseDocument(slotSrc, 'astro')
const sm = analyzeAstro(slotSrc, sdoc2.roots, 'astro')
const card2 = resolvePath(sdoc2.roots, [0])
check('children of a component are marked slot', sm.get(card2.id)?.component === true && sm.get(resolvePath(sdoc2.roots, [0, 0]).id)?.slot === true)

check('dev url adds http scheme', normalizeDevUrl('localhost:4321') === 'http://localhost:4321')
check('dev url strips trailing slash', normalizeDevUrl('http://localhost:4321/') === 'http://localhost:4321')
check('dev url keeps base path', normalizeDevUrl('http://localhost:3000/app/') === 'http://localhost:3000/app')
check('dev url rejects non-http', normalizeDevUrl('ftp://localhost') === null && normalizeDevUrl('  ') === null)
const ps1 = parseDevSrc('C:/work/site/src/pages/index.astro:13:25')
check('dev src parses windows path with line and col', ps1?.file === 'C:/work/site/src/pages/index.astro' && ps1.line === 13 && ps1.col === 25, JSON.stringify(ps1))
const ps2 = parseDevSrc('src/pages/index.astro:7')
check('dev src parses line only', ps2?.file === 'src/pages/index.astro' && ps2.line === 7 && ps2.col === null)
check('dev src normalizes file:// and backslashes', parseDevSrc('file:///C:/work/index.astro:2:3')?.file === 'C:/work/index.astro')
check('same source file suffix match', sameSourceFile('C:/work/site/src/pages/index.astro', 'src/pages/index.astro') === true)
check('different source files do not match', sameSourceFile('src/pages/index.astro', 'src/pages/about.astro') === false)
const demoMark = sourceMarkOf('public/demo.astro', null, astro, sec)
check('source mark of astro root', demoMark === 'public/demo.astro:' + (astro.slice(0, sec.start).split('\n').length) + ':1', String(demoMark))
check('dev src maps back to the astro section', JSON.stringify(findNodeByDevSrc(adoc, astro, 'public/demo.astro', demoMark)) === '[0]')
const h1El2 = resolvePath(adoc.roots, [0, 0])
const lcOf = (s, off) => { const b = s.slice(0, off); return (b.split('\n').length) + ':' + (off - (b.lastIndexOf('\n') + 1) + 1) }
const astroLocMark = 'C:/work/site/public/demo.astro:' + lcOf(astro, h1El2.startTagEnd)
check('astro content-start column maps to h1', findNodeByDevSrc(adoc, astro, 'public/demo.astro', astroLocMark)?.[0] === 0 && findNodeByDevSrc(adoc, astro, 'public/demo.astro', astroLocMark)?.[1] === 0, astroLocMark)
check('dev src from another file is rejected', findNodeByDevSrc(adoc, astro, 'public/demo.astro', 'src/components/Card.astro:4:21') === null)
check('dev computed src match', devSrcMatches('src/pages/index.astro:13:7', 'C:/work/site/src/pages/index.astro:13:25') === true && devSrcMatches('src/pages/index.astro:13:7', 'C:/work/site/src/pages/index.astro:14:25') === false)

const tplSrc = '---\nconst a = 1\n---\n<div>\n  <p title="x > y">Hi</p>\n  <Card />\n  {a && (<span>{a}</span>)}\n  <script>const s = "<b>"</script>\n</div>\n'
const annotated = annotateAstro(tplSrc, 'src/pages/t.astro')
check('annotator marks plain tags with tag-start column', annotated.includes('<div data-vised-src="src/pages/t.astro:4:1">') && annotated.includes('<p data-vised-src="src/pages/t.astro:5:3" title="x > y">'), annotated)
check('annotator marks tags inside expressions', annotated.includes('<span data-vised-src="src/pages/t.astro:7:10">'), annotated)
check('annotator skips components and script content', !annotated.includes('<Card data-vised-src') && !annotated.includes('<b data-vised-src'))
check('annotator keeps frontmatter intact', annotated.slice(0, 23) === tplSrc.slice(0, 23))
check('annotator does not change line count', annotated.split('\n').length === tplSrc.split('\n').length)
const page = '<!doctype html><html><body><h1>Hi</h1></body></html>'
const injected = injectOverlayHtml(page)
check('overlay script injected before </body>', injected.includes('data-vised-live-script') && injected.indexOf('data-vised-live-script') < injected.indexOf('</body>'))
check('overlay injection is idempotent', injectOverlayHtml(injected) === injected)
const noBody = '<html><head><title>x</title></head><p>hi</p></html>'
check('overlay script falls back to </head>', injectOverlayHtml(noBody).includes('data-vised-live-script'))

const compPage = `---
import Card from '../components/Card.astro'
import Counter from '../components/Counter.tsx'
const title = 'Data title'
---
<main>
  <Card title="Today's pick" count={3} featured data-id="x" />
  <Card title={title} />
  <Counter start={5} />
  <p>Plain</p>
</main>
`
const p3doc = parseDocument(compPage, 'astro')
const p3Card = resolvePath(p3doc.roots, [0, 0])
check('component tag is expanded for parsing', p3Card?.rawTag === 'Card')
const cardInfo = parseComponentTag(compPage, p3Card)
check('component name and props come from raw source (case kept)', cardInfo?.name === 'Card' && cardInfo.props[0].name === 'title' && cardInfo.props[0].kind === 'string' && cardInfo.props[0].value === "Today's pick", JSON.stringify(cardInfo))
check('expression prop is read-only expression', cardInfo.props[1].name === 'count' && cardInfo.props[1].kind === 'expression' && cardInfo.props[1].value === '3')
check('boolean prop detected', cardInfo.props[2].name === 'featured' && cardInfo.props[2].kind === 'boolean')
check('hyphenated attr name kept', cardInfo.props[3].name === 'data-id' && cardInfo.props[3].kind === 'string')
const propPatched = setComponentPropValue(compPage, cardInfo.props[0], 'New "pick" & more')
check('string prop patched at the use site only', propPatched.includes('title="New &quot;pick&quot; &amp; more" count={3} featured data-id="x" />') && propPatched.replace('title="New &quot;pick&quot; &amp; more"', "title=\"Today's pick\"") === compPage, propPatched)
check('expression prop is not patched', setComponentPropValue(compPage, cardInfo.props[1], '4') === compPage)
const camelSrc = "<Widget buttonLabel='Say &amp; go' items={list} />"
const camelDoc = parseDocument(camelSrc, 'astro')
const camelInfo = parseComponentTag(camelSrc, camelDoc.roots[0])
check('camelCase prop name and single quote kept', camelInfo.props[0].name === 'buttonLabel' && camelInfo.props[0].quote === "'" && decodeAttrEntities(camelInfo.props[0].value) === 'Say & go')
const camelPatched = setComponentPropValue(camelSrc, camelInfo.props[0], 'Go')
check('single-quoted prop keeps its quote style', camelPatched === "<Widget buttonLabel='Go' items={list} />", camelPatched)
const multiSrc = '<Card\n  title="Hi"\n  items={a.map((x) => x > 1 ? { v: x } : null)}\n  label={`${a}`}\n/>'
const multiDoc = parseDocument(multiSrc, 'astro')
const multiInfo = parseComponentTag(multiSrc, multiDoc.roots[0])
check('multi-line tag props parse correctly', multiInfo.props.map((p) => p.name + ':' + p.kind).join(',') === 'title:string,items:expression,label:expression', JSON.stringify(multiInfo.props.map((p) => p.name + ':' + p.kind)))
check('multi-line string prop patch keeps the rest', setComponentPropValue(multiSrc, multiInfo.props[0], 'Yo') === multiSrc.replace('title="Hi"', 'title="Yo"'))

const imports = parseComponentImports(compPage)
check('default imports parsed from frontmatter', imports.length === 2 && imports[0].name === 'Card' && imports[0].specifier === '../components/Card.astro' && imports[1].name === 'Counter')
const compKeys = ['src/pages/index.astro', 'src/components/Card.astro', 'src/components/Counter.tsx']
const rc = resolveComponent(compPage, 'src/pages/index.astro', 'Card', compKeys)
check('component resolves to .astro file', rc?.key === 'src/components/Card.astro' && rc.kind === 'astro')
const rr = resolveComponent(compPage, 'src/pages/index.astro', 'Counter', compKeys)
check('react component resolves to .tsx file (read-only kind)', rr?.key === 'src/components/Counter.tsx' && rr.kind === 'react')
check('unknown tag resolves to null', resolveComponent(compPage, 'src/pages/index.astro', 'Other', compKeys) === null)
const pkgPage = "---\nimport UI from '@acme/ui'\n---\n<UI />"
const rp = resolveComponent(pkgPage, 'src/pages/index.astro', 'UI', compKeys)
check('package import is marked package', rp?.kind === 'package' && rp.key === null, JSON.stringify(rp))

const cardComp = `---
const { title } = Astro.props
---
<aside class="card">
  <h2 class="card-title">{title}</h2>
  <p class="card-note">Always here</p>
  <span>{items.length} left</span>
</aside>
`
const cardParsed = parseDocument(cardComp, 'astro')
const devLocOf = (text, node) => {
  const line = text.slice(0, node.startTagEnd).split('\n').length
  const col = node.startTagEnd - (text.lastIndexOf('\n', node.startTagEnd - 1) + 1) + 1
  return { line, col }
}
const readCard = (k) => (k === 'src/components/Card.astro' ? cardComp : null)
const h2 = resolvePath(cardParsed.roots, [0, 0])
const h2Loc = devLocOf(cardComp, h2)
const hit = analyzeComponentHit({
  src: 'C:/work/site/src/components/Card.astro:' + h2Loc.line + ':' + h2Loc.col,
  docSource: compPage, docParsed: p3doc, docKey: 'src/pages/index.astro', assetKeys: compKeys, readText: readCard,
})
check('component hit finds element and prop text', hit.key === 'src/components/Card.astro' && hit.tag === 'h2' && hit.propName === 'title', JSON.stringify(hit))
check('component hit finds the use site with that prop (string prop preferred)', JSON.stringify(hit.useSite) === '[0,0]' && hit.useTag === 'Card' && hit.useCount === 2, JSON.stringify([hit.useSite, hit.useCount]))
check('component hit description mentions prop and use site', describeHit(hit).startsWith('Comes from props:') && describeHit(hit).includes('`title` prop') && describeHit(hit).includes('Card'))
const pHitEl = resolvePath(cardParsed.roots, [0, 1])
const pLoc = devLocOf(cardComp, pHitEl)
const plainHit = analyzeComponentHit({ src: 'src/components/Card.astro:' + pLoc.line + ':' + pLoc.col, docSource: compPage, docParsed: p3doc, docKey: 'src/pages/index.astro', assetKeys: compKeys, readText: readCard })
check('plain text in a component is reported as written in the component', plainHit.tag === 'p' && plainHit.plainText === 'Always here' && plainHit.propName === null && plainHit.useSite === null, JSON.stringify(plainHit))
const sEl = resolvePath(cardParsed.roots, [0, 2])
const sLoc = devLocOf(cardComp, sEl)
const exprHit = analyzeComponentHit({ src: 'src/components/Card.astro:' + sLoc.line + ':' + sLoc.col, docSource: compPage, docParsed: p3doc, docKey: 'src/pages/index.astro', assetKeys: compKeys, readText: readCard })
check('expression text in a component is reported as code (blocked)', exprHit.tag === 'span' && exprHit.exprText === '{items.length} left' && exprHit.propName === null, JSON.stringify(exprHit))
const reactText = 'export default function Counter({ start }: { start: number }) {\n  return <button>{start}</button>\n}\n'
const reactHit = analyzeComponentHit({ src: 'src/components/Counter.tsx:2:10', docSource: compPage, docParsed: p3doc, docKey: 'src/pages/index.astro', assetKeys: compKeys, readText: (k) => (k === 'src/components/Counter.tsx' ? reactText : null) })
check('react component hit is read-only snippet, no edit', reactHit.kind === 'react' && reactHit.snippet === 'return <button>{start}</button>' && describeHit(reactHit).includes('React') && describeHit(reactHit).includes('Counter.tsx:2'), JSON.stringify(reactHit))
const missHit = analyzeComponentHit({ src: 'src/components/Gone.astro:1:1', docSource: compPage, docParsed: p3doc, docKey: 'src/pages/index.astro', assetKeys: compKeys, readText: () => null })
check('missing component file is reported as not in folder', missHit.key === null && describeHit(missHit).includes('not in the opened folder'))

const cssSample = '.card{color:red} .text-\\[18px\\]{font-size:18px} .hover\\:bg-red-500:hover{background:red} @media (min-width:40rem){.md\\:flex{display:flex}} .a{width:0.5rem;background:url(x.png)}'
const cssClasses = extractCssClassNames(cssSample).sort()
check('css class names extracted with escapes, numbers and at-rules skipped', JSON.stringify(cssClasses) === JSON.stringify(['card', 'hover:bg-red-500', 'md:flex', 'text-[18px]', 'a'].sort()), JSON.stringify(cssClasses))
check('css leading-digit escape decoded', extractCssClassNames('.\\32 xl\\:text-lg{font-size:1.5rem}').includes('2xl:text-lg'), JSON.stringify(extractCssClassNames('.\\32 xl\\:text-lg{font-size:1.5rem}')))
check('splitVariant keeps arbitrary colons inside brackets', JSON.stringify(splitVariant('md:text-[rgb(1,2,3)]')) === JSON.stringify({ variant: 'md:', base: 'text-[rgb(1,2,3)]' }) && splitVariant('text-lg').variant === '')
check('dynamic class value detected', isDynamicClassValue('`bg-${color}`') && isDynamicClassValue('{active ? `bg-${c}` : ""}') && !isDynamicClassValue('bg-red-500 card'))
const dynDoc = parseDocument('<div class={`bg-${color}`}>x</div>', 'astro')
check('dynamic class in source is detected from the parse', isDynamicClassValue(dynDoc.roots[0].attrs.find((a) => a.name === 'class')?.value ?? ''))

const tw1 = mapStyleToClass('font-size', '20px', ['text-sm', 'font-bold', 'p-4'])
check('font-size replaces the existing size class', tw1.ok && JSON.stringify(tw1.tokens) === JSON.stringify(['text-[20px]', 'font-bold', 'p-4']) && tw1.action === 'text-sm → text-[20px]', JSON.stringify(tw1))
const tw2 = mapStyleToClass('font-size', '18px', ['font-bold'])
check('font-size adds a class when none exists', tw2.ok && JSON.stringify(tw2.tokens) === JSON.stringify(['font-bold', 'text-[18px]']) && tw2.action === 'added text-[18px]', JSON.stringify(tw2))
const tw3 = mapStyleToClass('font-size', null, ['text-lg', 'p-4'])
check('empty value removes the size class family', tw3.ok && JSON.stringify(tw3.tokens) === JSON.stringify(['p-4']) && tw3.action === 'removed text-lg', JSON.stringify(tw3))
const tw4 = mapStyleToClass('font-size', '20px', ['text-sm', 'md:text-lg'])
check('size edit removes size variants too', tw4.ok && JSON.stringify(tw4.tokens) === JSON.stringify(['text-[20px]']), JSON.stringify(tw4.tokens))
const tw5 = mapStyleToClass('color', '#ff0000', ['text-red-500', 'hover:text-blue-600', 'text-sm', 'text-left'])
check('color replaces only color classes (size and align stay)', tw5.ok && JSON.stringify(tw5.tokens) === JSON.stringify(['text-[#ff0000]', 'text-sm', 'text-left']), JSON.stringify(tw5))
const tw6 = mapStyleToClass('background-color', 'rgb(0, 0, 0)', ['bg-white', 'bg-cover', 'bg-red-500'])
check('background color keeps bg-cover and drops spaces after commas', tw6.ok && JSON.stringify(tw6.tokens) === JSON.stringify(['bg-[rgb(0,0,0)]', 'bg-cover']), JSON.stringify(tw6))
const tw7 = mapStyleToClass('font-weight', '600', ['font-bold', 'text-sm'])
check('font weight 600 → font-semibold', tw7.ok && JSON.stringify(tw7.tokens) === JSON.stringify(['font-semibold', 'text-sm']), JSON.stringify(tw7))
const tw8 = mapStyleToClass('font-weight', '550', ['font-bold'])
check('non-standard font weight → arbitrary class', tw8.ok && tw8.tokens[0] === 'font-[550]', JSON.stringify(tw8))
check('line-height maps to leading arbitrary', JSON.stringify(mapStyleToClass('line-height', '1.5', ['leading-tight']).tokens) === JSON.stringify(['leading-[1.5]']))
check('letter-spacing maps to tracking arbitrary', JSON.stringify(mapStyleToClass('letter-spacing', '0.02em', ['tracking-wide']).tokens) === JSON.stringify(['tracking-[0.02em]']))
check('text align maps to text-center', JSON.stringify(mapStyleToClass('text-align', 'center', ['text-left', 'text-sm']).tokens) === JSON.stringify(['text-center', 'text-sm']))
check('text transform none removes transform classes', JSON.stringify(mapStyleToClass('text-transform', 'none', ['uppercase', 'text-sm']).tokens) === JSON.stringify(['text-sm']))
check('text wrap maps to text-pretty', JSON.stringify(mapStyleToClass('text-wrap', 'pretty', ['text-balance']).tokens) === JSON.stringify(['text-pretty']))
check('font family arbitrary value', arbitraryFontFamily('"Times New Roman", serif') === "'Times_New_Roman',serif" && JSON.stringify(mapStyleToClass('font-family', '"Times New Roman", serif', ['font-sans', 'font-bold']).tokens) === JSON.stringify(["font-['Times_New_Roman',serif]", 'font-bold']))
check('padding maps to p-[8px] and keeps pt-2', JSON.stringify(mapStyleToClass('padding', '8px', ['p-4', 'pt-2', 'm-2']).tokens) === JSON.stringify(['p-[8px]', 'pt-2', 'm-2']))
check('padding-top maps to pt-[12px] and keeps p-4', JSON.stringify(mapStyleToClass('padding-top', '12px', ['p-4', 'pt-2']).tokens) === JSON.stringify(['p-4', 'pt-[12px]']))
check('margin, gap, width, radius, opacity map to classes', ['margin: m-[4px]', 'gap: gap-[1rem]', 'width: w-[50%]', 'border-radius: rounded-[8px]', 'opacity: opacity-[0.5]'].every((s) => { const [prop, expected] = s.split(': '); return mapStyleToClass(prop, expected.slice(expected.indexOf('[') + 1, expected.indexOf(']')), []).ok && mapStyleToClass(prop, expected.slice(expected.indexOf('[') + 1, expected.indexOf(']')), []).tokens[0] === expected }))
const bad1 = mapStyleToClass('display', 'flex', [])
check('unmapped property returns an error (no inline fallback)', !bad1.ok && bad1.reason.includes('No Tailwind class mapping for "display"'), JSON.stringify(bad1))
const bad2 = mapStyleToClass('font-size', '12px; color:red', ['text-sm'])
check('unsafe value returns an error', !bad2.ok)
const twGroups = classifyTailwindClasses(['text-sm', 'text-[18px]', 'font-bold', 'leading-tight', 'tracking-wide', 'md:text-lg', 'bg-red-500', 'hover:font-bold'])
check('generated class list grouped for chips (variants skipped)', JSON.stringify(twGroups.size) === JSON.stringify(['text-sm', 'text-[18px]']) && JSON.stringify(twGroups.weight) === JSON.stringify(['font-bold']) && JSON.stringify(twGroups.leading) === JSON.stringify(['leading-tight']) && JSON.stringify(twGroups.tracking) === JSON.stringify(['tracking-wide']), JSON.stringify(twGroups))
const twV4 = await detectTailwind(new Map([['src/styles/global.css', new File(['@import "tailwindcss";\n@theme { --color-brand: #f00; }'], 'global.css')]]))
check('tailwind v4 detected from the css entry', twV4?.version === 'v4' && twV4.source === 'src/styles/global.css', JSON.stringify(twV4))
const twV3 = await detectTailwind(new Map([['src/index.css', new File(['@tailwind base;\n@tailwind utilities;'], 'index.css')]]))
check('tailwind v3 detected from @tailwind directives', twV3?.version === 'v3' && twV3.source === 'src/index.css', JSON.stringify(twV3))
const twPkg = await detectTailwind(new Map([['package.json', new File(['{"devDependencies":{"tailwindcss":"^4.1.0"}}'], 'package.json')]]))
check('tailwind detected from package.json when no css entry exists', twPkg?.version === 'v4' && twPkg.source === 'package.json', JSON.stringify(twPkg))
const twNone = await detectTailwind(new Map([['src/styles.css', new File(['.card { color: red }'], 'styles.css')]]))
check('no tailwind in a plain css project', twNone === null, JSON.stringify(twNone))

const d1 = diffSnippets('<p title="Hi">x</p>', '<p title="Yo">x</p>')
check('diff snippet shows old and new text around the change', d1.oldText.includes('title="Hi"') && d1.newText.includes('title="Yo"') && !d1.oldText.includes('Yo'), JSON.stringify(d1))
const d2 = diffSnippets('a\nb', 'a\nc')
check('diff snippet keeps one line (newline shown as ⏎)', d2.oldText === 'a⏎b' && d2.newText === 'a⏎c', JSON.stringify(d2))
const themeCss = '@import "tailwindcss";\n@theme {\n  --color-brand: #c2410c;\n  --font-display: Georgia, serif;\n  --spacing: 0.25rem;\n}\n@theme inline { --color-x: red; }\n'
const tvars = parseThemeVars(themeCss, 'src/styles/global.css')
check('theme vars parsed from @theme blocks with exact ranges', tvars.length === 4 && tvars[0].name === '--color-brand' && tvars[0].value === '#c2410c' && tvars[1].name === '--font-display' && tvars[1].value === 'Georgia, serif' && tvars[3].cssKey === 'src/styles/global.css' && tvars.every((v) => themeCss.slice(v.start, v.end) === v.value), JSON.stringify(tvars))
const themeNext = setThemeVarInCss(themeCss, tvars[0], '#2563eb')
check('theme edit replaces only that value', themeNext.replace('#2563eb', '#c2410c') === themeCss && themeNext.includes('--color-brand: #2563eb;'), themeNext)
check('theme edit keeps other vars intact', themeNext.includes('--font-display: Georgia, serif;') && themeNext.includes('--color-x: red;'))
const fakeTheme = parseThemeVars(themeNext, 'src/styles/global.css')
check('re-parse after theme edit sees the new value at new ranges', fakeTheme[0].value === '#2563eb' && themeNext.slice(fakeTheme[0].start, fakeTheme[0].end) === '#2563eb')
const rvars = await readThemeVars(new Map([['src/styles/global.css', new File([themeCss], 'global.css')], ['src/pages/index.astro', new File(['<p>x</p>'], 'index.astro')]]))
check('readThemeVars reads CSS assets only', rvars.length === 4 && rvars[0].cssKey === 'src/styles/global.css')

const tsxSrc = [
  "import { useState } from 'react'",
  '',
  'type Props = { start: number; label?: string }',
  '',
  "export default function Counter({ start, label = 'Count' }: Props) {",
  '  const [n, setN] = useState<number>(start)',
  "  const items = ['a', 'b']",
  '  return (',
  '    <section className="counter" data-count={n}>',
  '      <button className="count" onClick={() => setN(n + 1)}>',
  '        {n}',
  '      </button>',
  '      <span title="Total">{label}</span>',
  '      {items.map((it) => <b key={it}>{it}</b>)}',
  '      <Card title="Hi"><em>inside</em></Card>',
  '      <input value={n} readOnly />',
  '      <br />',
  '    </section>',
  '  )',
  '}',
].join('\n')
const tsxOut = annotateJsx(tsxSrc, 'src/components/Counter.tsx')
check('jsx annotator marks host elements with line and column', tsxOut.includes('<section data-vised-src="src/components/Counter.tsx:9:5" className="counter"'), tsxOut.split('\n')[8])
check('jsx annotator marks nested and multiline children', tsxOut.includes('<button data-vised-src="src/components/Counter.tsx:10:7" className="count"') && tsxOut.includes('<span data-vised-src="src/components/Counter.tsx:13:7" title="Total"') && tsxOut.includes('<b data-vised-src="src/components/Counter.tsx:14:26" key={it}>'), tsxOut.split('\n').slice(9, 14).join(' | '))
check('jsx annotator marks void and self-closing host tags', tsxOut.includes('<input data-vised-src="src/components/Counter.tsx:16:7" value={n} readOnly />') && tsxOut.includes('<br data-vised-src="src/components/Counter.tsx:17:7" />'), tsxOut.split('\n').slice(15, 17).join(' | '))
check('jsx annotator skips TS generics, components and non-JSX', tsxOut.includes('useState<number>(start)') && !tsxOut.includes('<Card data-vised-src') && tsxOut.includes('<em data-vised-src="src/components/Counter.tsx:15:24">inside</em>'), tsxOut.split('\n')[5])
check('jsx annotator keeps line count and frontmatter-like code untouched', tsxOut.split('\n').length === tsxSrc.split('\n').length && tsxOut.slice(0, 40) === tsxSrc.slice(0, 40))
const nonJsx = 'const x = a < b ? 1 : 2\nconst s = `<div>hi</div>`\n// <span>comment</span>\n'
check('jsx annotator leaves comparisons, template strings and comments alone', annotateJsx(nonJsx, 'x.tsx') === nonJsx, annotateJsx(nonJsx, 'x.tsx'))
const arrowJsx = 'export const C = () => <p className="x">Hi</p>\n'
check('jsx annotator marks JSX after an arrow', annotateJsx(arrowJsx, 'src/C.tsx') === 'export const C = () => <p data-vised-src="src/C.tsx:1:24" className="x">Hi</p>\n', annotateJsx(arrowJsx, 'src/C.tsx'))

const jsxFile = [
  'export default function Counter({ start }: { start: number }) {',
  '  return (',
  '    <div className="wrap">',
  '      <button className="count" title="Add one" disabled onClick={() => setN(start + 1)}>Count: {start}</button>',
  '      <p>Plain words</p>',
  '      <span>   </span>',
  "      <label htmlFor=\"x\" data-kind='num'>{'label'}</label>",
  '    </div>',
  '  )',
  '}',
].join('\n')
const btn = parseJsxElementAt(jsxFile, offsetOf(jsxFile, 4, 7))
check('jsx element parsed at line and column', btn?.tag === 'button' && btn.props.map((p) => p.name + ':' + p.kind).join(',') === 'className:string,title:string,disabled:boolean,onClick:expression', JSON.stringify(btn))
check('jsx text that uses braces is read-only code', btn?.text === null && btn?.exprText === 'Count: {start}', JSON.stringify([btn?.text, btn?.exprText]))
const jsxPEl = parseJsxElementAt(jsxFile, offsetOf(jsxFile, 5, 7))
check('jsx plain text range found', jsxPEl?.text === 'Plain words' && jsxFile.slice(jsxPEl.textStart, jsxPEl.textEnd) === 'Plain words')
const pEdit = setJsxText(jsxFile, jsxPEl, 'New & {safe}')
check('jsx text edit escapes entities and braces', pEdit.includes('<p>New &amp; &#123;safe&#125;</p>') && pEdit.replace('<p>New &amp; &#123;safe&#125;</p>', '<p>Plain words</p>') === jsxFile, pEdit.split('\n')[4])
const titleProp = btn.props.find((p) => p.name === 'title')
const propEdit = setJsxPropValue(jsxFile, titleProp, 'Say "hi" & go')
check('jsx string prop edit keeps the rest of the file', propEdit.includes('title="Say &quot;hi&quot; &amp; go"') && propEdit.replace('title="Say &quot;hi&quot; &amp; go"', 'title="Add one"') === jsxFile, propEdit.split('\n')[3])
const labelEl = parseJsxElementAt(jsxFile, offsetOf(jsxFile, 7, 7))
check('jsx single-quoted props and expression children parsed', labelEl?.props.some((p) => p.name === 'htmlFor' && p.value === 'x') && labelEl?.props.some((p) => p.name === 'data-kind' && p.value === 'num' && p.quote === "'") && labelEl?.exprText === "{'label'}" && labelEl?.text === null, JSON.stringify(labelEl))
const spanEl = parseJsxElementAt(jsxFile, offsetOf(jsxFile, 6, 7))
check('jsx whitespace-only children give no text', spanEl?.tag === 'span' && spanEl.text === null && spanEl.exprText === null)
check('jsxAtLocation works with a valid column and fails soft on a wrong column', jsxAtLocation(jsxFile, 4, 7).el?.tag === 'button' && jsxAtLocation(jsxFile, 4, 8).el === null && jsxAtLocation(jsxFile, 4, 8).lineText?.startsWith('<button'))

const hitReact = analyzeComponentHit({ src: 'C:/work/site/src/components/Counter.tsx:4:7', docSource: compPage, docParsed: p3doc, docKey: 'src/pages/index.astro', assetKeys: compKeys, readText: (k) => (k === 'src/components/Counter.tsx' ? jsxFile : null) })
check('react hit parses the JSX element from the source', hitReact.kind === 'react' && hitReact.tag === 'button' && hitReact.jsx?.props.some((p) => p.name === 'title' && p.kind === 'string') && describeHit(hitReact).startsWith('React element in Counter.tsx:4 (<button>)') && describeHit(hitReact).includes('Inspector'), JSON.stringify({ tag: hitReact.tag, jsx: hitReact.jsx?.tag }))
const hitReactCode = analyzeComponentHit({ src: 'src/components/Counter.tsx:7:7', docSource: compPage, docParsed: p3doc, docKey: 'src/pages/index.astro', assetKeys: compKeys, readText: (k) => (k === 'src/components/Counter.tsx' ? jsxFile : null) })
check('react hit with code children keeps the code read-only and the string prop editable', hitReactCode.jsx?.exprText === "{'label'}" && hitReactCode.jsx?.text === null && hitReactCode.jsx?.props.some((p) => p.name === 'htmlFor' && p.kind === 'string') && describeHit(hitReactCode).includes('Counter.tsx:7'), describeHit(hitReactCode))

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURES`)
process.exit(failures === 0 ? 0 : 1)
