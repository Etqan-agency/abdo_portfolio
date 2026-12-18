# Abdullah Basyoni — Portfolio

A single-page, bilingual (English / Arabic, RTL) portfolio. No build step: serve the folder with any static host. To preview locally run `python3 -m http.server` in the folder and open http://localhost:8000 (opening `index.html` straight from disk won't load `content.json`).

## Structure

```
index.html                page, styles and scripts
content.json              all site content (EN + AR), loaded by index.html
admin.html                content dashboard (edits content.json and uploads media through GitHub)
assets/photo.jpg          hero + closing portrait
assets/photo-ai-cut.webp  hover-reveal portrait (transparent, pre-aligned to photo.jpg)
assets/favicon.png        browser tab icon
assets/og-image.jpg       1200x630 link-preview image (WhatsApp, LinkedIn, Facebook, X)
assets/brands/            client logos
assets/work/              case-study images, videos and PDFs
```

## Deploying

Upload the whole folder as is to any static host. Everything is self-contained, with no backend and no build step.

The canonical URL, `og:url`, `og:image` and the JSON-LD block in `<head>` point at
`https://abdullah-basyoni.oxtech.uk/`. If the site goes live on a different domain, replace that URL in `index.html` (5 occurrences) so link previews work.

`ASSET_BASE` (top of the main `<script type="module">`) is `''`, so media loads from the local `assets/` folder. Missing media is hidden automatically, so a case never shows a broken image.

## Production (Hetzner + Caddy)

Deploys run from GitHub Actions (`.github/workflows/deploy.yml`) on every push to `main`:
it configures the server with `deploy/setup-server.sh` (idempotent: Caddy, firewall, automatic HTTPS) and syncs the files.

- Repo secrets: `DEPLOY_HOST` (server IP) and `DEPLOY_SSH_KEY` (private key whose public half is in root's `authorized_keys`).
- Domain: write it in `deploy/DOMAIN` and run `./deploy/set-domain.sh yourdomain.com`. Empty `deploy/DOMAIN` serves plain HTTP on the IP.
- DNS: A records for `@` and `www` pointing to the server IP.

## External dependencies (loaded from CDNs)

- Three.js r160 via jsDelivr (the 3D case shelf)
- Google Fonts: Libre Caslon Display, IBM Plex Sans Arabic, Amiri, Aref Ruqaa

## Editing content

Open `/admin.html` on the live site. It has a live preview of unsaved edits (`index.html?preview` reads the draft from the same browser), undo/redo, drafts that survive a closed tab, content checks before publishing, and a publish summary. It edits every part of the site: hero, stats, story, journey, approach, case studies (with images, videos, PDFs, links), filters, services, brands, contact details and all interface text, in both languages. It can also upload media to `assets/uploads/` and replace the portrait, OG image, favicon and logo.

The dashboard saves straight to this GitHub repo, so the first time it asks for a fine-grained GitHub token with **Contents: Read and write** on this repo only. The token stays in that browser's localStorage. Each save is a commit, so any old version can be restored from the repo history (or from a JSON backup downloaded in the dashboard).

The live site updates after a save only if the host redeploys from this repo's branch (GitHub Pages, Netlify, Vercel, Cloudflare Pages, or a server that pulls on push).

You can still edit `content.json` by hand. `admin.html` has `noindex` but is not password-protected by itself: without a valid token it can't change anything.

## Not included

The old site's contact form and booking calendar needed a backend, so the contact section links straight to WhatsApp and email instead.
