# Vised

Vised is a local-first visual editor for existing HTML, Astro, and React files. Click elements in a preview, edit text, classes, attributes, and props, review the source diff, then save back to disk or export a ZIP.

![Vised product interface](site/assets/img/product-ui.png)

## Features

- Source-preserving edits for HTML, `.astro`, `.jsx`, and `.tsx` files
- Click-to-select in the preview, with a DOM tree and source editor
- Text, style, class, attribute, and component prop editing
- Static preview plus live dev-server preview with source mapping
- Source diff preview and undo/redo
- Save directly to a local folder or export the result as a ZIP
- Tailwind class and theme token editing

## Getting started

Requires Node.js 18 or newer.

```bash
npm install
npm run dev
```

Open the URL Vite prints (default `http://localhost:5199`).

Other scripts:

```bash
npm run build       # production build of the app
npm run preview     # preview the production build locally
npm run build:pages # builds the app and landing page into pages-dist/
```

## Live preview

The static preview works offline for regular HTML and Astro files. For the live view, run your own Astro or Vite dev server, then click **Connect dev server** in Vised and enter its URL (for example `http://localhost:4321`).

To make clicks in the live page select the matching source elements, add the dev-only plugin from `public/vised-dev.mjs` to your project and restart its dev server. Click **Connect dev server** in Vised for the setup snippet.

## Project layout

- `src/` — Vised app source (React, TypeScript, Vite)
- `site/` — static marketing site
- `public/` — sample files, app icons, and the dev-server plugin
- `scripts/` — core verification and Pages build scripts

## Verify

```bash
npx tsx scripts/verify-core.mjs
```

## Deployment

The repository is set up for Cloudflare Pages:

- Root directory: `/`
- Build command: `npm run build:pages`
- Output directory: `pages-dist`

After deployment, the root redirects to `/site/` for the landing page, and the app runs at `/app/`.

## License

### GNU General Public License v3.0 (GPL-3.0)

This program is free software: you are free to redistribute and modify it under the terms of the GNU General Public License as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version.

This software is provided "as is", without warranty of any kind, express or implied, including but not limited to the warranties of merchantability, fitness for a particular purpose, and noninfringement.

Refer to the full text of the [GNU General Public License v3.0](https://www.gnu.org/licenses/gpl-3.0.html) for detailed terms.
