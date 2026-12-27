import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { execSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const out = path.join(root, 'pages-dist')
const siteSrc = path.join(root, 'site')
const appDist = path.join(root, 'dist')

rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })

execSync(process.platform === 'win32' ? 'npm.cmd run build' : 'npm run build', {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, VISED_BASE: '/app/' },
})

if (!existsSync(path.join(appDist, 'index.html'))) {
  throw new Error('App build did not produce dist/index.html')
}

cpSync(appDist, path.join(out, 'app'), { recursive: true })
cpSync(siteSrc, path.join(out, 'site'), { recursive: true })

writeFileSync(
  path.join(out, '_redirects'),
  ['/app/* /app/index.html 200', ''].join('\n'),
)

writeFileSync(
  path.join(out, 'index.html'),
  [
    '<!doctype html>',
    '<html lang="en">',
    '  <head>',
    '    <meta charset="UTF-8" />',
    '    <meta name="viewport" content="width=device-width, initial-scale=1.0" />',
    '    <meta http-equiv="refresh" content="0; url=/site/" />',
    '    <link rel="canonical" href="/site/" />',
    '    <title>Vised</title>',
    '    <script>location.replace("/site/")</script>',
    '  </head>',
    '  <body>',
    '    <a href="/site/">Open Vised</a>',
    '  </body>',
    '</html>',
    '',
  ].join('\n'),
)

console.log('Pages output ready in pages-dist (site/ and app/)')
