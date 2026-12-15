/* =====================================================================
   Apolograma — reemplazo de TweenMax/TweenLite/TimelineLite (sin GSAP).
   scripts.js del tema usa ~300 llamadas a la API de GSAP (to/set/fromTo/
   killTweensOf, timelines con labels, ticker, scrollTo/scrollTop).
   Este shim implementa ese subconjunto con requestAnimationFrame:
   interpola opacity, transforms (x/y/%, scale, rotationX/Y), colores,
   medidas CSS, scroll y propiedades directas, con onComplete/delay.
   Los easings del tema (Power*, Sine, Linear) se exponen como objetos
   con funciones propias para que las referencias no fallen.
   ===================================================================== */
(function (global) {
  'use strict';
  if (global.__apgTweenInstalled) return;
  global.__apgTweenInstalled = true;

  /* ---------------- easings ---------------- */
  function easeLinear(t) { return t; }
  function easeInCubic(t) { return t * t * t; }
  function easeOutCubic(t) { return 1 - Math.pow(1 - t, 3); }
  function easeInOutCubic(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
  function powerPack() {
    return {
      ease: easeOutCubic, easeOut: easeOutCubic, easeIn: easeInCubic, easeInOut: easeInOutCubic,
      easeNone: easeLinear
    };
  }
  global.Power0 = powerPack();
  global.Power1 = powerPack();
  global.Power2 = powerPack();
  global.Power3 = powerPack();
  global.Power4 = powerPack();
  global.Sine = powerPack();
  global.Back = powerPack();
  global.Linear = { ease: easeLinear, easeNone: easeLinear, easeOut: easeLinear, easeIn: easeLinear, easeInOut: easeLinear };

  function resolveEase(e) {
    if (e === easeLinear || e === global.Linear.easeNone) return easeLinear;
    if (e === easeInCubic) return easeInCubic;
    if (e === easeInOutCubic) return easeInOutCubic;
    return easeOutCubic;
  }

  /* ---------------- estado ---------------- */
  var activeTweens = [];
  var timelines = [];
  var tickListeners = [];
  var rafId = null;
  var apgElSeq = 0;

  var TRANSFORM_PROPS = { x: 1, y: 1, z: 1, xPercent: 1, yPercent: 1, scale: 1, scaleX: 1, scaleY: 1, rotation: 1, rotationX: 1, rotationY: 1 };
  var SKIP_PROPS = { ease: 1, delay: 1, duration: 1, onComplete: 1, onStart: 1, force3D: 1, paused: 1, repeat: 1, yoyo: 1, clearProps: 1, startAt: 1, overwrite: 1, immediateRender: 1 };
  var DIRECT_END = { visibility: 1, display: 1, position: 1, overflow: 1 };
  var DIRECT_START = { zIndex: 1, transformOrigin: 1, perspective: 1 };

  function ensureLoop() {
    if (!rafId) rafId = requestAnimationFrame(loop);
  }

  function loop(now) {
    rafId = null;
    var i, tl, tw;
    for (i = 0; i < tickListeners.length; i++) {
      try { tickListeners[i](now); } catch (e) { /* ticker del tema: nunca debe tumbar el loop */ }
    }
    for (i = timelines.length - 1; i >= 0; i--) {
      tl = timelines[i];
      if (tl._killed) { timelines.splice(i, 1); continue; }
      tl._tick(now);
      if (tl._done) timelines.splice(i, 1);
    }
    for (i = activeTweens.length - 1; i >= 0; i--) {
      tw = activeTweens[i];
      if (tw._killed) { activeTweens.splice(i, 1); continue; }
      tw._render(now);
      if (tw._done) activeTweens.splice(i, 1);
    }
    if (activeTweens.length || timelines.length || tickListeners.length) {
      rafId = requestAnimationFrame(loop);
    }
  }

  /* ---------------- targets ---------------- */
  function resolveTargets(target) {
    if (!target) return [];
    if (typeof target === 'string') {
      try { return Array.prototype.slice.call(document.querySelectorAll(target)); }
      catch (e) { return []; }
    }
    if (target.nodeType === 1) return [target];
    if (typeof target === 'object') {
      if (target.jquery && typeof target.toArray === 'function') return target.toArray();
      if (typeof target.length === 'number' && !('offset' in target)) {
        return Array.prototype.slice.call(target);
      }
      return [target];
    }
    return [];
  }

  function isElement(t) { return !!(t && t.nodeType === 1); }

  /* ---------------- transform state ---------------- */
  function initialTransformState(el) {
    var st = { x: 0, y: 0, z: 0, xPercent: 0, yPercent: 0, scale: 1, scaleX: 1, scaleY: 1, rotation: 0, rotationX: 0, rotationY: 0 };
    try {
      var cs = getComputedStyle(el);
      var tr = cs.transform;
      if (tr && tr !== 'none' && typeof DOMMatrixReadOnly !== 'undefined') {
        var m = new DOMMatrixReadOnly(tr);
        st.x = m.e || 0;
        st.y = m.f || 0;
        if (m.a) st.scaleX = m.a;
        if (m.d) st.scaleY = m.d;
        st.scale = st.scaleX;
        if (m.b || m.a) {
          var rot = Math.atan2(m.b, m.a) * 180 / Math.PI;
          if (isFinite(rot)) st.rotation = rot;
        }
      }
    } catch (e) { /* sin transform legible: estado neutro */ }
    return st;
  }

  function getState(el) {
    if (!el.__apgTs) el.__apgTs = initialTransformState(el);
    return el.__apgTs;
  }

  function applyTransform(el) {
    var st = getState(el);
    var parts = [];
    parts.push('translate3d(' + st.x + 'px,' + st.y + 'px,' + (st.z || 0) + 'px)');
    if (st.xPercent || st.yPercent) {
      parts.push('translate(' + (st.xPercent || 0) + '%,' + (st.yPercent || 0) + '%)');
    }
    if (st.rotationX) parts.push('rotateX(' + st.rotationX + 'deg)');
    if (st.rotationY) parts.push('rotateY(' + st.rotationY + 'deg)');
    if (st.rotation) parts.push('rotate(' + st.rotation + 'deg)');
    var sx = (st.scaleX != null ? st.scaleX : 1);
    var sy = (st.scaleY != null ? st.scaleY : sx);
    if (sx !== 1 || sy !== 1) parts.push('scale(' + sx + ',' + sy + ')');
    el.style.transform = parts.join(' ');
  }

  /* ---------------- colores ---------------- */
  function parseColor(v) {
    if (v == null) return [0, 0, 0, 1];
    v = String(v).trim();
    if (v.charAt(0) === '#') {
      var hex = v.slice(1);
      if (hex.length === 3) hex = hex.charAt(0) + hex.charAt(0) + hex.charAt(1) + hex.charAt(1) + hex.charAt(2) + hex.charAt(2);
      if (hex.length >= 6) {
        return [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16), 1];
      }
      return [0, 0, 0, 1];
    }
    var m = v.match(/rgba?\(([^)]+)\)/);
    if (m) {
      var parts = m[1].split(',');
      return [
        parseFloat(parts[0]) || 0,
        parseFloat(parts[1]) || 0,
        parseFloat(parts[2]) || 0,
        parts.length > 3 ? parseFloat(parts[3]) : 1
      ];
    }
    return [0, 0, 0, 1];
  }

  /* ---------------- scroll ---------------- */
  function isScrollbarInstance(t) {
    return !!t && t !== global && !isElement(t) && typeof t === 'object' &&
      t.offset && typeof t.scrollTo === 'function' && 'limit' in t;
  }
  function getScrollVal(t) {
    if (t === global || t === document || t === document.documentElement || t === document.body) {
      return global.pageYOffset || document.documentElement.scrollTop || 0;
    }
    if (isScrollbarInstance(t)) return t.offset.y || 0;
    if (isElement(t)) return t.scrollTop || 0;
    if (t && typeof t === 'object' && typeof t.scrollTop === 'number') return t.scrollTop;
    return 0;
  }
  function setScrollVal(t, v) {
    if (t === global || t === document || t === document.documentElement || t === document.body) {
      global.scrollTo(0, v);
      return;
    }
    if (isScrollbarInstance(t)) {
      try { t.scrollTo(t.offset.x || 0, v); } catch (e) { t.scrollTop = v; }
      return;
    }
    if (isElement(t)) { t.scrollTop = v; return; }
    if (t && typeof t === 'object') {
      try { t.scrollTop = v; } catch (e) { /* instancia sin setter */ }
    }
  }

  /* ---------------- helpers de valor ---------------- */
  function num(v, dflt) {
    var n = parseFloat(v);
    return isFinite(n) ? n : (dflt || 0);
  }
  function unitOf(v, dflt) {
    if (typeof v === 'string') {
      var m = v.match(/([a-z%]+)\s*$/i);
      if (m) return m[1];
    }
    return dflt || 'px';
  }
  function transformKey(prop, endVal) {
    if (typeof endVal === 'string' && /%$/.test(endVal.trim())) {
      if (prop === 'x') return 'xPercent';
      if (prop === 'y') return 'yPercent';
    }
    return prop;
  }

  /* ---------------- Tween ---------------- */
  function Tween(targets, duration, vars, fromVars) {
    this.targets = resolveTargets(targets);
    this.duration = Math.max(0, (duration || 0) * 1000);
    this.vars = vars || {};
    this.fromVars = fromVars || null;
    this.delay = (this.vars.delay || 0) * 1000;
    this._offsetMs = 0;
    this._startTime = null;
    this._started = false;
    this._done = false;
    this._killed = false;
    this._items = [];
    this._paused = !!this.vars.paused;
  }

  Tween.prototype.play = function () {
    this._paused = false;
    if (activeTweens.indexOf(this) === -1) activeTweens.push(this);
    ensureLoop();
    return this;
  };
  Tween.prototype.pause = function () { this._paused = true; return this; };
  Tween.prototype.kill = function () { this._killed = true; return this; };

  Tween.prototype._applyInstantVars = function (iv, target) {
    if (!iv || !isElement(target)) return;
    var st = getState(target);
    var touched = false;
    for (var k in iv) {
      if (SKIP_PROPS[k]) continue;
      if (TRANSFORM_PROPS[k]) {
        var key = transformKey(k, iv[k]);
        var val = num(iv[k]);
        if (key === 'scale') { st.scale = val; st.scaleX = val; st.scaleY = val; }
        else st[key] = val;
        touched = true;
      } else if (k === 'opacity') {
        target.style.opacity = num(iv[k]);
      } else if (k === 'transformOrigin') {
        target.style.transformOrigin = iv[k];
      } else if (k === 'perspective') {
        target.style.perspective = typeof iv[k] === 'number' ? iv[k] + 'px' : iv[k];
      }
    }
    if (touched) applyTransform(target);
  };

  Tween.prototype._begin = function () {
    var self = this;
    var startOverride = this.vars.startAt || this.fromVars;

    this.targets.forEach(function (target) {
      if (startOverride) self._applyInstantVars(startOverride, target);
      var isEl = isElement(target);
      var st = isEl ? getState(target) : null;

      // Propiedades directas al inicio (zIndex, origin, perspective).
      if (isEl) {
        for (var dk in self.vars) {
          if (DIRECT_START[dk]) {
            if (dk === 'zIndex') target.style.zIndex = self.vars[dk];
            else if (dk === 'transformOrigin') target.style.transformOrigin = self.vars[dk];
            else if (dk === 'perspective') target.style.perspective = typeof self.vars[dk] === 'number' ? self.vars[dk] + 'px' : self.vars[dk];
          }
        }
      }

      for (var prop in self.vars) {
        if (SKIP_PROPS[prop] || DIRECT_START[prop]) continue;
        var endVal = self.vars[prop];

        if (prop === 'scrollTo' || prop === 'scrollTop') {
          var dest = (endVal && typeof endVal === 'object') ? num(endVal.y) : num(endVal);
          self._items.push({ target: target, kind: 'scroll', from: getScrollVal(target), to: dest });
          continue;
        }

        if (TRANSFORM_PROPS[prop] && isEl) {
          var tKey = transformKey(prop, endVal);
          self._items.push({ target: target, kind: 'transform', key: tKey, prop: prop, from: num(st[tKey]), to: num(endVal) });
          continue;
        }

        if (prop === 'opacity') {
          var curOp = isEl ? num(getComputedStyle(target).opacity, 1) : num(target.opacity, 1);
          self._items.push({ target: target, kind: isEl ? 'style' : 'plain', prop: prop, from: curOp, to: num(endVal), unit: '' });
          continue;
        }

        if (prop === 'backgroundColor' || prop === 'color') {
          if (isEl) {
            var cs = getComputedStyle(target);
            self._items.push({
              target: target, kind: 'color', prop: prop,
              from: parseColor(cs[prop]), to: parseColor(endVal)
            });
          }
          continue;
        }

        if (DIRECT_END[prop]) {
          self._items.push({ target: target, kind: 'directEnd', prop: prop, to: endVal });
          continue;
        }

        if (isEl) {
          var unit = unitOf(endVal, 'px');
          var curCss = num(getComputedStyle(target)[prop]);
          self._items.push({ target: target, kind: 'style', prop: prop, from: curCss, to: num(endVal), unit: unit });
        } else if (target && typeof target === 'object') {
          if (typeof endVal === 'number' || (typeof endVal === 'string' && /^[-0-9.]/.test(endVal))) {
            self._items.push({ target: target, kind: 'plain', prop: prop, from: num(target[prop]), to: num(endVal), unit: unitOf(endVal, '') });
          } else {
            self._items.push({ target: target, kind: 'directEnd', prop: prop, to: endVal });
          }
        }
      }
    });

    // Overwrite: quitar props solapadas de otros tweens sobre el mismo target.
    activeTweens.forEach(function (other) {
      if (other === self || other._killed || !other._started) return;
      other._items = other._items.filter(function (it) {
        var clash = self._items.some(function (mine) {
          return mine.target === it.target &&
            ((mine.kind === 'transform' && it.kind === 'transform' && mine.key === it.key) ||
             (mine.kind === it.kind && mine.prop && mine.prop === it.prop));
        });
        return !clash;
      });
      if (!other._items.length) other._killed = true;
    });

    if (typeof this.vars.onStart === 'function') {
      try { this.vars.onStart.call(this); } catch (e) { /* callback del tema */ }
    }
  };

  Tween.prototype._apply = function (p, isFinal) {
    var touched = {};
    for (var i = 0; i < this._items.length; i++) {
      var it = this._items[i];
      var t = it.target;
      switch (it.kind) {
        case 'transform': {
          var st = getState(t);
          var v = it.from + (it.to - it.from) * p;
          if (it.key === 'scale') { st.scale = v; st.scaleX = v; st.scaleY = v; }
          else st[it.key] = v;
          if (!t.__apgId) t.__apgId = ++apgElSeq;
          touched[t.__apgId] = t;
          break;
        }
        case 'style':
          if (isElement(t)) t.style[it.prop] = (it.from + (it.to - it.from) * p) + (it.unit || '');
          else t[it.prop] = it.from + (it.to - it.from) * p;
          break;
        case 'plain':
          t[it.prop] = it.from + (it.to - it.from) * p;
          break;
        case 'color': {
          var c = it.from.map(function (f, idx) { return f + (it.to[idx] - f) * p; });
          t.style[it.prop] = 'rgba(' + Math.round(c[0]) + ',' + Math.round(c[1]) + ',' + Math.round(c[2]) + ',' + c[3] + ')';
          break;
        }
        case 'scroll':
          setScrollVal(t, it.from + (it.to - it.from) * p);
          break;
        case 'directEnd':
          if (isFinal) {
            if (isElement(t)) { try { t.style[it.prop] = it.to; } catch (e) { /* noop */ } }
            else { try { t[it.prop] = it.to; } catch (e) { /* noop */ } }
          }
          break;
      }
    }
    for (var id in touched) applyTransform(touched[id]);
  };

  Tween.prototype._render = function (now) {
    if (this._paused || this._killed) return;
    if (this._startTime === null) this._startTime = now + this.delay + (this._offsetMs || 0);
    if (now < this._startTime) return;
    if (!this._started) { this._started = true; this._begin(); }
    var p = this.duration === 0 ? 1 : Math.min(1, (now - this._startTime) / this.duration);
    var e = resolveEase(this.vars.ease)(p);
    this._apply(e, p >= 1);
    if (p >= 1) {
      this._done = true;
      if (typeof this.vars.onComplete === 'function' && !this._completeCalled) {
        this._completeCalled = true;
        try { this.vars.onComplete.call(this); } catch (err) { /* callback del tema */ }
      }
    }
  };

  /* ---------------- Timeline ---------------- */
  function Timeline(vars) {
    this.vars = vars || {};
    this._tweens = [];
    this._callbacks = [];
    this.labels = {};
    this._startedTl = false;
    this._done = false;
    this._killed = false;
    this._base = null;
    this._durationMs = 0;
    timelines.push(this);
    ensureLoop();
  }

  Timeline.prototype._endSec = function () {
    var end = 0;
    this._tweens.forEach(function (tw) {
      var e = (tw._offsetMs || 0) / 1000 + tw.delay / 1000 + tw.duration / 1000;
      if (e > end) end = e;
    });
    return end;
  };

  Timeline.prototype.add = function (child, position) {
    var posSec;
    if (typeof position === 'number') posSec = position;
    else if (typeof position === 'string') posSec = (position in this.labels) ? this.labels[position] : 0;
    else posSec = this._endSec();

    if (typeof child === 'string') {
      this.labels[child] = posSec;
      return this;
    }
    if (typeof child === 'function') {
      this._callbacks.push({ fn: child, atMs: posSec * 1000, fired: false });
      return this;
    }
    if (child instanceof Tween) {
      child._offsetMs = posSec * 1000;
      this._tweens.push(child);
      if (this._startedTl && this._base !== null) {
        child._startTime = this._base + child._offsetMs + child.delay;
        if (activeTweens.indexOf(child) === -1) activeTweens.push(child);
        ensureLoop();
      }
      return this;
    }
    return this;
  };

  Timeline.prototype.to = function (target, duration, vars, position) {
    return this.add(new Tween(target, duration, vars), position);
  };
  Timeline.prototype.set = function (target, vars, position) {
    return this.add(new Tween(target, 0, vars), position);
  };
  Timeline.prototype.fromTo = function (target, duration, fromVars, toVars, position) {
    return this.add(new Tween(target, duration, toVars, fromVars), position);
  };
  Timeline.prototype.play = function () { ensureLoop(); return this; };
  Timeline.prototype.kill = function () {
    this._killed = true;
    this._tweens.forEach(function (tw) { tw._killed = true; });
    return this;
  };

  Timeline.prototype._tick = function (now) {
    if (this._killed || this._done) return;
    if (!this._startedTl) {
      this._startedTl = true;
      this._base = now;
      if (typeof this.vars.onStart === 'function') {
        try { this.vars.onStart.call(this); } catch (e) { /* callback del tema */ }
      }
      var self = this;
      this._durationMs = this._endSec() * 1000;
      this._callbacks.forEach(function (cb) { cb.atMs = self._base + cb.atMs; });
      this._tweens.forEach(function (tw) {
        if (tw._killed) return;
        tw._startTime = self._base + (tw._offsetMs || 0) + tw.delay;
        if (activeTweens.indexOf(tw) === -1) activeTweens.push(tw);
      });
      ensureLoop();
    }
    for (var i = 0; i < this._callbacks.length; i++) {
      var cb = this._callbacks[i];
      if (!cb.fired && now >= cb.atMs) {
        cb.fired = true;
        try { cb.fn.call(this); } catch (e) { /* callback del tema */ }
      }
    }
    var allDone = this._tweens.every(function (tw) { return tw._done || tw._killed; });
    if (allDone && this._startedTl) {
      // Dar un frame de margen por si hay tweens de duracion 0 recien agregados.
      if (now >= this._base + this._durationMs) {
        this._done = true;
        if (typeof this.vars.onComplete === 'function') {
          try { this.vars.onComplete.call(this); } catch (e) { /* callback del tema */ }
        }
      }
    }
  };

  /* ---------------- API publica ---------------- */
  function TweenMaxCtor(target, duration, vars) {
    return new Tween(target, duration, vars);
  }
  TweenMaxCtor.to = function (target, duration, vars) {
    var tw = new Tween(target, duration, vars);
    tw.play();
    return tw;
  };
  TweenMaxCtor.fromTo = function (target, duration, fromVars, toVars) {
    var tw = new Tween(target, duration, toVars, fromVars);
    tw.play();
    return tw;
  };
  TweenMaxCtor.set = function (target, vars) {
    var tw = new Tween(target, 0, vars);
    tw._started = true;
    tw._begin();
    tw._apply(1, true);
    tw._done = true;
    return tw;
  };
  TweenMaxCtor.killTweensOf = function (target) {
    var list = resolveTargets(target);
    activeTweens.forEach(function (tw) {
      if (tw.targets.some(function (t) { return list.indexOf(t) !== -1; })) tw._killed = true;
    });
    timelines.forEach(function (tl) {
      tl._tweens.forEach(function (tw) {
        if (tw.targets.some(function (t) { return list.indexOf(t) !== -1; })) tw._killed = true;
      });
    });
  };
  TweenMaxCtor.killAll = function () {
    activeTweens.forEach(function (tw) { tw._killed = true; });
  };

  function TweenLiteCtor(target, duration, vars) {
    return new Tween(target, duration, vars);
  }
  TweenLiteCtor.to = TweenMaxCtor.to;
  TweenLiteCtor.fromTo = TweenMaxCtor.fromTo;
  TweenLiteCtor.set = TweenMaxCtor.set;
  TweenLiteCtor.killTweensOf = TweenMaxCtor.killTweensOf;
  TweenLiteCtor.ticker = {
    addEventListener: function (type, fn) {
      if (type === 'tick' && typeof fn === 'function') {
        tickListeners.push(fn);
        ensureLoop();
      }
    },
    removeEventListener: function (type, fn) {
      var i = tickListeners.indexOf(fn);
      if (i !== -1) tickListeners.splice(i, 1);
    }
  };

  global.TweenMax = TweenMaxCtor;
  global.TweenLite = TweenLiteCtor;
  global.TimelineLite = Timeline;
  global.TimelineMax = Timeline;
  global.__apgTweenApi = { Tween: Tween, Timeline: Timeline };
})(window);

