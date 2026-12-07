/* ===== Element refs ===== */
const chat = document.getElementById('chat');
const form = document.getElementById('form');
const input = document.getElementById('input');
const sendBtn = document.getElementById('send');
const stopBtn = document.getElementById('stop-btn');
const themeToggle = document.getElementById('theme-toggle');
const newChatBtn = document.getElementById('new-chat');
const sidebarNewChat = document.getElementById('sidebar-new-chat');
const conversationList = document.getElementById('conversation-list');
const searchInput = document.getElementById('search-conversations');
const toggleSidebarBtn = document.getElementById('toggle-sidebar');
const closeSidebarBtn = document.getElementById('close-sidebar');
const backdrop = document.getElementById('backdrop');
const app = document.getElementById('app');
const scrollBottomBtn = document.getElementById('scroll-bottom');
const progressBar = document.getElementById('progress-bar');
const toastEl = document.getElementById('toast');
const searchToggle = document.getElementById('search-toggle');
const searchHint = document.getElementById('search-hint');
const attachInput = document.getElementById('attach-input');
const attachBtn = document.getElementById('attach-btn');
const attachChips = document.getElementById('attachment-chips');
const attachHint = document.getElementById('attach-hint');
const usageMeter = document.getElementById('usage-meter');
const modeSelect = document.getElementById('mode-select');

/* Functional (non-essential) storage is gated on cookie consent */
const COOKIE_KEY = 'ai-chat-cookie-consent';
function getConsent() {
  try { return JSON.parse(localStorage.getItem(COOKIE_KEY)); } catch { return null; }
}
function functionalAllowed() {
  return !!(getConsent() && getConsent().functional);
}

/* ===== Toast ===== */
let toastTimer = null;
function showToast(message) {
  toastEl.textContent = message;
  // Animate toast entry with motion.js if available
  if (window.luminaMotion?.shouldAnimate()) {
    window.luminaMotion.animateToast('in');
  }
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    if (window.luminaMotion?.shouldAnimate()) {
      window.luminaMotion.animateToast('out');
    }
    toastEl.classList.remove('show');
  }, 3200);
}

/* ===== Indeterminate progress bar (no fake percentages) ===== */
function progressStart() { progressBar.classList.add('active'); }
function progressStop() { progressBar.classList.remove('active'); }

/* ===== Theme (dark / light / system) ===== */
const THEME_KEY = 'ai-chat-theme';
let themeChoice = 'dark'; // dark | light | system

/* ===== Model selection (merged, no duplicate) ===== */

function resolvedTheme() {
  if (themeChoice === 'system') {
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  }
  return themeChoice;
}
function applyTheme() {
  const resolved = resolvedTheme();
  document.documentElement.setAttribute('data-theme', resolved);
  themeToggle.setAttribute('aria-label', resolved === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
  const select = document.getElementById('theme-select');
  if (select) select.value = themeChoice;
}
function loadTheme() {
  if (functionalAllowed()) {
    try { themeChoice = localStorage.getItem(THEME_KEY) || 'dark'; } catch { themeChoice = 'dark'; }
  } else {
    themeChoice = 'dark';
  }
  applyTheme();
}
function setTheme(choice) {
  themeChoice = choice;
  if (functionalAllowed()) {
    try { localStorage.setItem(THEME_KEY, choice); } catch { /* storage blocked */ }
  }
  applyTheme();
}
function toggleTheme() {
  setTheme(resolvedTheme() === 'dark' ? 'light' : 'dark');
}
if (window.matchMedia) {
  window.matchMedia('(prefers-color-scheme: light)').addEventListener?.('change', () => {
    if (themeChoice === 'system') applyTheme();
  });
}

/* ===== Sidebar ===== */
function isNarrowScreen() {
  return window.matchMedia && window.matchMedia('(max-width: 768px)').matches;
}
function openSidebar() {
  const panel = document.getElementById('sidebar');
  app.classList.add('sidebar-open');
  if (!isNarrowScreen()) {
    app.classList.remove('sidebar-collapsed');
    if (functionalAllowed()) { try { localStorage.setItem('ai-chat:sidebar', 'open'); } catch { /* ignore */ } }
  }
  backdrop.classList.toggle('visible', isNarrowScreen());
  // Spring animation for desktop sidebar
  if (!isNarrowScreen() && window.luminaMotion?.shouldAnimate()) {
    window.luminaMotion.animateSidebar(panel, 'sidebar-spring-in', true);
  }
}
function closeSidebar() {
  app.classList.remove('sidebar-open');
  if (!isNarrowScreen()) {
    app.classList.add('sidebar-collapsed');
    if (functionalAllowed()) { try { localStorage.setItem('ai-chat:sidebar', 'collapsed'); } catch { /* ignore */ } }
  }
  backdrop.classList.remove('visible');
}
function toggleSidebar() {
  const hidden = isNarrowScreen()
    ? !app.classList.contains('sidebar-open')
    : app.classList.contains('sidebar-collapsed');
  if (hidden) openSidebar(); else closeSidebar();
}
function initSidebar() {
  let saved = 'open';
  if (functionalAllowed()) {
    try { saved = localStorage.getItem('ai-chat:sidebar') || 'open'; } catch { /* ignore */ }
  }
  if (!isNarrowScreen() && saved === 'collapsed') app.classList.add('sidebar-collapsed');
  backdrop.classList.remove('visible');
}

/* ===== Session / CSRF ===== */
let csrfToken = null;
let currentUser = null;
// Tracks whether we have already silently refreshed the session for this page's
// request chain — prevents an infinite loop when the session is genuinely invalid.
let _csrfRefreshed = false;

function handleUnauthorized() {
  const next = encodeURIComponent(window.location.pathname + window.location.search);
  window.location.assign('/login?next=' + next);
}

// Silently re-fetches the CSRF token from the session probe endpoint.
// Sets it on the global and clears the retry guard so callers can safely
// attempt one more request with a fresh token.
async function refreshCsrfToken() {
  try {
    const res = await fetch('/api/auth/me', { credentials: 'same-origin' });
    if (!res.ok || res.status === 401) return false;
    const data = await res.json();
    csrfToken = data.csrfToken || null;
    currentUser = data.user || null;
    _csrfRefreshed = true;
    return !!csrfToken;
  } catch {
    return false;
  }
}

/* ===== Conversation store (backend API + localStorage UI pointer) ===== */
const CURRENT_KEY = 'ai-chat:currentId'; // UI convenience only; DB is source of truth
const IMPORT_FLAG = 'ai-chat:imported';

let conversationListCache = []; // list view (no messages; server hides empty chats)
let currentConv = null;         // open conversation incl. messages
let pendingMode = null;         // mode chosen while no conversation is open yet

async function api(path, { method = 'GET', body, csrf } = {}) {
  const headers = body ? { 'Content-Type': 'application/json' } : {};
  if (csrf || csrfToken) headers['x-csrf-token'] = csrf || csrfToken;
  let res = await fetch(path, {
    method,
    credentials: 'same-origin',
    headers,
    body: body ? JSON.stringify(body) : undefined
  });
  let data = null;
  try { data = await res.json(); } catch { /* non-JSON body */ }
  if (!res.ok) {
    // 403 / stale CSRF — silently refresh the token once and retry.
    if ((res.status === 403 || res.status === 401) && !_csrfRefreshed) {
      const fresh = await refreshCsrfToken();
      if (fresh) {
        const againHeaders = body ? { 'Content-Type': 'application/json' } : {};
        if (csrfToken) againHeaders['x-csrf-token'] = csrfToken;
        res = await fetch(path, {
          method,
          credentials: 'same-origin',
          headers: againHeaders,
          body: body ? JSON.stringify(body) : undefined,
        });
        try { data = await res.json(); } catch { /* non-JSON body */ }
      }
    }
    if (!res.ok) {
      if (res.status === 401) handleUnauthorized();
      throw new Error((data && data.error) || 'Request failed. Please try again.');
    }
  }
  _csrfRefreshed = false;
  return data;
}

function getCurrentId() { try { return localStorage.getItem(CURRENT_KEY); } catch { return null; } }
function setCurrentId(id) { try { localStorage.setItem(CURRENT_KEY, String(id)); } catch { /* storage blocked */ } }
function clearCurrentId() { try { localStorage.removeItem(CURRENT_KEY); } catch { /* ignore */ } }

async function fetchConversationList(search = '') {
  const q = search ? `?search=${encodeURIComponent(search)}` : '';
  const data = await api('/api/conversations' + q);
  conversationListCache = data.conversations || [];
  return conversationListCache;
}

/* ===== F2: one-shot sidebar re-fetch for the AI auto-title =====
   After the FIRST assistant reply, the server fires a one-shot auto-title
   generation in the background. We schedule exactly one delayed re-fetch
   so the fresh title appears in the sidebar; renderSidebar adds a small
   fade on the changed title (the global reduced-motion rule disables it).
   Gated so renamed or already-attempted conversations never re-fetch.
   Call it BEFORE addMessage('assistant', ...) — it reads the pre-update
   conversation state. */
let titleRefreshTimer = null;
function scheduleTitleRefresh() {
  const conv = currentConv;
  if (!conv || conv.customTitle || conv.titleAttempted) return;
  const id = conv.id;
  clearTimeout(titleRefreshTimer);
  titleRefreshTimer = setTimeout(async () => {
    titleRefreshTimer = null;
    if (Number(getCurrentId()) !== id) return; // user switched or cleared
    try {
      await fetchConversationList(searchQuery);
      renderSidebar();
    } catch { /* offline — next list fetch will catch it up */ }
  }, 1600);
}

async function openConversation(id) {
  try {
    const data = await api(`/api/conversations/${id}`);
    currentConv = data.conversation;
  } catch {
    currentConv = null;
    clearCurrentId();
  }
  if (currentConv) {
    setCurrentId(currentConv.id);
    updateModeSelect();
  }
  return currentConv;
}

// Opens the stored/new conversation, creating one only when needed.
async function ensureConversation() {
  if (currentConv && currentConv.id) return currentConv;
  const cid = getCurrentId();
  if (cid && await openConversation(cid)) return currentConv;
  if (!conversationListCache.length) {
    try { await fetchConversationList(''); } catch { /* offline — create below */ }
  }
  if (conversationListCache.length) {
    await openConversation(conversationListCache[0].id);
    if (currentConv) return currentConv;
  }
  const data = await api('/api/conversations', { method: 'POST', body: newConversationBody(pendingMode) });
  pendingMode = null;
  currentConv = data.conversation;
  setCurrentId(currentConv.id);
  updateModeSelect();
  return currentConv;
}

async function addMessage(role, content, reasoning = '', sources) {
  if (!currentConv) return null;
  const body = { role, content, reasoning };
  if (sources && sources.length) body.sources = sources;
  const data = await api(`/api/conversations/${currentConv.id}/messages`, {
    method: 'POST',
    body
  });
  currentConv = data.conversation;
  return currentConv;
}

/* ===== Attachments (P6) ===== */
function isVisionModelId(id) {
  const entry = modelCatalog.find(m => m.id === id);
  return !!(entry && entry.vision);
}
function formatBytes(n) {
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  return (n / (1024 * 1024)).toFixed(1) + ' MB';
}
function renderAttachmentChips() {
  attachChips.innerHTML = '';
  if (!pendingAttachments.length) { attachChips.hidden = true; return; }
  attachChips.hidden = false;
  for (const att of pendingAttachments) {
    const chip = document.createElement('span');
    chip.className = 'attachment-chip' + (att.uploading ? ' uploading' : '');
    const icon = document.createElement('span');
    icon.className = 'chip-kind';
    icon.textContent = att.kind === 'image' ? 'IMG' : att.kind === 'pdf' ? 'PDF' : 'TXT';
    const name = document.createElement('span');
    name.className = 'chip-name';
    name.textContent = att.name;
    chip.appendChild(icon);
    chip.appendChild(name);
    if (att.uploading) {
      const st = document.createElement('span');
      st.className = 'chip-status';
      st.textContent = 'uploading…';
      chip.appendChild(st);
    } else {
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'chip-remove';
      remove.setAttribute('aria-label', 'Remove attachment');
      remove.innerHTML = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
      remove.addEventListener('click', () => {
        pendingAttachments = pendingAttachments.filter(p => p !== att);
        renderAttachmentChips();
        updateAttachHint();
      });
      chip.appendChild(remove);
    }
    attachChips.appendChild(chip);
  }
}
function updateAttachHint() {
  if (!attachHint) return;
  const hasImage = pendingAttachments.some(a => a.kind === 'image');
  if (hasImage && selectedModel && !isVisionModelId(selectedModel)) {
    attachHint.textContent = 'The selected model cannot view images. ';
    attachHint.hidden = false;
    attachHint.classList.add('active');
  } else {
    attachHint.textContent = '';
    attachHint.hidden = true;
    attachHint.classList.remove('active');
  }
}
function showAttachHint(text, ms = 4000) {
  if (!attachHint) return;
  attachHint.textContent = text;
  attachHint.hidden = false;
  attachHint.classList.add('active');
  if (ms) setTimeout(() => { attachHint.textContent = ''; attachHint.hidden = true; attachHint.classList.remove('active'); }, ms);
}

function readFileAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error || new Error('Could not read the file'));
    reader.readAsDataURL(file);
  });
}

