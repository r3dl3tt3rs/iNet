/* Touch gestures for the phone.

   swipeBack(el, opts): drag el to the right with your finger and it follows; let go past a third of the width
   (or flick) and it slides away and opts.commit() runs (normally: go back). Anything you reveal underneath
   (opts.under(): the previous card or the screen) slides in from a little to the left, like iOS.
   Only touch and pen start it, and only a mostly-horizontal drag: vertical drags scroll as normal.
   The element needs `touch-action: pan-y` so the browser leaves sideways moves to us.

   pull(scroller, opts): pull down from the very top of a screen to run opts.refresh(). */
(function (NW) {
  'use strict';
  const h = NW.h;
  const reduce = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  const DUR = 230;

  function set(el, x, anim) {
    if (!el) return;
    el.style.transition = anim ? 'transform ' + DUR + 'ms cubic-bezier(.2,.7,.3,1)' : 'none';
    el.style.transform = x == null ? '' : 'translate3d(' + x + 'px,0,0)';
  }
  function clear(el) { if (el) { el.style.transition = ''; el.style.transform = ''; } }

  function swipeBack(el, opts) {
    let s = null;   // { id, x0, y0, t0, on, x, lastX, lastT, w, under, veil, mv }
    function under() { return opts.under ? opts.under() : null; }
    el.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'mouse' || s) return;
      if (opts.canStart && !opts.canStart(e)) return;
      s = { id: e.pointerId, x0: e.clientX, y0: e.clientY, t0: e.timeStamp, on: false, x: 0, lastX: 0, lastT: e.timeStamp };
    });
    el.addEventListener('pointermove', function (e) {
      if (!s || e.pointerId !== s.id) return;
      const dx = e.clientX - s.x0, dy = e.clientY - s.y0;
      if (!s.on) {
        if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { s = null; return; }          // a scroll, not a swipe
        if (dx < -10) { s = null; return; }
        if (dx > 10 && dx > Math.abs(dy) * 1.2) {
          s.mv = opts.target ? opts.target() : el;
          s.on = true; s.w = (s.mv && s.mv.getBoundingClientRect().width) || window.innerWidth; s.under = under(); s.veil = opts.veil ? opts.veil() : null;
          try { el.setPointerCapture(e.pointerId); } catch (err) {}
          document.documentElement.classList.add('swiping');
          if (opts.start) opts.start();
        } else return;
      }
      s.x = Math.max(0, dx);
      const t = e.timeStamp;
      if (t - s.lastT > 12) { s.vx = (s.x - s.lastX) / Math.max(1, t - s.lastT); s.lastX = s.x; s.lastT = t; }
      const f = Math.min(1, s.x / s.w);
      set(s.mv, s.x, false);
      if (s.under) set(s.under, -0.22 * s.w * (1 - f), false);
      if (s.veil) { s.veil.style.transition = 'none'; s.veil.style.opacity = String(1 - f); }
    });
    function end(e, cancelled) {
      if (!s || (e && e.pointerId !== s.id)) return;
      const g = s; s = null;
      document.documentElement.classList.remove('swiping');
      if (!g.on) return;
      const go = !cancelled && (g.x > g.w * 0.33 || ((g.vx || 0) > 0.45 && g.x > 30));
      if (go) {
        set(g.mv, g.w, !reduce.matches);
        if (g.under) set(g.under, 0, !reduce.matches);
        if (g.veil) { g.veil.style.transition = 'opacity ' + DUR + 'ms'; g.veil.style.opacity = '0'; }
        const done = function () { if (g.under) clear(g.under); if (g.veil) { g.veil.style.transition = ''; g.veil.style.opacity = ''; } opts.commit(); };
        if (reduce.matches) done(); else setTimeout(done, DUR);
      } else {
        set(g.mv, 0, true);
        if (g.under) set(g.under, -0.22 * g.w, true);
        if (g.veil) { g.veil.style.transition = 'opacity ' + DUR + 'ms'; g.veil.style.opacity = ''; }
        setTimeout(function () { clear(g.mv); if (g.under) clear(g.under); if (g.veil) g.veil.style.transition = ''; if (opts.cancel) opts.cancel(); }, DUR);
      }
    }
    el.addEventListener('pointerup', function (e) { end(e, false); });
    el.addEventListener('pointercancel', function (e) { end(e, true); });
  }

  // ---- pull to refresh ---------------------------------------------------------------------------
  function pull(scroller, opts) {
    const ind = h('div.ptr', { 'aria-hidden': 'true' }, h('span.ptr-spin'), h('span.ptr-text', 'Pull to sync'));
    document.body.appendChild(ind);
    let y0 = null, x0 = 0, on = false, dist = 0, busy = false;
    const NEED = 64;
    function paint() {
      ind.style.transform = 'translate(-50%,' + (dist - 48) + 'px)';
      ind.style.opacity = String(Math.min(1, dist / NEED));
      ind.querySelector('.ptr-text').textContent = busy ? 'Syncing…' : dist >= NEED ? 'Release to sync' : 'Pull to sync';
      ind.classList.toggle('ready', dist >= NEED || busy);
    }
    scroller.addEventListener('touchstart', function (e) {
      if (busy || e.touches.length > 1 || scroller.scrollTop > 0 || (opts.canStart && !opts.canStart(e))) { y0 = null; return; }
      y0 = e.touches[0].clientY; x0 = e.touches[0].clientX; on = false; dist = 0;
    }, { passive: true });
    scroller.addEventListener('touchmove', function (e) {
      if (y0 == null) return;
      const dy = e.touches[0].clientY - y0, dx = e.touches[0].clientX - x0;
      if (!on) {
        if (dy > 10 && dy > Math.abs(dx) * 1.5 && scroller.scrollTop <= 0) on = true;
        else if (dy < 0 || Math.abs(dx) > 10) { y0 = null; return; }
        else return;
      }
      e.preventDefault();
      dist = Math.min(110, (dy - 10) * 0.55);
      ind.style.transition = 'none';
      paint();
    }, { passive: false });
    scroller.addEventListener('touchend', async function () {
      if (y0 == null) return;
      y0 = null;
      if (!on) return;
      ind.style.transition = 'transform .2s, opacity .2s';
      if (dist >= NEED) {
        busy = true; dist = NEED; paint();
        try { await opts.refresh(); } catch (e) {}
        busy = false;
      }
      dist = 0; paint();
    });
  }

  NW.gestures = { swipeBack: swipeBack, pull: pull, set: set, clear: clear, DUR: DUR };
})(window.NW);
