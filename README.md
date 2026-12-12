# Apolograma — static reconstruction

A complete, self-contained static rebuild of **https://apolograma.com/** from the
Internet Archive capture of **10 July 2025**:

<https://web.archive.org/web/20250710190301/https://apolograma.com/>

No WordPress, no database, no PHP. Just HTML, CSS, JavaScript and media — the
same markup, theme, typography, images and interactions as the archived site,
rewritten to work from any static host.

---

## Quick start (local preview)

```bash
cd site
node serve.mjs
# → http://127.0.0.1:4173
```

Or with any static server, e.g.:

```bash
python -m http.server 4173
# or: npx serve .
```

Open the folder directly with `file://` only if you do not need clean URLs;
a local server is recommended because pages live in `/about/index.html`,
`/contact/index.html`, etc.

## Deployment

Upload the **contents of `site/`** to the web root of any static host:

| Host | How |
| --- | --- |
| Netlify | Drag the `site` folder into the dashboard, or `netlify deploy --dir=site --prod` |
| Vercel | `vercel --prod` with the project root set to `site` |
| GitHub Pages | Push the contents of `site/` to the branch served by Pages |
| Cloudflare Pages | Upload `site/` (build command: none, output dir: `site`) |
| cPanel / Apache / Nginx | Copy `site/*` into `public_html` |

Requirements: directory indexes enabled (`/about/` → `/about/index.html`) and
the supplied `404.html` configured as the error page.

No build step is required for the committed HTML. Optionally, projects can
be managed from the browser CMS in `/admin/` (Sveltia CMS): each project is a
JSON file in `data/proyectos/`, and `node build.mjs` regenerates its page,
the home showcase slides, the sitemap page list and `sitemap.xml`.
See **[CMS-SETUP.md](CMS-SETUP.md)** — including the GitHub Actions
workflow (`.github/workflows/pages.yml`) that builds and publishes to
GitHub Pages on every push.

---

## What is inside

```
site/
├── index.html                 Landing — studio intro (hero + featured projects)
├── portafolio/index.html      Portfolio — full-screen project showcase
├── about/index.html           Acerca de
├── contact/index.html         Contacto (form + map)
├── aurora-power/index.html    Project 01
├── snapping/index.html        Project 02
├── everest/index.html         Project 03  (VR - AP)
├── corral/index.html          Project 04
├── flynt/index.html           Project 05
├── apolograma/index.html      Project 06  (rebuilt from the WP REST data)
├── 404.html                   Branded not-found page
├── robots.txt / sitemap.xml   SEO basics
├── serve.mjs                  Zero-dependency preview server
├── assets/
│   ├── css/site.css           Small additive layer (map, form states, print)
│   ├── js/site.js             Contact form handler + link hygiene
│   └── fonts/                 Self-hosted Poppins & Oswald (17 woff2 files)
└── wp-content/
    ├── themes/hervin/         Original theme CSS, JS, fonts, images
    ├── plugins/contact-form-7/includes/css/styles.css
    └── uploads/               All site imagery, responsive sizes included
```

Total size: **~57 MB** (the largest file is an 11 MB animated Flynt GIF that
loads only inside the lightbox).

---

## What was rebuilt, and how

1. **Pages** — the nine public URLs were recovered as original HTML from the
   Wayback `id_` endpoint, then cleaned: WordPress emoji loader, feeds, oEmbed,
   REST links, generator tags, WP-Optimize comment and admin-only scripts were
   removed.
2. **Missing page** — `/apolograma/` was never archived (404 in the snapshot).
   It was rebuilt from the WordPress REST payload stored in the same capture
   (`wp-json/wp/v2/hervin_portfolio/89`), using the sibling project template, its
   real copy, hero image (`portada.jpg`), year and "next project" link.
3. **Assets** — 151 theme/plugin files were mirrored; all imagery and fonts now
   resolve locally. Missing responsive image sizes were regenerated from the
   largest archived master with Pillow.
4. **Fonts** — Poppins and Oswald are self-hosted, so there are no requests to
   Google Fonts and no consent banner is needed.
5. **Navigation** — the theme's AJAX page-transition mode is switched off
   (`enable_ajax: "0"`), so links perform normal, cacheable, shareable page
   loads. All other theme behaviour (preloader, smooth scrollbar, cursor,
   showcase slider, quick menu, lightbox, scroll animations) is intact.
