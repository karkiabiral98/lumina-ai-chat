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
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 3200);
}

/* ===== Indeterminate progress bar (no fake percentages) ===== */
function progressStart() { progressBar.classList.add('active'); }
function progressStop() { progressBar.classList.remove('active'); }

/* ===== Theme (dark / light / system) ===== */
const THEME_KEY = 'ai-chat-theme';
let themeChoice = 'dark'; // dark | light | system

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
  app.classList.add('sidebar-open');
  if (!isNarrowScreen()) {
    app.classList.remove('sidebar-collapsed');
    if (functionalAllowed()) { try { localStorage.setItem('ai-chat:sidebar', 'open'); } catch { /* ignore */ } }
  }
  backdrop.classList.toggle('visible', isNarrowScreen());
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

/* ===== Conversation store (localStorage, on this device only) ===== */
const STORE_KEY = 'ai-chat:conversations';
const CURRENT_KEY = 'ai-chat:currentId';

function getConversations() {
  try { return JSON.parse(localStorage.getItem(STORE_KEY)) || []; } catch { return []; }
}
function saveConversations(list) {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(list)); } catch { /* storage full/blocked */ }
}
function getCurrentId() { return localStorage.getItem(CURRENT_KEY); }
function setCurrentId(id) { localStorage.setItem(CURRENT_KEY, id); }
function currentConversation() {
  const id = getCurrentId();
  if (!id) return null;
  return getConversations().find(c => c.id === id) || null;
}
function makeId() {
  return String(Date.now()) + '-' + Math.random().toString(36).slice(2, 8);
}
function ensureConversation() {
  const list = getConversations();
  let current = list.find(c => c.id === getCurrentId());
  if (!current) {
    current = { id: makeId(), title: 'New chat', createdAt: Date.now(), messages: [] };
    list.push(current);
    saveConversations(list);
    setCurrentId(current.id);
  }
  return current;
}
function deriveTitle(messages) {
  const firstUser = messages.find(m => m.role === 'user');
  if (!firstUser) return 'New chat';
  return firstUser.content.replace(/\s+/g, ' ').trim().slice(0, 48) || 'New chat';
}
function persistMessages(messages) {
  const list = getConversations();
  const id = getCurrentId();
  const idx = list.findIndex(c => c.id === id);
  if (idx === -1) return;
  list[idx].messages = messages;
  // Keep a custom title if the user renamed it; otherwise derive from first message.
  if (!list[idx].customTitle) list[idx].title = deriveTitle(messages);
  saveConversations(list);
}

/* Pending destructive action for the confirm modal */
let pendingDeleteId = null;
function requestDeleteConversation(id) {
  pendingDeleteId = id;
  openModal('confirm-modal');
}
function confirmDelete() {
  if (!pendingDeleteId) return closeModal('confirm-modal');
  const id = pendingDeleteId;
  pendingDeleteId = null;
  let list = getConversations().filter(c => c.id !== id);
  saveConversations(list);
  if (getCurrentId() === id) {
    if (list.length) {
      setCurrentId(list[list.length - 1].id);
    } else {
      localStorage.removeItem(CURRENT_KEY);
      ensureConversation();
    }
    renderMessages();
  }
  renderSidebar();
  closeModal('confirm-modal');
  showToast('Conversation deleted');
}

/* Rename */
let pendingRenameId = null;
const renameInput = document.getElementById('rename-input');
function requestRename(id) {
  const conv = getConversations().find(c => c.id === id);
  if (!conv) return;
  pendingRenameId = id;
  renameInput.value = conv.title;
  openModal('rename-modal');
  setTimeout(() => { renameInput.focus(); renameInput.select(); }, 30);
}
function saveRename() {
  const title = renameInput.value.replace(/\s+/g, ' ').trim().slice(0, 80);
  if (!title) { showToast('Title cannot be empty'); return; }
  const list = getConversations();
  const idx = list.findIndex(c => c.id === pendingRenameId);
  if (idx !== -1) {
    list[idx].title = title;
    list[idx].customTitle = true;
    saveConversations(list);
    renderSidebar();
  }
  pendingRenameId = null;
  closeModal('rename-modal');
}