jQuery(function ($) {

	$(document).ready(function() {
	
		"use strict";
		
		PageLoad();
		FirstLoad();
		QuickMenu();
		Portfolio();	
		Sliders();	
		Showcase();
		ShowcaseCarousel();
		if( (typeof ClapatHervinThemeOptions != 'undefined') && (ClapatHervinThemeOptions.enable_ajax == "1") ){
			AjaxLoad();
		} else {
			PageLoadNoAjax();
		}
		Blog();	
		Shortcodes();
		JustifiedGrid();
		Lightbox();
		PlayVideo();
		InitContactMap();
		
	});


/*--------------------------------------------------
Function Page Load
---------------------------------------------------*/

	function PageLoad() {	
		
		if ($('#page-content').hasClass("light-content")) {
			$('.preloader-wrap').addClass('light-content');			
		}
		
		$('body').removeClass('hidden');

		// Apolograma (limpieza): sin preloader del tema ni waitForImages,
		// revelar de inmediato. site.css fuerza la visibilidad final de
		// #main / hero / showcase; aqui solo quedan el header y los videos.
		if (!$.fn.waitForImages || !$('.preloader-wrap').length) {
			$('body').addClass('header-visible').removeClass('hidden-ball');
			$('#showcase-holder').removeClass('disabled');
			if ($('#hero-bg-image').hasClass("light-content")) {
				$('#hero-caption').addClass('light-content');
				$('#header-container').addClass('light-content');
			}
			$('#hero-bg-wrapper').find('video').each(function() {
				var v = $(this).get(0);
				if (v && v.play) { var p = v.play(); if (p && p.catch) p.catch(function(){}); }
			});
			return;
		}

		var width = 100,
			perfData = window.performance.timing, 
			EstimatedTime = -(perfData.loadEventEnd - perfData.navigationStart),
			time = ((EstimatedTime/1000)%50) * 50
			
		// Loadbar Animation
		$(".loadbar").animate({
			width: width + "%"
		}, time / 0.7 );	
		
		
		// Percentage Increment Animation
		var PercentageID = $("#precent"),
				start = 0,
				end = 100,
				durataion = time + 400;
				animateValue(PercentageID, start, end, durataion);
				
		function animateValue(id, start, end, duration) {
		  
			var range = end - start,
			  current = start,
			  increment = end > start? 1 : -1,
			  stepTime = Math.abs(Math.floor(duration / range)),
			  obj = $(id);
			
			var timer = setInterval(function() {
				current += increment;
				$(obj).text(current);
			  //obj.innerHTML = current;
				if (current == end) {
					clearInterval(timer);
				}
			}, stepTime);
		}
		
		// Fading Out Loadbar on Finised
		setTimeout(function(){
			$('.loadbar').append('<span class="hold-progress-bar"></span>');
			
			TweenMax.to($('.hold-progress-bar'), 1, {force3D:true,width:'100%', delay:1, ease:Power2.easeOut, onComplete:function(){  //modified time
				TweenMax.set($(".trackbar"), {visibility:'hidden', opacity:0});
				$('body').waitForImages({
						finished: function() {
							
							TweenMax.to($(".percentage"),0.5, {force3D:true, opacity:0, y:-30, delay:0, ease:Power1.easeInOut});
							TweenMax.to($(".headphones, .headphones-text"),0.3, {force3D:true, opacity:0, y:-50, delay:0.2, ease:Power2.easeOut});
							TweenMax.to($(".preloader-wrap"),0.7, {force3D:true, yPercent: -101, delay:0.6, ease:Power2.easeInOut});
							TweenMax.set($(".preloader-wrap"), {visibility:'hidden', delay:1.4, opacity:0});
							
							setTimeout(function(){
							
								$('body').waitForImages({
									finished: function() {
										TweenMax.to($("#header-container, .header-middle, #footer-container"), 1, {force3D:true, opacity:1, delay:0, ease:Power2.easeOut}); //modified time
										$('body').removeClass('hidden-ball');		
									},
									waitForAll: true
								});
								
								if( $('.hero-video-wrapper').length > 0 ){
									$('#hero-bg-wrapper').find('video').each(function() {
										$(this).get(0).play();
									}); 
								}
								
								TweenMax.to($("#main"), 0, {force3D:true, opacity:1, delay:0, ease:Power2.easeOut});//modified time
								if( $('#hero').hasClass("has-image")) {	
									TweenMax.to($("#hero-bg-image"), 1, {force3D:true, scale:1.05 , opacity:1, delay:0.2, ease:Power2.easeOut});
									TweenMax.to($(".hero-title"), 0.4, {force3D:true, y: 10, opacity:1, delay:0.9, ease:Power2.easeOut});
									TweenMax.to($(".hero-subtitle"), 0.4, {force3D:true, y:10, opacity:1, delay:0.95, ease:Power2.easeOut});
									TweenMax.to($(".hb-left"), 0.4, {force3D:true, y:0, opacity:1, delay:1.1, ease:Power2.easeOut, onComplete:function(){
										$('.hb-left').addClass('enable');
									}});
									TweenMax.to($(".hb-right"), 0.4, {force3D:true, y:0, opacity:1, delay:1.2, ease:Power2.easeOut});									
									TweenMax.to($("#main-page-content"), 0.4, {force3D:true, opacity:1, y:0, delay:1.15, ease:Power2.easeOut});
								} else {
									TweenMax.to($(".hero-title"), 0.4, {force3D:true, y: 10, opacity:1, delay:0.9, ease:Power2.easeOut});
									TweenMax.to($(".hero-subtitle"), 0.4, {force3D:true, y: 10, opacity:1, delay:0.95, ease:Power2.easeOut});									
									TweenMax.to($("#main-page-content"), 0.4, {force3D:true, opacity:1, y:0, delay:1, ease:Power2.easeOut});							
								}								
								
								//Blog Appear
								TweenMax.to($("#blog-content"), 0.4, {force3D:true, opacity:1, y:0, delay:1.05, ease:Power2.easeOut});
								TweenMax.to($(".post-article-wrap"), 0.4, {force3D:true, y: 0, opacity:1, delay:0.7, ease:Power2.easeOut});
								TweenMax.to($("#post-content, #post .post-image, .post-meta-data, .post-navigation, .post-comments, .post-form"), 0.4, {force3D:true, opacity:1, y:0, delay:0.75, ease:Power2.easeOut});
								TweenMax.to($("#blog-navigation, #sidebar"), 1, {force3D:true, opacity:1, ease:Power2.easeOut});
								
								
								
								if ($('#hero-bg-image').hasClass("light-content")) {
									$('#hero-caption').addClass('light-content');
									setTimeout(function(){
										$('#magic-cursor').addClass('light-content');
									} , 700 );			
									setTimeout(function(){
										$('#header-container').addClass('light-content');
									} , 600 );
								}
								
								// Fading In Showcase elements on Finised
								TweenMax.set($("#showcase-holder"), {opacity:0, scale:1.05});								
								TweenMax.to($("#showcase-holder"), 0.4, {force3D:true, opacity:1, scale:1, delay:0.8, ease:Power2.easeOut});
								
								TweenMax.set($('.stroked .swiper-pagination-bullet-active').prev().find('.title'), {opacity:0, y:-120});
								TweenMax.set($('.no-stroked .swiper-pagination-bullet-active').find('.title'), {opacity:0, y:60});
								TweenMax.set($('.stroked .swiper-pagination-bullet-active').find('.title'), {opacity:0, y:60});
								TweenMax.set($('.stroked .swiper-pagination-bullet-active').next().find('.title'), {opacity:0, y:240});
								
								var slidertitleheight = $(".title").height()
								
								TweenMax.to($('.stroked .swiper-pagination-bullet-active').prev().find('.title'), 0.5, {force3D:true, opacity:0.3, y:-slidertitleheight, delay:0.8, ease:Power2.easeOut});
								TweenMax.to($('.no-stroked .swiper-pagination-bullet-active').find('.title'), 0.5, {force3D:true, opacity:1, y:0, delay:0.9, ease:Power2.easeOut});
								TweenMax.to($('.stroked .swiper-pagination-bullet-active').find('.title'), 0.5, {force3D:true, opacity:0.3, y:0, delay:0.9, ease:Power2.easeOut});
								TweenMax.to($('.stroked .swiper-pagination-bullet-active').next().find('.title'), 0.5, {force3D:true, opacity:0.3, y:slidertitleheight, delay:1, ease:Power2.easeOut});
								
								TweenMax.set($('.swiper-slide-active').find('.title'), {y:slidertitleheight});
								TweenMax.set($('.swiper-slide-active').find('.subtitle'), {y:40});
								
								
								TweenMax.to($('.swiper-slide-active').find('.title'), 0.8, {force3D:true, y:0, delay:0.8, ease:Power2.easeOut});
								TweenMax.to($('.swiper-slide-active').find('.subtitle'), 0.7, {force3D:true, y:0, delay:0.9, ease:Power2.easeOut});
								
								
								
								// Fading In Small Carousel elements on Finised
								var tlCarousel = new TimelineLite();
								tlCarousel.set($("#showcase-carousel .swiper-slide"), {x: 300, opacity:0});
								$("#showcase-carousel .swiper-slide").each(function(index, element) {
									tlCarousel.to(element, 1.4, {x:0, opacity:1, delay:0.9, ease:Power3.easeOut}, index * 0.1)
								});
								// Fading In Large Carousel elements on Finised
								var tlCarousel = new TimelineLite();
								tlCarousel.set($("#large-showcase-carousel .swiper-slide"), {x: 300, opacity:0});
								$("#large-showcase-carousel .swiper-slide").each(function(index, element) {
									tlCarousel.to(element, 1.4, {x:0, opacity:1, delay:0.9, ease:Power3.easeOut}, index * 0.1)
								});
								TweenMax.set($(".swiper-scrollbar"), {scaleX: 0,});
								TweenMax.to($(".swiper-scrollbar"), 1.2, {force3D:true, scaleX: 1, delay:0.9, ease:Power2.easeOut});			
									
								setTimeout( function(){	
									$('body').removeClass("load-project-page").removeClass("load-project-page-carousel");
								} , 600 );
								
								setTimeout( function(){	
									$('body').removeClass("load-next-project");
									$('body').addClass("header-visible");
									$('#showcase-holder').removeClass("disabled");
								} , 1600 );
								
								setTimeout( function(){	
									$('body').removeClass("show-loader")
								} , 800 );	
								
							} , 100 );
						},
					waitForAll: true
				});
				
			}});
	  
		}, time);
		
		
		
	}// End Page Load
		


/*--------------------------------------------------
Function First Load
---------------------------------------------------*/	

	function FirstLoad() {	
		
		
		if ($("body").hasClass("smooth-scroll")) {
			var elem = document.querySelector("#content-scroll");
			var scrollbar = Scrollbar.init(elem,
			{
				renderByPixels: true,
				damping:0.05
			});
			window.smooth_scrollbar = scrollbar;
		}
		
		$("html,body").animate({scrollTop: 0}, 1);
		
		if ($("#page-content").hasClass("light-content")) {
			$("main, nav").css('background-color', '#141414');
			$('#magic-cursor').addClass('light-content');
			if( $('#hero').length > 0 ){						
				if( $('#hero').hasClass("has-image")) {	
					$("header").css('background-color', 'transparent');
				} else {
					$("header").css('background-color', 'transparent');
				}
			} else {
				$("header").css('background-color', 'transparent');
			}
		} else {
			$("main").css('background-color', '#fff');
			$("nav").css('background-color', '#141414');
			$('#magic-cursor').removeClass('light-content');
			if( $('#hero').length > 0 ){	
				if( $('#hero').hasClass("has-image")) {	
					$("header").css('background-color', 'transparent');
				} else {
					$("header").css('background-color', '#fff');
				}
			} else {
				$("header").css('background-color', 'transparent');
			}
		}
		
		$('.section-image').each(function() {
			if ($(this).closest('#showcase-slider').length) return;
			var image = $(this).data('src');	
			$(this).css({'background-image': 'url(' + image + ')'});
		});
		
		$('.item').each(function() {
			var image = $(this).find('.item-image').data('src');	
			$(this).find('.item-image').css({'background-image': 'url(' + image + ')'});
		});
		
		if (typeof ClapatHervinThemeOptions !== 'undefined' && ClapatHervinThemeOptions.enable_ajax === '1') {
			$('.thumb-page').each(function() {
				var image = $(this).data('src');	
				$(this).css({'background-image': 'url(' + image + ')'});
			});
		}
		
		$('.video-cover').each(function() {
			var image = $(this).data('src');	
			$(this).css({'background-image': 'url(' + image + ')'});
		});
		
		//Load Default Page
		$('a.ajax-link').on('click', function() {
			$("body").addClass("show-loader");	
			$(".flexnav").removeClass("flexnav-show");
			$('#menu-burger').removeClass("open");
			var tlMenu = new TimelineLite();
			$(".fullscreen-menu .menu-timeline").each(function(index, element) {
				tlMenu.to(element, 0.25, {y:-30, opacity:0, ease:Power2.easeIn}, index * 0.03)
			});	
			TweenMax.to('#ball', 0.3,{borderWidth:"2px",scale:1,backgroundColor:"rgba(0, 0, 0, 0)",opacity:1});
			if( $('#showcase-holder').length > 0 ){
				TweenMax.to($(".swiper-pagination-bullet .title"), 0.4, {force3D:true, opacity:0, ease:Power2.easeOut});
				TweenMax.to($("#main"), 0.3, {opacity:0, delay:0.2, ease:Power0.ease});
			} else {
				TweenMax.to($("#main, #blog, #hero"), 0.3, {opacity:0, delay:0.1, ease:Power0.ease});
			}		
			TweenMax.to($("#footer-container, .header-middle"), 0.3, {opacity:0, ease:Power0.ease});
		});
		
		//Load Project from Showcase
		$('#showcase-slider a.title').on('click', function() {			
			$('#showcase-tilt').addClass('disabled');		
			TweenMax.to($(".showcase-captions-wrap.stroked, .header-middle, .title span"), 0.3, {force3D:true, opacity:0, delay:0, ease:Power2.easeOut});
			TweenMax.to($(".arrows-wrap"), 0.2, {force3D:true, opacity:0, delay:0, ease:Power2.easeOut});
			TweenMax.to($(".footer-middle"), 0.2, {force3D:true, opacity:0, delay:0.1, ease:Power2.easeOut});
			TweenMax.to($(".socials-wrap"), 0.2, {force3D:true, opacity:0, delay:0.15, ease:Power2.easeOut});
			TweenMax.to('#ball', 0.3,{borderWidth: '2px', delay:0.3, scale:1, opacity:1});
			$("body").addClass("load-project-page").addClass("show-loader");
		});
		
		//Load Project from Showcase Carousel
		$('#showcase-carousel-slider a.title').on('click', function() {
			$( "#ball" ).removeClass("hold");	
			TweenMax.to($("#showcase-carousel-slider .section-image"), 0.7, {force3D:true, scale:1.05, maxWidth: '100%', height:"100%", top:0, delay:0, ease:Power2.easeInOut});
			TweenMax.to($("#showcase-carousel-slider .img-mask"), 0.7, {force3D:true, padding:0, delay:0, ease:Power2.easeInOut});
			TweenMax.to($("#showcase-carousel-slider .title span"), 0.4, {force3D:true, opacity:0, delay:0, ease:Power2.easeOut});
			TweenMax.to($(".arrows-wrap"), 0.2, {force3D:true, opacity:0, delay:0, ease:Power2.easeOut});
			TweenMax.to($(".footer-middle"), 0.2, {force3D:true, opacity:0, delay:0.1, ease:Power2.easeOut});
			TweenMax.to($(".socials-wrap"), 0.2, {force3D:true, opacity:0, delay:0.15, ease:Power2.easeOut});
			TweenMax.to('#ball', 0.3,{borderWidth: '2px', delay:0.3, scale:1, opacity:1});
			$("body").addClass("load-project-page-carousel").addClass("show-loader");
		});
		
		
		//Load Page From Menu
		$('nav .ajax-link').on('click', function() {
			var tl = new TimelineLite();
			$(".menu-timeline").each(function(index, element) {
				tl.to(element, 0.25, {y:-80, opacity:0, ease:Power1.easeIn }, index * 0.05)
			});
		});
		
		$('#burger-wrapper').on('click', function() {
			$('#menu-burger, nav').toggleClass('open');			
			setTimeout( function(){			
				if ($('#menu-burger').hasClass("open")) {
					$('header').addClass('over-sidebar');
					if (!$('#page-content').hasClass("light-content")) {	
						$('#magic-cursor').addClass('light-content');
						$('#header-container').addClass('light-content');
					}
					//Fade In Navigation Lists
					var tlMenu = new TimelineLite();
					tlMenu.set($(".menu-timeline"), {y: 80, opacity:0});
					$(".menu-timeline").each(function(index, element) {
						tlMenu.to(element, 0.5, {y:0, opacity:1, delay:0.4, ease:Power2.easeOut}, index * 0.1)
					});
						
				} else {	
					//Fade Out Navigation Lists					
					var tlMenu = new TimelineLite();
					$(".menu-timeline").each(function(index, element) {
						tlMenu.to(element, 0.25, {y:-80, opacity:0, ease:Power2.easeIn}, index * 0.05)
					});
					if (!$('#page-content').hasClass("light-content")) {	
						setTimeout( function(){
							$('#magic-cursor').removeClass('light-content');
							$('#header-container').removeClass('light-content');
						} , 500 );
					}
					setTimeout( function(){
						$(".touch-button.active").trigger("click");
						$('header').removeClass('over-sidebar');
					} , 500 );
				}							
			} , 20 );
		});
		
		
		
		
		
		// Page  Navigation Events
		$('.next-ajax-link-page').on('click', function() {					
			$("body").addClass("load-next-page");
			$("body").addClass("show-loader");
			var pageheight = $(".scroll-content").height()
			if ($("body").hasClass("smooth-scroll")) {
				TweenMax.to(scrollbar, 0.5, {scrollTop :pageheight, ease:Power4.easeIn});
			} else {                    
                TweenMax.to(window, 0.5, {scrollTo :$("footer").offset().top, ease:Power4.easeIn});               
            }	
			TweenMax.to('#ball', 0.3,{borderWidth:"2px",scale:1,backgroundColor:"rgba(0, 0, 0, 0)",opacity:1});
			if ($('#project-nav').hasClass("light-content")) {				
				setTimeout(function(){
					$('body').addClass('light-content');								
				} , 300 );
			}
			if ($("body").hasClass("smooth-scroll")) {
				var navmove = $("#content-scroll").height() - $("#hero").height() - $("footer").height() - 10			
			} else {
				var navmove = window.innerHeight - $("#hero").height() - $("footer").height() - 10			   
			}
			
			TweenMax.to($(".subtitle-info"), 0.3, {force3D:true, opacity:0, delay:0, ease:Power2.easeOut});
			TweenMax.to($(".subtitle-name"), 0.3, {force3D:true, opacity:1, y: 0, delay:0.3, ease:Power2.easeOut});
			
			TweenMax.to($("#main-page-content, #hero"), 0.3, {opacity:0});		
			TweenMax.to($("#page-nav"), 0.6, {y: - navmove, ease:Power2.easeInOut});
			TweenMax.to($("footer"), 0.3, {opacity:0, delay:0.2, ease:Power2.easeInOut});
		});
		
		
		// Project Navigation Events
		$('.next-ajax-link-project').on('click', function() {					
			$("body").addClass("load-next-project");
			$("body").addClass("show-loader");
			var pageheight = $(".scroll-content").height()
			if ($("body").hasClass("smooth-scroll")) {
				TweenMax.to(scrollbar, 0.5, {scrollTop :pageheight, ease:Power4.easeIn});
			} else {                    
                TweenMax.to(window, 0.5, {scrollTo :$("footer").offset().top, ease:Power4.easeIn});               
            }		
			TweenMax.to('#ball', 0.3,{borderWidth:"2px",scale:1,backgroundColor:"rgba(0, 0, 0, 0)",opacity:1});
			if ($('#project-nav').hasClass("light-content")) {				
				setTimeout(function(){
					$('body').addClass('light-content');								
				} , 300 );
			}	
			
			
			TweenMax.to($(".next-subtitle-info"), 0.3, {force3D:true, opacity:0, delay:0, ease:Power2.easeOut});
			TweenMax.to($(".next-subtitle-name"), 0.3, {force3D:true, opacity:1, y: 0, delay:0.3, ease:Power2.easeOut});
			
			TweenMax.to($("#main-page-content"), 0.3, {opacity:0});			
			setTimeout(function(){
				TweenMax.to($("#project-nav"), 0.6, {height:"100vh", ease:Power2.easeInOut});
				TweenMax.to($(".next-project-image"), 0.6, {top:"0", y: 0, ease:Power2.easeInOut});
				TweenMax.to($("footer"), 0.3, {opacity:0, ease:Power2.easeInOut});
			} , 50 );	
		});
		
		
		if( $('#project-nav').length > 0 ){
			$('#main-page-content').addClass('project-page');			
		}
		
		if( $('#portfolio').length > 0 ){
			$('#main-page-content').addClass('portfolio-page');			
		}
			
		// Slider Center on click
		$('.slider').on('click', function() {				
			var $window = $(window),
				$element = $(this),
				elementTop = $element.offset().top,
				elementHeight = $element.height(),
				viewportHeight = $window.height(),
				scrollIt = elementTop - ((viewportHeight - elementHeight) / 2);	
			if ($("body").hasClass("smooth-scroll")) {					
				var scrollOffset = scrollbar.offset.y + (elementTop - scrollbar.getSize().container.height/2);                    
				TweenLite.to(scrollbar, 0.8, {scrollTo:scrollOffset + elementHeight/2, ease:Power4.easeInOut});                    
			}
			else{                    
				$("html, body").animate({ scrollTop: scrollIt }, 350);                
			}				
		});
		
		// Carousel Center on click
		$('.carousel').on('click', function() {				
			var $window = $(window),
				$element = $(this),
				elementTop = $element.offset().top,
				elementHeight = $element.height(),
				viewportHeight = $window.height(),
				scrollIt = elementTop - ((viewportHeight - elementHeight) / 2);	
			if ($("body").hasClass("smooth-scroll")) {					
				var scrollOffset = scrollbar.offset.y + (elementTop - scrollbar.getSize().container.height/2);                    
				TweenLite.to(scrollbar, 0.8, {scrollTo:scrollOffset + elementHeight/2, ease:Power4.easeInOut});                    
			}
			else{                    
				$("html, body").animate({ scrollTop: scrollIt }, 350);                
			}				
		});
		
		
		if ($("body").hasClass("smooth-scroll")) {
			scrollbar.addListener(() => {
				$(".white-section").each(function () {
					var $this = $(this),
					elementTop = $this.offset().top;
					if (scrollbar.isVisible(this)) {	
						if (elementTop <= 60) {	
							$("header").addClass("white-header")
						} else {
							$("header").removeClass("white-header")
						}
					} else {
						$("header").removeClass("white-header")
					}
				});
			});
		}
		
		
		// Video Center on click
		$('.video-wrapper').on('click', function() {				
			var $window = $(window),
				$element = $(this),
				elementTop = $element.offset().top,
				elementHeight = $element.height(),
				viewportHeight = $window.height(),
				scrollIt = elementTop - ((viewportHeight - elementHeight) / 2);
			if ($("body").hasClass("smooth-scroll")) {					
				var scrollOffset = scrollbar.offset.y + (elementTop - scrollbar.getSize().container.height/2);                    
				TweenLite.to(scrollbar, 0.8, {scrollTo:scrollOffset + elementHeight/2, ease:Power4.easeInOut});                    
			}
			else{                    
				$("html, body").animate({ scrollTop: scrollIt }, 350);                
			}				
		});
		
		
		var viewportWidth = $(window).width();
		if (viewportWidth < 1024) {				
			$('.hero-video-wrapper').remove();							 
		}
		
		$('#backtotop').on('click', function() {	
			if ($("body").hasClass("smooth-scroll")) {
				TweenLite.to(scrollbar, 1.5, {scrollTop:0, ease:Power4.easeInOut});
			} else {
				$("html,body").animate({scrollTop: 0}, 800);
			}
		});
		
		$('#scrolldown').on('click', function() {	
			var heroheight = $("#hero").height();			
			if ($("body").hasClass("smooth-scroll")) {
				TweenLite.to(scrollbar, 1.5, {scrollTop:heroheight, ease:Power4.easeInOut});
			} else {
				TweenLite.to(window, 1.5, {scrollTop:heroheight, ease:Power4.easeInOut});
			}
		});
		
		
		// Tilt Showcase Wrapper
		if( $('#hero').hasClass("has-image")) {				
			var timeout;
			$(window).resize(changePersective);				
			changePersective();				
			function changePersective(){
				TweenMax.set('#hero-bg-wrapper', {perspective: $('body').width()});
			}
			$('#hero').mousemove(function(e){
				if(timeout) clearTimeout(timeout);
				setTimeout(callParallaxHero.bind(null, e));			
			});				
			function callParallaxHero(e){
				parallaxItHero(e, '#hero-bg-image', 0); //5
				moveItHero(e, '#hero-bg-image', - 30); //80
			}				
			function parallaxItHero(e, target, movement){
				var $this = $('#hero-bg-wrapper');
				var relX = e.pageX - $this.offset().left;
				var relY = e.pageY - $this.offset().top;					
				TweenMax.to(target, 1, {
					rotationY: (relX - $this.width()/1.5) / $this.width() * movement,
					rotationX: (relY - $this.height()/2) / $this.height() * movement,
				})
			}				
			function moveItHero(e, target, movement){
				var $this = $('#hero-bg-wrapper');
				var relX = e.pageX - $this.offset().left;
				var relY = e.pageY - $this.offset().top;					
				TweenMax.to(target, 1, {
					x: (relX - $this.width()/2) / $this.width() * movement,
					y: (relY - $this.height()/2) / $this.height() * movement,
				})
			}
		}
		
		// Apolograma (limpieza): ScrollMagic ya no se carga; hero parallax,
		// has-animation/has-mask/has-parallax quedan a cargo de site.js/site.css.
		if (window.ScrollMagic) {
		var heroparallax = TweenMax.to('#hero-image-parallax', 1, {top:"20%", scale:1.2, ease:Linear.easeNone});
		var captionParallax = TweenMax.to('.has-image #hero-caption', 0.5, {top:"25%", ease:Linear.easeNone});
		var bottomParallax = TweenMax.to('.has-image .hero-bottom', 0.5, {opacity:"0", ease:Linear.easeNone});
		
		var controller = new ScrollMagic.Controller();
		
		var heroScene = new ScrollMagic.Scene({
			triggerElement: '#hero',
			triggerHook: 0,
			duration:'100%'
		})
		.setTween(heroparallax)
		.addTo(controller);
		  
		var captionScene = new ScrollMagic.Scene({
			triggerElement: '#hero',
			triggerHook: 0,
			duration:'100%'
		})
		.setTween(captionParallax)
		.addTo(controller);
		
		var bottomScene = new ScrollMagic.Scene({
			triggerElement: '#hero',
			triggerHook: 0,
			duration:'20%'
		})
		.setTween(bottomParallax)
		.addTo(controller);
		
		if ($("body").hasClass("smooth-scroll")) {
			scrollbar.addListener(() => {
				heroScene.refresh()
				captionScene.refresh()
				bottomScene.refresh()
			});
		}
		
		// 	parallax image 
		$(".has-parallax").each( function () {
			var $this = $(this);
			var $thisHeight = $(this).height();
			var bg = $this.find("img");
			
			// Add tweenmax for backgroundParallax
			var parallax = TweenMax.fromTo( bg, 1, {y: '-20%'}, {y: '10%',ease:Linear.easeNone});
			
			// Create scrollmagic scene
			var parallaxScene = new ScrollMagic.Scene({
				triggerElement: this, // <-- Use this to select current element
				triggerHook: 1,
				duration:'300%'
			})
			.setTween(parallax)
			.addTo(controller);
			
			if ($("body").hasClass("smooth-scroll")) {
				scrollbar.addListener(() => {
					parallaxScene.refresh()
				});
			}
			
		});
		
		// animate each
		$('.has-animation').each(function(){
			var $this = $(this);
			var $thisHeight = $(this).height();
			
			var scene = new ScrollMagic.Scene({triggerElement:$this[0],duration: $thisHeight})
				.addTo(controller);
			
			scene.triggerHook(1)
			
			scene.on('enter', function(){
				$this.delay($this.attr('data-delay')).queue(function(next){
					TweenMax.to($this, 0.6, {force3D:true, opacity:1, y:0, scale:1, delay:0.1, ease:Power2.easeOut});
					next();
				});
			});
			
			scene.on('leave', function(event){
				$this.removeClass('active');
			});
			
			if ($("body").hasClass("smooth-scroll")) {
				scrollbar.addListener(() => {
					scene.refresh()
				});
			}
		})
		
		$('.has-mask').each(function(){
			var words = $(this).text().split(" ");
			var total = words.length;
			$(this).empty();
			for (index = 0; index < total; index ++){
				$(this).append($("<span /> ").text(words[index]));
			}
		});
		
		$('.has-mask span').each(function(){
			var words = $(this).text().split(" ");
			var total = words.length;
			$(this).empty();
			for (index = 0; index < total; index ++){
				$(this).append($("<span /> ").text(words[index]));
			}
		});
		
		$('.has-mask').each(function(){
			var $this = $(this);
			var $thisHeight = $(this).height();
			
			var scene = new ScrollMagic.Scene({triggerElement:$this[0],duration: $thisHeight})
				.addTo(controller);
			
			scene.triggerHook(1)
			
			scene.on('enter', function(){				
				
				var tl = new TimelineLite();
						
				$this.find('span > span').each(function(index, element) {
					tl.to(element, 0.6, {y:0, opacity:1, delay:0.1, ease:Power2.easeOut}, index * 0.03)
				});
				
			});
			
			scene.on('leave', function(event){
				$this.removeClass('active');
			});
			
			if ($("body").hasClass("smooth-scroll")) {
				scrollbar.addListener(() => {
					scene.refresh()
				});
			}
		})
		
		$('.item-appear').each(function(){
			var $this = $(this);
			var $thisHeight = $(this).height();
			
			var scene = new ScrollMagic.Scene({triggerElement:$this[0],duration: $thisHeight})
				.addTo(controller);
			
			scene.triggerHook(1)
			
			scene.on('enter', function(){				
				$this.addClass('active');
			});
			
			if ($("body").hasClass("smooth-scroll")) {
				scrollbar.addListener(() => {
					scene.refresh()
				});
			}
		})
		
		$('.article-wrap').each(function(){
			var $this = $(this);
			var $thisHeight = $(this).height();
			
			var scene = new ScrollMagic.Scene({triggerElement:$this[0],duration: $thisHeight})
				.addTo(controller);
			
			scene.triggerHook(1)
			
			scene.on('enter', function(){				
				$this.addClass('active');
			});
			
			if ($("body").hasClass("smooth-scroll")) {
				scrollbar.addListener(() => {
					scene.refresh()
				});
			}
		})
		
		
		} // fin if (window.ScrollMagic) — Apolograma limpieza

		// add a label element to CF7 input elements for the underline highlight effect
		$( '.wpcf7-form-control-wrap' ).each( function() {
			
			if( $( this ).has('label').length <= 0 ){
				$( this ).append( '<label class="input_label"></label>' );
			}
		});
		
		$( '.page-numbers li a' ).each( function() {			
			$(this).addClass("link")	
		});
		
		



		
		
		
	}// End First Load
	
	
	
/*--------------------------------------------------
Function QuickMenu
---------------------------------------------------*/

	function QuickMenu() {
		
		//Quick Menu
		$('.quickmenu, #close-quickmenu').on('click', function() {			
			$('.quickmenu, #quickmenu').toggleClass('active');
			
			setTimeout( function(){			
				if ($('#quickmenu').hasClass("active")) {	
					
					$('#quickmenu-scroll').animate({ scrollTop: $('#quickmenu').offset().top },0);					
					
					TweenMax.to($("#showcase-holder"), 0.5, {force3D:true, opacity:0, delay:0.3, ease:Power2.easeInOut});	
					
					var slidertitleheight = $(".title").height()
					
					TweenMax.to($('.stroked .swiper-pagination-bullet-active').prev().find('.title'), 0.5, {force3D:true, opacity:0, y:-slidertitleheight*2, delay:0.1, ease:Power2.easeOut});
					TweenMax.to($('.no-stroked .swiper-pagination-bullet-active').find('.title'), 0.5, {force3D:true, opacity:0, y:-slidertitleheight/2, delay:0.2, ease:Power2.easeOut});
					TweenMax.to($('.stroked .swiper-pagination-bullet-active').find('.title'), 0.5, {force3D:true, opacity:0, y:-slidertitleheight/2, delay:0.2, ease:Power2.easeOut});
					TweenMax.to($('.stroked .swiper-pagination-bullet-active').next().find('.title'), 0.5, {force3D:true, opacity:0, y:slidertitleheight, delay:0.3, ease:Power2.easeOut});
					
					TweenMax.to($("#footer-container"), 0.3, {force3D:true, opacity:0, delay:0.4, ease:Power2.easeOut});
					
					TweenMax.set($('.stroked .swiper-pagination-bullet-active').prev().find('.title'), {opacity:0, y:-slidertitleheight, delay:0.4});
					TweenMax.set($('.no-stroked .swiper-pagination-bullet-active').find('.title'), {opacity:0, y:slidertitleheight/2, delay:0.4});
					TweenMax.set($('.stroked .swiper-pagination-bullet-active').find('.title'), {opacity:0, y:slidertitleheight/2, delay:0.4});
					TweenMax.set($('.stroked .swiper-pagination-bullet-active').next().find('.title'), {opacity:0, y:slidertitleheight*2, delay:0.4});
					
					var quicktitle = new TimelineLite();
					quicktitle.set($(".q-timeline"), {opacity:0, y:60});
					$(".q-timeline").each(function(index, element) {
						quicktitle.to(element, 0.5, {opacity:1, y:0, delay:0.5, ease:Power3.easeOut}, index * 0.1)
					});
						
				} else {
					
					var quicktitle = new TimelineLite();
					$(".q-timeline").each(function(index, element) {
						quicktitle.to(element, 0.25, {opacity:0, y:-60, ease:Power1.easeIn}, index * 0.05)
					});
					
					setTimeout(function(){
						$('#quickmenu-scroll').animate({ scrollTop: $('#quickmenu').offset().top },100);
					} , 700 );
					
					var slidertitleheight = $(".title").height()
					
					TweenMax.to($('.stroked .swiper-pagination-bullet-active').prev().find('.title'), 0.5, {force3D:true, opacity:0.3, y:-slidertitleheight, delay:0.6, ease:Power2.easeOut});
					TweenMax.to($('.no-stroked .swiper-pagination-bullet-active').find('.title'), 0.5, {force3D:true, opacity:1, y:0, delay:0.7, ease:Power2.easeOut});
					TweenMax.to($('.stroked .swiper-pagination-bullet-active').find('.title'), 0.5, {force3D:true, opacity:0.3, y:0, delay:0.7, ease:Power2.easeOut});
					TweenMax.to($('.stroked .swiper-pagination-bullet-active').next().find('.title'), 0.5, {force3D:true, opacity:0.3, y:slidertitleheight, delay:0.8, ease:Power2.easeOut});
					
					TweenMax.to($("#footer-container"), 0.5, {force3D:true, opacity:1,delay:1, ease:Power2.easeOut});				
					
					TweenMax.to($("#showcase-holder"), 0.6, {force3D:true, scale: 1, opacity:1, delay:0.3, ease:Power2.easeInOut});					
					
					
				}							
			} , 20 );
		});
		
		
		$(".header-middle .button-wrap, #close-quickmenu").on('click', function() {
			$(".header-middle .icon-wrap").toggleClass("disabled");			   
			if ($(".header-middle .icon-wrap").hasClass('disabled')) {
				$('.header-middle .button-text span').text($('.header-middle .button-text span').data('off'));
				$('.header-middle .button-text span').attr("data-off", $('.header-middle .button-text span').data('on'));
				$('.header-middle .button-text span').attr("data-on", $('.header-middle .button-text span').text());
				
			} else {
				$('.header-middle .button-text span').text($('.header-middle .button-text span').data('on'));
				$('.header-middle .button-text span').attr("data-on", $('.header-middle .button-text span').data('on'));
				$('.header-middle .button-text span').attr("data-off", $('.header-middle .button-text span').data('off'));
			}
		});		
		
		if( $('#quickmenu').length > 0 ){
			var offsetHeight = document.getElementById('quick-projects').offsetHeight;
			document.getElementById('close-quickmenu').style.height = offsetHeight+'px';
		}
		
		$("#close-quickmenu").mouseenter(function(e) {	
			TweenMax.to('#ball', 0.1,{transformOrigin: '15px 15px', borderWidth: '1px', scale: 1.8});
			TweenMax.to('#ball-loader', 0.1,{borderWidth: '1px', top: 1, left: 1});
			$( "#ball" ).addClass("close-icon").append( '<i class="fa fa-times"></i>' );
		});
			
		$("#close-quickmenu").mouseleave(function(e) {
			TweenMax.to('#ball', 0.1,{borderWidth: '2px', scale:1, x: -15, y: -15});
			TweenMax.to('#ball-loader', 0.1,{borderWidth: '2px', top: 0, left: 0});
			$("#ball").removeClass("close-icon");
			$('#ball i').remove();
		});
		
		$("#close-quickmenu").on('click', function() {
			TweenMax.to('#ball', 0.1,{borderWidth: '2px', scale:1, x: -15, y: -15});
			TweenMax.to('#ball-loader', 0.1,{borderWidth: '2px', top: 0, left: 0});
			$("#ball").removeClass("close-icon");
			$('#ball i').remove();
		});


		const getMousePos = (e) => {
			let posx = 0;
			let posy = 0;
			if (!e) e = window.event;
			if (e.pageX || e.pageY) {
				posx = e.pageX;
				posy = e.pageY;
			}
			else if (e.clientX || e.clientY) 	{
				posx = e.clientX + document.body.scrollLeft + document.documentElement.scrollLeft;
				posy = e.clientY + document.body.scrollTop + document.documentElement.scrollTop;
			}
			return { x : posx, y : posy }
		}
	
		// Effect 1
		class HoverImgFx1 {
			constructor(el) {
				this.DOM = {el: el};
				this.DOM.reveal = document.createElement('div');
				this.DOM.reveal.className = 'hover-reveal';
				this.DOM.reveal.innerHTML = `<div class="hover-reveal__inner"><div class="hover-reveal__img" style="background-image:url(${this.DOM.el.dataset.img})"></div></div>`;
				this.DOM.el.appendChild(this.DOM.reveal);
				this.DOM.revealInner = this.DOM.reveal.querySelector('.hover-reveal__inner');
				this.DOM.revealInner.style.overflow = 'hidden';
				this.DOM.revealImg = this.DOM.revealInner.querySelector('.hover-reveal__img');
	
				this.initEvents();
			}
			initEvents() {
				this.positionElement = (ev) => {
					const mousePos = getMousePos(ev);
					const docScrolls = {
						left : document.body.scrollLeft + document.documentElement.scrollLeft, 
						top : document.body.scrollTop + document.documentElement.scrollTop
					};
					this.DOM.reveal.style.top = `${mousePos.y-150-docScrolls.top}px`;
					this.DOM.reveal.style.left = `${mousePos.x-100-docScrolls.left}px`;
				};
				this.mouseenterFn = (ev) => {
					this.positionElement(ev);
					this.showImage();
				};
				this.mousemoveFn = ev => requestAnimationFrame(() => {
					this.positionElement(ev);
				});
				this.mouseleaveFn = () => {
					this.hideImage();
				};
				
				this.DOM.el.addEventListener('mouseenter', this.mouseenterFn);
				this.DOM.el.addEventListener('mousemove', this.mousemoveFn);
				this.DOM.el.addEventListener('mouseleave', this.mouseleaveFn);
			}
			showImage() {
				TweenMax.killTweensOf(this.DOM.revealInner);
				TweenMax.killTweensOf(this.DOM.revealImg);
	
				this.tl = new TimelineMax({
					onStart: () => {
						this.DOM.reveal.style.opacity = 1;
						TweenMax.set(this.DOM.el, {zIndex: 1000});
					}
				})
				.add('begin')
				.add(new TweenMax(this.DOM.revealInner, 0.3, {
					ease: Sine.easeOut,
					startAt: {x: '-100%'},
					x: '0%'
				}), 'begin')
				.add(new TweenMax(this.DOM.revealImg, 0.3, {
					ease: Sine.easeOut,
					startAt: {x: '100%'},
					x: '0%'
				}), 'begin');
			}
			hideImage() {
				TweenMax.killTweensOf(this.DOM.revealInner);
				TweenMax.killTweensOf(this.DOM.revealImg);
	
				this.tl = new TimelineMax({
					onStart: () => {
						TweenMax.set(this.DOM.el, {zIndex: 999});
					},
					onComplete: () => {
						TweenMax.set(this.DOM.el, {zIndex: ''});
						TweenMax.set(this.DOM.reveal, {opacity: 0});
					}
				})
				.add('begin')
				.add(new TweenMax(this.DOM.revealInner, 0.3, {
					ease: Sine.easeOut,
					x: '100%'
				}), 'begin')
				
				.add(new TweenMax(this.DOM.revealImg, 0.3, {
					ease: Sine.easeOut,
					x: '-100%'
				}), 'begin');
			}
		}
		
		Array.from(document.querySelectorAll('[data-fx="1"] > li, li[data-fx="1"]')).forEach(link => new HoverImgFx1(link));
		
		
		class Spring {
			constructor(list, friction) {
				this.__list = $(list);
				this.friction = friction;
				this.desire_positionY = $("#quickmenu-scroll").scrollTop();
				this.py = [];
				// Behaviours
				$("#quickmenu-scroll").on("scroll", this.handleChange.bind(this));
				this.update();
			}

			handleChange(e){
				this.desire_positionY = $("#quickmenu-scroll").scrollTop();
				
			}
  
			update(){
				$.each(this.__list, function(i, e){
					if(this.py[i] == null) this.py[i] = 0;
					this.py[i] += ( (this.desire_positionY) - this.py[i]) / (this.friction+i);
					$(e).css({
						"top":  Math.round(this.desire_positionY)+"px",
						"transform": " translateY(-"+ Math.round(this.py[i])+"px)"
					});
				}.bind(this))
				window.requestAnimationFrame(this.update.bind(this));
				
			}
		}

		let spring = new Spring("#quick-projects li a", 6);

		
		// Apolograma limpieza: fitthumbs.js ya no se carga; sin esto el throw cortaba Showcase/FlexNav.
		if (typeof FitQuickScreen === 'function') FitQuickScreen();
		
	}// End QuickMenu			
	
	
/*--------------------------------------------------
Function Lazy Load
---------------------------------------------------*/

	function LazyLoad() {	

		// Apolograma limpieza: sin waitForImages (modo AJAX desactivado).
		if (!$.fn.waitForImages) { $('body').removeClass('loading hidden scale-up scale-none'); return; }
		
		if ($("body").hasClass("smooth-scroll")) {
			var elem = document.querySelector("#content-scroll");
			var scrollbar = Scrollbar.init(elem,
			{
				renderByPixels: true,
				damping:0.05
			});
		}
		
		$('body').waitForImages({
			finished: function() {
				$('body').removeClass('loading')
				setTimeout( function(){	
					$('body').removeClass('hidden').removeClass('scale-up').removeClass('scale-none');
				} , 1500 );
			},
			waitForAll: true
		});	
		
		$('body').waitForImages({
			finished: function() {
				TweenMax.to($("#header-container, .header-middle"), 1, {force3D:true, opacity:1, ease:Power2.easeOut});				
			},
			waitForAll: true
		});
		
		TweenMax.to($("#main"), 0.2, {force3D:true, opacity:1, delay:0.1, ease:Power2.easeOut});
						
		
		if( $('#hero').hasClass("has-image")) {	
			if( $('body').hasClass("load-project-thumb")) {
				TweenMax.to($("#hero-bg-image"), 0, {force3D:true, scale:1.05 , opacity:1, delay:0, ease:Power2.easeOut});
				TweenMax.to($(".hero-title"), 0.4, {force3D:true, y:10, opacity:1, delay:0.5, ease:Power2.easeOut});
				TweenMax.to($(".hero-subtitle"), 0.4, {force3D:true, y:10, opacity:1, delay:0.6, ease:Power2.easeOut});
				TweenMax.to($(".hb-left"), 0.4, {force3D:true, y:0, opacity:1, delay:0.8, ease:Power2.easeOut, onComplete:function(){
					$('.hb-left').addClass('enable');
				}});
				TweenMax.to($(".hb-right"), 0.4, {force3D:true, y:0, opacity:1, delay:0.9, ease:Power2.easeOut});	
			} else {
				TweenMax.to($("#hero-bg-image"), 0, {force3D:true, scale:1.05 , opacity:1, delay:0, ease:Power2.easeOut});
				TweenMax.to($(".hero-title"), 0, {force3D:true, y:10, opacity:1, delay:0, ease:Power2.easeOut});
				TweenMax.to($(".hero-subtitle"), 0.4, {force3D:true, y:10, opacity:1, delay:0.2, ease:Power2.easeOut});
				TweenMax.to($(".hb-left"), 0.4, {force3D:true, y:0, opacity:1, delay:0.4, ease:Power2.easeOut, onComplete:function(){
					$('.hb-left').addClass('enable');
				}});
				TweenMax.to($(".hb-right"), 0.4, {force3D:true, y:0, opacity:1, delay:0.5, ease:Power2.easeOut});	
			}
			TweenMax.to($(".scroll-down-wrap"), 0.4, {force3D:true, y: 0, opacity:1, delay:0.85, ease:Power2.easeOut});
			TweenMax.to($("#main-page-content"), 0.4, {force3D:true, opacity:1, y:0, delay:0.95, ease:Power2.easeOut});
		} else {
			TweenMax.to($(".hero-title"), 0.4, {force3D:true, y: 10, opacity:1, delay:0.1, ease:Power2.easeOut});
			TweenMax.to($(".hero-subtitle"), 0.4, {force3D:true, y: 10, opacity:1, delay:0.15, ease:Power2.easeOut});
			TweenMax.to($(".post-article-wrap"), 0.4, {force3D:true, y: 0, opacity:1, ease:Power2.easeOut});
			TweenMax.to($("#main-page-content"), 0.4, {force3D:true, opacity:1, y:0, delay:0.15, ease:Power2.easeOut});			
		}		
		
		if ($('#hero-bg-image').hasClass("light-content")) {
			$('#hero-caption').addClass('light-content');
			setTimeout(function(){
				$('#magic-cursor').addClass('light-content');
			} , 700 );			
			setTimeout(function(){
				$('#header-container').addClass('light-content');
			} , 600 );
		}
		
		// Blog Load
		TweenMax.to($("#post-content, #post .post-image, .post-meta-data, .post-navigation, .post-comments, .post-form"), 0.4, {force3D:true, opacity:1, y:0, delay:0.1, ease:Power2.easeOut});
		TweenMax.to($("#blog-navigation, #sidebar"), 1, {force3D:true, opacity:1, ease:Power2.easeOut});
		TweenMax.to($("#blog-content"), 0.4, {force3D:true, opacity:1, y:0, delay:0.15, ease:Power2.easeOut});
		
		TweenMax.to($("#showcase-holder"), 0.4, {force3D:true, opacity:1, scale:1, delay:0.2, ease:Power2.easeOut});//modified time
		
		TweenMax.to($("#footer-container"), 1, {force3D:true, opacity:1, delay:0.4, ease:Power2.easeOut});		
		
		if( $('.load-project-thumb').length > 0 ){
			setTimeout( function(){
				$('#hero-bg-wrapper').find('video').each(function() {
					$(this).get(0).play();
				});
				$('.thumb-container').remove();				
			} , 200 );
		} else {
			$('#hero-bg-wrapper').find('video').each(function() {
				$(this).get(0).play();
			});
		}
		
		setTimeout( function(){	
			$('body').removeClass("load-project-thumb").removeClass("load-project-page").removeClass("load-project-page-carousel").removeClass("load-next-project").removeClass("show-loader").removeClass("load-next-page");
		} , 800 );
		
		setTimeout( function(){				
			$('#showcase-holder').removeClass("disabled");
		} , 1900 );
		
	
	}// End Lazy Load		




/*--------------------------------------------------
Function Showcase
---------------------------------------------------*/
	
	function Showcase() {
		
	
		if( $('#showcase-slider').length > 0 ){	
			
			var isCoarsePointer = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
			var titles = [];
			var subtitle = [];
			var counter = [];
			$('#showcase-slider .swiper-slide').each(function(i) {
			  	titles.push($(this).data('title'));
				subtitle.push($(this).data('subtitle'));
				counter.push($(this).data('number'))
			});

			function showcaseImageUrl(src) {
				if (!src) return '';
				if ((isCoarsePointer || window.innerWidth <= 1024) && /\.(webp|jpe?g|png)$/i.test(src) && !/-800\.webp$/i.test(src)) {
					return src.replace(/\.(webp|jpe?g|png)$/i, '-800.webp');
				}
				return src;
			}

			function syncShowcaseImages(sw) {
				if (!sw || !sw.slides) return;
				var len = sw.slides.length;
				var act = typeof sw.activeIndex === 'number' ? sw.activeIndex : 0;
				var radius = isCoarsePointer ? 1 : 2;
				for (var i = 0; i < len; i++) {
					var slide = sw.slides[i];
					var imgEl = slide && slide.querySelector('.section-image');
					if (!imgEl) continue;
					var keep = Math.abs(i - act) <= radius || i === 0 || i === len - 1;
					if (keep) {
						var rawSrc = imgEl.getAttribute('data-src');
						var wanted = showcaseImageUrl(rawSrc);
						if (wanted && imgEl.getAttribute('data-apg-loaded') !== wanted) {
							imgEl.setAttribute('data-apg-loaded', wanted);
							imgEl.style.backgroundImage = 'url("' + wanted + '")';
							if (wanted !== rawSrc && !imgEl.__apgProbeDone) {
								imgEl.__apgProbeDone = true;
								(function (el, primary, fallback) {
									var probe = new Image();
									probe.onerror = function () {
										el.setAttribute('data-apg-loaded', fallback);
										el.style.backgroundImage = 'url("' + fallback + '")';
									};
									probe.src = primary;
								})(imgEl, wanted, rawSrc);
							}
						}
					} else if (imgEl.getAttribute('data-apg-loaded')) {
						imgEl.removeAttribute('data-apg-loaded');
						imgEl.style.backgroundImage = '';
					}
				}
			}
						
			var interleaveOffset = 0.4;

			var swiperOptions = {
				direction: "vertical",
				loop: false,
				grabCursor: true,
				resistance : true,
				resistanceRatio : 0,
				allowTouchMove:true, 
				speed:600,
				autoplay: false,
				effect: "slide",
				mousewheelControl: false,
				pagination: {
					el: '.showcase-captions',
					clickable: true,
					renderBullet: function (index, className) {
						return '<div class="tab__link ' + className + '">' + '<div class="subtitle">' + subtitle[index] + '</div>' + '<div class="title">' + titles[index] + '<span class="counter">' + counter[index] + '</span>' + '</div>' + '</div>';
						 
					},
				},
				navigation: {
					nextEl: '.swiper-button-next',
					prevEl: '.swiper-button-prev',
				},
				on: {
					progress: function() {
					  var swiper = this;
					  for (var i = 0; i < swiper.slides.length; i++) {
						var slide = swiper.slides[i];
						var slideProgress = slide.progress;
						var mask = slide.querySelector(".img-mask");
						if (Math.abs(slideProgress) <= 1.5) {
							slide.style.visibility = '';
							var innerOffset = swiper.height * interleaveOffset;
							var innerTranslate = slideProgress * innerOffset;
							if (mask) mask.style.transform = "translate3d(0, " + innerTranslate + "px,0)";
						} else {
							slide.style.visibility = 'hidden';
							if (mask && mask.style.transform) mask.style.transform = '';
						}
					  }
					},
					touchStart: function() {
					  var swiper = this;
					  for (var i = 0; i < swiper.slides.length; i++) {
						if (swiper.slides[i].style.transition) swiper.slides[i].style.transition = "";
					  }
					},
					setTransition: function(speed) {
					  var swiper = this;
					  for (var i = 0; i < swiper.slides.length; i++) {
						var slide = swiper.slides[i];
						var mask = slide.querySelector(".img-mask");
						if (Math.abs(slide.progress) <= 1.5) {
							slide.style.transition = speed + "ms";
							if (mask) mask.style.transition = speed + "ms";
						} else {
							if (slide.style.transition) slide.style.transition = "";
							if (mask && mask.style.transition) mask.style.transition = "";
						}
					  }   
				  },
					init: function () {
						syncShowcaseImages(this);
						$('.swiper-slide-active').find('video').each(function() {
							$(this).get(0).play();
						});						
						$('.showcase-captions-wrap').clone().removeClass('no-stroked').addClass('stroked').insertAfter('.showcase-captions-wrap');
						$('.stroked .showcase-captions').clone().removeClass('no-stroked').appendTo('.showcase-subtitles-wrap');
						
						
					},				
					slideChangeTransitionStart: function () {
						syncShowcaseImages(this);
						var capWrap = document.querySelector('.showcase-captions-wrap');
						if (!capWrap || window.getComputedStyle(capWrap).display !== 'none') {
							var slidertitleheight = $(".title").height()
							
							TweenMax.to($('.no-stroked .swiper-pagination-bullet-active').prev().find('.title'), 0.6, {y:-slidertitleheight, opacity:1, ease:Power1.easeInOut})
							TweenMax.to($('.no-stroked .swiper-pagination-bullet-active').find('.title'), 0.6, {y:0, opacity:1, delay:0, ease:Power1.easeInOut})
							TweenMax.to($('.no-stroked .swiper-pagination-bullet-active').next().find('.title'), 0.6, {y:slidertitleheight, opacity:1, ease:Power1.easeInOut})
							
							
							TweenMax.to($('.stroked .swiper-pagination-bullet-active').prev().find('.title'), 0.6, {y:-slidertitleheight, opacity:0.3, ease:Power1.easeInOut})
							TweenMax.to($('.stroked .swiper-pagination-bullet-active').prev().prev().find('.title'), 0.6, {y:-slidertitleheight*2, opacity:0.3, ease:Power1.easeInOut})						
							
							TweenMax.to($('.stroked .swiper-pagination-bullet-active').find('.title'), 0.6, {y:0, opacity:0.3, delay:0, ease:Power1.easeInOut})											
							
							TweenMax.to($('.stroked .swiper-pagination-bullet-active').next().find('.title'), 0.6, {y:slidertitleheight, opacity:0.3, ease:Power1.easeInOut})
							TweenMax.to($('.stroked .swiper-pagination-bullet-active').next().next().find('.title'), 0.6, {y:slidertitleheight*2, opacity:0.3, ease:Power1.easeInOut})
						}
						
						TweenMax.to($('.showcase-subtitles-wrap .swiper-pagination-bullet-active').prev().find('.subtitle'), 0.6, {y:-20, opacity:1, ease:Power1.easeInOut})
						TweenMax.to($('.showcase-subtitles-wrap .swiper-pagination-bullet-active').find('.subtitle'), 0.6, {y:0, opacity:1, delay:0, ease:Power1.easeInOut})
						TweenMax.to($('.showcase-subtitles-wrap .swiper-pagination-bullet-active').next().find('.subtitle'), 0.6, {y:20, opacity:1, ease:Power1.easeInOut})									
						
						$('.swiper-slide-active').find('video').each(function() {
							$(this).get(0).play();
						}); 					
						
					},		
					slideChangeTransitionEnd: function () {	
						syncShowcaseImages(this);
						$('.swiper-slide-prev').find('video').each(function() {
							$(this).get(0).pause();
						});
						
						$('.swiper-slide-next').find('video').each(function() {
							$(this).get(0).pause();
						});
						
					}
  				},
			};
							
			var swiper = new Swiper(".swiper-container", swiperOptions);
			window.__apgShowcaseSync = function () { syncShowcaseImages(swiper); };
			
			if (typeof WheelIndicator === 'function') { var indicator = new WheelIndicator({ elem: document.querySelector('.swiper-container'), callback: function(e){ if(e.direction == 'up') swiper.slidePrev(); else swiper.slideNext(); } }); } else { (function(){ var el = document.querySelector('.swiper-container'); if (!el) return; var lock = false; el.addEventListener('wheel', function(ev){ if (lock || Math.abs(ev.deltaY) < 4) return; lock = true; window.setTimeout(function(){ lock = false; }, 700); if (ev.deltaY < 0) swiper.slidePrev(); else swiper.slideNext(); }, { passive: true }); })(); } // Apolograma limpieza: wheel nativo sin wheel-indicator.js
			
			$("#showcase-slider .swiper-slide").find(".title").each(function(i) {				
				$(this).wrap( "<div class='outer'><div class='inner'></div></div>" );
			});
			
			$('.showcase-subtitles-wrap .title').remove();
			$('.no-stroked .subtitle, .stroked .subtitle').remove();
			
			$("footer").addClass("showcase-footer")
			
			// Tilt Showcase Wrapper (solo puntero fino/escritorio: en móvil preserve-3d dispara recarga WebKit)
			if (!isCoarsePointer) {
				var maxTilt = 1.5;
				var mouseX, mouseY;
				$(document).on("mousemove", function(event) {
					mouseX = event.pageX;
					mouseY = event.pageY;
				});
				$('#showcase-tilt').each(function() {
					var thisWidth = $(this).width();
					var thisHeight = $(this).height();
					var thisOffset = $(this).offset();
					$(document).mousemove(function() {
						var horTilt = ((mouseX / thisWidth) * (maxTilt * 2)) - maxTilt;
						var verTilt = (((mouseY - thisOffset.top) / thisHeight) * (maxTilt * 2)) - maxTilt;					
						TweenMax.to('#showcase-tilt', 1,{rotationY: horTilt, rotationX: verTilt, scale: 1.05, ease:Power1.easeOut});
					});
				});
				
				
				$('#showcase-slider').on('mousedown touchstart', function(event) {				
					$('body').addClass('scale-up');
					TweenMax.to('#ball', 0.2,{transformOrigin: '15px 15px', borderWidth: '1px', scale: 1.6});
				});
							
				$('#showcase-slider').on('mouseup touchend', function(event) {				
					$('body').removeClass('scale-up');
					TweenMax.to('#ball', 0.2,{borderWidth: '2px', scale:1, x: -15, y: -15});
				});
			}
			
			TweenMax.set($('.stroked .swiper-pagination-bullet-active').prev().find('.title'), {opacity:0, y:-120});
			TweenMax.set($('.no-stroked .swiper-pagination-bullet-active').find('.title'), {opacity:0, y:60});
			TweenMax.set($('.stroked .swiper-pagination-bullet-active').find('.title'), {opacity:0, y:60});
			TweenMax.set($('.stroked .swiper-pagination-bullet-active').next().find('.title'), {opacity:0, y:240});
			
			var slidertitleheight = $(".title").height()
			
			TweenMax.to($('.stroked .swiper-pagination-bullet-active').prev().find('.title'), 0.5, {force3D:true, opacity:0.3, y:-slidertitleheight, delay:0.4, ease:Power2.easeOut});
			TweenMax.to($('.no-stroked .swiper-pagination-bullet-active').find('.title'), 0.5, {force3D:true, opacity:1, y:0, delay:0.5, ease:Power2.easeOut});
			TweenMax.to($('.stroked .swiper-pagination-bullet-active').find('.title'), 0.5, {force3D:true, opacity:0.3, y:0, delay:0.5, ease:Power2.easeOut});
			TweenMax.to($('.stroked .swiper-pagination-bullet-active').next().find('.title'), 0.5, {force3D:true, opacity:0.3, y:slidertitleheight, delay:0.6, ease:Power2.easeOut});
			
		}	
		
			
	}//End Showcase
	
	
	
/*--------------------------------------------------
Function Showcase Carousel
---------------------------------------------------*/
	
	function ShowcaseCarousel() {
		
	
		if( $('#showcase-carousel-slider').length > 0 ){
						
			if ($(window).width() >= 1024) {
			   var swiperOptions = {
					direction: "vertical",
					loop: false,
					grabCursor: true,
					resistance : true,
					resistanceRatio:0.5,
					slidesPerView: 1,
					allowTouchMove:false,   
					longSwipes:true,
					longSwipesRatio:0.5,
					touchRatio:12,
					speed:800,
					mousewheelControl: false,
					hashnav: true,
					replaceState: true,
					autoplay: false,
					effect: "slide",
					navigation: {
						nextEl: '.swiper-button-next',
						prevEl: '.swiper-button-prev',
					},
					on: {
						init: function () {
							
							$('.swiper-slide-active').find('video').each(function() {
								$(this).get(0).play();
							});	
							
						},
						progress: function() {
							if ($('.swiper-slide').first().hasClass('swiper-slide-active')){
								$('body').addClass('scale-up-top');
							} else { 
								$('body').removeClass('scale-up-top');
							}
							
							if ($('.swiper-slide').last().hasClass('swiper-slide-active')){
								$('body').addClass('scale-up-bottom');
							} else { 
								$('body').removeClass('scale-up-bottom');
							}
						},			
						slideChangeTransitionStart: function () {						
							
							var slidertitleheight = $(".title").height()
							
							TweenMax.to($('.swiper-slide-active').prev().find('.title'), 0.4, {y:-slidertitleheight, opacity:1, ease:Power1.easeInOut})
							TweenMax.to($('.swiper-slide-active').find('.title'), 0.8, {y:0, opacity:1, delay:0, ease:Power1.easeInOut})
							TweenMax.to($('.swiper-slide-active').next().find('.title'), 0.4, {y:slidertitleheight, opacity:1, ease:Power1.easeInOut})
							
							TweenMax.to($('.swiper-slide-active').prev().find('.subtitle'), 0.4, {y:-40, opacity:1, ease:Power1.easeInOut})
							TweenMax.to($('.swiper-slide-active').find('.subtitle'), 0.7, {y:0, opacity:1, delay:0.1, ease:Power1.easeInOut})
							TweenMax.to($('.swiper-slide-active').next().find('.subtitle'), 0.4, {y:40, opacity:1, ease:Power1.easeInOut})
								
							
							$('.swiper-slide-active').find('video').each(function() {
								$(this).get(0).play();
							}); 					
							
						},		
						slideChangeTransitionEnd: function () {	
							
							$('.swiper-slide-prev').find('video').each(function() {
								$(this).get(0).pause();
							});
							
							$('.swiper-slide-next').find('video').each(function() {
								$(this).get(0).pause();
							});
							
						}
					},
				};
								
				var swiper = new Swiper(".swiper-container", swiperOptions);
				
				if (typeof WheelIndicator === 'function') { var indicator = new WheelIndicator({ elem: document.querySelector('.swiper-container'), callback: function(e){ if(e.direction == 'up') swiper.slidePrev(); else swiper.slideNext(); } }); } else { (function(){ var el = document.querySelector('.swiper-container'); if (!el) return; var lock = false; el.addEventListener('wheel', function(ev){ if (lock || Math.abs(ev.deltaY) < 4) return; lock = true; window.setTimeout(function(){ lock = false; }, 700); if (ev.deltaY < 0) swiper.slidePrev(); else swiper.slideNext(); }, { passive: true }); })(); } // Apolograma limpieza: wheel nativo sin wheel-indicator.js
			}
			else {
			   var swiperOptions = {
					direction: "vertical",
					loop: false,
					grabCursor: true,
					resistance : true,
					resistanceRatio:0.5,
					slidesPerView: 1,
					allowTouchMove:true,
					speed:800,
					autoplay: false,
					effect: "slide",
					mousewheel: true,
					navigation: {
						nextEl: '.swiper-button-next',
						prevEl: '.swiper-button-prev',
					},
					on: {
						init: function () {
							
							$('.swiper-slide-active').find('video').each(function() {
								$(this).get(0).play();
							});	
							
						},
						progress: function() {
							if ($('.swiper-slide').first().hasClass('swiper-slide-active')){
								$('body').addClass('scale-up-top');
							} else { 
								$('body').removeClass('scale-up-top');
							}
							
							if ($('.swiper-slide').last().hasClass('swiper-slide-active')){
								$('body').addClass('scale-up-bottom');
							} else { 
								$('body').removeClass('scale-up-bottom');
							}
						},			
						slideChangeTransitionStart: function () {						
							
							var slidertitleheight = $(".title").height()
							
							TweenMax.to($('.swiper-slide-active').prev().find('.title'), 0.4, {y:-slidertitleheight, opacity:1, ease:Power1.easeInOut})
							TweenMax.to($('.swiper-slide-active').find('.title'), 0.8, {y:0, opacity:1, delay:0, ease:Power1.easeInOut})
							TweenMax.to($('.swiper-slide-active').next().find('.title'), 0.4, {y:slidertitleheight, opacity:1, ease:Power1.easeInOut})
							
							TweenMax.to($('.swiper-slide-active').prev().find('.subtitle'), 0.4, {y:-40, opacity:1, ease:Power1.easeInOut})
							TweenMax.to($('.swiper-slide-active').find('.subtitle'), 0.7, {y:0, opacity:1, delay:0.1, ease:Power1.easeInOut})
							TweenMax.to($('.swiper-slide-active').next().find('.subtitle'), 0.4, {y:40, opacity:1, ease:Power1.easeInOut})
								
							
							$('.swiper-slide-active').find('video').each(function() {
								$(this).get(0).play();
							}); 					
							
						},		
						slideChangeTransitionEnd: function () {	
							
							$('.swiper-slide-prev').find('video').each(function() {
								$(this).get(0).pause();
							});
							
							$('.swiper-slide-next').find('video').each(function() {
								$(this).get(0).pause();
							});
							
						}
					},
				};
								
				var swiper = new Swiper(".swiper-container", swiperOptions);
			}	

			
			$("footer").addClass("showcase-carousel-footer")
		
			
			if ($(window).width() >= 1024) {
			
				$('#showcase-holder').on('mousedown', function(event) {				
					event.preventDefault();
					$( "#ball" ).removeClass("hold");
					TweenMax.to('#ball', 0.6,{transformOrigin: '15px 15px', borderWidth: '1px', scale: 1.6});
					TweenMax.to('#hold-event', 0.6,{scale:0});
					var progress = $('#hold-event');
					TweenMax.to(progress, 0.6, {force3D:true, backgroundColor : 'rgba(255, 255, 255, 1)'﻿, onComplete:function(){
						
						
						var dragSwiper = document.querySelector('.swiper-container').swiper;
						dragSwiper.allowTouchMove = true;
						
						TweenMax.to('#showcase-holder-wrap', 1,{scale: 0.7, ease:Power4.easeOut});
						
						$('body').addClass('scale-up');
						
						if ($('.swiper-slide').first().hasClass('swiper-slide-active')){
							$('body').addClass('scale-up-top');
						} else { 
							$('body').removeClass('scale-up-top');
						}
						
						if ($('.swiper-slide').last().hasClass('swiper-slide-active')){
							$('body').addClass('scale-up-bottom');
						} else { 
							$('body').removeClass('scale-up-bottom');
						}		
						
						TweenMax.to(progress, 0.3,{force3D:true, backgroundColor : 'rgba(255, 255, 255, 0)'});
						
						
						TweenMax.to($('.swiper-slide').find('.title'), 0, {y:0, opacity:1, delay:0, ease:Power1.easeInOut})
						TweenMax.to($('.swiper-slide').find('.subtitle'), 0.4, {y:40, opacity:1, delay:0, ease:Power1.easeInOut})
						
				  }});
				});
				
				$('#showcase-holder').on('mouseup', function(event) {
					
					var dragSwiper = document.querySelector('.swiper-container').swiper;
					dragSwiper.allowTouchMove = false;
						
					TweenMax.to('#showcase-holder-wrap', 0.4,{scale:1, delay:0.5});
					TweenMax.to('#ball', 0.2,{borderWidth: '2px', scale:1, x: -15, y: -15});
					TweenMax.to('#hold-event', 0.3,{force3D:true, scale:1, width:26, height:26, backgroundColor : 'rgba(255, 255, 255, 0)'});
					
					$('body').removeClass('scale-up').removeClass('scale-up-bottom').removeClass('scale-up-top');
					TweenMax.to($('.swiper-slide-active').find('.subtitle'), 0.5, {y:0, opacity:1, delay:0.1, ease:Power1.easeInOut})				
				});
			
			}
			
			$("#showcase-carousel-slider .title").mouseenter(function(e) {	
				$( "#ball" ).addClass("with-icon");				
			});
			
			$("#showcase-carousel-slider .title").mouseleave(function(e) {
				$("#ball").removeClass("with-icon");
			});	
			
			$(".section-image").mouseenter(function(e) {					
				$( "#ball" ).addClass("hold")
			});
			
			$(".section-image").mouseleave(function(e) {					
				$( "#ball" ).removeClass("hold")
			});
			
			TweenMax.set($('.swiper-slide-active').find('.title'), {y:180});
			TweenMax.set($('.swiper-slide-active').find('.subtitle'), {y:40});
			
			
			TweenMax.to($('.swiper-slide-active').find('.title'), 0.8, {force3D:true, y:0, delay:0.2, ease:Power2.easeOut});
			TweenMax.to($('.swiper-slide-active').find('.subtitle'), 0.7, {force3D:true, y:0, delay:0.3, ease:Power2.easeOut});
			
		}	
		
			
	}//End Showcase	Carousel		


/*--------------------------------------------------
Function Portfolio
---------------------------------------------------*/	
		
	function Portfolio() {	
			
		if( $('#portfolio-wrap').length > 0 ){			
			
			if ($("body").hasClass("smooth-scroll")) {
				var elem = document.querySelector("#content-scroll");
				var scrollbar = Scrollbar.init(elem,
				{
					renderByPixels: true,
					damping:0.05
				});
			}
			
			var $container = $('#portfolio');
		
			if ($.fn.isotope) $container.isotope({
				layoutMode: 'packery',
			  itemSelector: '.item',
			  gutter:0,
			  transitionDuration: "0.5s"
			});
			
			$('#filters a').on('click', function() {
				$('#filters a').removeClass('active');
				$(this).addClass('active');
				$('.item').addClass('item-margins');
				var selector = $(this).attr('data-filter');
				if ($.fn.isotope) $container.isotope({ filter: selector }, function( $changedItems, instance ) {
				  instance.$allAtoms.filter('.isotope-hidden').removeClass('is-filtered');
				  instance.$filteredAtoms.addClass('is-filtered');
				});		
				return false;
			});
			
			$("#all").trigger('click');
				
			$('.item').each(function() {
				var image = $(this).find('.item-image').data('src');	
				$(this).find('.item-image').css({'background-image': 'url(' + image + ')'});
			});
			
			
			$(".item-image").mouseenter(function(e) {	
				TweenMax.to('#ball', 0.2,{transformOrigin: '15px 15px', borderWidth: '1px', scale: 1.8});
				TweenMax.to('#ball-loader', 0.2,{borderWidth: '1px', top: 1, left: 1});
				$( "#ball" ).addClass("with-icon").append( '<i class="fa fa-plus"></i>' );
				$(this).find('video').each(function() {
					$(this).get(0).play();
				});
			});
			
			$('.item-image').on('mousedown', function(event) {
				return false;
			});
				
			$(".item-image").mouseleave(function(e) {
				TweenMax.to('#ball', 0.2,{borderWidth: '2px', scale:1, x: -15, y: -15});
				TweenMax.to('#ball-loader', 0.2,{borderWidth: '2px', top: 0, left: 0});
				$("#ball").removeClass("with-icon");
				$('#ball i').remove();
				$(this).find('video').each(function() {
					$(this).get(0).pause();
				});
			});
			
			$("#main-page-content").mouseenter(function(e) {					
				$( "#ball" ).addClass("hold")
			});
			
			$("#main-page-content").mouseleave(function(e) {					
				$( "#ball" ).removeClass("hold")
			});
			
			
			$('#main-page-content.portfolio-page').on('mousedown', function(event) {				
				event.preventDefault();
				$( "#ball" ).removeClass("hold");
				TweenMax.to('#ball', 1,{width:60, height:60});
				TweenMax.to('#hold-event', 1,{scale:0, width:56, height:56});
				var progress = $('#hold-event');
				TweenMax.to(progress, 1, {force3D:true, backgroundColor : 'rgba(255, 255, 255, 1)'﻿, onComplete:function(){
					
					//Execute trigger click here
					var heroheight = $("#hero").height() 
					if ($("body").hasClass("smooth-scroll")) {
						TweenLite.to(scrollbar, 1.5, {scrollTo:heroheight, ease:Power4.easeInOut});
					} else {
						TweenLite.to(window, 1.5, {scrollTo:heroheight, ease:Power4.easeInOut});
					}
					
					TweenMax.to(progress, 0.3,{force3D:true, backgroundColor : 'rgba(255, 255, 255, 0)'});
					TweenMax.to('#ball', 0.3,{width:30, height:30});
					TweenMax.to($("#hero"), 2, {force3D:true, scale: 1, opacity:0, delay:0, ease:Power2.easeInOut});
					TweenMax.to($("#main"), 0.6, {force3D:true, scale: 1, opacity:0.3, delay:0, ease:Power2.easeInOut});
					$('#filters-overlay').addClass('active');
					TweenMax.to($(".below-caption .item-caption"), 0.5, {opacity:0, delay:0.2, ease:Power2.easeOut});
					
					//Fade In Navigation Lists
					TweenMax.set($(".filters-info"), {y:30, opacity:0});
					TweenMax.to($(".filters-info"), 0.4, {force3D:true, y:0, opacity:1, delay:0.7, ease:Power2.easeOut});
					var tlMenu = new TimelineLite();
					tlMenu.set($(".filters-timeline"), {y:60, opacity:0});
					$(".filters-timeline").each(function(index, element) {
						tlMenu.to(element, 0.5, {y:0, opacity:1, delay:0.8, ease:Power3.easeOut}, index * 0.1)
					});
			  }});
			});
			
			$('#main-page-content.portfolio-page').on('mouseup touchend', function(event) {
				$( "#ball" ).addClass("hold")
				TweenMax.to('#ball', 0.3,{width:30, height:30});
				TweenMax.to('#hold-event', 0.3,{force3D:true, scale:1, width:26, height:26, backgroundColor : 'rgba(255, 255, 255, 0)'});
			});
			
			//Overlay Menu
			$('#show-filters, #close-filters').on('click', function() {			
				$('#filters-overlay').toggleClass('active');
				var navtitleheight = $(".hero-title").height()
				var navsubtitleheight = $(".hero-subtitle").height()
				
				setTimeout( function(){			
					if ($('#filters-overlay').hasClass("active")) {	
						TweenMax.to($("#hero, #show-filters"), 0.6, {force3D:true, scale: 1, opacity:0, delay:0.6, ease:Power2.easeInOut});
						TweenMax.to($("#main"), 0.6, {force3D:true, scale: 1, opacity:0.3, delay:0, ease:Power2.easeInOut});					
						TweenMax.to($(".below-caption .item-caption"), 0.3, {opacity:0, ease:Power2.easeOut});
						
						//Fade In Navigation Lists
						TweenMax.set($(".filters-info"), {y:30, opacity:0});
						TweenMax.to($(".filters-info"), 0.4, {force3D:true, y:0, opacity:1, delay:0.7, ease:Power2.easeOut});
						var tlMenu = new TimelineLite();
						tlMenu.set($(".filters-timeline"), {y:60, opacity:0});
						$(".filters-timeline").each(function(index, element) {
							tlMenu.to(element, 0.5, {y:0, opacity:1, delay:0.8, ease:Power3.easeOut}, index * 0.1)
						});
							
					} else {					
						
						TweenMax.to($("#hero, #show-filters"), 0.6, {force3D:true, scale: 1, opacity:1, delay:0.3, ease:Power2.easeInOut});
						TweenMax.to($("#main"), 0.6, {force3D:true, scale: 1, opacity:1, delay:0.3, ease:Power2.easeInOut});					
						TweenMax.to($(".below-caption .item-caption"), 0.5, {opacity:1, delay:0.5, ease:Power2.easeOut});
						
						//Fade Out Navigation Lists
						TweenMax.to($(".filters-info"), 0.2, {force3D:true, y:-30, opacity:0, delay:0, ease:Power1.easeIn});					
						var tlMenu = new TimelineLite();
						$(".filters-timeline, .jssocials-share").each(function(index, element) {
							tlMenu.to(element, 0.25, {opacity:0, y:-60, delay:0.1, ease:Power1.easeIn }, index * 0.1)
						});
						TweenMax.to('#hold-event', 0.3,{force3D:true, scale:1, width:26, height:26, backgroundColor : 'rgba(255, 255, 255, 0)'});	
						TweenMax.to('#ball', 0.1,{borderWidth: '2px', scale:1, x: -15, y: -15});
						$("#ball").removeClass("close-icon");
						$('#ball i').remove();
						
					}							
				} , 20 );
			});
			
			
			$("#close-filters").mouseenter(function(e) {	
				TweenMax.to('#ball', 0.1,{transformOrigin: '15px 15px', borderWidth: '1px', scale: 1.8});
				TweenMax.to('#ball-loader', 0.1,{borderWidth: '1px', top: 1, left: 1});
				$( "#ball" ).addClass("close-icon").append( '<i class="fa fa-times"></i>' );
			});
				
			$("#close-filters").mouseleave(function(e) {
				TweenMax.to('#ball', 0.1,{borderWidth: '2px', scale:1, x: -15, y: -15});
				TweenMax.to('#ball-loader', 0.1,{borderWidth: '2px', top: 0, left: 0});
				$("#ball").removeClass("close-icon");
				$('#ball i').remove();
			});
			
			if (typeof FitThumbScreen === 'function') FitThumbScreen(); // Apolograma limpieza
			
		}	
	
	}//End Portfolio
	
	
	/*--------------------------------------------------
Function Blog
---------------------------------------------------*/
	
	function Blog() {
		
		$(".article-link-img").mouseenter(function(e) {	
			TweenMax.to('#ball', 0.2,{transformOrigin: '15px 15px', borderWidth: '1px', scale: 1.8});
			TweenMax.to('#ball-loader', 0.2,{borderWidth: '1px', top: 1, left: 1});
			$( "#ball" ).addClass("with-icon").append( '<i class="fa fa-plus"></i>' );			
		});
			
		$(".article-link-img").mouseleave(function(e) {
			TweenMax.to('#ball', 0.2,{borderWidth: '2px', scale:1, x: -15, y: -15});
			TweenMax.to('#ball-loader', 0.2,{borderWidth: '2px', top: 0, left: 0});
			$("#ball").removeClass("with-icon");
			$('#ball i').remove();
		});
		
		$('#open-sidebar, #open-sidebar-nav, #black-fade').on('click', function() {
			$('#open-sidebar').toggleClass('open');
			$('#sidebar').toggleClass('open');
			$('#black-fade').toggleClass('fade-in');
		});
		
		$("#black-fade").mouseenter(function(e) {	
			TweenMax.to('#ball', 0.1,{transformOrigin: '15px 15px', borderWidth: '1px', scale: 2});
			$( "#ball" ).addClass("with-icon").append( '<i class="fa fa-times"></i>' );
		});
					
		$("#black-fade").mouseleave(function(e) {
			TweenMax.to('#ball', 0.1,{borderWidth: '2px', scale:1, x: -15, y: -15});
			$("#ball").removeClass("with-icon");
			$('#ball i').remove();
		});
		
		$("#black-fade").on('click', function() {	
			TweenMax.to('#ball', 0.1,{borderWidth: '2px', scale:1, x: -15, y: -15});
			$("#ball").removeClass("with-icon");
			$('#ball i').remove();
		});
		
		$( "select" ).wrap( "<div class='select hide-ball'></div>" );
		
		if( $('#blog').length > 0 ){
			
			const getMousePos = (e) => {
				let posx = 0;
				let posy = 0;
				if (!e) e = window.event;
				if (e.pageX || e.pageY) {
					posx = e.pageX;
					posy = e.pageY;
				}
				else if (e.clientX || e.clientY) 	{
					posx = e.clientX + document.body.scrollLeft + document.documentElement.scrollLeft;
					posy = e.clientY + document.body.scrollTop + document.documentElement.scrollTop;
				}
				return { x : posx, y : posy }
			}
			
			class HoverImgFx1 {
				constructor(el) {
					this.DOM = {el: el};
					this.DOM.reveal = document.createElement('div');
					this.DOM.reveal.className = 'hover-reveal';
					this.DOM.reveal.innerHTML = `<div class="hover-reveal__inner"><div class="hover-reveal__img" style="background-image:url(${this.DOM.el.dataset.img})"></div></div>`;
					this.DOM.el.appendChild(this.DOM.reveal);
					this.DOM.revealInner = this.DOM.reveal.querySelector('.hover-reveal__inner');
					this.DOM.revealInner.style.overflow = 'hidden';
					this.DOM.revealImg = this.DOM.revealInner.querySelector('.hover-reveal__img');
		
					this.initEvents();
				}
				initEvents() {
					this.positionElement = (ev) => {
						const mousePos = getMousePos(ev);
						if ($("body").hasClass("smooth-scroll")) {
							
							var scrollbar = window.smooth_scrollbar;
							
							this.DOM.reveal.style.top = `${mousePos.y+scrollbar.offset.y-150}px`;
							this.DOM.reveal.style.left = `${mousePos.x-100-scrollbar.offset.x}px`;
						}
						else{
							
							const docScrolls = {
								left : document.body.scrollLeft + document.documentElement.scrollLeft, 
								top : document.body.scrollTop + document.documentElement.scrollTop
							};
							
							this.DOM.reveal.style.top = `${mousePos.y-150-docScrolls.top}px`;
							this.DOM.reveal.style.left = `${mousePos.x-100-docScrolls.left}px`;
						}
						
					};
					this.mouseenterFn = (ev) => {
						this.positionElement(ev);
						this.showImage();
					};
					this.mousemoveFn = ev => requestAnimationFrame(() => {
						this.positionElement(ev);
					});
					this.mouseleaveFn = () => {
						this.hideImage();
					};
					
					this.DOM.el.addEventListener('mouseenter', this.mouseenterFn);
					this.DOM.el.addEventListener('mousemove', this.mousemoveFn);
					this.DOM.el.addEventListener('mouseleave', this.mouseleaveFn);
				}
				showImage() {
					TweenMax.killTweensOf(this.DOM.revealInner);
					TweenMax.killTweensOf(this.DOM.revealImg);
		
					this.tl = new TimelineMax({
						onStart: () => {
							this.DOM.reveal.style.opacity = 1;
							TweenMax.set(this.DOM.el, {zIndex: 1000});
						}
					})
					.add('begin')
					.add(new TweenMax(this.DOM.revealInner, 0.3, {
						ease: Sine.easeOut,
						startAt: {x: '-100%'},
						x: '0%'
					}), 'begin')
					.add(new TweenMax(this.DOM.revealImg, 0.3, {
						ease: Sine.easeOut,
						startAt: {x: '100%'},
						x: '0%'
					}), 'begin');
				}
				hideImage() {
					TweenMax.killTweensOf(this.DOM.revealInner);
					TweenMax.killTweensOf(this.DOM.revealImg);
		
					this.tl = new TimelineMax({
						onStart: () => {
							TweenMax.set(this.DOM.el, {zIndex: 999});
						},
						onComplete: () => {
							TweenMax.set(this.DOM.el, {zIndex: ''});
							TweenMax.set(this.DOM.reveal, {opacity: 0});
						}
					})
					.add('begin')
					.add(new TweenMax(this.DOM.revealInner, 0.3, {
						ease: Sine.easeOut,
						x: '100%'
					}), 'begin')
					
					.add(new TweenMax(this.DOM.revealImg, 0.3, {
						ease: Sine.easeOut,
						x: '-100%'
					}), 'begin');
				}
			}
			
			Array.from(document.querySelectorAll('[data-fx="1"] > article.has-post-thumbnail, article.has-post-thumbnail[data-fx="1"]')).forEach(link => new HoverImgFx1(link));
			
		}
		
	
	}//End Blog		

	

/*--------------------------------------------------
Function Shortcodes
---------------------------------------------------*/
	
	function Shortcodes() {
		
		// Accordion	  
		
		$('dd.accordion-content').slideUp(1).addClass('hide');		
		$('dl.accordion').on('click', 'dt', function() {
			$(this).addClass('accordion-active').next().slideDown(200).siblings('dd.accordion-content').slideUp(200).prev().removeClass('accordion-active');						
		});	
		$('dl.accordion').on('click', 'dt.accordion-active', function() {
			$(this).removeClass('accordion-active').siblings('dd.accordion-content').slideUp(200);
		});
		
		$(".flexnav").flexNav({ 'animationSpeed' : 250 });
	
	}//End Shortcodes
	
	
	
/*--------------------------------------------------
Function Sliders
---------------------------------------------------*/
	
	function Sliders() {

		// Apolograma limpieza: Owl Carousel ya no se carga (sin uso en el sitio).
		if (!$.fn.owlCarousel) return;

		$('.slider').owlCarousel({
			loop:true,
			margin:500,
			center: true,
			autoHeight:false,
			nav:true,
			navSpeed: 500,
			items:1,			
		});
		
		$( ".slider .owl-prev" ).removeClass( "parallax-wrap" );
		$( ".slider .owl-next" ).removeClass( "parallax-wrap" );
		
		if( $('.carousel').length > 0 ){
		
			$('.carousel').owlCarousel({
				loop:true,
				margin:20,
				autoHeight:false,
				navSpeed: 600,
				nav:true,
				responsive:{
					0:{
						items:1
					},
					479:{
						items:2
					},
					1024:{
						items:3
					},
					1466:{
						items:3
					}
				}
			});
			
			$( ".carousel .owl-prev" ).removeClass( "parallax-wrap" );
			$( ".carousel .owl-next" ).removeClass( "parallax-wrap" );
			
		}
				
		$(".owl-prev").mouseenter(function(e) {	
			TweenMax.to('#ball', 0.1,{transformOrigin: '15px 15px', borderWidth: '1px', scale: 2});
			TweenMax.to('#ball-loader', 0.1,{borderWidth: '1px', top: 1, left: 1});
			$( "#ball" ).addClass("with-icon").append( '<i class="fa fa-chevron-left"></i>' );
		});
			
		$(".owl-prev").mouseleave(function(e) {
			TweenMax.to('#ball', 0.1,{borderWidth: '2px', scale:1, x: -15, y: -15});
			TweenMax.to('#ball-loader', 0.1,{borderWidth: '2px', top: 0, left: 0});
			$("#ball").removeClass("with-icon");
			$('#ball i').remove();
		});
		
		$(".owl-next").mouseenter(function(e) {	
			TweenMax.to('#ball', 0.1,{transformOrigin: '15px 15px', borderWidth: '1px', scale: 2});
			TweenMax.to('#ball-loader', 0.1,{borderWidth: '1px', top: 1, left: 1});
			$( "#ball" ).addClass("with-icon").append( '<i class="fa fa-chevron-right"></i>' );
		});
			
		$(".owl-next").mouseleave(function(e) {
			TweenMax.to('#ball', 0.1,{borderWidth: '2px', scale:1, x: -15, y: -15});
			TweenMax.to('#ball-loader', 0.1,{borderWidth: '2px', top: 0, left: 0});
			$("#ball").removeClass("with-icon");
			$('#ball i').remove();
		});		
		
		if( $('.text-carousel').length > 0 ){		
			$(".text-carousel").owlCarousel({	
				loop:true,
				dots:false,
				items:1,
				autoplay:false,
				smartSpeed: 750,
				autoHeight:true,
				autoplayHoverPause:true,
				nav:true,
				navText: ["<div class='prev-testimonial parallax-element'><i class='fa fa-chevron-left' aria-hidden='true'></i></div>","<div class='next-testimonial parallax-element'><i class='fa fa-chevron-right' aria-hidden='true'></i></div>"],
			});
		}
		
		
	}//End Sliders	
	
	
/*--------------------------------------------------
Function Justified Grid
---------------------------------------------------*/	
	
	function JustifiedGrid() {

		if (!$.fn.justifiedGallery) return;
		if( $('#justified-grid').length > 0 ){
		
			$('#justified-grid').justifiedGallery({
				rowHeight : 300,
				lastRow : 'nojustify',
				margins : 10
			});
		
		}
		
	}//End Justified Grid	
	
	
/*--------------------------------------------------
Function Lightbox
---------------------------------------------------*/
	
	function Lightbox() {

		// Apolograma limpieza: Magnific Popup ya no se carga; los enlaces
		// .image-link quedan como enlaces normales a la imagen.
		if ($.fn.magnificPopup) $('.image-link').magnificPopup({
		  	type: 'image',
			mainClass: 'mfp-with-zoom',	
			gallery: {
			  enabled:true
			},		
			zoom: {
				enabled: true, 			
				duration: 300, 
				easing: 'ease-in-out', 
				opener: function(openerElement) {
					return openerElement.is('img') ? openerElement : openerElement.find('img');
				}
			}			
		});
		
		$(".image-link").mouseenter(function(e) {	
			TweenMax.to('#ball', 0.1,{transformOrigin: '15px 15px', borderWidth: '1px', scale: 1.8});
			TweenMax.to('#ball-loader', 0.1,{borderWidth: '1px', top: 1, left: 1});
			$( "#ball" ).addClass("with-icon").append( '<i class="fa fa-plus"></i>' );
		});
			
		$(".image-link").mouseleave(function(e) {
			TweenMax.to('#ball', 0.1,{borderWidth: '2px', scale:1,  x: -15, y: -15});
			TweenMax.to('#ball-loader', 0.1,{borderWidth: '2px', top: 0, left: 0});
			$("#ball").removeClass("with-icon");
			$('#ball i').remove();
		});
			
	}//End Lightbox	
	
	
/*--------------------------------------------------
Function Page PlayVideo
---------------------------------------------------*/	


	function PlayVideo() {
	
		if( $('.video-wrapper').length > 0 ){	
			
			
			$(".video-wrapper").mouseenter(function(e) {
				if ($(this).hasClass("play")) {
					$( "#ball" ).addClass("pause-movie")		
				}
				TweenMax.to('#ball', 0.1,{transformOrigin: '15px 15px', borderWidth: '1px', scale: 2});
				$( "#ball" ).addClass("over-movie").append( '<i class="fa fa-play"></i><i class="fa fa-pause"></i>' );
			});
			
			$(".video-wrapper").mouseleave(function(e) {
				TweenMax.to('#ball', 0.1,{borderWidth: '2px', scale:1, x: -15, y: -15});
				$("#ball").removeClass("over-movie").removeClass("pause-movie");
				$('#ball i').remove();
			});
			
			$(".video-wrapper .control").mouseenter(function(e) {	
				TweenMax.to('#ball', 0.2,{borderWidth: '20px', scale: 0});
			});
			
			$(".video-wrapper .control").mouseleave(function(e) {
				TweenMax.to('#ball', 0.1,{transformOrigin: '15px 15px', borderWidth: '1px', scale: 2});
			});
			
			var videocenter = ($(window).height() - $('.video-cover').height()) / 2
					
			////////////////////////////////////////////////////// REFACTOR //////////////////////////////////////////////////////
			// plays or pause the video function of its current state
			var playpause = function( videoObj ) {
				
				if( videoObj[0] != null ){
					if(videoObj[0].paused || videoObj[0].ended) {
						
						videoObj.parent().addClass('play');
						videoObj[0].play();
					}
					else {
						
						videoObj.parent().removeClass('play');
						videoObj[0].pause();
					}
				}
			};
			
			//Time format converter - 00:00
			var timeFormat = function(seconds){
				var m = Math.floor(seconds/60)<10 ? "0"+Math.floor(seconds/60) : Math.floor(seconds/60);
				var s = Math.floor(seconds-(m*60))<10 ? "0"+Math.floor(seconds-(m*60)) : Math.floor(seconds-(m*60));
				return m+":"+s;
			};
			
			// Events
			// click to video cover - will start the video
			$('.video-wrapper').on('click', function() {
				
				$('html,body').animate({scrollTop: $(this).offset().top - videocenter},390);		
				// hide the video cover in order to start playing
				$(this).find('.video-cover').addClass('hidden');
				
				$( "#ball" ).toggleClass("pause-movie");
				
				// pause first the other videos
				var current_wrapper = $(this);
				$('#main-page-content').find('.video-wrapper').each(function() {
					
					if( !current_wrapper.is( $(this) ) ){
						
						$(this).removeClass('play');
						$(this).find('video').each(function() {
							
							if( !$(this).get(0).paused && !$(this).get(0).ended ) {
								
								$(this).get(0).pause();
							}
						});
					}
					
				});
				
				// trigger the click for the inner video
				$(this).find('video').each(function() {

					playpause( $(this) );
				});

			});
			
			//fullscreen button clicked
			$('.btnFS').on('click', function( e ) {
					
				var parent_wrapper	= $(this).closest('.video-wrapper');
				var video_object 		= parent_wrapper.find('video');
					
				if($.isFunction(video_object[0].webkitEnterFullscreen)) {
					video_object[0].webkitEnterFullscreen();
				}	
				else if ($.isFunction(video_object[0].mozRequestFullScreen)) {
					video_object[0].mozRequestFullScreen();
				}
				else {
					alert('Your browsers doesn\'t support fullscreen');
				}
				
				// prevent video wrapper div responding the event
				e.stopPropagation();
				
			});
				
			//sound button clicked
			$('.sound').on('click', function( e ) {
					
				var parent_wrapper	= $(this).closest('.video-wrapper');
				var video_object 		= parent_wrapper.find('video');
					
				video_object[0].muted = !video_object[0].muted;
				$(this).toggleClass('muted');
				if(video_object[0].muted) {
					parent_wrapper.find('.volumeBar').css('width',0);
				}
				else{
					parent_wrapper.find('.volumeBar').css('width', video_object[0].volume*100+'%');
				}
				
				// prevent video wrapper div responding the event
				e.stopPropagation();
			});
			
			//progress bar (video timebar) clicked
			$('.progress').on('click', function( e ) {
				
				var parent_wrapper	= $(this).closest('.video-wrapper');
				var video_object 		= parent_wrapper.find('video');
									
				// calculate click position
				// and update video current time
				// as well as progress bar
				var maxduration 	= video_object[0].duration;
				var position 			= e.pageX - $(this).offset().left;
				var percentage 	= 100 * position / $(this).width();
				if(percentage > 100) {
					
					percentage = 100;
				}
				if(percentage < 0) {
					
					percentage = 0;
				}
				$('.timeBar').css('width', percentage+'%');	
				video_object[0].currentTime = maxduration * percentage / 100;
				
				// prevent video wrapper div responding the event
				e.stopPropagation();
			});
			
			$('#main-page-content').find('video').each(function() {
			
				var video = $(this);
				var video_wrapper = $(this).parent();
				
				//remove default control when JS loaded
				video[0].removeAttribute("controls");
				video_wrapper.find('.control').fadeIn(500);
				video_wrapper.find('.caption').fadeIn(500);
			 
				//before everything get started and we have the info about the video such as duration
				video.on('loadedmetadata', function() {
					
					var video_object = $(this);
					var parent_wrapper = $(this).parent();
					//set video properties
					parent_wrapper.find('.current').text(timeFormat(0));
					parent_wrapper.find('.duration').text(timeFormat(video[0].duration));
					
				});
				
				//display current video buffered progress
				video.on('progress', function() {
					
					var video_object 		= $(this);
					var parent_wrapper 	= $(this).parent();
					var maxduration 		= video_object [0].duration;
					
					if (maxduration > 0) {
					  for (var i = 0; i < video_object [0].buffered.length; i++) {
							if (video_object [0].buffered.start(video_object [0].buffered.length - 1 - i) <video_object [0].currentTime) {
								var perc = (video_object [0].buffered.end(video_object [0].buffered.length - 1 - i) / maxduration) * 100 + "%";
								parent_wrapper.find('.bufferBar').css('width',perc+'%');
								break;
							}
						}
					}
					
				});
				
				//display current video play time
				video.on('timeupdate', function() {
					
					var parent_wrapper 	= $(this).parent();
					var currentPos 			= $(this).get(0).currentTime;
					var maxduration 		= $(this).get(0).duration;
					var perc 					= 100 * currentPos / maxduration;
					parent_wrapper.find('.timeBar').css('width',perc+'%');	
					parent_wrapper.find('.current').text(timeFormat(currentPos));	
				});
				
				//video screen and play button clicked
				video.on('click', function() { 
					
					playpause( $(this) ); 
				});
				
				//video canplay event
				video.on('canplay', function() {
					
					var parent_wrapper = $(this).parent();
					parent_wrapper.find('.loading').fadeOut(100); //?
				});
				
				//video canplaythrough event
				//solve Chrome cache issue
				var completeloaded = false;
				video.on('canplaythrough', function() {
					
					completeloaded = true;
				});
				
				//video ended event
				video.on('ended', function() {		
					
					$(this).get(0).pause();
					$(this).parent().removeClass("play");
					$( "#ball" ).toggleClass("pause-movie");
				});
			
				//video seeking event
				video.on('seeking', function() {
					
					//if video fully loaded, ignore loading screen
					if(!completeloaded) { 
						var parent_wrapper = $(this).parent();
						parent_wrapper.find('.loading').fadeIn(200); //?
					}	
				});
				
				//video seeked event
				video.on('seeked', function() { });
				
				//video waiting for more data event
				video.on('waiting', function() {
					
					var parent_wrapper = $(this).parent();
					parent_wrapper.find('.loading').fadeIn(200); //?
				});
				
			});
			
		}
		
	}// End PlayVideo					
	
		
	/*--------------------------------------------------
	Function Load Via Ajax
	---------------------------------------------------*/	
		
	function LoadViaAjax() {		
		
		FirstLoad();		
		LazyLoad();
		QuickMenu();		
		Portfolio();
		Showcase();
		ShowcaseCarousel();
		Blog();			
		Shortcodes();
		Sliders();
		JustifiedGrid();
		Lightbox();
		PlayVideo();
		InitContactMap();		
	
	}//End Load Via Ajax	
	
	/*--------------------------------------------------
	Function AjaxLoad
	---------------------------------------------------*/	
	function AjaxLoad() {
		var e = {
				x: 0,
				y: 0
			},
			t = {
				x: 0,
				y: 0
			},
			n = .25,
			o = !1,
			a = document.getElementById("ball"),
			i = document.getElementById("ball-loader");
		TweenLite.set(a, {
			xPercent: -50,
			yPercent: -50
		}), document.addEventListener("mousemove", function(t) {
			var n = window.pageYOffset || document.documentElement.scrollTop;
			e.x = t.pageX, e.y = t.pageY - n
		}), TweenLite.ticker.addEventListener("tick", function() {
			o || (t.x += (e.x - t.x) * n, t.y += (e.y - t.y) * n, TweenLite.set(a, {
				x: t.x,
				y: t.y
			}))
		}), $(".parallax-wrap").mouseenter(function(e) {
			TweenMax.to(this, .3, {
				scale: 2
			}), TweenMax.to(a, .3, {
				scale: 2,
				borderWidth: "1px",
				opacity: .2
			}), TweenMax.to(i, .3, {
				scale: 2,
				borderWidth: "1px",
				top: 1,
				left: 1
			}), TweenMax.to($(this).children(), .3, {
				scale: .5
			}), o = !0
		}), $(".parallax-wrap").mouseleave(function(e) {
			TweenMax.to(this, .3, {
				scale: 1
			}), TweenMax.to(a, .3, {
				scale: 1,
				borderWidth: "2px",
				opacity: 1
			}), TweenMax.to(i, .3, {
				scale: 1,
				borderWidth: "2px",
				top: 0,
				left: 0
			}), TweenMax.to($(this).children(), .3, {
				scale: 1,
				x: 0,
				y: 0
			}), o = !1
		}), $(".parallax-wrap").mousemove(function(e) {
			var n, o, i, l, r, d, c, s, p, h, x, u, w, f, m;
			n = e, o = 2, i = this.getBoundingClientRect(), l = n.pageX - i.left, r = n.pageY - i.top, d = window.pageYOffset || document.documentElement.scrollTop, t.x = i.left + i.width / 2 + (l - i.width / 2) / o, t.y = i.top + i.height / 2 + (r - i.height / 2 - d) / o, TweenMax.to(a, .3, {
				x: t.x,
				y: t.y
			}), s = e, p = c = this, h = c.querySelector(".parallax-element"), x = 20, u = p.getBoundingClientRect(), w = s.pageX - u.left, f = s.pageY - u.top, m = window.pageYOffset || document.documentElement.scrollTop, TweenMax.to(h, .3, {
				x: (w - u.width / 2) / u.width * x,
				y: (f - u.height / 2 - m) / u.height * x,
				ease: Power2.easeOut
			})
		}), $(".hide-ball").mouseenter(function(e) {
			TweenMax.to("#ball", .2, {
				borderWidth: "1px",
				scale: 2,
				opacity: 0
			})
		}), $(".hide-ball").mouseleave(function(e) {
			TweenMax.to("#ball", .3, {
				borderWidth: "2px",
				scale: 1,
				opacity: 1
			})
		}), $(".link").mouseenter(function(e) {
			TweenMax.to("#ball", .2, {
				borderWidth: "0px",
				scale: 3,
				backgroundColor: "rgba(127, 127, 127, 1)",
				opacity: .15
			})
		}), $(".link").mouseleave(function(e) {
			TweenMax.to("#ball", .3, {
				borderWidth: "2px",
				scale: 1,
				backgroundColor: "rgba(127, 127, 127, 0)",
				opacity: 1
			})
		}), $("p a, .widget a, .cancel-reply").mouseenter(function(e) {
			TweenMax.to("#ball", .2, {
				borderWidth: "0px",
				scale: 3,
				backgroundColor: "rgba(127, 127, 127, 1)",
				opacity: .15
			})
		}), $("p a, .widget a, .cancel-reply").mouseleave(function(e) {
			TweenMax.to("#ball", .3, {
				borderWidth: "2px",
				scale: 1,
				backgroundColor: "rgba(127, 127, 127, 0)",
				opacity: 1
			})
		}), jQuery(document).ready(function() {
			var e = !1,
				n = "";
	
			function l(t, o) {
				e = !0, $("body").addClass("page-is-changing"), $(".cd-cover-layer").one("webkitTransitionEnd otransitionend oTransitionEnd msTransitionEnd transitionend", function() {
					r(t, o), n = t, $(".cd-cover-layer").off("webkitTransitionEnd otransitionend oTransitionEnd msTransitionEnd transitionend")
				}), d() || (r(t, o), n = t)
			}
	
			function r(n, l) {
				n = "" == n ? "index.html" : n;
				var r = $('<div class="cd-main-content "></div>');
				r.load(n + " .cd-main-content > *", function(c) {
					$("main").html(r);
					var s = c.match(/<title[^>]*>([^<]+)<\/title>/)[1];
					$("head title").html(s), $("html, body").scrollTop(0);
					var p = d() ? 30 : 0;
					setTimeout(function() {
						$("body").removeClass("page-is-changing"), $(".cd-cover-layer").one("webkitTransitionEnd otransitionend oTransitionEnd msTransitionEnd transitionend", function() {
							e = !1, $(".cd-cover-layer").off("webkitTransitionEnd otransitionend oTransitionEnd msTransitionEnd transitionend")
						}), LoadViaAjax(), $(".parallax-wrap").mouseleave(function(e) {
							TweenMax.to(this, .3, {
								scale: 1
							}), TweenMax.to(a, .3, {
								scale: 1,
								borderWidth: "2px",
								opacity: 1
							}), TweenMax.to(i, .3, {
								scale: 1,
								borderWidth: "2px",
								top: 0,
								left: 0
							}), TweenMax.to($(this).children(), .3, {
								scale: 1,
								x: 0,
								y: 0
							}), o = !1
						}), $(".parallax-wrap").mouseenter(function(e) {
							TweenMax.to(this, .3, {
								scale: 2
							}), TweenMax.to(a, .3, {
								scale: 2,
								borderWidth: "1px",
								opacity: .2
							}), TweenMax.to(i, .3, {
								scale: 2,
								borderWidth: "1px",
								top: 1,
								left: 1
							}), TweenMax.to($(this).children(), .3, {
								scale: .5
							}), o = !0
						}), $(".parallax-wrap").mousemove(function(e) {
							var n, o, i, l, r, d, c, s, p, h, x, u, w, f, m;
							n = e, o = 2, i = this.getBoundingClientRect(), l = n.pageX - i.left, r = n.pageY - i.top, d = window.pageYOffset || document.documentElement.scrollTop, t.x = i.left + i.width / 2 + (l - i.width / 2) / o, t.y = i.top + i.height / 2 + (r - i.height / 2 - d) / o, TweenMax.to(a, .3, {
								x: t.x,
								y: t.y
							}), s = e, p = c = this, h = c.querySelector(".parallax-element"), x = 20, u = p.getBoundingClientRect(), w = s.pageX - u.left, f = s.pageY - u.top, m = window.pageYOffset || document.documentElement.scrollTop, TweenMax.to(h, .3, {
								x: (w - u.width / 2) / u.width * x,
								y: (f - u.height / 2 - m) / u.height * x,
								ease: Power2.easeOut
							})
						}), TweenMax.to("#ball", .3, {
							borderWidth: "2px",
							scale: 1,
							opacity: 1
						}), $(".hide-ball").mouseenter(function(e) {
							TweenMax.to("#ball", .2, {
								borderWidth: "1px",
								scale: 2,
								opacity: 0
							})
						}), $(".hide-ball").mouseleave(function(e) {
							TweenMax.to("#ball", .3, {
								borderWidth: "2px",
								scale: 1,
								opacity: 1
							})
						}), $(".link").mouseenter(function(e) {
							TweenMax.to("#ball", .2, {
								borderWidth: "0px",
								scale: 3,
								backgroundColor: "rgba(127, 127, 127, 1)",
								opacity: .15
							})
						}), $(".link").mouseleave(function(e) {
							TweenMax.to("#ball", .3, {
								borderWidth: "2px",
								scale: 1,
								backgroundColor: "rgba(127, 127, 127, 0)",
								opacity: 1
							})
						}),$("p a, .widget a, .cancel-reply").mouseenter(function(e) {
							TweenMax.to("#ball", .2, {
								borderWidth: "0px",
								scale: 3,
								backgroundColor: "rgba(127, 127, 127, 1)",
								opacity: .15
							})
						}), $("p a, .widget a, .cancel-reply").mouseleave(function(e) {
							TweenMax.to("#ball", .3, {
								borderWidth: "2px",
								scale: 1,
								backgroundColor: "rgba(127, 127, 127, 0)",
								opacity: 1
							})
						}), d() || (e = !1)
					}, p), n != window.location && l && window.history.pushState({
						path: n
					}, "", n)
				})
			}
	
			function d() {
				return $("html").hasClass("csstransitions")
			}
			firstLoad = !1, $("body").on("click", '[data-type="page-transition"]', function(t) {
				t.preventDefault();
				var n = $(this).attr("href");
				e || l(n, !0), firstLoad = !0
			}), $(window).on("popstate", function() {
				if (firstLoad) {
					var o = location.href;
					e || n == o || l(o, !1)
				}
				firstLoad = !0
			})
		})
	}
	
	/*--------------------------------------------------
	Function Page Load No Ajax
	---------------------------------------------------*/
	function PageLoadNoAjax() {
		var e = {
				x: 0,
				y: 0
			},
			t = {
				x: 0,
				y: 0
			},
			a = .25,
			o = !1,
			n = document.getElementById("ball"),
			l = document.getElementById("ball-loader");
		TweenLite.set(n, {
			xPercent: -50,
			yPercent: -50
		}), document.addEventListener("mousemove", function(t) {
			var a = window.pageYOffset || document.documentElement.scrollTop;
			e.x = t.pageX, e.y = t.pageY - a
		}), TweenLite.ticker.addEventListener("tick", function() {
			o || (t.x += (e.x - t.x) * a, t.y += (e.y - t.y) * a, TweenLite.set(n, {
				x: t.x,
				y: t.y
			}))
		}), $(".parallax-wrap").mouseleave(function(e) {
			TweenMax.to(this, .3, {
				scale: 1
			}), TweenMax.to(n, .3, {
				scale: 1,
				borderWidth: "2px",
				opacity: 1
			}), TweenMax.to(l, .3, {
				scale: 1,
				borderWidth: "2px",
				top: 0,
				left: 0
			}), TweenMax.to($(this).children(), .3, {
				scale: 1,
				x: 0,
				y: 0
			}), o = !1
		}), $(".parallax-wrap.bigger").mouseleave(function(e) {
			TweenMax.to(n, .3, {
				scale: 1,
				borderWidth: "2px"
			})
		}), $(".parallax-wrap").mouseenter(function(e) {
			TweenMax.to(this, .3, {
				scale: 2
			}), TweenMax.to(n, .3, {
				scale: 2,
				borderWidth: "1px",
				opacity: .2
			}), TweenMax.to(l, .3, {
				scale: 2,
				borderWidth: "1px",
				top: 1,
				left: 1
			}), TweenMax.to($(this).children(), .3, {
				scale: .5
			}), o = !0
		}), $(".parallax-wrap.bigger").mouseenter(function(e) {
			TweenMax.to(n, .3, {
				scale: 2.5,
				borderWidth: "1px"
			})
		}), $(".parallax-wrap").mousemove(function(e) {
			var a, o, l, i, r, c, d, p, x, s, u, w, h, g, m;
			a = e, o = 2, l = this.getBoundingClientRect(), i = a.pageX - l.left, r = a.pageY - l.top, c = window.pageYOffset || document.documentElement.scrollTop, t.x = l.left + l.width / 2 + (i - l.width / 2) / o, t.y = l.top + l.height / 2 + (r - l.height / 2 - c) / o, TweenMax.to(n, .3, {
				x: t.x,
				y: t.y
			}), p = e, x = d = this, s = d.querySelector(".parallax-element"), u = 20, w = x.getBoundingClientRect(), h = p.pageX - w.left, g = p.pageY - w.top, m = window.pageYOffset || document.documentElement.scrollTop, TweenMax.to(s, .3, {
				x: (h - w.width / 2) / w.width * u,
				y: (g - w.height / 2 - m) / w.height * u,
				ease: Power2.easeOut
			})
		}), $(".hide-ball").mouseenter(function(e) {
			TweenMax.to("#ball", .2, {
				borderWidth: "1px",
				scale: 2,
				opacity: 0
			})
		}), $(".hide-ball").mouseleave(function(e) {
			TweenMax.to("#ball", .3, {
				borderWidth: "2px",
				scale: 1,
				opacity: 1
			})
		}), $(".link, p a, .widget a, .cancel-reply").mouseenter(function(e) {
			TweenMax.to("#ball", .2, {
				borderWidth: "0px",
				scale: 3,
				backgroundColor: "rgba(127, 127, 127, 1)",
				opacity: .15
			})
		}), $(".link, p a, .widget a, .cancel-reply").mouseleave(function(e) {
			TweenMax.to("#ball", .3, {
				borderWidth: "2px",
				scale: 1,
				backgroundColor: "rgba(127, 127, 127, 0)",
				opacity: 1
			})
		})
		setTimeout( function(){
			$('#hero-bg-wrapper').find('video').each(function() {
				$(this).get(0).play();
			});
		} , 200 );
	}// End Page Load No Ajax	

});
	