async function uploadPendingAttachment(file) {
  // Client-side guards (server re-validates everything).
  if (pendingAttachments.length >= ATTACH_MAX) { showAttachHint(`You can attach up to ${ATTACH_MAX} files.`); return null; }
  if (file.size > ATTACH_MAX_BYTES) { showAttachHint(`"${file.name}" exceeds the 4 MB limit.`); return null; }
  const mime = (file.type || 'application/octet-stream').toLowerCase().split(';')[0].trim();
  if (!ATTACH_ALLOWED_MIME.has(mime)) { showAttachHint(`"${file.name}" has an unsupported type (${mime || 'unknown'}).`); return null; }

  const att = { id: null, name: file.name.slice(0, 200), mimeType: mime, size: file.size, kind: mime === 'application/pdf' ? 'pdf' : mime.startsWith('image/') ? 'image' : 'text', uploading: true };
  pendingAttachments.push(att);
  renderAttachmentChips();
  updateAttachHint();

  // The upload happens against the conversation that will receive the message.
  let conv;
  try { conv = await ensureConversation(); } catch { /* create below */ }
  if (!conv) {
    try {
      const data = await api('/api/conversations', { method: 'POST', body: newConversationBody(pendingMode) });
      pendingMode = null;
      currentConv = data.conversation;
      setCurrentId(currentConv.id);
      conv = currentConv;
      await fetchConversationList(searchQuery);
      renderSidebar();
    } catch {
      pendingAttachments = pendingAttachments.filter(p => p !== att);
      renderAttachmentChips();
      showAttachHint('Could not reach the server to upload the file.');
      return null;
    }
  }
  try {
    const dataUrl = await readFileAsDataURL(file);
    const base64 = String(dataUrl).split(',')[1] || '';
    const headers = { 'Content-Type': 'application/json' };
    if (csrfToken) headers['x-csrf-token'] = csrfToken;
    const res = await fetch(`/api/conversations/${conv.id}/attachments`, {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body: JSON.stringify({ name: file.name, mimeType: mime, dataBase64: base64 }),
    });
    let data = null;
    try { data = await res.json(); } catch { /* non-JSON */ }
    if (!res.ok) {
      pendingAttachments = pendingAttachments.filter(p => p !== att);
      renderAttachmentChips();
      updateAttachHint();
      showAttachHint((data && data.error) || 'Upload failed.');
      return null;
    }
    att.id = data.attachment.id;
    att.uploading = false;
    att.extractedText = data.attachment.extractedText || '';
    if (data.attachment.extractionFailed) {
      showAttachHint(`Couldn't extract text from "${att.name}" — Lumina will tell you it can't read it.`, 5000);
    }
    renderAttachmentChips();
    updateAttachHint();
    return att;
  } catch (err) {
    pendingAttachments = pendingAttachments.filter(p => p !== att);
    renderAttachmentChips();
    updateAttachHint();
    showAttachHint('Upload failed. Please try again.');
    return null;
  }
}

function initAttachmentComposer() {
  if (!attachBtn || !attachInput) return;
  attachBtn.addEventListener('click', () => attachInput.click());
  attachInput.addEventListener('change', async () => {
    const files = Array.from(attachInput.files || []);
    attachInput.value = ''; // allow re-selecting the same file later
    for (const file of files) {
      // eslint-disable-next-line no-await-in-loop
      await uploadPendingAttachment(file);
    }
  });
  updateAttachHint();
}


/* One-time silent import of the legacy localStorage conversation store */
async function importLegacyOnce() {
  try { if (localStorage.getItem(IMPORT_FLAG)) return; } catch { return; }
  let legacy = [];
  try { legacy = JSON.parse(localStorage.getItem('ai-chat:conversations') || '[]'); } catch { legacy = []; }
  for (const c of legacy) {
    try {
      const msgs = (c.messages || [])
        .filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
        .map(m => ({ role: m.role, content: m.content.slice(0, 4000) }));
      if (!msgs.length) continue;
      const title = c.customTitle ? String(c.title || '').slice(0, 80) : '';
      await api('/api/conversations/import', { method: 'POST', body: { title, messages: msgs } });
    } catch { /* skip a bad legacy entry, keep going */ }
  }
  try { localStorage.setItem(IMPORT_FLAG, '1'); } catch { /* storage blocked */ }
}

/* Pending destructive action for the confirm modal */
let pendingDeleteId = null;
function requestDeleteConversation(id) {
  pendingDeleteId = id;
  openModal('confirm-modal');
}
function confirmDelete() {
  if (!pendingDeleteId) return closeModal('confirm-modal');
  const id = Number(pendingDeleteId);
  pendingDeleteId = null;
  (async () => {
    try { await api(`/api/conversations/${id}`, { method: 'DELETE' }); }
    catch { showToast('Could not delete conversation'); }
    const wasCurrent = currentConv && currentConv.id === id;
    if (wasCurrent) {
      currentConv = null;
      clearCurrentId();
      try { await ensureConversation(); } catch { currentConv = null; }
    }
    try { await fetchConversationList(searchQuery); } catch { /* keep cache */ }
    renderMessages();
    renderSidebar();
    closeModal('confirm-modal');
    showToast('Conversation deleted');
  })();
}

/* Rename */
let pendingRenameId = null;
const renameInput = document.getElementById('rename-input');
function requestRename(id) {
  const conv = conversationListCache.find(c => c.id === id) || (currentConv && currentConv.id === id ? currentConv : null);
  if (!conv) return;
  pendingRenameId = id;
  renameInput.value = conv.title;
  openModal('rename-modal');
  setTimeout(() => { renameInput.focus(); renameInput.select(); }, 30);
}
function saveRename() {
  const title = renameInput.value.replace(/\s+/g, ' ').trim().slice(0, 80);
  if (!title) { showToast('Title cannot be empty'); return; }
  const id = Number(pendingRenameId);
  pendingRenameId = null;
  (async () => {
    try {
      const data = await api(`/api/conversations/${id}`, { method: 'PATCH', body: { title } });
      if (currentConv && currentConv.id === id) currentConv = data.conversation;
      await fetchConversationList(searchQuery);
      renderSidebar();
    } catch { showToast('Could not rename conversation'); }
    closeModal('rename-modal');
  })();
}