function selectConversation(id) {
  setCurrentId(id);
  renderMessages();
  renderSidebar();
  if (isNarrowScreen()) closeSidebar();
}
function startNewChat() {
  localStorage.removeItem(CURRENT_KEY);
  ensureConversation();
  renderMessages();
  renderSidebar();
  input.focus();
}

let searchQuery = '';
function renderSidebar() {
  conversationList.innerHTML = '';
  const activeId = getCurrentId();
  let list = getConversations().filter(c => c.messages.length);
  if (searchQuery) {
    const q = searchQuery.toLowerCase();
    list = list.filter(c => c.title.toLowerCase().includes(q));
  }
  list = list.slice().reverse();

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

/* ===== Markdown rendering (marked -> DOMPurify -> highlight.js) ===== */
function renderMarkdown(text) {
  if (window.marked) {
    const raw = marked.parse(text, { gfm: true, breaks: true });
    return window.DOMPurify ? DOMPurify.sanitize(raw) : raw;
  }
  const esc = String(text)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return esc.replace(/\n/g, '<br>');
}
function enhanceCodeBlocks(container) {
  container.querySelectorAll('pre').forEach(pre => {
    const code = pre.querySelector('code');
    if (code && window.hljs) {
      try { hljs.highlightElement(code); } catch { /* unsupported language */ }
    }
    if (!pre.querySelector('.copy-code-btn')) {
      const copy = document.createElement('button');
      copy.type = 'button';
      copy.className = 'copy-code-btn';
      copy.textContent = 'Copy';
      copy.addEventListener('click', async () => {
        const raw = code ? code.innerText : pre.innerText;
        try {
          await navigator.clipboard.writeText(raw);
          copy.textContent = 'Copied!';
        } catch {
          copy.textContent = 'Failed';
        }
        setTimeout(() => { copy.textContent = 'Copy'; }, 1500);
      });
      pre.appendChild(copy);
    }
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

function buildMessageRow(msg, { isLastAssistant = false } = {}) {
  const row = document.createElement('div');
  row.className = 'message-row ' + (msg.role === 'user' ? 'user' : 'bot');

  const bubble = document.createElement('div');
  bubble.className = 'message ' + (msg.role === 'user' ? 'user' : 'bot');
  if (msg.role === 'user') bubble.textContent = msg.content;
  else { bubble.innerHTML = renderMarkdown(msg.content); }
  row.appendChild(bubble);

  const meta = document.createElement('div');
  meta.className = 'message-meta';
  const time = document.createElement('span');
  time.textContent = msg.role === 'user' ? 'You' : 'Lumina';
  if (msg.time) time.textContent += ' · ' + formatTime(msg.time);
  meta.appendChild(time);

  if (msg.role === 'assistant') {
    const actions = document.createElement('span');
    actions.className = 'message-actions';

    const copyBtn = document.createElement('button');
    copyBtn.className = 'msg-action';
    copyBtn.type = 'button';
    copyBtn.setAttribute('aria-label', 'Copy response');
    copyBtn.title = 'Copy response';
    copyBtn.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
    copyBtn.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(msg.content); showToast('Response copied'); }
      catch { showToast('Could not copy to clipboard'); }
    });
    actions.appendChild(copyBtn);

    if (isLastAssistant) {
      const regenBtn = document.createElement('button');
      regenBtn.className = 'msg-action';
      regenBtn.type = 'button';
      regenBtn.setAttribute('aria-label', 'Regenerate response');
      regenBtn.title = 'Regenerate response';
      regenBtn.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>';
      regenBtn.addEventListener('click', regenerateResponse);
      actions.appendChild(regenBtn);
    }
    meta.appendChild(actions);
  }
  row.appendChild(meta);
  if (msg.role === 'assistant') enhanceCodeBlocks(bubble);
  return row;
}

function renderMessages() {
  const conv = currentConversation();
  chat.innerHTML = '';
  if (conv && conv.messages.length) {
    const lastAssistantIdx = conv.messages.map(m => m.role).lastIndexOf('assistant');
    conv.messages.forEach((msg, i) => {
      chat.appendChild(buildMessageRow(msg, { isLastAssistant: i === lastAssistantIdx }));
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
  'Give me a 7-day plan to build a daily writing habit.'
];
function renderEmptyState() {
  const emptyState = document.createElement('div');
  emptyState.className = 'empty-state';
  emptyState.id = 'empty-state';
  emptyState.innerHTML = `
    <div class="welcome-badge" aria-hidden="true">
      <svg width="30" height="30" viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M16 2C10 9 8 14 7 20C6 25 9 29 13 29C17 29 21 24 22 17C23 12 20 7 16 2Z" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>
        <path d="M16 12C13 15 12 18 12 21" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
      </svg>
    </div>
    <h1 class="welcome-title">How can I help you today?</h1>
    <p class="welcome-sub">Your AI assistant is ready. Ask anything, learn something new, or pick a prompt below to get started.</p>
    <ul class="examples">
      ${EXAMPLE_PROMPTS.map(p => `<li><button type="button" class="example-prompt" data-prompt="${p.replace(/"/g, '&quot;')}">${p}</button></li>`).join('')}
    </ul>
  `;
  return emptyState;
}
function refreshEmptyState() {
  const existing = document.getElementById('empty-state');
  if (existing) existing.remove();
  if (chat.children.length === 0) chat.appendChild(renderEmptyState());
}

/* ===== Auto-scroll + scroll-to-bottom button ===== */
function isNearBottom() {
  return chat.scrollHeight - chat.scrollTop - chat.clientHeight < 180;
}
function scrollChatToBottom(smooth = true) {
  chat.scrollTo({ top: chat.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
}
function updateScrollButton() {
  scrollBottomBtn.hidden = isNearBottom();
}
chat.addEventListener('scroll', updateScrollButton);
scrollBottomBtn.addEventListener('click', () => scrollChatToBottom(true));

/* ===== Streaming ===== */
let activeAbort = null;
let isStreaming = false;

async function streamChat(messages, onDelta, signal) {
  const res = await fetch('/api/chat/stream', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages }),
    signal
  });
  if (!res.ok) {
    let message = 'The AI service is unavailable right now. Please try again later.';
    try {
      const data = await res.json();
      message = data.error || message;
    } catch { /* body wasn't JSON */ }
    throw new Error(message);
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
}

async function runAssistant(messages) {
  progressStart();
  setStreamingUI(true);
  const typingRow = document.createElement('div');
  typingRow.className = 'message-row bot typing';
  typingRow.innerHTML = '<div class="message bot" role="status" aria-label="Lumina is thinking"><span class="typing-dot"></span><span class="typing-dot"></span><span class="typing-dot"></span></div>';
  chat.appendChild(typingRow);
  scrollChatToBottom(true);

  let bubble = null;
  let reply = '';
  let renderQueued = false;
  const render = () => {
    renderQueued = false;
    if (!bubble) return;
    bubble.innerHTML = renderMarkdown(reply);
    bubble.classList.add('streaming-cursor');
    enhanceCodeBlocks(bubble);
    if (isNearBottom()) scrollChatToBottom(false);
  };
  const queueRender = () => {
    if (renderQueued) return;
    renderQueued = true;
    requestAnimationFrame(render);
  };

  activeAbort = new AbortController();
  try {
    await streamChat(messages, async (delta) => {
      if (!bubble) {
        typingRow.remove();
        const row = document.createElement('div');
        row.className = 'message-row bot';
        bubble = document.createElement('div');
        bubble.className = 'message bot streaming-cursor';
        row.appendChild(bubble);
        chat.appendChild(row);
      }
      reply += delta;
      queueRender();
    }, activeAbort.signal);

    if (renderQueued && bubble) { renderQueued = false; bubble.innerHTML = renderMarkdown(reply); }
    if (bubble) bubble.classList.remove('streaming-cursor');

    if (reply.trim()) {
      messages.push({ role: 'assistant', content: reply, time: Date.now() });
    }
    persistMessages(messages);
    renderSidebar();
    renderMessages();
  } catch (err) {
    if (err.name === 'AbortError') {
      if (reply.trim()) messages.push({ role: 'assistant', content: reply, time: Date.now() });
      persistMessages(messages);
      renderMessages();
      showToast('Generation stopped');
    } else {
      typingRow.remove();
      if (bubble) bubble.closest('.message-row')?.remove();
      persistMessages(messages);
      renderMessages();
      const errDiv = document.createElement('div');
      errDiv.className = 'error-bubble';
      errDiv.setAttribute('role', 'alert');
      errDiv.textContent = err.message || 'Something went wrong. Please try again.';
      const retry = document.createElement('button');
      retry.className = 'retry-btn';
      retry.type = 'button';
      retry.textContent = 'Retry';
      retry.addEventListener('click', () => { retry.closest('.error-bubble')?.remove(); runAssistant(messages); });
      errDiv.appendChild(retry);
      chat.appendChild(errDiv);
      scrollChatToBottom(true);
    }
  } finally {
    activeAbort = null;
    setStreamingUI(false);
    progressStop();
    input.focus();
  }
}

async function sendMessage(text) {
  if (isStreaming) return;
  const conv = ensureConversation();
  const messages = conv.messages.slice();
  document.getElementById('empty-state')?.remove();

  messages.push({ role: 'user', content: text, time: Date.now() });
  persistMessages(messages);
  renderSidebar();
  renderMessages(); // show the user bubble immediately

  input.value = '';
  autoGrow();
  await runAssistant(messages);
}

async function regenerateResponse() {
  if (isStreaming) return;
  const conv = currentConversation();
  if (!conv) return;
  const messages = conv.messages.slice();
  let lastUserIdx = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === 'user') { lastUserIdx = i; break; }
  }
  if (lastUserIdx === -1) return;
  const history = messages.slice(0, lastUserIdx + 1);
  persistMessages(history);
  renderMessages();
  await runAssistant(history);
}

/* ===== Composer ===== */
const ENTER_KEY = 'ai-chat:enter-to-send';
function enterToSend() {
  if (!functionalAllowed()) return true;
  try { return localStorage.getItem(ENTER_KEY) !== 'false'; } catch { return true; }
}
function autoGrow() {
  input.style.height = 'auto';
  input.style.height = Math.min(input.scrollHeight, 180) + 'px';
}
input.addEventListener('input', autoGrow);
input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && enterToSend()) {
    e.preventDefault();
    form.requestSubmit();
  }
});
stopBtn.addEventListener('click', () => { if (activeAbort) activeAbort.abort(); });
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = input.value.trim();
  if (!text || isStreaming) return;
  await sendMessage(text);
});

/* ===== Modals ===== */
const modalIds = ['settings-modal', 'rename-modal', 'confirm-modal', 'cookie-modal'];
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
  try {
    localStorage.removeItem(STORE_KEY);
    localStorage.removeItem(CURRENT_KEY);
  } catch { /* ignore */ }
  ensureConversation();
  renderMessages();
  renderSidebar();
  closeModal('settings-modal');
  showToast('Conversation history cleared');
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

/* ===== Global wiring ===== */
themeToggle.addEventListener('click', toggleTheme);
newChatBtn.addEventListener('click', startNewChat);
sidebarNewChat.addEventListener('click', startNewChat);
toggleSidebarBtn.addEventListener('click', toggleSidebar);
closeSidebarBtn.addEventListener('click', closeSidebar);
backdrop.addEventListener('click', closeSidebar);
searchInput.addEventListener('input', () => { searchQuery = searchInput.value.trim(); renderSidebar(); });

chat.addEventListener('click', (e) => {
  const btn = e.target.closest('.example-prompt');
  if (!btn) return;
  input.value = btn.getAttribute('data-prompt') || '';
  autoGrow();
  input.focus();
});

/* Keyboard shortcuts */
document.addEventListener('keydown', (e) => {
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); searchInput.focus(); }
  else if (mod && e.key.toLowerCase() === 'n') { e.preventDefault(); startNewChat(); }
  else if (e.key === 'Escape') {
    if (modalIds.some(id => !document.getElementById(id).hidden)) closeAllModals();
    else if (isNarrowScreen() && app.classList.contains('sidebar-open')) closeSidebar();
  }
});

/* ===== Init ===== */
function init() {
  progressStart();
  loadTheme();
  initSidebar();
  ensureConversation();
  renderMessages();
  renderSidebar();
  showBannerIfNeeded();
  requestAnimationFrame(() => progressStop());
}
init();
