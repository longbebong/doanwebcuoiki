// Autocomplete gợi ý điểm đi / điểm đến (AJAX)
function initStationAutocomplete(inputEl) {
  if (!inputEl) return;
  const wrapper = inputEl.closest('.autocomplete-box');
  if (!wrapper) return;
  const listEl = wrapper.querySelector('.autocomplete-list');
  if (!listEl) return;

  let timer = null;
  async function loadSuggestions(q) {
    try {
      const res = await fetch('/api/stations/suggest?q=' + encodeURIComponent(q || ''));
      const data = await res.json();
      if (!data.ok || !data.items.length) {
        listEl.style.display = 'none';
        return;
      }
      listEl.innerHTML = data.items
        .map(
          (item) =>
            `<div class="autocomplete-item" data-val="${item.city}">
              <div class="fw-semibold">${item.city}</div>
              <small class="text-muted">${item.name}</small>
            </div>`
        )
        .join('');
      listEl.style.display = 'block';
    } catch (_) {
      listEl.style.display = 'none';
    }
  }

  inputEl.addEventListener('focus', () => loadSuggestions(inputEl.value));
  inputEl.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => loadSuggestions(inputEl.value), 180);
  });

  listEl.addEventListener('mousedown', (e) => {
    const item = e.target.closest('.autocomplete-item');
    if (item) {
      inputEl.value = item.dataset.val;
      listEl.style.display = 'none';
    }
  });

  document.addEventListener('click', (e) => {
    if (!wrapper.contains(e.target)) listEl.style.display = 'none';
  });
}

// Trợ lý ảo Chatbot Widget (AJAX)
function initChatbot() {
  const toggleBtn = document.getElementById('chatbotToggle');
  const win = document.getElementById('chatbotWindow');
  const closeBtn = document.getElementById('chatbotClose');
  const form = document.getElementById('chatbotForm');
  const input = document.getElementById('chatbotInput');
  const messagesEl = document.getElementById('chatbotMessages');
  if (!toggleBtn || !win || !form) return;

  toggleBtn.addEventListener('click', () => {
    win.style.display = win.style.display === 'block' ? 'none' : 'block';
    if (win.style.display === 'block') input.focus();
  });
  if (closeBtn) {
    closeBtn.addEventListener('click', () => (win.style.display = 'none'));
  }

  function appendMsg(text, sender, links = []) {
    const div = document.createElement('div');
    div.className = 'chat-bubble ' + sender;
    div.textContent = text;
    if (links && links.length) {
      const linkWrap = document.createElement('div');
      linkWrap.className = 'mt-2 d-flex flex-column gap-1';
      links.forEach((l) => {
        const a = document.createElement('a');
        a.href = l.url;
        a.className = 'btn btn-sm btn-outline-primary text-start';
        a.textContent = '→ ' + l.label;
        linkWrap.appendChild(a);
      });
      div.appendChild(linkWrap);
    }
    messagesEl.appendChild(div);
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  async function sendQuestion(text) {
    if (!text.trim()) return;
    appendMsg(text, 'user');
    input.value = '';
    const csrf = document.querySelector('meta[name="csrf-token"]')?.content || '';
    try {
      const res = await fetch('/api/chatbot', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': csrf,
          Accept: 'application/json',
        },
        body: JSON.stringify({ message: text }),
      });
      const data = await res.json();
      appendMsg(data.reply || 'Xin lỗi, mình chưa thể trả lời lúc này.', 'bot', data.links || []);
    } catch (_) {
      appendMsg('Không thể kết nối trợ lý ảo. Vui lòng thử lại.', 'bot');
    }
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    sendQuestion(input.value);
  });

  document.querySelectorAll('.chatbot-quick-btn').forEach((btn) => {
    btn.addEventListener('click', () => sendQuestion(btn.dataset.q));
  });
}

document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('.station-autocomplete').forEach(initStationAutocomplete);
  initChatbot();
});
