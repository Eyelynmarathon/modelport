const state = {
  clientKey: sessionStorage.getItem('modelport_client_key') || '',
  models: [],
  usage: null,
  busy: false,
  adminApiEnabled: false
};

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const elements = {
  sidebar: $('#sidebar'),
  pageTitle: $('#pageTitle'),
  modelCount: $('#modelCount'),
  balance: $('#balanceValue'),
  balanceHint: $('#balanceHint'),
  requestValue: $('#requestValue'),
  tokenValue: $('#tokenValue'),
  reserved: $('#reservedDetail'),
  health: $('#healthDetail'),
  keyDetail: $('#keyDetail'),
  sidebarStatus: $('#sidebarStatus'),
  sidebarStatusText: $('#sidebarStatusText'),
  connectionBadge: $('#connectionBadge'),
  modelSelect: $('#modelSelect'),
  prompt: $('#promptInput'),
  send: $('#sendButton'),
  messages: $('#messages'),
  welcome: $('#welcomeMessage'),
  usageTable: $('#usageTable'),
  modal: $('#connectModal'),
  formMessage: $('#formMessage'),
  toast: $('#toast')
};

const endpoint = `${window.location.origin}/v1`;
$('#endpointText').textContent = endpoint;

function authHeaders(extra = {}) {
  return { ...extra, Authorization: `Bearer ${state.clientKey}` };
}

async function api(path, options = {}) {
  const response = await fetch(path, options);
  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await response.json() : await response.text();
  if (!response.ok) {
    const message = data?.error?.message || `请求失败 (${response.status})`;
    const error = new Error(message);
    error.status = response.status;
    throw error;
  }
  return data;
}

function showToast(message) {
  elements.toast.textContent = message;
  elements.toast.classList.add('show');
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => elements.toast.classList.remove('show'), 2200);
}

function formatNumber(value) {
  return new Intl.NumberFormat('zh-CN', { notation: value > 999999 ? 'compact' : 'standard' }).format(value || 0);
}

function setConnected(connected) {
  elements.connectionBadge.textContent = connected ? '已连接' : '未连接';
  elements.connectionBadge.classList.toggle('connected', connected);
  elements.keyDetail.textContent = connected ? '会话已保存' : '未连接';
  elements.prompt.disabled = !connected || state.models.length === 0;
  elements.send.disabled = !connected || state.models.length === 0 || state.busy;
  $('#connectButton span').textContent = connected ? '更换 API Key' : '连接 API Key';
}

async function loadHealth() {
  try {
    const health = await api('/health');
    elements.sidebarStatus.className = 'status-dot online';
    elements.sidebarStatusText.textContent = '服务运行中';
    elements.health.textContent = '正常';
    elements.modelCount.textContent = health.models_available;
    state.adminApiEnabled = Boolean(health.admin_api_enabled);
    $('#localAdminDivider').hidden = !state.adminApiEnabled;
    $('#createKeyForm').hidden = !state.adminApiEnabled;
  } catch {
    elements.sidebarStatus.className = 'status-dot offline';
    elements.sidebarStatusText.textContent = '服务不可用';
    elements.health.textContent = '离线';
  }
}

async function loadModels() {
  if (!state.clientKey) {
    state.models = [];
    setConnected(false);
    return;
  }
  try {
    const result = await api('/v1/models', { headers: authHeaders() });
    state.models = result.data || [];
    elements.modelSelect.innerHTML = state.models.length
      ? state.models.map((model) => `<option value="${escapeHtml(model.id)}">${escapeHtml(model.id)}</option>`).join('')
      : '<option value="">暂无可用模型</option>';
    elements.modelSelect.disabled = state.models.length === 0;
    elements.modelCount.textContent = state.models.length;
    setConnected(true);
    if (!state.models.length) {
      showToast('网关已连接，但尚未配置可用的上游模型');
    }
  } catch (error) {
    if (error.status === 401) disconnect(false);
    throw error;
  }
}

