wireAuthForm('reset-form', 'auth-message', async (form, show) => {
  const button = form.querySelector('button[type="submit"]');
  if (button) button.disabled = true;
  const token = new URLSearchParams(window.location.search).get('token') || '';
  if (!token) { show('error', 'Missing reset token. Use the full link from the email.'); return; }
  const { ok, data } = await authRequest('/api/auth/reset-password', {
    token,
    newPassword: form.password.value,
  });
  if (!ok) {
    show('error', (data && data.error) || 'Could not reset your password. Request a new link.');
    return;
  }
  window.location.assign('/login');
});