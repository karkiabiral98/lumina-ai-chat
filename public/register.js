wireAuthForm('register-form', 'auth-message', async (form, show) => {
  const button = form.querySelector('button[type="submit"]');
  if (button) button.disabled = true;
  const { ok, data } = await authRequest('/api/auth/register', {
    email: form.email.value,
    password: form.password.value,
    displayName: form.displayName.value,
  });
  if (!ok) {
    if (button) button.disabled = false;
    show('error', (data && data.error) || 'Could not create your account. Try again.');
    return;
  }
  window.location.assign(redirectTarget());
});