async function loadUsage() {
  if (!state.clientKey) return;
  try {
    state.usage = await api('/v1/usage?limit=200', { headers: authHeaders() });
    const events = state.usage.events || [];
    const tokens = events.reduce((sum, event) => sum + event.prompt_tokens + event.completion_tokens, 0);
    elements.balance.textContent = `$${Number(state.usage.balance_usd).toFixed(6)}`;
    elements.balanceHint.textContent = `Key: ${state.usage.api_key}...`;
    elements.requestValue.textContent = formatNumber(events.length);
    elements.tokenValue.textContent = formatNumber(tokens);
    elements.reserved.textContent = `$${Number(state.usage.reserved_usd).toFixed(6)}`;
    renderUsage(events);
  } catch (error) {
    if (error.status === 401) disconnect(false);
  }
}

function renderUsage(events) {
  if (!events.length) {
    elements.usageTable.innerHTML = '<tr><td colspan="7" class="empty-cell">还没有调用记录，发送第一条消息试试</td></tr>';
    return;
  }
  elements.usageTable.innerHTML = events.map((event) => {
    const failed = event.status === 'failed';
    return `<tr>
      <td>${new Date(event.created_at).toLocaleString('zh-CN')}</td>
      <td>${escapeHtml(event.public_model)}</td>
      <td>${escapeHtml(event.provider)}</td>
      <td>${formatNumber(event.prompt_tokens)}</td>
      <td>${formatNumber(event.completion_tokens)}</td>
      <td>$${Number(event.cost_usd).toFixed(6)}</td>
      <td><span class="status-tag ${failed ? 'failed' : ''}">${failed ? '失败' : '成功'}</span></td>
    </tr>`;
  }).join('');
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>'"]/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
  })[character]);
}

function openModal() {
  elements.modal.hidden = false;
  elements.formMessage.textContent = '';
  $('#clientKeyInput').value = state.clientKey;
  setTimeout(() => $('#clientKeyInput').focus(), 50);
}

function closeModal() {
  elements.modal.hidden = true;
}

function disconnect(notify = true) {
  sessionStorage.removeItem('modelport_client_key');
  state.clientKey = '';
  state.models = [];
  elements.modelSelect.innerHTML = '<option value="">暂无可用模型</option>';
  elements.modelSelect.disabled = true;
  setConnected(false);
  if (notify) showToast('API Key 已断开');
}

function addMessage(role, content = '') {
  elements.welcome?.remove();
  const article = document.createElement('article');
  article.className = `message ${role}`;
  const avatar = document.createElement('div');
  avatar.className = 'message-avatar';
  avatar.textContent = role === 'assistant' ? 'AI' : 'YOU';
  const body = document.createElement('div');
  body.className = 'message-content';
  if (content) body.textContent = content;
  else body.innerHTML = '<span class="thinking"><i></i><i></i><i></i></span>';
  article.append(avatar, body);
  elements.messages.append(article);
  elements.messages.scrollTop = elements.messages.scrollHeight;
  return body;
}

async function streamChat(prompt) {
  const response = await fetch('/v1/chat/completions', {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      model: elements.modelSelect.value,
      messages: [{ role: 'user', content: prompt }],
      max_tokens: 2048,
      stream: true
    })
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error?.error?.message || `请求失败 (${response.status})`);
  }

  const output = addMessage('assistant');
  output.textContent = '';
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';
    for (const line of lines) {
      if (!line.startsWith('data:')) continue;
      const raw = line.slice(5).trim();
      if (!raw || raw === '[DONE]') continue;
      try {
        const chunk = JSON.parse(raw);
        const content = chunk.choices?.[0]?.delta?.content || '';
        output.textContent += content;
        elements.messages.scrollTop = elements.messages.scrollHeight;
      } catch { /* Provider keepalive */ }
    }
  }
  if (!output.textContent) output.textContent = '模型没有返回文本内容。';
}

