// Shared client helper for auth pages.
// - handles form submit + generic error display + loading state
// - no conversation data lives here; this file is only for the public
//   (login/register/forgot/reset) pages.
async function authRequest(path, body) {
  const res = await fetch(path, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  let data = null;
  try { data = await res.json(); } catch { /* non-JSON */ }
  return { ok: res.ok, status: res.status, data };
}

function showMessage(el, type, text) {
  if (!el) return;
  el.hidden = false;
  el.className = type === 'ok' ? 'auth-ok' : 'auth-error';
  el.textContent = text;
}

function wireAuthForm(formId, messageId, onSuccess) {
  const form = document.getElementById(formId);
  const messageEl = document.getElementById(messageId);
  if (!form) return;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const button = form.querySelector('button[type="submit"]');
    form.classList.add('auth-submitting');
    if (messageEl) messageEl.hidden = true;
    try {
      await onSuccess(form, (type, text) => showMessage(messageEl, type, text));
    } catch {
      showMessage(messageEl, 'error', 'Something went wrong. Please try again.');
    } finally {
      form.classList.remove('auth-submitting');
      if (button) button.disabled = false;
    }
  });
}

function redirectTarget() {
  try {
    const params = new URLSearchParams(window.location.search);
    const next = params.get('next');
    if (next && next.startsWith('/') && !next.startsWith('//')) return next;
  } catch { /* ignore */ }
  return '/';
}

// Show/hide toggle for password fields. Self-hosted, no dependency.
// The toggle lives in the DOM on each auth page; this wires them all.
function wirePasswordToggles() {
  document.querySelectorAll('.password-toggle').forEach(function (toggle) {
    if (toggle.dataset.wired === 'true') return;
    toggle.dataset.wired = 'true';
    var input = toggle.closest('.password-wrapper') ? toggle.closest('.password-wrapper').querySelector('input') : null;
    if (!input) return;
    toggle.addEventListener('click', function () {
      var showing = input.type === 'text';
      input.type = showing ? 'password' : 'text';
      toggle.setAttribute('aria-pressed', String(!showing));
      toggle.setAttribute('aria-label', showing ? 'Show password' : 'Hide password');
      var eye = toggle.querySelector('.icon-eye');
      var eyeOff = toggle.querySelector('.icon-eye-off');
      // Keep exactly one icon showing. aria-pressed now means:
      //   false → password hidden  → show the plain eye
      //   true  → password visible → show the slashed eye (eye-off)
      // Toggle the `hidden` ATTRIBUTE, not the `.hidden` property, because
      // `hidden` is not a reflected property on SVG elements — the attribute
      // is what the CSS `.password-toggle [hidden]{display:none}` rule reads.
      if (eye) eye.toggleAttribute('hidden', !showing);
      if (eyeOff) eyeOff.toggleAttribute('hidden', showing);
    });
  });
}

window.authRequest = authRequest;
window.wireAuthForm = wireAuthForm;
window.redirectTarget = redirectTarget;
window.wirePasswordToggles = wirePasswordToggles;

// Scripts load at the end of <body>, so the DOM is ready.
wirePasswordToggles();
