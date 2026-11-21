wireAuthForm('forgot-form', 'auth-message', async (form, show) => {
  const button = form.querySelector('button[type="submit"]');
  if (button) button.disabled = true;
  const { ok, data } = await authRequest('/api/auth/forgot-password', { email: form.email.value });
  show('ok', (data && data.message) || 'If the account exists, reset instructions have been sent.');
});