async function initialize() {
  await loadHealth();
  if (state.clientKey) {
    try {
      await loadModels();
      await loadUsage();
    } catch (error) {
      showToast(error.message);
    }
  } else {
    setConnected(false);
  }
}

$$('.nav-item').forEach((button) => button.addEventListener('click', () => {
  const titles = { playground: '模型对话', usage: '用量明细', docs: '快速接入' };
  $$('.nav-item').forEach((item) => item.classList.toggle('active', item === button));
  $$('.view').forEach((view) => view.classList.remove('active'));
  $(`#${button.dataset.view}View`).classList.add('active');
  elements.pageTitle.textContent = titles[button.dataset.view];
  elements.sidebar.classList.remove('open');
  if (button.dataset.view === 'usage') loadUsage();
}));

$('#menuButton').addEventListener('click', () => elements.sidebar.classList.toggle('open'));
$('#connectButton').addEventListener('click', openModal);
$('#closeModal').addEventListener('click', closeModal);
elements.modal.addEventListener('click', (event) => { if (event.target === elements.modal) closeModal(); });
document.addEventListener('keydown', (event) => { if (event.key === 'Escape') closeModal(); });

$('#connectForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const value = $('#clientKeyInput').value.trim();
  if (!value) return;
  state.clientKey = value;
  sessionStorage.setItem('modelport_client_key', value);
  try {
    await loadModels();
    await loadUsage();
    closeModal();
    showToast('网关连接成功');
  } catch (error) {
    elements.formMessage.textContent = error.message;
  }
});

$('#createKeyForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  elements.formMessage.textContent = '';
  try {
    const created = await api('/admin/keys', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Admin-Key': $('#adminKeyInput').value.trim() },
      body: JSON.stringify({
        name: $('#customerNameInput').value.trim(),
        credit_usd: Number($('#creditInput').value)
      })
    });
    state.clientKey = created.api_key;
    sessionStorage.setItem('modelport_client_key', created.api_key);
    $('#clientKeyInput').value = created.api_key;
    await loadModels();
    await loadUsage();
    closeModal();
    showToast('测试账户已创建并连接');
  } catch (error) {
    elements.formMessage.textContent = error.message;
  }
});

$('#chatForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const prompt = elements.prompt.value.trim();
  if (!prompt || state.busy) return;
  state.busy = true;
  elements.send.disabled = true;
  elements.prompt.value = '';
  elements.prompt.style.height = 'auto';
  $('#charCount').textContent = '0 / 12000';
  addMessage('user', prompt);
  try {
    await streamChat(prompt);
    await loadUsage();
  } catch (error) {
    addMessage('assistant', `调用失败：${error.message}`);
  } finally {
    state.busy = false;
    elements.send.disabled = false;
    elements.prompt.focus();
  }
});

elements.prompt.addEventListener('input', () => {
  elements.prompt.style.height = 'auto';
  elements.prompt.style.height = `${Math.min(elements.prompt.scrollHeight, 160)}px`;
  $('#charCount').textContent = `${elements.prompt.value.length} / 12000`;
});
elements.prompt.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault();
    $('#chatForm').requestSubmit();
  }
});

$$('[data-prompt]').forEach((button) => button.addEventListener('click', () => {
  elements.prompt.value = button.dataset.prompt;
  elements.prompt.dispatchEvent(new Event('input'));
  if (!state.clientKey) openModal();
  else elements.prompt.focus();
}));

$('#refreshButton').addEventListener('click', initialize);
$('#refreshUsage').addEventListener('click', async () => { await loadUsage(); showToast('用量已刷新'); });
$('#copyEndpoint').addEventListener('click', async () => { await navigator.clipboard.writeText(endpoint); showToast('网关地址已复制'); });
$('#copyCode').addEventListener('click', async () => { await navigator.clipboard.writeText($('#codeSample').textContent); showToast('示例代码已复制'); });

initialize();
