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

Open `/dashboard` on the live site and sign in with the dashboard username and password. It edits every part of the site (hero, stats, story, journey, approach, case studies with their media, filters, services, brands, contact details and all interface text, in both languages), uploads media, and has a live preview of unsaved edits (`index.html?preview` reads the draft from the same browser), undo/redo, drafts that survive a closed tab, content checks and a publish summary.

How saving works: `dashboard.html` talks only to `/api/*`, which Caddy proxies to a small Node service on the server (`deploy/dashboard/server.mjs`, no dependencies). The service checks the login, keeps a git checkout of this repo, and commits and pushes `content.json` and files under `assets/` with its own deploy key. The push triggers the deploy workflow, which syncs the site. Nobody needs a GitHub token in the browser.

Server setup is done by `deploy/dashboard/install.sh`, which the deploy workflow runs on every push. Once, by hand:

1. Add the public key the install step prints (`/var/lib/portfolio-dashboard/.ssh/id_ed25519.pub`) to this repo as a deploy key **with write access**, then redeploy.
2. Set the login on the server: `portfolio-dashboard-passwd <username>` (asks for the password; at least 10 characters).

Secrets live only in `/etc/portfolio-dashboard.env` on the server. Logins are rate-limited and the session cookie is HttpOnly, Secure and SameSite=Strict. You can still edit `content.json` by hand.

## Not included

The old site's contact form and booking calendar needed a backend, so the contact section links straight to WhatsApp and email instead.