async function selectConversation(id) {
  await openConversation(id);
  renderMessages();
  renderSidebar();
  if (isNarrowScreen()) closeSidebar();
}
async function startNewChat() {
  clearCurrentId();
  currentConv = null;
  try {
    const data = await api('/api/conversations', { method: 'POST', body: newConversationBody(pendingMode) });
    pendingMode = null;
    currentConv = data.conversation;
    setCurrentId(currentConv.id);
    await fetchConversationList(searchQuery);
  } catch { showToast('Could not create a new conversation'); }
  renderMessages();
  renderSidebar();
  input.focus();
}

let searchQuery = '';
/* F2: remembers each conversation's last shown title so renderSidebar can
   fade the item when the AI auto-title replaces it. */
const convTitlePrev = {};
function renderSidebar() {
  conversationList.innerHTML = '';
  const activeId = Number(getCurrentId());
  const list = conversationListCache;

  if (!list.length) {
    const li = document.createElement('li');
    li.className = 'sidebar-empty';
    li.textContent = searchQuery ? 'No conversations match your search.' : 'No conversations yet.';
    conversationList.appendChild(li);
    return;
  }

  for (const conv of list) {
    const li = document.createElement('li');
    if (conv.id === activeId) li.classList.add('active');

    const btn = document.createElement('button');
    btn.className = 'conversation-item' + (conv.id === activeId ? ' active' : '');
    btn.type = 'button';
    btn.title = conv.title;
    const title = document.createElement('span');
    title.className = 'conversation-title';
    title.textContent = conv.title;
    // F2: fade the title when it changes (e.g. upgraded to the AI auto-title).
    const prev = convTitlePrev[conv.id];
    if (prev !== undefined && prev !== conv.title) {
      title.classList.add('f2-fade');
      title.addEventListener('animationend', () => title.classList.remove('f2-fade'), { once: true });
    }
    convTitlePrev[conv.id] = conv.title;
    btn.appendChild(title);
    btn.addEventListener('click', () => selectConversation(conv.id));

    const actions = document.createElement('div');
    actions.className = 'conversation-actions';

    const rename = document.createElement('button');
    rename.className = 'mini-action';
    rename.type = 'button';
    rename.setAttribute('aria-label', 'Rename conversation');
    rename.title = 'Rename';
    rename.innerHTML = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 3a2.83 2.83 0 1 1 4 4L8 20l-5 1 1-5L17 3z"/></svg>';
    rename.addEventListener('click', (e) => { e.stopPropagation(); requestRename(conv.id); });

    const del = document.createElement('button');
    del.className = 'mini-action delete';
    del.type = 'button';
    del.setAttribute('aria-label', 'Delete conversation');
    del.title = 'Delete';
    del.innerHTML = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>';
    del.addEventListener('click', (e) => { e.stopPropagation(); requestDeleteConversation(conv.id); });

    actions.appendChild(rename);
    actions.appendChild(del);
    li.appendChild(btn);
    li.appendChild(actions);
    conversationList.appendChild(li);
  }
}

/* ===== Markdown rendering (marked -> DOMPurify -> highlight.js, with KaTeX math) =====
   Math is extracted from the raw text BEFORE marked runs and replaced with inert
   placeholders, so the sanitizer never sees raw LaTeX. After DOMPurify cleans
   the marked output, the placeholders are swapped back for KaTeX MathML
   (output:'mathml' — no web fonts, no KaTeX CSS, no inline styles, so the CSP
   'self' policy stays intact). */

// Inert placeholder tokens that marked/DOMPurify pass through untouched.
const MATH_PLACEHOLDER = (i) => 'LUMINA_MATH' + i + 'END';

// Render one TeX string to sanitized MathML. Falls back to the escaped source
// text when KaTeX is missing or reports a parse error, and strips the raw-TeX
// <annotation> element (without KaTeX's CSS it would echo the source TeX —
// including \href/\url attempts — straight into the DOM).
function renderMathTex(tex, display) {
  if (window.katex) {
    try {
      const out = window.katex.renderToString(String(tex), {
        output: 'mathml',
        throwOnError: false,
        strict: 'ignore',
        trust: false,
        displayMode: !!display,
      });
      if (out && out.indexOf('katex-error') === -1) {
        return out.replace(/<annotation[\s\S]*?<\/annotation>/g, '');
      }
    } catch (e) { /* KaTeX threw: fall back to the original text below */ }
  }
  const esc = String(tex).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return display
    ? '<div class="math-display-fallback">' + esc + '</div>'
    : esc;
}

