// Apolograma — generador de proyectos (sin dependencias, Node >= 18).
// Lee data/proyectos/*.json y:
//   - genera portafolio/<slug>/index.html para proyectos con custom != true
//   - regenera los slides de la home (showcase + quick menu)
//   - regenera la lista de proyectos en /mapa/
//   - regenera las entradas de proyectos en sitemap.xml
// Uso: node build.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(ROOT, 'data', 'proyectos');
const TEMPLATE = path.join(ROOT, 'templates', 'project.html');
const BASE = 'https://apolograma.com';

// ÚNICA fuente de los enlaces sociales: cámbialos aquí y corre `node build.mjs`.
// El build los propaga al footer de todas las páginas y a la plantilla.
const SOCIALS = {
  behance: 'https://www.behance.net/apologrstudio',
  facebook: 'https://www.facebook.com/apolograma',
  instagram: 'https://www.instagram.com/apolograma/',
};

function updateSocialLinks(html) {
  return html
    .replace(/href="https:\/\/www\.behance\.net\/apologrstudio"/g, `href="${SOCIALS.behance}"`)
    .replace(/href="https:\/\/www\.facebook\.com\/[^"]*"/g, `href="${SOCIALS.facebook}"`)
    .replace(/href="https:\/\/www\.instagram\.com\/apolograma\/?"/g, `href="${SOCIALS.instagram}"`);
}

function applySocialLinks() {
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(p);
      else if (ent.name.endsWith('.html')) {
        const before = fs.readFileSync(p, 'utf8');
        const after = updateSocialLinks(before);
        if (after !== before) fs.writeFileSync(p, after);
      }
    }
  };
  walk(ROOT);
}

function esc(s) {
  return String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}
function mdInline(s) {
  let out = esc(s).replaceAll('\n', '<br>');
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>');
  out = out.replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g,
    '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  return out;
}
function ensureSlash(p) {
  const s = String(p || '');
  return s.startsWith('/') || /^https?:\/\//.test(s) ? s : '/' + s;
}

// --- dimensiones de imagen (PNG/JPEG/WebP) para width/height ---
function imageDims(file) {
  try {
    const b = fs.readFileSync(file);
    if (b.length > 24 && b[0] === 0x89 && b[1] === 0x50) {
      return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
    }
    if (b.length > 30 && b[0] === 0xff && b[1] === 0xd8) {
      let i = 2;
      while (i + 9 < b.length) {
        if (b[i] !== 0xff) { i++; continue; }
        const marker = b[i + 1];
        if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
          return { w: b.readUInt16BE(i + 7), h: b.readUInt16BE(i + 5) };
        }
        const len = b.readUInt16BE(i + 2);
        if (len < 2) break;
        i += 2 + len;
      }
    }
    if (b.length > 30 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') {
      const fourcc = b.toString('ascii', 12, 16);
      if (fourcc === 'VP8X') {
        return { w: 1 + b[24] + (b[25] << 8) + (b[26] << 16), h: 1 + b[27] + (b[28] << 8) + (b[29] << 16) };
      }
      if (fourcc === 'VP8L') {
        const v = b.readUInt32LE(21);
        return { w: (v & 0x3fff) + 1, h: ((v >> 14) & 0x3fff) + 1 };
      }
      if (fourcc === 'VP8 ') {
        return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
      }
    }
  } catch { /* fallback abajo */ }
  return { w: 1600, h: 900 };
}

function loadProjects() {
  if (!fs.existsSync(DATA_DIR)) return [];
  return fs.readdirSync(DATA_DIR)
    .filter((f) => f.endsWith('.json'))
    .map((f) => {
      const data = JSON.parse(fs.readFileSync(path.join(DATA_DIR, f), 'utf8'));
      return { ...data, slug: f.replace(/\.json$/, '') };
    })
    .sort((a, b) => (a.order ?? 999) - (b.order ?? 999) || String(a.title).localeCompare(String(b.title)));
}