/*--------------------------------------------------
	Function Contact Map & Init Contact Map
---------------------------------------------------*/

	function ContactMap() {

		if( jQuery('#map_canvas').length > 0 ){

			var map_marker_image 	= 'images/marker.png';
			var map_address 			= 'New York City'
			var map_zoom				= 16;
			var marker_title 				= 'Hello Friend!';
			var marker_text				= 'Here we are. Come to drink a coffee!';
			var map_type					= google.maps.MapTypeId.SATELLITE;

			if( typeof ClapatMapOptions != 'undefined' ){

				map_marker_image 	= ClapatMapOptions.map_marker_image;
				map_address 			= ClapatMapOptions.map_address;
				map_zoom				= Number(ClapatMapOptions.map_zoom);
				marker_title 				= ClapatMapOptions.marker_title;
				marker_text				= ClapatMapOptions.marker_text;
				if( ClapatMapOptions.map_type == 0 ){

					map_type = google.maps.MapTypeId.SATELLITE;
				}
				else{

					map_type = google.maps.MapTypeId.ROADMAP;
				}

			}

			var newstyle = [
				{
					"featureType": "all",
					"elementType": "labels.text.fill",
					"stylers": [
						{
							"saturation": 36
						},
						{
							"color": "#000000"
						},
						{
							"lightness": 40
						}
					]
				},
				{
					"featureType": "all",
					"elementType": "labels.text.stroke",
					"stylers": [
						{
							"visibility": "on"
						},
						{
							"color": "#000000"
						},
						{
							"lightness": 16
						}
					]
				},
				{
					"featureType": "all",
					"elementType": "labels.icon",
					"stylers": [
						{
							"visibility": "off"
						}
					]
				},
				{
					"featureType": "administrative",
					"elementType": "geometry.fill",
					"stylers": [
						{
							"color": "#000000"
						},
						{
							"lightness": 20
						}
					]
				},
				{
					"featureType": "administrative",
					"elementType": "geometry.stroke",
					"stylers": [
						{
							"color": "#000000"
						},
						{
							"lightness": 17
						},
						{
							"weight": 1.2
						}
					]
				},
				{
					"featureType": "landscape",
					"elementType": "geometry",
					"stylers": [
						{
							"color": "#000000"
						},
						{
							"lightness": 20
						}
					]
				},
				{
					"featureType": "poi",
					"elementType": "geometry",
					"stylers": [
						{
							"color": "#000000"
						},
						{
							"lightness": 21
						}
					]
				},
				{
					"featureType": "road.highway",
					"elementType": "geometry.fill",
					"stylers": [
						{
							"color": "#000000"
						},
						{
							"lightness": 17
						}
					]
				},
				{
					"featureType": "road.highway",
					"elementType": "geometry.stroke",
					"stylers": [
						{
							"color": "#000000"
						},
						{
							"lightness": 29
						},
						{
							"weight": 0.2
						}
					]
				},
				{
					"featureType": "road.arterial",
					"elementType": "geometry",
					"stylers": [
						{
							"color": "#000000"
						},
						{
							"lightness": 18
						}
					]
				},
				{
					"featureType": "road.local",
					"elementType": "geometry",
					"stylers": [
						{
							"color": "#000000"
						},
						{
							"lightness": 16
						}
					]
				},
				{
					"featureType": "transit",
					"elementType": "geometry",
					"stylers": [
						{
							"color": "#000000"
						},
						{
							"lightness": 19
						}
					]
				},
				{
					"featureType": "water",
					"elementType": "geometry",
					"stylers": [
						{
							"color": "#000000"
						},
						{
							"lightness": 17
						}
					]
				}
			];
						
			var settings = {
				zoom: map_zoom,
				center: new google.maps.LatLng(43.270441,6.640888),
				mapTypeControl: false,
				scrollwheel: false,
				draggable: true,
				panControl:false,
				scaleControl: false,
				zoomControl: false,
				streetViewControl:false,
				navigationControl: false,
				mapTypeId: map_type,
				styles: newstyle
			};


			var map = new google.maps.Map(document.getElementById("map_canvas"), settings);
			google.maps.event.addDomListener(window, "resize", function() {
				var center = map.getCenter();
				google.maps.event.trigger(map, "resize");
				map.setCenter(center);
			});
			var contentString = '<div id="content-map-marker" style="text-align:center; padding-top:10px; padding-left:10px">'+
				'<div id="siteNotice">'+
				'</div>'+
				'<h4 id="firstHeading" class="firstHeading" style="color:#000!important; font-weight:600; margin-bottom:0px;"><strong style="color:#000!important;">' + marker_title + '</strong></h4>'+
				'<div id="bodyContent">'+
				'<p color:#999; font-size:14px; margin-bottom:10px">' + marker_text + '</p>'+
				'</div>'+
				'</div>';
			var infowindow = new google.maps.InfoWindow({
				content: contentString
			});
			var companyImage = new google.maps.MarkerImage(map_marker_image,
				new google.maps.Size(58,63),<!-- Width and height of the marker -->
				new google.maps.Point(0,0),
				new google.maps.Point(35,20)<!-- Position of the marker -->
			);

			var latitude = 43.270441;
			var longitude = 6.640888;
			var geocoder = new google.maps.Geocoder();
			geocoder.geocode({'address':map_address}, function(results, status) {
				if(status == google.maps.GeocoderStatus.OK) {

					map.setCenter(results[0].geometry.location);

					latitude = results[0].geometry.location.lat();
					longitude = results[0].geometry.location.lng();

					var companyPos = new google.maps.LatLng(latitude, longitude);
					var companyMarker = new google.maps.Marker({
										position: companyPos,
										map: map,
										icon: companyImage,
										title:"Our Office",
										zIndex: 3});
									google.maps.event.addListener(companyMarker, 'click', function() {
										infowindow.open(map,companyMarker);
									});
				}
			});

		}

		return false

	} // End ContactMap

	function InitContactMap() {

		if( jQuery('#map_canvas').length > 0 ){

			if (typeof google != 'undefined' && typeof google.maps != 'undefined'){

				// google maps already loaded, call the function which draws the map
				ContactMap();

			} else {

				var map_api_key = '';
				if( typeof ClapatMapOptions != 'undefined' ){
					map_api_key = 'key=' + ClapatMapOptions.map_api_key;
				}
				var script = document.createElement('script');
				script.type = 'text/javascript';
				script.src = 'https://maps.googleapis.com/maps/api/js?' + map_api_key +
							'&callback=ContactMap';
				document.body.appendChild(script);
			}

		}
	} // End InitContactMap