// Extract math from raw markdown. Returns { text, parts } where each math span
// is replaced by MATH_PLACEHOLDER(idx) and parts[idx] = { tex, display }.
//  - Fenced code (```/~~~) and inline code (`...`) are copied verbatim — math
//    delimiters inside code are never touched.
//  - $$...$$ and \[...\] are display math; \(...\) and $...$ are inline.
//  - Inline $ is price-safe: the opening $ must be followed by a non-space; the
//    closing $ must be preceded by a non-space and NOT followed by a digit, so
//    "costs $5 and $10" stays text.
//  - Unclosed delimiters stay raw.
function extractMath(source) {
  const text = String(source == null ? '' : source);
  const parts = [];
  let out = '';
  let i = 0;
  const n = text.length;
  const isSpace = (c) => c === ' ' || c === '\t' || c === '\n';
  const isDigit = (c) => c >= '0' && c <= '9';
  const push = (tex, display) => {
    parts.push({ tex, display });
    return MATH_PLACEHOLDER(parts.length - 1);
  };

  while (i < n) {
    const ch = text[i];

    // Fenced code block — copy the whole block verbatim.
    if ((ch === '`' && text[i + 1] === '`' && text[i + 2] === '`') ||
        (ch === '~' && text[i + 1] === '~' && text[i + 2] === '~')) {
      const fence = ch + text[i + 1] + text[i + 2];
      const close = text.indexOf(fence, i + 3);
      if (close !== -1) { out += text.slice(i, close + 3); i = close + 3; continue; }
      out += text.slice(i); break; // unclosed fence: rest is code
    }

    // Inline code span — copy verbatim.
    if (ch === '`') {
      const m = /^`[^`\n]*`/.exec(text.slice(i));
      if (m) { out += m[0]; i += m[0].length; continue; }
      out += ch; i += 1; continue;
    }

    // Display: $$ ... $$
    if (ch === '$' && text[i + 1] === '$') {
      const close = text.indexOf('$$', i + 2);
      if (close !== -1) { out += push(text.slice(i + 2, close), true); i = close + 2; continue; }
      out += ch; i += 1; continue; // unclosed $$ — stay raw
    }

    // Inline: $ ... $  (price-safe)
    if (ch === '$') {
      if (isSpace(text[i + 1])) { out += ch; i += 1; continue; } // "$ " is not math
      let close = -1;
      for (let j = i + 1; j < n; j++) {
        const cj = text[j];
        if (cj === '\n' || cj === '\r') break; // inline math stays on one line
        if (cj !== '$') continue;
        if (!isSpace(text[j - 1]) && !isDigit(text[j + 1])) { close = j; break; }
      }
      if (close !== -1) { out += push(text.slice(i + 1, close), false); i = close + 1; continue; }
      out += ch; i += 1; continue; // no valid closing $ — stay raw
    }

    // \[ ... \] (display) and \( ... \) (inline)
    if (ch === '\\') {
      const next = text[i + 1];
      if (next === '[' || next === '(') {
        const closeSeq = next === '[' ? '\\]' : '\\)';
        const close = text.indexOf(closeSeq, i + 2);
        if (close !== -1) {
          out += push(text.slice(i + 2, close), next === '[');
          i = close + 2; continue;
        }
      }
      out += ch; i += 1; continue; // other escapes — verbatim
    }

    out += ch; i += 1;
  }

  return { text: out, parts };
}

// Swap the placeholders in sanitized HTML back for the rendered math.
function restoreMath(html, parts) {
  let out = String(html == null ? '' : html);
  (parts || []).forEach((p, idx) => {
    out = out.split(MATH_PLACEHOLDER(idx)).join(renderMathTex(p.tex, p.display));
  });
  return out;
}

function renderMarkdown(text) {
  const extracted = extractMath(text);
  const parts = extracted.parts;
  const masked = extracted.text;
  if (window.marked) {
    const raw = marked.parse(masked, { gfm: true, breaks: true });
    const clean = window.DOMPurify ? DOMPurify.sanitize(raw) : raw;
    return restoreMath(clean, parts);
  }
  const esc = String(masked).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return restoreMath(esc.replace(/\n/g, '<br>'), parts);
}
function enhanceCodeBlocks(container) {
  container.querySelectorAll('pre').forEach(pre => {
    const code = pre.querySelector('code');
    if (code && window.hljs) {
      try { hljs.highlightElement(code); } catch { /* unsupported language */ }
    }
    if (pre.querySelector('.code-header')) return;
    const header = document.createElement('div');
    header.className = 'code-header';
    const lang = document.createElement('span');
    lang.className = 'code-lang';
    const langMatch = code ? code.className.match(/language-([a-z0-9]+)/i) : null;
    lang.textContent = langMatch ? langMatch[1] : 'code';
    const copy = document.createElement('button');
    copy.type = 'button';
    copy.className = 'copy-code-btn';
    copy.setAttribute('aria-label', 'Copy code');
    copy.textContent = 'Copy';
    copy.addEventListener('click', async () => {
      const raw = code ? code.innerText : pre.innerText;
      try {
        await navigator.clipboard.writeText(raw);
        copy.textContent = 'Copied';
      } catch {
        copy.textContent = 'Failed';
      }
      setTimeout(() => { copy.textContent = 'Copy'; }, 1500);
    });
    header.appendChild(lang);
    header.appendChild(copy);
    pre.insertAdjacentElement('beforebegin', header);
    pre.classList.add('has-header');
  });
}

/* ===== Message rows with timestamps + actions ===== */
function formatTime(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  return sameDay
    ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString([], { month: 'short', day: 'numeric' }) + ', ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/* ===== Model selection ===== */
const MODEL_KEY = 'ai-chat:model';
const ATTACH_MAX = 4;
const ATTACH_MAX_BYTES = 4 * 1024 * 1024; // mirrors server default (UPLOAD_MAX_BYTES)
const ATTACH_ALLOWED_MIME = new Set([
  'image/png', 'image/jpeg', 'image/gif', 'image/webp',
  'application/pdf',
  'text/plain', 'text/markdown', 'text/csv', 'text/html', 'text/css',
  'application/json', 'text/javascript', 'application/javascript', 'application/xml', 'text/xml',
  'application/yaml', 'application/x-yaml',
]);
// pending uploads for the NEXT message: { id?, name, mimeType, size, kind, extractedText, uploading? }
let pendingAttachments = [];
let selectedModel = 'auto';   // default to auto
let modelCatalog = [];    // from GET /api/models

function persistModelChoice() {
  if (!functionalAllowed()) return;
  try { localStorage.setItem(MODEL_KEY, selectedModel); } catch { /* storage blocked */ }
}
function restoreModelChoice() {
  if (!functionalAllowed()) return 'auto';
  try { return localStorage.getItem(MODEL_KEY) || 'auto'; } catch { return 'auto'; }
}

async function loadModels() {
  const select = document.getElementById('model-select');
  if (!select) return;
  try {
    const data = await api('/api/models');
    modelCatalog = data.models || [];
  } catch {
    modelCatalog = [];
  }
  const restored = restoreModelChoice();
  const usable = modelCatalog.filter(m => m.enabled);
  // If the saved/selected model is no longer in the list (or not usable),
  // fall back to "auto" so the request always targets a known id.
  const initial = restored && usable.some(m => m.id === restored)
    ? restored
    : 'auto';
  selectedModel = initial;
  select.innerHTML = '';
  if (!modelCatalog.length) {
    const opt = document.createElement('option');
    opt.textContent = 'Default model';
    opt.value = '';
    select.appendChild(opt);
    select.disabled = true;
    select.title = 'Could not load the model list';
    return;
  }
  for (const m of modelCatalog) {
    const opt = document.createElement('option');
    opt.value = m.id;
    opt.textContent = m.label + (m.enabled ? '' : ' — unavailable');
    opt.disabled = !m.enabled;
    select.appendChild(opt);
  }
  select.disabled = usable.length === 0;
  select.title = usable.length === 0 ? 'No model is configured on this server' : 'Choose model';
  if (initial) select.value = initial;
  persistModelChoice();
  updateAttachHint();
}

function initModelSelect() {
  const select = document.getElementById('model-select');
  if (!select) return;
  select.addEventListener('change', () => {
    selectedModel = select.value;
    persistModelChoice();
    updateAttachHint();
  });
}

/* ===== Mode selection ===== */
const MODE_OPTIONS = [
  { value: 'chat', label: 'Chat' },
  { value: 'tutor', label: 'Tutor' },
  { value: 'quiz', label: 'Quiz' },
  { value: 'flashcards', label: 'Flashcards' },
  { value: 'namglish', label: 'Namglish' },
];

function loadModeSelect() {
  const select = document.getElementById('mode-select');
  if (!select) return;
  select.innerHTML = '';
  for (const m of MODE_OPTIONS) {
    const opt = document.createElement('option');
    opt.value = m.value;
    opt.textContent = m.label;
    select.appendChild(opt);
  }
}

// Pure helpers (no DOM): decide how a mode change should be applied.
// - open conversation (id): PATCH its mode endpoint
// - no open conversation yet: remember the mode for the next create, no fetch
function modeChangePlan(currentConv, mode) {
  if (currentConv && currentConv.id) {
    return { kind: 'patch', url: `/api/conversations/${currentConv.id}/mode`, body: { mode } };
  }
  return { kind: 'remember', mode };
}

// Body for the next POST /api/conversations from a remembered mode.
// Returns { mode } when pendingMode holds a valid choice, else undefined.
function newConversationBody(pendingMode) {
  if (pendingMode) return { mode: pendingMode };
  return undefined;
}

function initModeSelect() {
  const select = document.getElementById('mode-select');
  if (!select) return;
  loadModeSelect();
  select.addEventListener('change', async () => {
    const mode = select.value;
    const plan = modeChangePlan(currentConv, mode);
    if (plan.kind === 'remember') {
      // No open conversation: just remember the choice, no PATCH.
      pendingMode = plan.mode;
      return;
    }
    try {
      const data = await api(plan.url, { method: 'PATCH', body: plan.body });
      currentConv = data.conversation;
      pendingMode = null;
    } catch {
      // Revert on error
      select.value = currentConv.mode || 'chat';
      showToast('Could not change mode');
    }
  });
}

function updateModeSelect() {
  const select = document.getElementById('mode-select');
  if (!select) return;
  if (currentConv) {
    select.value = currentConv.mode || 'chat';
    pendingMode = null; // a conversation is open now — remember nothing
  }
}

const COPY_ICON = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
const EDIT_ICON = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.12 2.12 0 0 1 3 3L12 15l-4 1 1-4L18.5 2.5z"/></svg>';
const REGEN_ICON = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>';

function makeActionButton(cls, title, icon, onClick) {
  const btn = document.createElement('button');
  btn.className = cls;
  btn.type = 'button';
  btn.setAttribute('aria-label', title);
  btn.title = title;
  btn.innerHTML = icon;
  btn.addEventListener('click', onClick);
  return btn;
}

function showSearchNote(note, mount) {
  let target = mount || chat;
  if (!mount) {
    target = document.createElement('div');
    target.className = 'sources-note';
    target.textContent = note;
    chat.appendChild(target);
    return;
  }
  const el = document.createElement('p');
  el.className = 'sources-note';
  el.textContent = note;
  target.appendChild(el);
}

function buildAttachmentChips(atts) {
  const wrap = document.createElement('div');
  wrap.className = 'message-attachments';
  for (const a of atts) {
    const chip = document.createElement('a');
    chip.className = 'message-attachment';
    chip.href = `/api/attachments/${a.id}`;
    chip.target = '_blank';
    chip.rel = 'noopener noreferrer';
    const badge = document.createElement('span');
    badge.className = 'chip-kind';
    badge.textContent = a.kind === 'image' ? 'IMG' : a.kind === 'pdf' ? 'PDF' : 'TXT';
    const name = document.createElement('span');
    name.className = 'chip-name';
    name.textContent = a.name || 'file';
    chip.appendChild(badge);
    chip.appendChild(name);
    if (a.size != null) {
      const size = document.createElement('span');
      size.className = 'chip-size';
      size.textContent = formatBytes(Number(a.size));
      chip.appendChild(size);
    }
    wrap.appendChild(chip);
  }
  return wrap;
}

function buildSourcesBlock(sources) {
  const block = document.createElement('div');
  block.className = 'sources-block';
  const h = document.createElement('h4');
  h.textContent = 'Sources';
  block.appendChild(h);
  const list = document.createElement('ol');
  list.className = 'sources-list';
  for (const s of sources) {
    const li = document.createElement('li');
    const a = document.createElement('a');
    // Defense in depth: never render a non-http(s) citation link.
    const href = String(s.url || '');
    if (!/^https?:\/\//i.test(href)) { const p = document.createElement('span'); p.textContent = s.title || 'Source'; li.appendChild(p); list.appendChild(li); continue; }
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener noreferrer nofollow';
    a.textContent = `[${s.index || list.children.length + 1}] ${s.title || href}`;
    li.appendChild(a);
    list.appendChild(li);
  }
  block.appendChild(list);
  return block;
}

function buildMessageRow(msg, { isLastAssistant = false } = {}) {
  const row = document.createElement('div');
  row.className = 'message-row ' + (msg.role === 'user' ? 'user' : 'bot');

  // Reasoning block (assistant only, when present)
  if (msg.role === 'assistant' && String(msg.reasoning || '').trim()) {
    const details = document.createElement('details');
    details.className = 'reasoning-block';
    const summary = document.createElement('summary');
    summary.textContent = 'Thinking';
    const body = document.createElement('div');
    body.className = 'reasoning-body';
    body.textContent = msg.reasoning;
    details.appendChild(summary);
    details.appendChild(body);
    row.appendChild(details);
  }

  const bubble = document.createElement('div');
  bubble.className = 'message ' + (msg.role === 'user' ? 'user' : 'bot');
  if (msg.role === 'user') bubble.textContent = msg.content;
  else { bubble.innerHTML = renderMarkdown(msg.content); }
  row.appendChild(bubble);

  // Attachment chips (files linked to this message)
  if (Array.isArray(msg.attachments) && msg.attachments.length) {
    row.appendChild(buildAttachmentChips(msg.attachments));
  }

  // Source citations (assistant only, when the answer used web search)
  if (msg.role === 'assistant' && Array.isArray(msg.sources) && msg.sources.length) {
    row.appendChild(buildSourcesBlock(msg.sources));
  }

  const meta = document.createElement('div');
  meta.className = 'message-meta';
  const time = document.createElement('span');
  time.textContent = msg.role === 'user' ? 'You' : 'Lumina';
  if (msg.time) time.textContent += ' · ' + formatTime(msg.time);
  meta.appendChild(time);

  const actions = document.createElement('span');
  actions.className = 'message-actions';

  // Copy button for every message (user + assistant)
  actions.appendChild(makeActionButton('msg-action', 'Copy message', COPY_ICON, async () => {
    try { await navigator.clipboard.writeText(msg.content); showToast('Message copied'); }
    catch { showToast('Could not copy to clipboard'); }
  }));

  // Edit button for user messages
  if (msg.role === 'user' && msg.id != null) {
    actions.appendChild(makeActionButton('msg-action', 'Edit and resend', EDIT_ICON, () => editUserMessage(msg)));
  }

  if (msg.role === 'assistant' && isLastAssistant) {
    actions.appendChild(makeActionButton('msg-action', 'Regenerate response', REGEN_ICON, regenerateResponse));
  }

  meta.appendChild(actions);
  row.appendChild(meta);
  if (msg.role === 'assistant') enhanceCodeBlocks(bubble);
  return row;
}

async function editUserMessage(msg) {
  if (isStreaming) return;
  const conv = currentConv;
  if (!conv || !Array.isArray(conv.messages)) return;
  const idx = conv.messages.findIndex(m => m.id === msg.id);
  if (idx === -1) return;
  const newContent = window.prompt('Edit your message', msg.content);
  if (newContent === null) return;
  const text = newContent.trim();
  if (!text) { showToast('Message cannot be empty'); return; }
  // Truncate from this user message onward, then re-send the edited text.
  try {
    const data = await api(`/api/conversations/${conv.id}/messages/${msg.id}`, { method: 'DELETE' });
    currentConv = data.conversation;
  } catch { showToast('Could not edit the message'); return; }
  renderMessages();
  await sendMessage(text);
}

function renderMessages() {
  const conv = currentConv;
  chat.innerHTML = '';
  if (conv && conv.messages.length) {
    const lastAssistantIdx = conv.messages.map(m => m.role).lastIndexOf('assistant');
    conv.messages.forEach((msg, i) => {
      const row = buildMessageRow(msg, { isLastAssistant: i === lastAssistantIdx });
      chat.appendChild(row);
      // Animate last message with motion.js
      if (i === lastAssistantIdx && window.luminaMotion?.shouldAnimate()) {
        setTimeout(() => window.luminaMotion.animateMessageIn(row, 400), 50 * (conv.messages.length - i));
      }
    });
  } else {
    refreshEmptyState();
  }
  scrollChatToBottom(false);
  updateScrollButton();
}

/* ===== Empty state ===== */
const EXAMPLE_PROMPTS = [
  'Explain how neural networks learn — in simple terms.',
  'Help me draft a professional email asking for a deadline extension.',
  'Give me a 7-day plan to build a daily writing habit.',
  'नेपालको इतिहासको संक्षिप्त परिचय दिनुहोस्।'
];

/* Mode starter chips — shown only on the empty state of a new chat. Each one
 * remembers a study mode for the next create (pendingMode, never localStorage)
 * and prefills + focuses the composer without sending. The pure part below is
 * unit-testable in jsdom (modeChipPlan: chip label -> { mode, prefill }). */
const MODE_CHIPS = [
  { label: 'Quiz me on...', mode: 'quiz', prefill: 'Quiz me on ' },
  { label: 'Explain simply...', mode: 'namglish', prefill: 'Explain simply ' },
  { label: 'Make flashcards for...', mode: 'flashcards', prefill: 'Make flashcards for ' },
];
// Pure helper (no DOM): map a chip label to its { mode, prefill }; unknown -> undefined.
function modeChipPlan(label) {
  const chip = MODE_CHIPS.find((c) => c.label === label);
  return chip ? { mode: chip.mode, prefill: chip.prefill } : undefined;
}
// Applies a mode chip: remember the mode (pendingMode), sync the header select,
// prefill + focus the composer. Never sends or streams. No-op on unknown labels.
function applyModeChip(label) {
  const plan = modeChipPlan(label);
  if (!plan) return;
  pendingMode = plan.mode;                    // remember for the next create (no localStorage)
  if (modeSelect) modeSelect.value = plan.mode; // keep the select in sync
  input.value = plan.prefill;                 // starter text; caret lands at the end
  autoGrow();
  input.focus();                              // focus the composer; do NOT send
}

function renderEmptyState() {
  const emptyState = document.createElement('div');
  emptyState.className = 'empty-state';
  emptyState.id = 'empty-state';
  emptyState.innerHTML = `
    <div class="welcome-badge" aria-hidden="true" style="color: var(--brand);">
      <svg width="30" height="30" viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M16 2C10 9 8 14 7 20C6 25 9 29 13 29C17 29 21 24 22 17C23 12 20 7 16 2Z" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>
        <path d="M16 12C13 15 12 18 12 21" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
      </svg>
    </div>
    <h1 class="welcome-title">How can I help you today?</h1>
    <p class="welcome-sub">Your AI assistant is ready. Ask anything, learn something new, or pick a prompt below to get started.</p>
    <div class="mode-chips" role="group" aria-label="Study mode starters"></div>
    <ul class="examples">
      ${EXAMPLE_PROMPTS.map(p => `<li><button type="button" class="example-prompt" data-prompt="${p.replace(/"/g, '&quot;')}">${p}</button></li>`).join('')}
    </ul>
  `;
  // Mode chips: real <button> elements. The visible label text is set via
  // textContent (never HTML-interpolated), so the text can't be misparsed; no
  // inline handlers or styles. Clicks are routed by the delegated chat handler.
  const chipsHost = emptyState.querySelector('.mode-chips');
  for (const c of MODE_CHIPS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'mode-chip';
    btn.setAttribute('data-mode-chip', c.label);
    btn.setAttribute('aria-label', 'Start ' + c.label);
    btn.textContent = c.label;
    chipsHost.appendChild(btn);
  }
  return emptyState;
}
function refreshEmptyState() {
  const existing = document.getElementById('empty-state');
  if (existing) existing.remove();
  if (chat.children.length === 0) chat.appendChild(renderEmptyState());
}

/* ===== Auto-scroll + scroll-to-bottom button ===== */
/**
 * Pure decision helper (unit-testable, no DOM side effects).
 * Returns { nearBottom, showButton, shouldAutoScroll }.
 * Threshold: ~120px from bottom. Button shows when NOT near bottom.
 * Auto-scroll only if nearBottom AND user hasn't scrolled up.
 */
function scrollState({ scrollTop, clientHeight, scrollHeight, userScrolledUp }) {
  const distanceFromBottom = scrollHeight - scrollTop - clientHeight;
  const nearBottom = distanceFromBottom < 120;
  return {
    nearBottom,
    showButton: !nearBottom,
    shouldAutoScroll: nearBottom && !userScrolledUp
  };
}

function isNearBottom() {
  // Legacy helper kept for any callers; uses 120px threshold now.
  return chat.scrollHeight - chat.scrollTop - chat.clientHeight < 120;
}

function prefersReducedMotion() {
  return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function scrollChatToBottom(smooth = true) {
  const behavior = (smooth && !prefersReducedMotion()) ? 'smooth' : 'auto';
  chat.scrollTo({ top: chat.scrollHeight, behavior });
}

// On window (not a script-local `let`) so jsdom tests can observe/reset it
// and so the F3 scroll logic stays inspectable from the console.
window.userScrolledUp = false;

function updateScrollButton() {
  const state = scrollState({
    scrollTop: chat.scrollTop,
    clientHeight: chat.clientHeight,
    scrollHeight: chat.scrollHeight,
    userScrolledUp
  });
  scrollBottomBtn.hidden = !state.showButton;
}

chat.addEventListener('scroll', () => {
  // User scrolled up if they're not at the bottom and moved up
  const atBottom = chat.scrollHeight - chat.scrollTop - chat.clientHeight < 10;
  if (!atBottom && chat.scrollTop < chat.dataset.lastScrollTop) {
    userScrolledUp = true;
  }
  // Reset when user scrolls to bottom
  if (atBottom) {
    userScrolledUp = false;
  }
  chat.dataset.lastScrollTop = chat.scrollTop;
  updateScrollButton();
});

scrollBottomBtn.addEventListener('click', () => {
  userScrolledUp = false; // re-enable auto-scroll
  scrollChatToBottom(true);
  updateScrollButton();
});

/* ===== Streaming ===== */
let activeAbort = null;
let isStreaming = false;

let webSearchEnabled = false; // gate: server says so via /api/search-status

function searchActive() {
  return webSearchEnabled && searchToggle && searchToggle.getAttribute('aria-pressed') === 'true';
}

// P3: honest stream-failure messages. A network rejection (fetch threw, or a
// thrown Error with no numeric status) is "server not reachable"; a 5xx from
// the server is "our side"; a 429 keeps the daily-limit message; anything else
// (4xx) passes through the server's own message.
function streamFailureMessage(err) {
  const status = err && Number(err.status);
  if (!Number.isFinite(status) || status < 400) {
    // No server status => the request never got a real HTTP answer (fetch
    // rejected, offline, DNS). Same wording sendMessage already uses.
    return 'Could not reach the server. Is it running?';
  }
  if (status === 429) {
    return (err && err.message) || 'Daily message limit reached. Please try again later.';
  }
  if (status >= 500 && status <= 599) {
    return 'Something went wrong on our side. Please try again.';
  }
  // Other server status (e.g. 400): trust the message the server returned.
  return (err && err.message) || 'Something went wrong. Please try again.';
}

async function streamChat(messages, handlers, signal, attachmentIds) {
  const onDelta = handlers.onDelta || (() => {});
  const onReasoning = handlers.onReasoning || (() => {});
  const onSources = handlers.onSources || (() => {});
  const onSearchNote = handlers.onSearchNote || (() => {});
  const onFallback = handlers.onFallback || (() => {});
  const streamHeaders = { 'Content-Type': 'application/json' };
  if (csrfToken) streamHeaders['x-csrf-token'] = csrfToken;
  const payload = { messages };
  if (selectedModel) payload.model = selectedModel;
  if (searchActive()) payload.search = true;
  if (currentConv && currentConv.mode) payload.mode = currentConv.mode;
  const ids = Array.isArray(attachmentIds) ? attachmentIds.filter(Boolean) : [];
  if (ids.length) payload.attachmentIds = ids;

  // Attempt the stream with one silent CSRF retry on 403/401.
  let res;
  for (let attempt = 0; attempt < 2; attempt++) {
    res = await fetch('/api/chat/stream', {
      method: 'POST',
      credentials: 'same-origin',
      headers: streamHeaders,
      body: JSON.stringify(payload),
      signal
    });
    if (res.ok || res.status !== 403) break;
    // 403 (stale CSRF) — try to silently refresh token once.
    if (attempt === 0 && !_csrfRefreshed) {
      const fresh = await refreshCsrfToken();
      if (fresh) {
        streamHeaders['x-csrf-token'] = csrfToken;
        continue;
      }
    }
    break;
  }

  if (!res.ok) {
    if (res.status === 401) handleUnauthorized();
    let message = 'The AI service is unavailable right now. Please try again later.';
    try {
      const data = await res.json();
      message = data.error || message;
    } catch { /* body wasn't JSON */ }
    const err = new Error(message);
    err.status = res.status;
    // F5: carry Retry-After so the meter can show the local reset time.
    try { err.retryAfter = Number(res.headers.get('Retry-After')); } catch { err.retryAfter = null; }
    throw err;
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';
    for (const raw of lines) {
      const line = raw.trim();
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (payload === '[DONE]') continue;
      try {
        const json = JSON.parse(payload);
        if (json.error) throw new Error(json.error);
        if (json.delta) await onDelta(json.delta);
        if (json.reasoning) await onReasoning(json.reasoning);
        if (json.sources) await onSources(json.sources);
        if (json.search && json.search.note) await onSearchNote(json.search.note);
        if (json.fallback) await onFallback(json.fallback);
      } catch (e) {
        if (e instanceof SyntaxError) continue; // skip malformed chunk
        throw e;
      }
    }
  }
}

function setStreamingUI(streaming) {
  isStreaming = streaming;
  sendBtn.hidden = streaming;
  sendBtn.disabled = streaming;
  stopBtn.hidden = !streaming;
  progressBar.classList.toggle('active', streaming);
  if (modeSelect) modeSelect.disabled = streaming;
}

/* ===== F5 — usage meter (quiet rolling-24h limit line near the composer) =====
   Reuses the server's /api/usage. Only shown when a daily limit is set
   (limit !== null). At the limit it disables send and shows the local reset
   time. Never auto-retries. Text is set with textContent only. */
let usageState = { limit: null, used: 0, resetsAtMs: null };
let usageBlocked = false;

function formatUsageReset(resetsAtMs) {
  const d = resetsAtMs ? new Date(resetsAtMs) : null;
  if (!d || isNaN(d.getTime())) return 'midnight UTC';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function updateUsageSendState() {
  // setStreamingUI already owns send/stop during a stream, so only touch the
  // idle state.
  if (isStreaming) return;
  sendBtn.disabled = usageBlocked;
}

function setUsageMeterUI() {
  if (!usageMeter) return;
  if (usageState.limit === null) {
    // Unlimited: show nothing, never block.
    usageBlocked = false;
    usageMeter.hidden = true;
    usageMeter.classList.remove('blocked');
    usageMeter.textContent = '';
    updateUsageSendState();
    return;
  }
  usageMeter.hidden = false;
  if (usageBlocked || usageState.used >= usageState.limit) {
    usageBlocked = true;
    usageMeter.classList.add('blocked');
    usageMeter.textContent =
      `Daily limit reached. Try again at ${formatUsageReset(usageState.resetsAtMs)}`;
  } else {
    usageBlocked = false;
    usageMeter.classList.remove('blocked');
    usageMeter.textContent = `${usageState.used} / ${usageState.limit} messages in the last 24 hours`;
  }
  updateUsageSendState();
}

// 429 fallback: reflect the limit from the server's Retry-After without an
// extra round-trip.
function setUsageBlockedFromRetryAfter(retryAfterSec) {
  if (!usageMeter) return;
  usageBlocked = true;
  if (usageState.limit === null) usageState.limit = 1;
  usageState.resetsAtMs = Date.now() + Math.max(0, retryAfterSec) * 1000;
  setUsageMeterUI();
}

async function refreshUsageMeter() {
  if (!usageMeter) return;
  let data = null;
  try { data = await api('/api/usage'); } catch { /* offline or 401 (api handled) */ }
  if (data && 'limit' in data) {
    usageState.limit = data.limit;
    usageState.used = Number(data.used) || 0;
    usageState.resetsAtMs = data.resetsAt ? new Date(data.resetsAt).getTime() : null;
  }
  setUsageMeterUI();
}

async function runAssistant(messages, attachmentIds) {
  progressStart();
  setStreamingUI(true);
  const typingRow = document.createElement('div');
  typingRow.className = 'message-row bot typing';
  typingRow.innerHTML = '<div class="message bot" role="status" aria-label="Lumina is thinking"><span class="typing-dot"></span><span class="typing-dot"></span><span class="typing-dot"></span></div>';
  chat.appendChild(typingRow);
  scrollChatToBottom(true);

  let row = null;
  let bubble = null;
  let reasoningWrap = null;
  let reasoningBody = null;
  let reasoningText = '';
  let reasoningTruncated = false;
  let reasoningRenderQueued = false;
  let reply = '';
  let renderQueued = false;
  let sources = [];
  let searchNote = null;
  let lastRenderTime = 0;
  const RENDER_THROTTLE_MS = 60;

  const render = () => {
    renderQueued = false;
    if (!bubble) return;
    // Throttle: only render if enough time has passed since last render
    const now = performance.now();
    if (now - lastRenderTime < RENDER_THROTTLE_MS) {
      // Reschedule for the remaining time
      const remaining = RENDER_THROTTLE_MS - (now - lastRenderTime);
      setTimeout(render, remaining);
      return;
    }
    lastRenderTime = now;
    bubble.innerHTML = renderMarkdown(reply);
    bubble.classList.add('streaming-cursor');
    enhanceCodeBlocks(bubble);
    const state = scrollState({
      scrollTop: chat.scrollTop,
      clientHeight: chat.clientHeight,
      scrollHeight: chat.scrollHeight,
      userScrolledUp
    });
    if (state.shouldAutoScroll) scrollChatToBottom(false);
  };
  const queueRender = () => {
    if (renderQueued) return;
    renderQueued = true;
    requestAnimationFrame(render);
  };
  const renderReasoning = () => {
    reasoningRenderQueued = false;
    if (!reasoningBody) return;
    reasoningBody.textContent = reasoningText + (reasoningTruncated ? '\n…' : '');
    const state = scrollState({
      scrollTop: chat.scrollTop,
      clientHeight: chat.clientHeight,
      scrollHeight: chat.scrollHeight,
      userScrolledUp
    });
    if (state.shouldAutoScroll) scrollChatToBottom(false);
  };
  const queueReasoning = () => {
    if (reasoningRenderQueued) return;
    reasoningRenderQueued = true;
    requestAnimationFrame(renderReasoning);
  };
  const ensureRow = () => {
    if (row) return;
    typingRow.remove();
    row = document.createElement('div');
    row.className = 'message-row bot';
    chat.appendChild(row);
  };
  const ensureReasoning = () => {
    ensureRow();
    if (reasoningWrap) return;
    reasoningWrap = document.createElement('details');
    reasoningWrap.className = 'reasoning-block';
    reasoningWrap.open = true;
    const summary = document.createElement('summary');
    summary.textContent = 'Thinking';
    reasoningBody = document.createElement('div');
    reasoningBody.className = 'reasoning-body';
    reasoningWrap.appendChild(summary);
    reasoningWrap.appendChild(reasoningBody);
    row.appendChild(reasoningWrap);
  };
  const ensureBubble = () => {
    ensureRow();
    if (bubble) return;
    bubble = document.createElement('div');
    bubble.className = 'message bot streaming-cursor';
    row.appendChild(bubble);
  };
  const ensureSourcesBlock = () => {
    ensureRow();
    if (sourcesBlock) return;
    sourcesBlock = buildSourcesBlock(sources);
    row.appendChild(sourcesBlock);
  };
  let sourcesBlock = null;

  activeAbort = new AbortController();
  let fallbackInfo = null;
  try {
    await streamChat(messages, {
      onReasoning: async (delta) => {
        ensureReasoning();
        if (reasoningText.length < 8000) {
          reasoningText += delta;
          if (reasoningText.length > 8000) { reasoningText = reasoningText.slice(0, 8000); reasoningTruncated = true; }
        } else {
          reasoningTruncated = true;
        }
        queueReasoning();
      },
      onDelta: async (delta) => {
        ensureBubble();
        reply += delta;
        queueRender();
      },
      onSources: async (list) => {
        sources = Array.isArray(list) ? list : [];
        if (sources.length) ensureSourcesBlock();
      },
      onSearchNote: async (note) => { searchNote = note; },
      onFallback: async (info) => { fallbackInfo = info; },
    }, activeAbort.signal, attachmentIds);

    if (renderQueued && bubble) {
      renderQueued = false;
      bubble.innerHTML = renderMarkdown(reply);
      enhanceCodeBlocks(bubble);
    }
    if (bubble) bubble.classList.remove('streaming-cursor');
    typingRow.remove(); // safety: never leave the typing indicator behind
    if (reasoningWrap) reasoningWrap.open = false; // collapse when the answer arrives
    if (searchNote) showSearchNote(searchNote, sourcesBlock || row);

    // Show fallback notification if provider changed
    if (fallbackInfo && fallbackInfo.from && fallbackInfo.to) {
      showToast(`Switched from ${fallbackInfo.from} to ${fallbackInfo.to} due to an error`);
    }

    if (reply.trim()) {
      messages.push({ role: 'assistant', content: reply, time: Date.now(), sources });
      scheduleTitleRefresh(); // F2: read pre-update state before addMessage
      try { await addMessage('assistant', reply, reasoningText, sources); } catch { showToast('Could not save the response'); }
    }
    try { await fetchConversationList(searchQuery); } catch { /* keep cache */ }
    renderSidebar();
    renderMessages();
  } catch (err) {
    if (err.name === 'AbortError') {
      if (reply.trim()) {
        messages.push({ role: 'assistant', content: reply, time: Date.now(), sources });
        scheduleTitleRefresh(); // F2: pre-update state, before addMessage
        try { await addMessage('assistant', reply, reasoningText, sources); } catch { /* ignore */ }
      }
      try { await fetchConversationList(searchQuery); } catch { /* keep cache */ }
      renderSidebar();
      renderMessages();
      showToast('Generation stopped');
    } else {
      typingRow.remove();
      if (row) row.remove();
      if (err.status === 429) {
        // F5: daily limit hit mid-send — surface it on the meter with the
        // server's reset time. No retry button; the user waits for the reset.
        if (Number.isFinite(err.retryAfter)) setUsageBlockedFromRetryAfter(err.retryAfter);
        else refreshUsageMeter();
      }
      try { await fetchConversationList(searchQuery); } catch { /* keep cache */ }
      renderSidebar();
      renderMessages();
      const errDiv = document.createElement('div');
      errDiv.className = 'error-bubble';
      errDiv.setAttribute('role', 'alert');
      errDiv.textContent = streamFailureMessage(err);
      const retry = document.createElement('button');
      retry.className = 'retry-btn';
      retry.type = 'button';
      retry.textContent = 'Retry';
      retry.addEventListener('click', () => { retry.closest('.error-bubble')?.remove(); runAssistant(messages, attachmentIds); });
      errDiv.appendChild(retry);
      chat.appendChild(errDiv);
      scrollChatToBottom(true);
    }
  } finally {
    activeAbort = null;
    setStreamingUI(false);
    progressStop();
    input.focus();
    // F5: keep the meter current after every send (and after a 429).
    refreshUsageMeter();
  }
}

async function sendMessage(text) {
  if (isStreaming) return;
  let conv;
  try { conv = await ensureConversation(); }
  catch { showToast('Could not reach the server. Is it running?'); return; }
  const messages = (conv.messages || []).slice();
  document.getElementById('empty-state')?.remove();

  const attachIds = pendingAttachments.map(a => a.id).filter(Boolean);
  const attachMeta = pendingAttachments.map(a => ({ id: a.id, kind: a.kind, name: a.name, mimeType: a.mimeType, size: a.size }));
  const sent = { role: 'user', content: text, time: Date.now(), attachments: attachMeta };
  messages.push(sent);
  try {
    const body = { role: 'user', content: text, reasoning: '' };
    if (attachIds.length) body.attachmentIds = attachIds; // also persists & re-titles server-side
    const data = await api(`/api/conversations/${conv.id}/messages`, { method: 'POST', body });
    currentConv = data.conversation;
    await fetchConversationList(searchQuery);
  } catch { showToast('Could not save the message'); }
  renderSidebar();
  renderMessages(); // show the user bubble immediately

  // Attachments ride with this message only; clear pending tray.
  pendingAttachments = [];
  renderAttachmentChips();
  updateAttachHint();

  input.value = '';
  autoGrow();
  await runAssistant(messages, attachIds);
}

async function regenerateResponse() {
  if (isStreaming) return;
  const conv = currentConv;
  if (!conv || !Array.isArray(conv.messages)) return;
  const messages = conv.messages.slice();
  let lastUserIdx = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === 'user') { lastUserIdx = i; break; }
  }
  if (lastUserIdx === -1) return;
  const history = messages.slice(0, lastUserIdx + 1);
  // Drop everything after the last user message (the previous assistant reply) server-side.
  const drop = messages[lastUserIdx + 1];
  if (drop && drop.id != null) {
    try {
      const data = await api(`/api/conversations/${conv.id}/messages/${drop.id}`, { method: 'DELETE' });
      currentConv = data.conversation;
    } catch { showToast('Could not remove the previous response'); }
  } else {
    currentConv = { ...conv, messages: history };
  }
  if (!currentConv) return;
  renderMessages();
  await runAssistant(history); // regenerate carries no attachments
}

/* ===== Keyboard shortcuts — pure decision helpers (unit-testable) =====
   Each helper reads only event/state fields and returns a decision, with no
   DOM side effects. That keeps the IME guards (isComposing / keyCode 229,
   which matter for Nepali typing) testable without a browser. */
// Should this keydown on the composer trigger send?
function enterEventShouldSend(e) {
  if (e.key !== 'Enter') return false;   // only Enter
  if (e.shiftKey) return false;          // Shift+Enter → insert a newline
  if (e.isComposing) return false;        // IME composition in progress
  if (e.keyCode === 229) return false;    // legacy IME key-down (keyboards that
                                          // report 229 while composing)
  return true;
}
// Map a global keydown to a shortcut command. Returns 'search' | 'new-chat'
// | 'escape' | null. null = do nothing. Extra modifiers (Alt, or Shift on K)
// never fire; mid-composition (IME) never fires.
function globalShortcutCommand(e) {
  if (e.isComposing) return null;          // ignore every shortcut inside IME
  const mod = e.ctrlKey || e.metaKey;
  if (mod && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') return 'search';
  if (mod && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'o') return 'new-chat';
  if (e.key === 'Escape') return 'escape';
  return null;
}
// What does Escape do, given current state? Pure over `state`.
function escapeAction(state) {
  if (state.streaming && state.hasAbort) return 'abort';
  if (state.modalOpen) return 'close-modal';
  if (state.narrow && state.sidebarOpen) return 'close-sidebar';
  return 'none';
}

/* ===== Composer ===== */
const ENTER_KEY = 'ai-chat:enter-to-send';
function enterToSend() {
  if (!functionalAllowed()) return true;
  try { return localStorage.getItem(ENTER_KEY) !== 'false'; } catch { return true; }
}
function autoGrow() {
  input.style.height = 'auto';
  input.style.height = Math.min(input.scrollHeight, 214) + 'px';
}
input.addEventListener('input', autoGrow);
input.addEventListener('keydown', (e) => {
  if (enterEventShouldSend(e) && enterToSend()) {
    e.preventDefault();
    form.requestSubmit();
  }
});
stopBtn.addEventListener('click', () => { if (activeAbort) activeAbort.abort(); });
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = input.value.trim();
  const hasAttachments = pendingAttachments.some(a => a.id);
  if ((!text && !hasAttachments) || isStreaming) return;
  if (usageBlocked) {
    // Daily limit already reached — never auto-retry.
    refreshUsageMeter();
    return;
  }
  await sendMessage(text || (hasAttachments ? 'Please review the attached file(s).' : ''));
});

/* ===== Modals ===== */
const modalIds = ['settings-modal', 'rename-modal', 'confirm-modal', 'cookie-modal', 'delete-account-modal'];
let lastFocus = null;
function openModal(id) {
  lastFocus = document.activeElement;
  const modal = document.getElementById(id);
  modal.hidden = false;
  document.body.style.overflow = 'hidden';
  const focusTarget = modal.querySelector('input, select, button:not(.icon-btn)') || modal.querySelector('button');
  setTimeout(() => focusTarget?.focus(), 30);
}
function closeModal(id) {
  const modal = document.getElementById(id);
  modal.hidden = true;
  if (!modalIds.some(m => !document.getElementById(m).hidden)) {
    document.body.style.overflow = '';
  }
  if (lastFocus && document.contains(lastFocus)) lastFocus.focus();
}
function closeAllModals() { modalIds.forEach(m => { const el = document.getElementById(m); if (el && !el.hidden) el.hidden = true; }); document.body.style.overflow = ''; }
document.querySelectorAll('[data-close-settings]').forEach(el => el.addEventListener('click', () => closeModal('settings-modal')));
document.querySelectorAll('[data-close-rename]').forEach(el => el.addEventListener('click', () => closeModal('rename-modal')));
document.querySelectorAll('[data-close-confirm]').forEach(el => el.addEventListener('click', () => closeModal('confirm-modal')));
document.querySelectorAll('[data-close-cookie]').forEach(el => el.addEventListener('click', () => closeModal('cookie-modal')));
document.querySelectorAll('[data-close-delete-account]').forEach(el => el.addEventListener('click', () => closeModal('delete-account-modal')));
document.getElementById('rename-save').addEventListener('click', saveRename);
renameInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); saveRename(); } });
document.getElementById('confirm-delete').addEventListener('click', confirmDelete);

/* ===== Settings ===== */
const settingsBtn = document.getElementById('settings-btn');
settingsBtn.addEventListener('click', () => openModal('settings-modal'));
document.getElementById('theme-select').addEventListener('change', (e) => setTheme(e.target.value));
const enterToggle = document.getElementById('enter-to-send');
try { enterToggle.checked = enterToSend(); } catch { /* default true */ }
enterToggle.addEventListener('change', () => {
  if (functionalAllowed()) {
    try { localStorage.setItem(ENTER_KEY, String(enterToggle.checked)); } catch { /* ignore */ }
  }
  showToast(enterToggle.checked ? 'Enter will send messages' : 'Enter adds a new line');
});

let clearArmed = false;
let clearTimer = null;
const clearBtn = document.getElementById('clear-history');
clearBtn.addEventListener('click', () => {
  if (!clearArmed) {
    clearArmed = true;
    clearBtn.textContent = 'Click again to confirm';
    clearTimer = setTimeout(() => { clearArmed = false; clearBtn.textContent = 'Clear conversation history'; }, 3000);
    return;
  }
  clearTimeout(clearTimer);
  clearArmed = false;
  clearBtn.textContent = 'Clear conversation history';
  (async () => {
    try { await api('/api/conversations/clear', { method: 'POST' }); }
    catch { showToast('Could not clear conversation history'); }
    currentConv = null;
    clearCurrentId();
    try { await fetchConversationList(searchQuery); } catch { /* keep cache */ }
    try { await ensureConversation(); } catch { currentConv = null; }
    renderMessages();
    renderSidebar();
    closeModal('settings-modal');
    showToast('Conversation history cleared');
  })();
});

/* ===== Cookie consent ===== */
const cookieBanner = document.getElementById('cookie-banner');
function saveConsent(prefs) {
  const value = { ...prefs, decidedAt: new Date().toISOString() };
  try { localStorage.setItem(COOKIE_KEY, JSON.stringify(value)); } catch { /* storage blocked */ }
  if (!prefs.functional) {
    // Rejecting functional cookies also removes any previously stored functional preferences.
    ['ai-chat-theme', 'ai-chat:sidebar', 'ai-chat:enter-to-send'].forEach(k => {
      try { localStorage.removeItem(k); } catch { /* ignore */ }
    });
  }
  cookieBanner.hidden = true;
  showToast('Cookie preferences saved');
}
function showBannerIfNeeded() {
  if (!getConsent()) setTimeout(() => { cookieBanner.hidden = false; }, 600);
}
const cookieFunctional = document.getElementById('cookie-functional');
const cookieAnalytics = document.getElementById('cookie-analytics');
const cookieMarketing = document.getElementById('cookie-marketing');
function prefillCookieModal() {
  const c = getConsent() || {};
  cookieFunctional.checked = !!c.functional;
  cookieAnalytics.checked = !!c.analytics;
  cookieMarketing.checked = !!c.marketing;
}
document.getElementById('cookie-accept').addEventListener('click', () =>
  saveConsent({ essential: true, functional: true, analytics: true, marketing: true }));
document.getElementById('cookie-reject').addEventListener('click', () =>
  saveConsent({ essential: true, functional: false, analytics: false, marketing: false }));
document.getElementById('cookie-customize').addEventListener('click', () => {
  prefillCookieModal();
  openModal('cookie-modal');
});
document.getElementById('cookie-save').addEventListener('click', () => {
  saveConsent({ essential: true, functional: cookieFunctional.checked, analytics: cookieAnalytics.checked, marketing: cookieMarketing.checked });
  closeModal('cookie-modal');
});
document.getElementById('cookie-settings-open').addEventListener('click', () => { prefillCookieModal(); openModal('cookie-modal'); });
document.getElementById('cookie-settings-from-settings').addEventListener('click', () => { closeModal('settings-modal'); prefillCookieModal(); openModal('cookie-modal'); });

/* ===== Account: identity, profile, password, deletion ===== */
const sidebarName = document.getElementById('sidebar-display-name');
const sidebarPlan = document.getElementById('sidebar-plan');
const sidebarAvatar = document.getElementById('sidebar-avatar');
const accountMessage = document.getElementById('account-message');
const passwordForm = document.getElementById('password-form');
const profileForm = document.getElementById('profile-form');
const profileNameInput = document.getElementById('profile-display-name');
const deleteModal = document.getElementById('delete-account-modal');
const deleteForm = document.getElementById('delete-account-form');
const deleteMessage = document.getElementById('delete-account-message');

function initials(name) {
  const parts = String(name || '?').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

function renderSession() {
  if (!currentUser) return;
  if (sidebarName) sidebarName.textContent = currentUser.displayName || 'User';
  if (sidebarPlan) sidebarPlan.textContent = `${currentUser.plan || 'Free'} plan`;
  if (sidebarAvatar) sidebarAvatar.textContent = initials(currentUser.displayName);
  if (profileNameInput) profileNameInput.value = currentUser.displayName || '';
}

function showAccountMessage(text, type = 'ok') {
  if (!accountMessage) return;
  accountMessage.hidden = false;
  accountMessage.textContent = text;
  accountMessage.className = `account-message ${type}`;
}

// Session probe: 401 bounces to /login?next=…; otherwise hands back the CSRF token.
async function loadSession() {
  const res = await fetch('/api/auth/me', { credentials: 'same-origin' });
  if (res.status === 401) { handleUnauthorized(); throw new Error('Authentication required.'); }
  if (!res.ok) throw new Error('Could not load your session.');
  const data = await res.json();
  currentUser = data.user;
  csrfToken = data.csrfToken || null;
  return currentUser;
}

profileForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const data = await api('/api/auth/me', { method: 'PATCH', body: { displayName: profileNameInput.value } });
    currentUser = data.user;
    renderSession();
    showAccountMessage('Display name saved.', 'ok');
  } catch (err) {
    showAccountMessage(err.message || 'Could not save your display name.', 'error');
  }
});

passwordForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const currentEl = document.getElementById('current-password');
  const newEl = document.getElementById('new-password');
  try {
    await api('/api/auth/change-password', {
      method: 'POST',
      body: { currentPassword: currentEl.value, newPassword: newEl.value },
    });
    currentEl.value = '';
    newEl.value = '';
    showAccountMessage('Password updated. Your other sessions were signed out.', 'ok');
  } catch (err) {
    showAccountMessage(err.message || 'Could not change your password.', 'error');
  }
});

document.getElementById('logout-btn').addEventListener('click', async () => {
  try { await api('/api/auth/logout', { method: 'POST' }); } catch { /* ignore network noise */ }
  window.location.assign('/login');
});
document.getElementById('sidebar-logout').addEventListener('click', async () => {
  try { await api('/api/auth/logout', { method: 'POST' }); } catch { /* ignore */ }
  window.location.assign('/login');
});

document.getElementById('delete-account-btn').addEventListener('click', () => {
  deleteMessage.hidden = true;
  openModal('delete-account-modal');
});
deleteForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const pwd = document.getElementById('delete-account-password');
  try {
    await api('/api/auth/delete-account', { method: 'POST', body: { password: pwd.value } });
    window.location.assign('/login');
  } catch (err) {
    deleteMessage.hidden = false;
    deleteMessage.textContent = err.message || 'Could not delete your account.';
  }
});

/* ===== Global wiring ===== */
themeToggle.addEventListener('click', toggleTheme);
newChatBtn.addEventListener('click', startNewChat);
sidebarNewChat.addEventListener('click', startNewChat);
toggleSidebarBtn.addEventListener('click', toggleSidebar);
closeSidebarBtn.addEventListener('click', closeSidebar);
backdrop.addEventListener('click', closeSidebar);
let searchDebounce = null;
searchInput.addEventListener('input', () => {
  searchQuery = searchInput.value.trim();
  clearTimeout(searchDebounce);
  searchDebounce = setTimeout(async () => {
    try { await fetchConversationList(searchQuery); } catch { /* keep cache */ }
    renderSidebar();
  }, 200);
});

chat.addEventListener('click', (e) => {
  const chip = e.target.closest('[data-mode-chip]');
  if (chip) { applyModeChip(chip.getAttribute('data-mode-chip')); return; }
  const btn = e.target.closest('.example-prompt');
  if (!btn) return;
  input.value = btn.getAttribute('data-prompt') || '';
  autoGrow();
  input.focus();
});

/* Keyboard shortcuts */
document.addEventListener('keydown', (e) => {
  const command = globalShortcutCommand(e);
  if (command === 'search') { e.preventDefault(); searchInput.focus(); }
  else if (command === 'new-chat') { e.preventDefault(); startNewChat(); }
  else if (command === 'escape') {
    const action = escapeAction({
      streaming: isStreaming,
      hasAbort: !!activeAbort,
      modalOpen: modalIds.some(id => !document.getElementById(id).hidden),
      narrow: isNarrowScreen(),
      sidebarOpen: app.classList.contains('sidebar-open')
    });
    if (action === 'abort') { e.preventDefault(); activeAbort.abort(); }
    else if (action === 'close-modal') { closeAllModals(); }
    else if (action === 'close-sidebar') { closeSidebar(); }
  }
});

/* ===== Search toggle (P5) ===== */
async function loadSearchStatus() {
  if (!searchToggle) return;
  let status = null;
  try { status = await api('/api/search-status'); } catch { /* treat as unavailable */ }
  if (status && status.enabled) {
    webSearchEnabled = true;
    searchToggle.disabled = false;
    searchToggle.hidden = false;
    searchToggle.setAttribute('aria-pressed', 'false');
    searchToggle.title = `Search the web (${status.provider || 'tavily'})`;
    return;
  }
  webSearchEnabled = false;
  searchToggle.hidden = true;
  searchToggle.disabled = true;
  searchToggle.setAttribute('aria-pressed', 'false');
  searchToggle.title = 'Web search is not available';
  if (searchHint) {
    searchHint.hidden = true;
    searchHint.classList.remove('active');
  }
}

function initSearchToggle() {
  if (!searchToggle) return;
  searchToggle.addEventListener('click', () => {
    if (searchToggle.disabled) return;
    const pressed = searchToggle.getAttribute('aria-pressed') === 'true';
    searchToggle.setAttribute('aria-pressed', pressed ? 'false' : 'true');
    if (searchHint) {
      searchHint.textContent = pressed ? '' : 'Searching the web for this question. ';
      searchHint.hidden = pressed;
      searchHint.classList.toggle('active', !pressed);
    }
  });
}

/* ===== Init ===== */
async function init() {
  progressStart();
  try { await loadSession(); } catch { /* redirected to /login already */ return; }
  renderSession();
  loadTheme();
  initSidebar();
  initModelSelect();
  initModeSelect();
  initSearchToggle();
  initAttachmentComposer();
  try { await loadModels(); } catch { /* models are optional UI */ }
  try { await loadSearchStatus(); } catch { /* toggle stays disabled */ }
  try { await importLegacyOnce(); } catch { /* import is best-effort */ }
  try { await refreshUsageMeter(); } catch { /* meter stays hidden when unlimited */ }
  try { await fetchConversationList(''); } catch { /* offline — ensureConversation retries */ }
  try { await ensureConversation(); } catch { currentConv = null; }
  renderMessages();
  renderSidebar();
  showBannerIfNeeded();
  requestAnimationFrame(() => progressStop());
}
init();