function contentFor(p) {
  const blocks = [];
  const intro = String(p.body || '').trim() ? String(p.body) : String(p.summary || '');
  const paras = intro.split(/\n\s*\n/).map((s) => s.trim()).filter(Boolean);
  if (paras.length) {
    const inner = paras.map((t) => `<p>${mdInline(t)}</p>`).join('');
    blocks.push(
      `<div class="wp-block-hervin-gutenberg-container row_padding_top text-align-center small" style="background-color:transparent;text-align:left">${inner}</div>`
    );
  }
  for (const item of p.gallery || []) {
    const srcRaw = typeof item === 'string' ? item : item.src;
    if (!srcRaw) continue;
    const src = ensureSlash(srcRaw);
    const alt =
      (typeof item === 'object' && item.alt) ||
      `${p.title || p.slug} — ${p.category || 'Proyecto de Apolograma'}`;
    const caption = typeof item === 'object' ? (item.caption || '') : '';
    const local = path.join(ROOT, src.replace(/^\//, ''));
    const cap = caption ? `<figcaption>${esc(caption)}</figcaption>` : '';
    if (/\.(mp4|webm)$/i.test(src)) {
      const posterRaw = (typeof item === 'object' && item.poster) || '';
      const pDims = posterRaw
        ? imageDims(path.join(ROOT, ensureSlash(posterRaw).replace(/^\//, '')))
        : { w: 1600, h: 900 };
      blocks.push(
        `<div class="wp-block-hervin-gutenberg-container full row_padding_top row_padding_bottom" style="background-color:transparent;text-align:left">` +
        `<figure class="wp-block-image size-full apg-fit apg-reveal">` +
        `<video src="${esc(src)}" poster="${esc(ensureSlash(posterRaw))}" autoplay muted loop playsinline preload="metadata" width="${pDims.w}" height="${pDims.h}" aria-label="${esc(alt)}"></video>${cap}</figure></div>`
      );
      continue;
    }
    const { w, h } = imageDims(local);
    // Variante 800w generada (srcset responsive para móvil).
    const src800 = src.replace(/\.(webp|jpe?g|png)$/i, '-800.webp');
    const has800 = w > 800 && fs.existsSync(path.join(ROOT, src800.replace(/^\//, '')));
    const srcset = has800
      ? ` srcset="${esc(src800)} 800w, ${esc(src)} ${w}w" sizes="(max-width: 1024px) 100vw, 1600px"`
      : '';
    blocks.push(
      `<div class="wp-block-hervin-gutenberg-container full row_padding_top row_padding_bottom" style="background-color:transparent;text-align:left">` +
      `<figure class="wp-block-image size-full apg-fit apg-reveal">` +
      `<div class="apg-skeleton" aria-hidden="true">` +
      `<div class="apg-skeleton__shimmer"></div></div>` +
      `<img loading="lazy" decoding="async" width="${w}" height="${h}" src="${esc(src)}"${srcset} alt="${esc(alt)}" class="wp-image-0 apg-img" onload="this.classList.add('apg-loaded'); if (this.previousElementSibling) this.previousElementSibling.classList.add('apg-loaded');">${cap}</figure></div>`
    );
  }
  if (p.behance) {
    blocks.push(
      `<div class="wp-block-hervin-gutenberg-container row_padding_top" style="background-color:transparent;text-align:left">` +
      `<p><a href="${esc(p.behance)}" target="_blank" rel="noopener noreferrer">Ver el proyecto en Behance</a></p></div>`
    );
  }
  return blocks.join('\n');
}

function pageFor(p, next) {
  let tpl = fs.readFileSync(TEMPLATE, 'utf8');
  const title = String(p.title || p.slug);
  const description = String(p.summary || `${title} — ${p.category || 'Proyecto'} por Apolograma Interactive Studio`);
  const hero = ensureSlash(p.hero || '');
  const ogImage = `https://${'apolograma.com'}${ensureSlash(p.ogImage || p.hero || '')}`;
  const repl = {
    '%%TITLE%%': esc(title),
    '%%HEADING%%': esc(title.toUpperCase()),
    '%%SUBTITLE%%': esc(p.category || ''),
    '%%YEAR%%': esc(p.year ?? ''),
    '%%DESCRIPTION%%': esc(description),
    '%%CANONICAL%%': `${BASE}/portafolio/${p.slug}/`,
    '%%OG_IMAGE%%': ogImage,
    '%%HERO_IMG%%': esc(hero),
    '%%NEXT_URL%%': `/portafolio/${next.slug}/`,
    '%%NEXT_TITLE%%': esc(String(next.title || next.slug).toUpperCase()),
    '%%NEXT_IMG%%': esc(ensureSlash(next.hero || '')),
    '%%NEXT_SUBTITLE%%': esc(next.category || ''),
  };
  for (const [k, v] of Object.entries(repl)) tpl = tpl.replaceAll(k, v);
  tpl = tpl.replaceAll('%%CONTENT%%', contentFor(p));
  return tpl;
}

function nn(n) { return String(n).padStart(2, '0'); }

function updateHome(projects) {
  const file = path.join(ROOT, 'portafolio', 'index.html');
  let t = fs.readFileSync(file, 'utf8');
  // Quick menu
  const quickItems = projects.map((p, i) => {
    const num = nn(p.order ?? i + 1);
    const title = esc(String(p.shortTitle || p.title).toUpperCase());
    return `<li class="hide-ball" data-img="${esc(ensureSlash(p.hero))}">` +
      `<a class="quick-title" href="/portafolio/${p.slug}/">` +
      `<div class="q-timeline">${title}<span>${num}</span>` +
      `<div class="q-cat">${esc(p.category || '')}</div></div></a></li>`;
  }).join('\n');
  t = t.replace(/(<ul id="quick-projects"[^>]*>)[\s\S]*?(<\/ul>)/, `$1${quickItems}$2`);
  // Showcase slides
  const slides = projects.map((p, i) => {
    const num = nn(p.order ?? i + 1);
    const title = esc(String(p.shortTitle || p.title).toUpperCase());
    const sub = esc(p.category || '');
    return `<!-- Section Slide --><div class="swiper-slide" data-number="${num}" data-title="${title}" data-subtitle="${sub}">` +
      `<div class="img-mask"><div class="section-image" data-src="${esc(ensureSlash(p.hero))}"></div></div>` +
      `<a class="title hide-ball" href="/portafolio/${p.slug}/">${title}<span>${num}</span></a>` +
      `<div class="subtitle">${sub}</div></div><!--/Section Slide -->`;
  }).join('\n');
  // .thumb-container: un .thumb-page por proyecto (el tema los empareja por
  // indice con los <li> del quick menu y con los .section-image; si no
  // coinciden en cantidad, su JS truena y no inicializa el showcase).
  const thumbOpen = '<div class="thumb-container">';
  const ti = t.indexOf(thumbOpen);
  if (ti >= 0) {
    const innerStart = ti + thumbOpen.length;
    let depth = 1;
    let endIdx = -1;
    const tagRe = /<div\b|<\/div>/g;
    tagRe.lastIndex = innerStart;
    let m;
    while ((m = tagRe.exec(t)) !== null) {
      if (m[0].startsWith('</')) {
        depth -= 1;
        if (depth === 0) { endIdx = m.index; break; }
      } else {
        depth += 1;
      }
    }
    if (endIdx > innerStart) {
      const thumbs = projects.map((p) =>
        `<div class="thumb-page" data-src="${esc(ensureSlash(p.hero))}"></div>`).join('');
      t = t.slice(0, innerStart) + thumbs + t.slice(endIdx);
    }
  }
  const wrapOpen = '<div class="swiper-wrapper">';
  const wi = t.indexOf(wrapOpen);
  if (wi >= 0) {
    const start = wi + wrapOpen.length;
    const lastEnd = t.lastIndexOf('<!--/Section Slide -->') + '<!--/Section Slide -->'.length;
    if (lastEnd > start) t = t.slice(0, start) + '\n' + slides + '\n' + t.slice(lastEnd);
  }
  fs.writeFileSync(file, t);
}

function updateMapa(projects) {
  const file = path.join(ROOT, 'mapa', 'index.html');
  if (!fs.existsSync(file)) return;
  let t = fs.readFileSync(file, 'utf8');
  const lis = projects.map((p) =>
    `<li><a href="/portafolio/${p.slug}/">${esc(p.title)}</a></li>`).join('\n        ');
  t = t.replace(
    /(<h3>Proyectos<\/h3>\s*<ul class="apg-sitemap-list">)[\s\S]*?(<\/ul>)/,
    `$1\n        ${lis}\n      $2`
  );
  fs.writeFileSync(file, t);
}

function updateSitemap(projects) {
  const file = path.join(ROOT, 'sitemap.xml');
  const slugs = new Set(projects.map((p) => p.slug));
  let kept = [];
  if (fs.existsSync(file)) {
    const cur = fs.readFileSync(file, 'utf8');
    for (const m of cur.matchAll(/<url>([\s\S]*?)<\/url>/g)) {
      const loc = m[1].match(/<loc>([^<]+)<\/loc>/)?.[1] || '';
      const segs = new URL(loc).pathname.split('/').filter(Boolean);
      const seg = segs[0] === 'portafolio' && slugs.has(segs[1]) ? segs[1] : segs[0] || '';
      if (!slugs.has(seg)) kept.push(`  <url>${m[1].trim()}</url>`);
    }
  }
  if (!kept.length) {
    kept = [
      `  <url><loc>${BASE}/</loc><changefreq>monthly</changefreq><priority>1.0</priority></url>`,
      `  <url><loc>${BASE}/about/</loc><changefreq>yearly</changefreq><priority>0.8</priority></url>`,
      `  <url><loc>${BASE}/contact/</loc><changefreq>yearly</changefreq><priority>0.8</priority></url>`,
      `  <url><loc>${BASE}/mapa/</loc><changefreq>yearly</changefreq><priority>0.4</priority></url>`,
    ];
  }
  const today = new Date().toISOString().slice(0, 10);
  const entries = projects.map((p) =>
    `  <url><loc>${BASE}/portafolio/${p.slug}/</loc><lastmod>${today}</lastmod><changefreq>yearly</changefreq><priority>0.7</priority></url>`);
  const out = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    [...kept, ...entries].join('\n') + '\n</urlset>\n';
  fs.writeFileSync(file, out);
}

// Header/footer únicos: los parciales en templates/ se estampan en todas
// las páginas en cada build (con el menú activo según la ruta). Para cambiar
// la navegación o el pie, se edita el parcial una sola vez.
function stampPartials(projects) {
  const read = (n) => fs.readFileSync(path.join(ROOT, 'templates', n), 'utf8');
  const HEADER_STD = read('header.html');
  const FOOTER_STD = read('footer.html');
  const FOOTER_HOME = read('footer-home.html');
  const slugs = new Set(projects.map((p) => p.slug));
  const ACTIVE = {
    home: ['menu-item-174', '/portafolio/'],
    about: ['menu-item-170', '/about/'],
    contact: ['menu-item-172', '/contact/'],
  };
  function renderHeader(route) {
    // Header único (classic-menu, el del index) en todas las rutas; solo
    // varía el estado activo del menú. (El footer-home se conserva en
    // 'home': lleva las flechas del showcase, que sí son funcionales.)
    let h = HEADER_STD;
    const act = ACTIVE[route];
    if (act) {
      const [id, href] = act;
      h = h.replace(new RegExp(`(<li id="${id}" class="[^"]*)(")`), `$1 current-menu-item current_page_item active$2`);
      h = h.replace(`<a href="${href}"`, `<a href="${href}" aria-current="page" class="active"`);
    }
    return h;
  }
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        if (ent.name !== 'templates' && ent.name !== 'admin' && !ent.name.startsWith('.')) walk(p);
        continue;
      }
      if (!ent.name.endsWith('.html')) continue;
      const rel = path.relative(ROOT, p).split(path.sep).join('/');
      if (rel === '404.html') continue;
      let route = 'page';
      if (rel === 'portafolio/index.html') route = 'home';
      else if (rel === 'index.html') route = 'landing';
      else if (rel === 'about/index.html') route = 'about';
      else if (rel === 'contact/index.html') route = 'contact';
      else if (/^portafolio\/[^/]+\/index\.html$/.test(rel) && slugs.has(rel.split('/')[1])) route = 'project';
      else if (rel === 'mapa/index.html') route = 'page';
      else continue;
      const before = fs.readFileSync(p, 'utf8');
      let t = before.replace(/<header[\s\S]*?<\/header>/, renderHeader(route));
      t = t.replace(/<footer[\s\S]*?<\/footer>/, route === 'home' ? FOOTER_HOME : FOOTER_STD);
      if (t !== before) fs.writeFileSync(p, t);
    }
  };
  walk(ROOT);
}

/* Limpieza de restos del tema Hervin en las páginas que no se regeneran
   desde plantilla (landing, portafolio, about, contact, mapa y proyectos
   custom): preloader, scripts sin uso, capas de transición/cursor,
   clases muertas del <body> y los atributos ajax del tema. Idempotente:
   corre en cada build junto a relativizeUrls(). Se conservan Swiper,
   smooth-scrollbar y flexnav (scripts.js los usa en showcase, menú y
   hero). GSAP/TweenMax ya no se carga: scripts.js trae al inicio un shim
   propio (TweenMax/TweenLite/TimelineLite con rAF) que cubre las ~300
   llamadas del tema. El nodo #magic-cursor queda oculto por CSS (el
   ticker del tema lo busca en cada frame). */
const APG_DEAD_SCRIPTS = 'modernizr\\.js|scrollmagic\\.min\\.js|animation\\.gsap\\.min\\.js|jquery\\.waitforimages\\.js|appear\\.js|owl\\.carousel\\.min\\.js|jquery\\.magnific-popup\\.min\\.js|jquery\\.justifiedGallery\\.js|isotope\\.pkgd\\.js|packery-mode\\.pkgd\\.js|fitthumbs\\.js|jquery\\.scrollto\\.min\\.js|wheel-indicator\\.js|tweenmax\\.min\\.js';
function stripThemeLeftovers() {
  const skip = new Set(['templates', 'admin', 'wp-content', 'wp-includes', 'node_modules', '.git']);
  const bodyDrop = new Set(['hidden', 'hidden-ball', 'wp-embed-responsive', 'wp-theme-hervin']);
  let changed = 0;
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        if (!skip.has(ent.name)) walk(p);
        continue;
      }
      if (!ent.name.endsWith('.html')) continue;
      let t = fs.readFileSync(p, 'utf8');
      const before = t;
      // Preloader del tema (bloque completo entre comentarios).
      t = t.replace(/<!--\s*Preloader\s*-->[\s\S]*?<!--\/Preloader\s*-->/g, '');
      // Respaldo <noscript> que solo escondia el preloader / body.hidden.
      t = t.replace(/<noscript><style>\.preloader-wrap\{[^<]*<\/style><\/noscript>\s*/g, '');
      // Scripts sin uso en el sitio actual.
      t = t.replace(new RegExp(`<script[^>]*src=["'][^"']*(?:${APG_DEAD_SCRIPTS})[^"']*["'][^>]*></script>\\s*`, 'g'), '');
      // Capas muertas: transición del tema y efectos del cursor custom.
      t = t.replace(/<div class="cd-cover-layer"><\/div>\s*/g, '');
      t = t.replace(/<div id="clone-image"><\/div>\s*/g, '');
      t = t.replace(/<div id="rotate-device"><\/div>\s*/g, '');
      // Clase muerta en el footer.
      t = t.replace(/<footer class="hidden">/g, '<footer>');
      // Clases muertas del <body>.
      t = t.replace(/<body([^>]*?)class="([^"]*)"/, (m, pre, cls) => {
        const kept = cls.split(/\s+/).filter((c) => c && !bodyDrop.has(c));
        return `<body${pre}class="${kept.join(' ')}"`;
      });
      // Tokens ajax del tema fuera de cualquier class=""; si queda vacia, fuera el attr.
      const ajaxTokens = new Set(['ajax-link', 'next-ajax-link-project', 'next-ajax-link-page']);
      t = t.replace(/class="([^"]*)"/g, (m, cls) => {
        if (!cls.split(/\s+/).some((c) => ajaxTokens.has(c))) return m;
        const kept = cls.split(/\s+/).filter((c) => c && !ajaxTokens.has(c));
        return kept.length ? `class="${kept.join(' ')}"` : '';
      });
      // data-type de la transición del tema (nuestra transición es .apg-transition).
      t = t.replace(/\sdata-type="page-transition"/g, '');
      // Preloader desactivado en las opciones del tema.
      t = t.replace(/"enable_preloader":"1"/g, '"enable_preloader":"0"');
      if (t !== before) {
        fs.writeFileSync(p, t);
        changed++;
      }
    }
  };
  walk(ROOT);
  console.log(`restos del tema eliminados en ${changed} paginas.`);
}

