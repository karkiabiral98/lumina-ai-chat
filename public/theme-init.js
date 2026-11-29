/* Sets <html data-theme> before first paint so every page shows the
   saved theme with no flash. Mirrors public/script.js logic:
   - localStorage key "ai-chat-theme": "dark" | "light" | "system"
   - "system" follows prefers-color-scheme (default dark if unavailable)
   - any read failure keeps the HTML attribute default */
(function () {
  var KEY = 'ai-chat-theme';
  var choice = 'dark';
  try { choice = localStorage.getItem(KEY) || 'dark'; } catch (e) { choice = 'dark'; }
  var resolved = choice;
  if (choice === 'system') {
    resolved = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  }
  document.documentElement.setAttribute('data-theme', resolved);
})();
