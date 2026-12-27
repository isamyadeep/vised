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
cpSync(siteSrc, out, { recursive: true })

writeFileSync(
  path.join(out, '_redirects'),
  ['/app/* /app/index.html 200', ''].join('\n'),
)

console.log('Pages output ready in pages-dist (site at root, app at /app/)')
