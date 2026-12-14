/* Apolograma — static site behaviour
   Adds the only piece a static rebuild cannot inherit from WordPress:
   a working contact form. Everything else is handled by the theme. */
(function () {
  'use strict';

  document.documentElement.classList.add('has-js');

  /* Año de copyright dinámico (con reserva estática del año en curso). */
  var apgYear = String(new Date().getFullYear());
  document.querySelectorAll('.apg-year').forEach(function (el) {
    el.textContent = apgYear;
  });

  /* Safety net: the theme's preloader waits for every image. If a slow or
     flaky connection stalls that queue, reveal the page anyway. */
  window.setTimeout(function () {
    var preloader = document.querySelector('.preloader-wrap');
    if (!preloader) return;
    if (window.getComputedStyle(preloader).visibility === 'hidden') return;
    preloader.style.display = 'none';
    document.body.classList.remove('hidden', 'hidden-ball');
    var main = document.getElementById('main');
    if (main) main.style.opacity = '1';
    var header = document.getElementById('header-container');
    if (header) header.style.opacity = '1';
  }, 15000);

  /* Open external links safely */
  document.querySelectorAll('a[target="_blank"]').forEach(function (a) {
    var rel = (a.getAttribute('rel') || '').split(/\s+/).filter(Boolean);
    if (rel.indexOf('noopener') === -1) rel.push('noopener');
    if (rel.indexOf('noreferrer') === -1) rel.push('noreferrer');
    a.setAttribute('rel', rel.join(' '));
  });

  /* ====================================================================
     Page transitions + rubber-band overscroll (additive layer)
     Exit: a branded overlay covers the screen (label only once covered),
     then navigates. Entry: the overlay starts covered underneath the
     theme preloader and reveals (same variant) once it finishes.
     ==================================================================== */
  var prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function legacyCopy(text) {
    return new Promise(function (resolve, reject) {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, text.length);
      try { document.execCommand('copy') ? resolve() : reject(); }
      catch (err) { reject(err); }
      finally { ta.remove(); }
    });
  }
  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text).catch(function () { return legacyCopy(text); });
    }
    return legacyCopy(text);
  }

  /* Transición única 'octo': iris octogonal espacial en sintonía con el
     túnel del hero (el octágono crece hasta tapar la pantalla al salir y
     se aleja al entrar). Sustituye a las variantes aleatorias anteriores. */
  var APG_VARIANTS = ['octo'];
  function pickVariant() {
    try { sessionStorage.setItem('apg-variant', 'octo'); } catch (e) {}
    return 'octo';
  }
  document.documentElement.setAttribute('data-apg-variant', pickVariant());

  var ptBusy = false;
  var ptNavTimer = null;
  var entryDone = false;
  var entering = false;
  var entryTimer = null;
  var finishEntry = null;
  var overlay = null;
  if (!prefersReducedMotion) {
    overlay = document.createElement('div');
    overlay.className = 'apg-transition';
    overlay.setAttribute('aria-hidden', 'true');
    for (var pi = 0; pi < 5; pi++) {
      var panel = document.createElement('div');
      panel.className = 'apg-panel';
      panel.style.setProperty('--i', pi);
      overlay.appendChild(panel);
    }
    // Pared del fondo emulada en el centro: octágono con puerta de doble
    // marco (con junta entre ambos), barra sobre el dintel exterior, logo,
    // diagonales blancas continuas y pilastras por delante cruzándolas.
    var wall = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    wall.setAttribute('class', 'apg-octo-wall');
    wall.setAttribute('viewBox', '0 0 100 100');
    wall.setAttribute('aria-hidden', 'true');
    function svgEl(tag, attrs) {
      var el = document.createElementNS('http://www.w3.org/2000/svg', tag);
      for (var k in attrs) el.setAttribute(k, attrs[k]);
      return el;
    }
    function octPoints(cx, cy, r) {
      var pts = [];
      for (var k = 0; k < 8; k++) {
        var a = ((22.5 + k * 45) * Math.PI) / 180;
        pts.push((cx + r * Math.cos(a)).toFixed(1) + ',' + (cy - r * Math.sin(a)).toFixed(1));
      }
      return pts.join(' ');
    }
    function framePath(w, top, h, cham) {
      // Marco con esquinas superiores achaflanadas (y hacia abajo en SVG).
      var x0 = 50 - w / 2;
      var x1 = 50 + w / 2;
      var yb = top + h;
      return (
        'M' + x0 + ',' + yb + 'L' + x0 + ',' + (top + cham) + 'L' + (x0 + cham) + ',' + top +
        'L' + (x1 - cham) + ',' + top + 'L' + x1 + ',' + (top + cham) + 'L' + x1 + ',' + yb + 'Z'
      );
    }
    // Degradados suaves para el halo de la barra y del logo (nada de discos
    // sólidos: en el modelo son resplandores difusos).
    var defs = svgEl('defs', {});
    var barGrad = svgEl('radialGradient', { id: 'apgBarGlow' });
    barGrad.appendChild(svgEl('stop', { offset: '0%', 'stop-color': '#fff4e8', 'stop-opacity': '0.55' }));
    barGrad.appendChild(svgEl('stop', { offset: '100%', 'stop-color': '#fff4e8', 'stop-opacity': '0' }));
    defs.appendChild(barGrad);
    var logoGrad = svgEl('radialGradient', { id: 'apgLogoGlow' });
    logoGrad.appendChild(svgEl('stop', { offset: '0%', 'stop-color': '#ff5a14', 'stop-opacity': '0.32' }));
    logoGrad.appendChild(svgEl('stop', { offset: '100%', 'stop-color': '#ff5a14', 'stop-opacity': '0' }));
    defs.appendChild(logoGrad);
    wall.appendChild(defs);
    // Muro octogonal + junta insetada.
    wall.appendChild(svgEl('polygon', { points: octPoints(50, 50, 48), fill: '#22161a', stroke: '#33262a', 'stroke-width': '0.5' }));
    // Hojas oscuras cálidas (detrás de ambos marcos).
    wall.appendChild(svgEl('rect', { x: 36.5, y: 43.5, width: 27, height: 50.5, fill: '#17151a' }));
    // Junquillo central.
    wall.appendChild(svgEl('rect', { x: 49.35, y: 44, width: 1.3, height: 24, fill: '#555049' }));
    // Marco exterior (gris pálido) con su hueco.
    wall.appendChild(svgEl('path', {
      d: framePath(35.5, 37.6, 56.4, 5.9) + framePath(29.5, 41.15, 52.85, 5.4),
      fill: '#6d7482', 'fill-rule': 'evenodd',
    }));
    // Contramarco interior, separado del exterior por la junta oscura.
    wall.appendChild(svgEl('path', {
      d: framePath(25.3, 43.25, 48.05, 3.6) + framePath(20.1, 45.85, 45.45, 2.6),
      fill: '#454a54', 'fill-rule': 'evenodd',
    }));
    // Luz montada en el dintel exterior + halo suave difuso.
    wall.appendChild(svgEl('ellipse', { cx: 50, cy: 39.7, rx: 11, ry: 3.2, fill: 'url(#apgBarGlow)' }));
    wall.appendChild(svgEl('rect', { x: 42, y: 39, width: 16, height: 1.4, fill: '#fff4e8' }));
    // Logo sobre la puerta, con su halo cálido detrás.
    wall.appendChild(svgEl('ellipse', { cx: 50, cy: 25.7, rx: 11, ry: 11, fill: 'url(#apgLogoGlow)' }));
    wall.appendChild(svgEl('polygon', { points: octPoints(50, 25.7, 5.3), fill: '#ff5a14' }));
    wall.appendChild(svgEl('rect', { x: 44.6, y: 25.35, width: 10.8, height: 0.7, fill: '#0a0403' }));
    wall.appendChild(svgEl('rect', { x: 49.65, y: 20.3, width: 0.7, height: 10.8, fill: '#0a0403' }));
    wall.appendChild(svgEl('polygon', {
      points: '50,24 50.6,25.1 51.7,25.7 50.6,26.3 50,27.4 49.4,26.3 48.3,25.7 49.4,25.1',
      fill: '#0a0403',
    }));
    // Diagonales blancas continuas (una por esquina, paralelas al lado),
    // insetadas del borde del muro.
    [[78, 22, 45], [22, 22, -45], [22, 78, 45], [78, 78, -45]].forEach(function (d) {
      wall.appendChild(svgEl('rect', {
        x: -12.5, y: -0.5, width: 25, height: 1.0, fill: '#fff4e8', opacity: '0.95',
        transform: 'translate(' + d[0] + ',' + d[1] + ') rotate(' + d[2] + ')',
      }));
    });
    // Pilastras verticales POR ENCIMA de todo lo demás de la pared: se
    // dibujan las últimas del SVG y cruzan por delante de las diagonales
    // blancas, la junta y el muro, continuas de arriba abajo.
    wall.appendChild(svgEl('rect', { x: 18.2, y: 18, width: 2.0, height: 76, fill: '#2b242c' }));
    wall.appendChild(svgEl('rect', { x: 79.8, y: 18, width: 2.0, height: 76, fill: '#2b242c' }));
    wall.appendChild(svgEl('rect', { x: 17.9, y: 52.4, width: 2.6, height: 4.2, fill: '#3d3a40', opacity: '0.85' }));
    wall.appendChild(svgEl('rect', { x: 79.5, y: 52.4, width: 2.6, height: 4.2, fill: '#3d3a40', opacity: '0.85' }));
    overlay.appendChild(wall);

    // Anillos octagonales anidados como los del hero: 5 aros segmentados
    // en 8 tramos (hueco en cada vértice, como cortados por las barras de
    // las aristas) que emergen desde el centro escalonados al salir y se
    // alejan al entrar, dentro del borde del clip-path octogonal.
    var RING_SCALES = [0.8, 1.08, 1.45, 1.95, 2.6];
    var octVerts = [];
    for (var vk = 0; vk < 8; vk++) {
      var va = ((22.5 + vk * 45) * Math.PI) / 180;
      octVerts.push([50 + 48 * Math.cos(va), 50 - 48 * Math.sin(va)]);
    }
    function ringPath() {
      var d = '';
      for (var k = 0; k < 8; k++) {
        var a = octVerts[k];
        var b = octVerts[(k + 1) % 8];
        var p1x = a[0] + (b[0] - a[0]) * 0.08;
        var p1y = a[1] + (b[1] - a[1]) * 0.08;
        var p2x = a[0] + (b[0] - a[0]) * 0.92;
        var p2y = a[1] + (b[1] - a[1]) * 0.92;
        d += 'M' + p1x.toFixed(1) + ',' + p1y.toFixed(1) + 'L' + p2x.toFixed(1) + ',' + p2y.toFixed(1) + ' ';
      }
      return d;
    }
    for (var ri = 0; ri < RING_SCALES.length; ri++) {
      var ring = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      ring.setAttribute('class', 'apg-octo-ring');
      ring.setAttribute('viewBox', '0 0 100 100');
      ring.setAttribute('aria-hidden', 'true');
      ring.style.setProperty('--rs', RING_SCALES[ri]);
      ring.style.setProperty('--i', ri);
      var rpath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      rpath.setAttribute('d', ringPath());
      rpath.setAttribute('fill', 'none');
      rpath.setAttribute('stroke', ri % 2 ? '#ff4a0a' : '#ff6a1e');
      rpath.setAttribute('stroke-width', '0.9');
      ring.appendChild(rpath);
      overlay.appendChild(ring);
    }
    // Barras longitudinales de las aristas (8 vértices): cuñas radiales por
    // delante de los anillos que los cortan en las esquinas, como las
    // aristas del modelo 3D del hero.
    for (var bk = 0; bk < 8; bk++) {
      var barEl = document.createElement('div');
      barEl.className = 'apg-octo-bar';
      barEl.style.setProperty('--ba', -112.5 - bk * 45 + 'deg');
      overlay.appendChild(barEl);
    }
    document.body.appendChild(overlay);

    // Sin el contador 0-100 del preloader del tema en cada pagina: nuestras
    // transiciones ya cubren esa entrada. Se revela la pagina de una vez
    // (el tema igual anima el hero al terminar de cargar las imagenes).
    var themePreloader = document.querySelector('.preloader-wrap');
    if (themePreloader) themePreloader.style.display = 'none';
    document.body.classList.remove('hidden', 'hidden-ball');
    var mainEl0 = document.getElementById('main');
    if (mainEl0) mainEl0.style.opacity = '1';
    var headerBox0 = document.getElementById('header-container');
    if (headerBox0) headerBox0.style.opacity = '1';
  }

  var PATH_LABELS = {
    '/': 'Inicio',
    '/portafolio/': 'Portafolio',
    '/about/': 'Acerca de',
    '/contact/': 'Contacto',
    '/mapa/': 'Mapa del sitio'
  };
  function destNameForLink(a, url) {
    var head = a.querySelector('h1, h2, h3, h4');
    if (head && head.textContent.trim()) return head.textContent.trim().slice(0, 42);
    var aria = a.getAttribute('aria-label');
    if (aria && aria.trim()) return aria.trim().slice(0, 42);
    var text = (a.textContent || '').replace(/\s+/g, ' ').trim();
    if (text) return text.slice(0, 42);
    return PATH_LABELS[url.pathname] || 'Apolograma';
  }
  function normPath(p) {
    return p.replace(/\/index\.html$/, '/').replace(/\/?$/, '/');
  }

  document.querySelectorAll('a[href]').forEach(function (a) {
    a.addEventListener('click', function (e) {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      if (a.target === '_blank' || a.hasAttribute('download')) return;
      var href = a.getAttribute('href');
      if (!href || href.charAt(0) === '#') return;
      var url;
      try { url = new URL(href, window.location.href); } catch (err) { return; }
      if (url.origin !== window.location.origin) return;
      // Misma página (p. ej. «Acerca de» estando en Acerca): sin transición
      // ni recarga — el clic no hace nada. Con hash distinto se deja el
      // salto de ancla nativo.
      if (normPath(url.pathname) === normPath(window.location.pathname)) {
        if (!url.hash || url.hash === window.location.hash) e.preventDefault();
        return;
      }
      // Clic durante una salida ya en curso: se traga (sin esto, el defecto
      // del navegador navegaba al instante y ganaba al temporizador).
      if (ptBusy) { e.preventDefault(); return; }
      if (!overlay || prefersReducedMotion) return;
      // Clic durante la entrada: se termina la entrada al instante y se
      // sale limpio (sin timers viejos escondiendo el overlay a mitad).
      if (entering && finishEntry) finishEntry();
      e.preventDefault();
      ptBusy = true;
      document.documentElement.setAttribute('data-apg-variant', pickVariant());
      overlay.style.display = 'flex';
      document.body.classList.add('apg-enter');
      void overlay.offsetWidth;
      document.body.classList.add('apg-covered');
      ptNavTimer = window.setTimeout(function () { window.location.href = href; }, 1500);
    });
  });

  if (overlay) {
    document.documentElement.classList.add('apg-init');
    finishEntry = function () {
      if (entryTimer) {
        window.clearTimeout(entryTimer);
        entryTimer = null;
      }
      document.body.classList.remove('apg-exit');
      document.documentElement.classList.remove('apg-init');
      overlay.style.display = 'none';
      ptBusy = false;
      entering = false;
      entryDone = true;
    };
    function enterReveal() {
      if (entryDone || entering) return;
      entering = true;
      requestAnimationFrame(function () {
        document.body.classList.add('apg-exit');
        entryTimer = window.setTimeout(finishEntry, 1150);
      });
    }
    // El preloader del tema va por encima (z-index 800 > 700): revelamos
    // nuestro overlay cuando el termina, para no pelear con su animacion.
    var revealStart = Date.now();
    var revealPoll = window.setInterval(function () {
      var pre = document.querySelector('.preloader-wrap');
      var done = true;
      if (pre) {
        var cs = window.getComputedStyle(pre);
        var ty = 0;
        try { ty = new DOMMatrixReadOnly(cs.transform).m42; } catch (err) {}
        done = cs.display === 'none' || cs.visibility === 'hidden' || ty <= -100 || parseFloat(cs.opacity) === 0;
      }
      if (done || Date.now() - revealStart > 7000) {
        window.clearInterval(revealPoll);
        enterReveal();
      }
    }, 120);

    // Back/Forward con restauración desde bfcache: la página vuelve
    // congelada tal cual quedó al salir (overlay a medio cubrir, showcase
    // del tema y WebGL a medio estado) y la navegación se queda muerta.
    // Solución fiable: recargar limpio una vez (con guarda anti-bucle); la
    // carga fresca ya reproduce la entrada octogonal por el flujo normal.
    window.addEventListener('pageshow', function (e) {
      if (!e.persisted) return;
      window.clearTimeout(ptNavTimer);
      try {
        var lastReload = +sessionStorage.getItem('__apgBfcReload') || 0;
        if (Date.now() - lastReload > 8000) {
          sessionStorage.setItem('__apgBfcReload', String(Date.now()));
          location.reload();
          return;
        }
      } catch (err) { /* sin storage: se sigue con el reset de estado */ }
      // Fallback si la recarga está bloqueada por la guarda: reset manual.
      document.body.classList.remove('apg-enter', 'apg-covered', 'apg-exit');
      document.documentElement.classList.add('apg-init');
      overlay.style.display = 'flex';
      ptBusy = false;
      entryDone = false;
      entering = false;
      enterReveal();
    });
  }

  /* Rubber-band estilo Apple (UIScrollView):
     Se aplica sobre #content-scroll para que #main y footer reboten juntos
     como una sola lamina sobre el fondo fijo (.apg-tunnel / main).
     Usa resistencia asintotica al estirar y resorte criticamente amortiguado
     en requestAnimationFrame para volver exactamente a 0 sin overshoot. */
  var contentScrollEl = document.getElementById('content-scroll');
  var scrollerEl = document.querySelector('.scroll-content');
  var hasShowcase = !!document.getElementById('showcase-holder');
  var RUBBER_C = 0.55;
  var RUBBER_MAX_PULL = 800;
  var rawPull = 0;
  var rubberY = 0;
  var rubberVel = 0;
  var rubberRaf = 0;
  var rubberReleaseTimer = null;
  var lastStrongInputAt = 0;

  function rubberLimit() {
    return Math.min(180, Math.max(100, window.innerHeight * 0.2));
  }
  function pullToOffset(raw) {
    if (!raw) return 0;
    var d = rubberLimit();
    var a = Math.abs(raw);
    return (raw < 0 ? -1 : 1) * ((RUBBER_C * a * d) / (d + RUBBER_C * a));
  }
  function offsetToPull(y) {
    if (!y) return 0;
    var d = rubberLimit();
    var a = Math.min(d - 1, Math.abs(y));
    return (y < 0 ? -1 : 1) * ((a * d) / (RUBBER_C * (d - a)));
  }
  function rubberApply() {
    if (!contentScrollEl) return;
    if (Math.abs(rubberY) < 0.05 && !rubberRaf) {
      contentScrollEl.style.transform = '';
    } else {
      contentScrollEl.style.transform = 'translate3d(0, ' + rubberY.toFixed(2) + 'px, 0)';
    }
  }
  function cancelRubberSpring() {
    if (rubberRaf) {
      window.cancelAnimationFrame(rubberRaf);
      rubberRaf = 0;
    }
  }
  function rubberRelease() {
    window.clearTimeout(rubberReleaseTimer);
    rubberReleaseTimer = null;
    if (Math.abs(rubberY) < 0.25 && !rubberRaf) {
      rubberY = 0;
      rubberVel = 0;
      rawPull = 0;
      rubberApply();
      return;
    }
    if (rubberRaf) return;
    var x0 = rubberY;
    var v0 = rubberVel;
    var t0 = performance.now();
    var omega = 15;
    function step(now) {
      var dt = Math.max(0, (now - t0) / 1000);
      var exp = Math.exp(-omega * dt);
      var c = v0 + omega * x0;
      rubberY = (x0 + c * dt) * exp;
      rubberVel = (v0 - omega * c * dt) * exp;
      rawPull = offsetToPull(rubberY);
      if (Math.abs(rubberY) < 0.25 && Math.abs(rubberVel) < 1) {
        rubberY = 0;
        rubberVel = 0;
        rawPull = 0;
        rubberRaf = 0;
        rubberApply();
        return;
      }
      rubberApply();
      rubberRaf = window.requestAnimationFrame(step);
    }
    rubberRaf = window.requestAnimationFrame(step);
  }
  function scrollState() {
    if (window.smooth_scrollbar) {
      var sb = window.smooth_scrollbar;
      if ((sb.contentEl && sb.contentEl.scrollHeight !== sb.size.content.height) || sb.offset.y > sb.limit.y) {
        sb.update();
      }
      return { pos: sb.offset.y, max: sb.limit.y };
    }
    if (!scrollerEl) scrollerEl = document.querySelector('.scroll-content');
    if (scrollerEl) {
      var top = 0;
      try { top = -new DOMMatrixReadOnly(window.getComputedStyle(scrollerEl).transform).m42; } catch (e) {}
      return { pos: top, max: Math.max(0, scrollerEl.scrollHeight - window.innerHeight) };
    }
    return { pos: window.scrollY, max: Math.max(0, document.documentElement.scrollHeight - window.innerHeight) };
  }
  function syncScrollbarLimits() {
    if (window.smooth_scrollbar && !rubberY && !rubberRaf) {
      window.smooth_scrollbar.update();
    }
  }
  window.addEventListener('load', syncScrollbarLimits);
  window.setTimeout(syncScrollbarLimits, 1600);
  window.setTimeout(syncScrollbarLimits, 2600);
  window.setTimeout(syncScrollbarLimits, 9000);

  function rubberStep(delta) {
    if (!contentScrollEl || prefersReducedMotion || ptBusy || !delta || hasShowcase) return false;
    var st = scrollState();
    var atTop = st.pos <= 0.5;
    var atBottom = st.pos >= st.max - 0.5;
    var active = Math.abs(rubberY) > 0.25 || rubberRaf;
    if (!active && !((atTop && delta < 0) || (atBottom && delta > 0))) return false;

    if (rubberRaf) {
      cancelRubberSpring();
      rawPull = offsetToPull(rubberY);
      rubberVel = 0;
    }
    if (window.smooth_scrollbar && window.smooth_scrollbar.setMomentum) {
      window.smooth_scrollbar.setMomentum(0, 0);
    }

    var prevRaw = rawPull;
    var movingOut = (rawPull >= 0 && delta < 0) || (rawPull <= 0 && delta > 0);
    rawPull += movingOut ? -delta : -delta * 1.1;
    if (!movingOut && ((prevRaw > 0 && rawPull < 0) || (prevRaw < 0 && rawPull > 0))) rawPull = 0;
    if (rawPull > RUBBER_MAX_PULL) rawPull = RUBBER_MAX_PULL;
    if (rawPull < -RUBBER_MAX_PULL) rawPull = -RUBBER_MAX_PULL;

    rubberY = pullToOffset(rawPull);
    rubberVel = 0;
    rubberApply();
    return true;
  }
  if (contentScrollEl && !prefersReducedMotion) {
    window.addEventListener('wheel', function (e) {
      if (e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      var delta = e.deltaY;
      if (e.deltaMode === 1) delta *= 33;
      else if (e.deltaMode === 2) delta *= window.innerHeight;
      var now = Date.now();
      var absDelta = Math.abs(delta);
      var wasStretched = Math.abs(rubberY) > 8;
      var isInertiaTail = wasStretched && absDelta < 3 && now - lastStrongInputAt > 60 &&
        ((rubberY > 0 && delta < 0) || (rubberY < 0 && delta > 0));
      if (isInertiaTail) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (absDelta >= 3) lastStrongInputAt = now;
      if (rubberStep(delta)) {
        e.preventDefault();
        e.stopPropagation();
        window.clearTimeout(rubberReleaseTimer);
        if (Math.abs(rubberY) < 0.25) {
          rubberY = 0;
          rawPull = 0;
          rubberApply();
        } else {
          rubberReleaseTimer = window.setTimeout(rubberRelease, 95);
        }
      }
    }, { passive: false, capture: true });

    var lastTouchY = null;
    window.addEventListener('touchstart', function (e) {
      lastTouchY = e.touches[0] ? e.touches[0].clientY : null;
      if (rubberRaf) {
        cancelRubberSpring();
        rawPull = offsetToPull(rubberY);
        rubberVel = 0;
      }
    }, { passive: true, capture: true });
    window.addEventListener('touchmove', function (e) {
      if (lastTouchY === null || !e.touches[0]) return;
      var dy = lastTouchY - e.touches[0].clientY;
      lastTouchY = e.touches[0].clientY;
      if (rubberStep(dy)) {
        e.preventDefault();
        e.stopPropagation();
      }
    }, { passive: false, capture: true });
    window.addEventListener('touchend', function () { lastTouchY = null; rubberRelease(); }, { passive: true, capture: true });
    window.addEventListener('touchcancel', function () { lastTouchY = null; rubberRelease(); }, { passive: true, capture: true });
    window.addEventListener('pointercancel', function () { lastTouchY = null; rubberRelease(); }, { passive: true, capture: true });
    window.addEventListener('blur', function () { rubberRelease(); });
    var backTopEl = document.getElementById('backtotop');
    if (backTopEl) {
      backTopEl.addEventListener('click', function () { rubberRelease(); }, true);
    }
  }

  /* Header adaptativo: menu/logo en negro cuando el fondo detras del
     encabezado es claro (imagenes blancas), blanco en caso contrario. */
  var headerEl = document.querySelector('header');
  if (headerEl && document.elementsFromPoint) {
    var sampleCanvas = document.createElement('canvas');
    sampleCanvas.width = 8;
    sampleCanvas.height = 8;
    var sampleCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });
    var bgImageCache = {};
    var headerDarkText = false;
    var lastScrollTop = null;

    function luminanceFromCanvas() {
      var d = sampleCtx.getImageData(0, 0, 8, 8).data;
      var sum = 0, n = 0;
      for (var i = 0; i < d.length; i += 4) {
        if (d[i + 3] < 10) continue;
        sum += (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255;
        n++;
      }
      return n ? sum / n : null;
    }
    function avgFromMedia(media, natW, natH, rect, x, y, fit) {
      if (!natW || !natH) return null;
      var sx, sy, sw = 48, sh = 48;
      if (fit === 'contain' || fit === 'cover') {
        var scale = fit === 'contain'
          ? Math.min(rect.width / natW, rect.height / natH)
          : Math.max(rect.width / natW, rect.height / natH);
        var cw = natW * scale, ch = natH * scale;
        var offX = rect.left + (rect.width - cw) / 2;
        var offY = rect.top + (rect.height - ch) / 2;
        if (fit === 'contain' && (x < offX || x > offX + cw || y < offY || y > offY + ch)) return 0;
        sx = (x - offX) / scale - sw / 2;
        sy = (y - offY) / scale - sh / 2;
      } else {
        sx = (x - rect.left) / rect.width * natW - sw / 2;
        sy = (y - rect.top) / rect.height * natH - sh / 2;
      }
      sx = Math.max(0, Math.min(natW - sw, sx));
      sy = Math.max(0, Math.min(natH - sh, sy));
      try {
        sampleCtx.clearRect(0, 0, 8, 8);
        sampleCtx.drawImage(media, sx, sy, sw, sh, 0, 0, 8, 8);
      } catch (e) { return null; }
      return luminanceFromCanvas();
    }
    function parseColor(str) {
      var m = str && str.match(/rgba?\(([^)]+)\)/);
      if (!m) return null;
      var parts = m[1].split(',').map(function (v) { return parseFloat(v); });
      if (parts.length === 4 && parts[3] < 0.05) return null;
      return (0.299 * parts[0] + 0.587 * parts[1] + 0.114 * parts[2]) / 255;
    }
    function gradientLuminance(bg) {
      if (!bg || bg.indexOf('linear-gradient') === -1) return undefined;
      var seg = bg.slice(bg.indexOf('linear-gradient'));
      var m = seg.match(/rgba?\(([^)]+)\)|#([0-9a-fA-F]{6})\b|#([0-9a-fA-F]{3})\b/);
      if (!m) return undefined;
      if (m[1]) {
        var parts = m[1].split(',').map(function (v) { return parseFloat(v); });
        if (parts.length === 4 && parts[3] < 0.5) return undefined;
        return (0.299 * parts[0] + 0.587 * parts[1] + 0.114 * parts[2]) / 255;
      }
      var hex = m[2] || m[3];
      if (hex.length === 3) hex = hex.split('').map(function (c) { return c + c; }).join('');
      var r = parseInt(hex.slice(0, 2), 16), g = parseInt(hex.slice(2, 4), 16), b = parseInt(hex.slice(4, 6), 16);
      return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    }
    function bgImageFor(node, rect, x, y) {
      var bg = window.getComputedStyle(node).backgroundImage;
      if (!bg || bg === 'none' || bg.indexOf('url(') === -1) return undefined;
      var url = bg.slice(bg.indexOf('url(') + 4, bg.lastIndexOf(')')).replace(/^"|"$/g, '');
      var img = bgImageCache[url];
      if (!img) {
        img = bgImageCache[url] = new Image();
        img.src = url;
        return null;
      }
      if (!img.complete || !img.naturalWidth) return null;
      var size = window.getComputedStyle(node).backgroundSize || '';
      var fit = size.indexOf('cover') >= 0 ? 'cover' : (size.indexOf('contain') >= 0 ? 'contain' : 'fill');
      return avgFromMedia(img, img.naturalWidth, img.naturalHeight, rect, x, y, fit);
    }
    function luminanceBehind(x, y) {
      // Evaluar cada capa visible en orden de pintura (la pila de
      // elementsFromPoint), usando SOLO el fondo propio de cada elemento
      // (y sus pseudo-elementos). No heredar fondos de ancestros: un
      // contenedor transparente intermedio devolveria un color lejano
      // en vez de la imagen que realmente esta debajo de ese punto.
      var stack = document.elementsFromPoint(x, y);
      for (var s = 0; s < stack.length; s++) {
        var el = stack[s];
        if (el.closest && (el.closest('header') || el.closest('.apg-transition') ||
            el.closest('#magic-cursor') || el.closest('.preloader-wrap'))) continue;
        if (!el.getBoundingClientRect) continue;
        var rect = el.getBoundingClientRect();
        if (!rect.width || !rect.height) continue;
        var cs = window.getComputedStyle(el);
        var grad = gradientLuminance(window.getComputedStyle(el, '::after').backgroundImage);
        if (grad === undefined) grad = gradientLuminance(window.getComputedStyle(el, '::before').backgroundImage);
        if (grad === undefined) grad = gradientLuminance(cs.backgroundImage);
        if (grad !== undefined) return grad;
        if (el.tagName === 'IMG' && el.naturalWidth) {
          var v = avgFromMedia(el, el.naturalWidth, el.naturalHeight, rect, x, y, cs.objectFit);
          if (v !== null) return v;
        }
        if (el.tagName === 'VIDEO' && el.readyState >= 2 && el.videoWidth) {
          var v2 = avgFromMedia(el, el.videoWidth, el.videoHeight, rect, x, y, cs.objectFit);
          if (v2 !== null) return v2;
        }
        var bgv = bgImageFor(el, rect, x, y);
        if (bgv !== undefined) return bgv;
        var lum = parseColor(cs.backgroundColor);
        if (lum !== null) return lum;
      }
      return null;
    }
    function headerSamplePoints() {
      var pts = [];
      var targets = document.querySelectorAll(
        '#logo a, #menu-primary-menu a, #burger-wrapper, .quickmenu .button-text');
      targets.forEach(function (el) {
        var r = el.getBoundingClientRect();
        if (r.width > 4 && r.bottom > 0 && r.top < window.innerHeight * 0.4) {
          pts.push({
            x: Math.max(6, Math.min(window.innerWidth - 6, r.left + r.width / 2)),
            y: Math.max(6, Math.min(window.innerHeight - 6, r.top + r.height / 2))
          });
        }
      });
      return pts;
    }
    function updateHeaderContrast() {
      var pts = headerSamplePoints();
      if (!pts.length) return;
      var sum = 0, n = 0, vals = [];
      for (var i = 0; i < pts.length; i++) {
        var v = luminanceBehind(pts[i].x, pts[i].y);
        if (v !== null) { sum += v; n++; vals.push(Math.round(v * 100) / 100); }
      }
      if (!n) return;
      var avg = sum / n;
      var want = headerDarkText ? avg > 0.5 : avg > 0.62;
      if (want !== headerDarkText) {
        headerDarkText = want;
        headerEl.classList.toggle('apg-on-light', want);
      }
    }
    var lastSampleAt = 0;
    window.setInterval(function () {
      var sc = document.querySelector('.scroll-content');
      var cur = sc ? window.getComputedStyle(sc).transform : String(window.scrollY);
      var now = Date.now();
      if (cur !== lastScrollTop || now - lastSampleAt > 2000) {
        lastScrollTop = cur;
        lastSampleAt = now;
        updateHeaderContrast();
      }
    }, 450);
    window.addEventListener('resize', updateHeaderContrast);
    window.addEventListener('load', updateHeaderContrast);
    window.setTimeout(updateHeaderContrast, 600);
  }

  var form = document.getElementById('apolograma-contact-form');
  if (!form) return;

  var output = form.querySelector('.wpcf7-response-output');
  var email = form.getAttribute('data-email') || 'contacto@apolograma.com';

  function say(message, kind, html) {
    if (!output) return;
    output.className = 'wpcf7-response-output is-visible is-' + kind;
    output.setAttribute('aria-hidden', 'false');
    if (html) output.innerHTML = message;
    else output.textContent = message;
  }

  function clear() {
    if (!output) return;
    output.className = 'wpcf7-response-output';
    output.setAttribute('aria-hidden', 'true');
    output.textContent = '';
  }

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    clear();

    if (!form.checkValidity()) {
      form.reportValidity();
      say('Por favor revisa los campos marcados.', 'error');
      return;
    }

    var data = {
      name: (form.querySelector('[name="your-name"]') || {}).value || '',
      email: (form.querySelector('[name="your-email"]') || {}).value || '',
      message: (form.querySelector('[name="your-message"]') || {}).value || ''
    };

    // 100% local: el mensaje se copia al portapapeles para pegarlo en un correo.
    var text =
      'Asunto: Nuevo mensaje desde apolograma.com\n\n' +
      data.message + '\n\n—\nNombre: ' + data.name + '\nEmail: ' + data.email;

    copyText(text).then(function () {
      form.reset();
      say('¡Gracias! Tu mensaje se copió al portapapeles: pégalo en un correo para ' + email + '.', 'success');
    }).catch(function () {
      say('Tu mensaje quedó listo en el formulario, pero no se pudo copiar. Escríbenos a ' + email + '.', 'error');
    });
  });

  /* Clear status when the visitor edits again */
  form.addEventListener('input', clear);
})();