/* Último paso: relativizar URLs internas absolutas (href, src, data-src,
   srcset, url() en estilos inline) según la profundidad de cada página.
   Así el sitio funciona igual en dominio raíz (apolograma.com) que en
   subdirectorio de GitHub Pages (…github.io/Apolograma/). Las meta og:*
   absolutas a https://apolograma.com se conservan (crawlers/WhatsApp). */
function relativizeUrls() {
  const skipDirs = new Set(['templates', 'node_modules', '.git']);
  let changed = 0;
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        if (!skipDirs.has(ent.name)) walk(p);
        continue;
      }
      if (!ent.name.endsWith('.html')) continue;
      const rel = path.relative(ROOT, p).split(path.sep).join('/');
      const depth = rel.includes('/') ? rel.split('/').length - 1 : 0;
      const prefix = '../'.repeat(depth);
      let t = fs.readFileSync(p, 'utf8');
      const before = t;
      const toRel = (u) => {
        const rel = u.replace(/^\//, '');
        return rel === '' ? prefix || './' : prefix + rel;
      };
      // href/src/data-src/data-img/poster="…"
      t = t.replace(/\b(href|src|data-src|data-img|poster)="(\/[^"]*)"/g,
        (m, attr, u) => (u.startsWith('//') ? m : `${attr}="${toRel(u)}"`));
      t = t.replace(/\b(href|src|data-src|data-img|poster)='(\/[^']*)'/g,
        (m, attr, u) => (u.startsWith('//') ? m : `${attr}='${toRel(u)}'`));
      // srcset="url1 800w, url2 1600w"
      t = t.replace(/\bsrcset="([^"]*)"/g, (m, val) =>
        'srcset="' + val.replace(/(^|,\s*)(\/[^\s,]+)/g, (mm, pre, u) =>
          u.startsWith('//') ? mm : pre + toRel(u)) + '"');
      // url(/…) en estilos inline
      t = t.replace(/url\(\s*(['"]?)(\/[^'")]+)\1\s*\)/g,
        (m, q, u) => (u.startsWith('//') ? m : `url(${q}${toRel(u)}${q})`));
      if (t !== before) {
        fs.writeFileSync(p, t);
        changed++;
      }
    }
  };
  walk(ROOT);
  console.log(`urls relativizadas en ${changed} paginas (profundidad por pagina).`);
}

const projects = loadProjects();
console.log(`proyectos en datos: ${projects.length}`);
projects.forEach((p, i) => {
  if (p.custom) {
    console.log(`  ${p.slug}: custom (se conserva tal cual)`);
    return;
  }
  const next = projects[(i + 1) % projects.length];
  const dir = path.join(ROOT, 'portafolio', p.slug);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), pageFor(p, next));
  console.log(`  ${p.slug}: pagina generada (siguiente: ${next.slug})`);
});
updateHome(projects);
updateMapa(projects);
updateSitemap(projects);
stampPartials(projects);
applySocialLinks();
stripThemeLeftovers();
relativizeUrls();
console.log('home, mapa, sitemap y enlaces sociales actualizados.');
