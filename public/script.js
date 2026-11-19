const chat = document.getElementById('chat');
const form = document.getElementById('form');
const input = document.getElementById('input');
const sendBtn = document.getElementById('send');

// AI le agadi ko kura yaad rakhna yo history pathaunu parchha
const history = [];

function addMessage(text, type) {
  const div = document.createElement('div');
  div.className = `message ${type}`;
  div.textContent = text;
  chat.appendChild(div);
  chat.scrollTop = chat.scrollHeight;
  return div;
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();

  const text = input.value.trim();
  if (!text) return;

  addMessage(text, 'user');
  history.push({ role: 'user', content: text });
  input.value = '';
  sendBtn.disabled = true;

  const loading = addMessage('Thinking...', 'bot');

  try {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: history })
    });

    const data = await res.json();
    loading.remove();

    if (!res.ok) {
      addMessage(data.error || 'Kei galat bhayo', 'error');
    } else {
      addMessage(data.reply, 'bot');
      history.push({ role: 'assistant', content: data.reply });
    }
  } catch (err) {
    loading.remove();
    addMessage('Server sanga connect hudaina. Server chalirako chha ki herne.', 'error');
  }

  sendBtn.disabled = false;
  input.focus();
});

// Enter = send, Shift+Enter = naya line
input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    form.requestSubmit();
  }
});