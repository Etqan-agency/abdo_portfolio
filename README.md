# Abdullah Basyoni — Portfolio

A single-page, bilingual (English / Arabic, RTL) portfolio. No build step: open `index.html` or serve the folder with any static host.

## Structure

```
index.html                page, styles, scripts and all site content (EN + AR)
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

1. `./deploy/set-domain.sh yourdomain.com` and commit.
2. DNS: A records for `@` and `www` → server IP.
3. `ssh root@SERVER_IP 'bash -s' < deploy/setup-server.sh yourdomain.com` (once).
4. `./deploy/deploy.sh SERVER_IP`, or push to `main` with the `DEPLOY_HOST` and `DEPLOY_SSH_KEY` repo secrets set.

Caddy issues and renews the HTTPS certificate automatically.

## External dependencies (loaded from CDNs)

- Three.js r160 via jsDelivr (the 3D case shelf)
- Google Fonts: Libre Caslon Display, IBM Plex Sans Arabic, Amiri, Aref Ruqaa

## Editing content

All copy lives in `index.html`: the `DATA` object (hero, stats, story, approach, journey, cases), `SERVICES`, `BRANDS`, and the `T` dictionary for interface text in both languages.

## Not included

The old site's contact form and booking calendar needed a backend, so the contact section links straight to WhatsApp and email instead.
