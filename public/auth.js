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

window.authRequest = authRequest;
window.wireAuthForm = wireAuthForm;
window.redirectTarget = redirectTarget;