6. **Contact form** — Contact Form 7 needs PHP. The same markup now works
   fully locally: on submit the composed message is copied to the clipboard
   (no external service, no `mailto:` navigation). See below.
7. **Map** — the Google Maps widget (API key required) was replaced with a
   self-hosted OpenStreetMap image of the exact coordinates, linked to Google
   Maps. No API key, no third-party script.
8. **Metadata** — per-page descriptions, Open Graph/Twitter tags, canonical URLs,
   `sitemap.xml` and `robots.txt` were added.
9. **Page transitions & overscroll** — an additive overlay in
    `assets/js/site.js` + `assets/css/site.css` adds branded page
    transitions (six variants — columns, rows, alternate, diagonal, fade,
    iris — chosen at random without repetition; the label appears only
    once the screen is covered) on top of normal page loads, plus a
    rubber-band overscroll effect at the top/bottom limits of the theme's
    virtual smooth scroll. Hero backgrounds are preloaded with
    `fetchpriority="high"`, and `/mapa/` (sitemap page) is linked from
    every footer.

10. **Performance** — oversized JPEG/PNG masters were re-encoded (192 MB → 57 MB)
   and large below-the-fold images are lazy-loaded. A 65 MB inline GIF was
   re-encoded to 11 MB and is only downloaded when the lightbox is opened; the
   inline preview is a still frame.

## Contact form setup

The form is 100% local: submitting composes the message (subject, name,
email, body) and copies it to the clipboard, then shows a success notice
asking the visitor to paste it into an email to `contacto@apolograma.com`.
There is no external service involved and no `mailto:` navigation.

The recipient address is configured with `data-email` on the `<form>` in
`contact/index.html` (used in the composed message text):

```html
data-email="contacto@apolograma.com"
```

Update it if the mailbox changes. To deliver messages automatically you
would need a backend or a form service endpoint — not included by design.

## Editing content

The pages are plain HTML. Copy, images and links can be edited directly:

- **Text**: search for the visible string in the relevant `index.html`.
- **Images**: replace the file in `wp-content/uploads/...` keeping the same path
  (or update `src`/`srcset` together).
- **Colors/typography**: `wp-content/themes/hervin/style.css` and the inline
  `#wp-custom-css` block in each page's `<head>`.
- **Nav menu**: the `<ul id="menu-primary-menu">` block is duplicated in every
  page; update all nine.
- **Quick menu (project list)**: `#quickmenu` and the showcase slides in
  `index.html`.

## Differences from the archived original

Everything visible was preserved; these are the deliberate, documented changes:

| Original | Reconstruction | Why |
| --- | --- | --- |
| AJAX page transitions | Normal page loads | No PHP/router; keeps URLs shareable and indexable |
| Contact Form 7 → `/wp-json/` | Local copy-to-clipboard | Static hosting cannot execute PHP; no third-party calls |
| Google Maps widget with API key | Static OSM map + Google Maps link | Key was embedded and domain-locked; avoids third-party JS |
| WordPress emoji/feed/REST plumbing | Removed | Not needed on a static site |
| 65 MB `Mockup_Ciudad-Animada.gif` inline | 84 KB still + 11 MB GIF in lightbox | Keeps the Flynt page usable on mobile |
| `Cintilla_animada.gif` (Apolograma page) | Omitted | This single decorative GIF was never archived anywhere |
| PNG masters (portada, brochures, etc.) | JPEG, same visual | 10× smaller with no visible difference |

## Provenance

- Source snapshot: `20250710190301` (10 Jul 2025, 19:03 UTC)
- Pages recovered: `/`, `/about/`, `/contact/`, `/aurora-power/`, `/snapping/`,
  `/everest/`, `/corral/`, `/flynt/`
- Data recovered: WP REST records for posts 475, 89, 91, 92, 93, 94 and pages
  108, 116, 167; CDX index of 215 URLs
- Rebuild tooling used during reconstruction (kept outside the deployable
  folder): `_tools/` — asset mirror, HTML transformer, image pipeline, link and
  browser audits.

### Licensing note

The visual design comes from the commercial **Hervin** WordPress theme
(Clapat). Its CSS/JS/fonts are retained here because they are part of the site
you owned; keep your original theme licence on file if you republish. All
photography, branding and copy belong to Apolograma.
