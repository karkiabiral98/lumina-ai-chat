wireAuthForm('login-form', 'auth-message', async (form, show) => {
  const button = form.querySelector('button[type="submit"]');
  if (button) button.disabled = true;
  const { ok, data } = await authRequest('/api/auth/login', {
    email: form.email.value,
    password: form.password.value,
  });
  if (!ok) {
    if (button) button.disabled = false;
    show('error', (data && data.error) || 'Could not sign you in. Try again.');
    return;
  }
  window.location.assign(redirectTarget());
});