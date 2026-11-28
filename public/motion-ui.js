/**
 * Lumina motion-ui — tiny animation helpers using @motion/motion
 * Graceful fallback to plain CSS when unavailable or prefers-reduced-motion.
 * Loaded as a regular <script> (not module), so attaches to window.
 */

(function () {
  'use strict';

  var prefersReduced = false;
  if (window.matchMedia) {
    prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  var Motion = window.Motion;
  var hasMotion = typeof Motion !== 'undefined' && typeof Motion.animate === 'function' && !prefersReduced;

  function shouldAnimate() {
    return hasMotion;
  }

  // ── Message appear (slide + fade) ───────────────────────────────────────
  function animateMessageIn(el, duration) {
    duration = duration || 400;
    if (!el) return function noop() {};
    if (!shouldAnimate()) {
      el.style.opacity = '1';
      el.style.transform = 'translateY(0)';
      return function noop() {};
    }
    var ctrl;
    try {
      ctrl = Motion.animate(el, [
        { opacity: 0, transform: 'translateY(8px)' },
        { opacity: 1, transform: 'translateY(0)' }
      ], { duration: duration / 1000, easing: 'ease-out' });
    } catch (err) {
      // Motion failed (invalid target, unsupported API): stay static.
      return function noop() {};
    }
    return function cancel() { if (ctrl && ctrl.cancel) ctrl.cancel(); };
  }

  // ── Sidebar open/close (CSS transition handles the visual, this just
  //     coordinates class toggling) ───────────────────────────────────────
  function animateSidebar(panel, targetClass, opening) {
    if (!panel) return function noop() {};
    try { panel.classList.toggle(targetClass, opening); }
    catch (err) { /* panel is gone; CSS transition state is best-effort */ }
    return function noop() {};
  }

  // ── Toast enter/exit ──────────────────────────────────────────────────
  function animateToast(inOrOut) {
    if (!shouldAnimate()) return;
    var el = document.getElementById('toast');
    if (!el) return;
    var y = inOrOut === 'in' ? -12 : 16;
    Motion.animate(el, [
      { opacity: 0, transform: 'translate(-50%, ' + y + 'px)' },
      { opacity: 1, transform: 'translate(-50%, 0)' }
    ], { duration: 0.28, easing: 'ease-out' });
  }

  // Expose globally for script.js to call
  window.luminaMotion = {
    animateMessageIn: animateMessageIn,
    animateSidebar: animateSidebar,
    animateToast: animateToast,
    shouldAnimate: shouldAnimate
  };

})();
