import { getUnreadEmails, getEmailContent, markAsRead, markAllAsRead } from './gmail.js';

const MAX_ACCOUNTS = 5;
let activeSlot = 0;
let accounts = [];

const $ = s => document.querySelector(s);
const $$ = s => document.querySelectorAll(s);

// --- Messaging ---

function sendMsg(msg) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(msg, response => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      if (response?.error) {
        reject(new Error(response.error));
        return;
      }
      resolve(response?.result);
    });
  });
}

// --- Relative time ---

function relativeTime(dateStr) {
  const now = Date.now();
  const then = new Date(dateStr).getTime();
  const diff = Math.max(0, now - then);
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return 'now';
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d`;
  return new Date(dateStr).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

// --- Parse "From" header ---

function parseFrom(raw) {
  const match = raw.match(/^"?(.+?)"?\s*<.*>$/);
  return match ? match[1].trim() : raw;
}

// --- Render ---

function renderTabs() {
  const tabsEl = $('#tabs');
  tabsEl.innerHTML = '';

  // Render a tab for each connected account
  accounts.forEach((acct, i) => {
    if (!acct) return;
    const btn = document.createElement('button');
    btn.className = 'tab' + (i === activeSlot ? ' active' : '');

    const label = document.createElement('span');
    label.className = 'tab-label';
    label.textContent = acct.email;
    btn.appendChild(label);

    if (acct.unreadCount != null) {
      const count = document.createElement('span');
      count.className = 'tab-count';
      count.textContent = acct.unreadCount;
      btn.appendChild(count);
    }

    btn.addEventListener('click', () => {
      activeSlot = i;
      renderTabs();
      renderActiveAccount();
    });
    tabsEl.appendChild(btn);
  });

  // "+" button if under max
  const connectedCount = accounts.filter(Boolean).length;
  if (connectedCount < MAX_ACCOUNTS) {
    const addBtn = document.createElement('button');
    addBtn.className = 'tab tab-add';
    addBtn.textContent = '+';
    addBtn.title = 'Add account';
    addBtn.addEventListener('click', () => {
      const newSlot = accounts.length;
      accounts.push(null);
      activeSlot = newSlot;
      renderTabs();
      renderConnect(newSlot);
    });
    tabsEl.appendChild(addBtn);
  }

  // Total badge
  const total = accounts.reduce((sum, a) => sum + (a?.unreadCount || 0), 0);
  const badge = $('#total-count');
  if (total > 0) {
    badge.textContent = total;
    badge.hidden = false;
  } else {
    badge.hidden = true;
  }
}

function renderContent(html) {
  $('#content').innerHTML = html;
}

function renderConnect(slot) {
  renderContent(`
    <div class="state-connect">
      <p>No account connected</p>
      <button class="btn" id="btn-connect">Connect Gmail Account</button>
    </div>
  `);
  $('#btn-connect').addEventListener('click', () => connectAccount(slot));
}

function renderExpired(slot) {
  renderContent(`
    <div class="state-expired">
      <p>Session expired</p>
      <button class="btn" id="btn-reconnect">Reconnect</button>
      <button class="btn-disconnect" id="btn-disconnect">Disconnect</button>
    </div>
  `);
  $('#btn-reconnect').addEventListener('click', () => connectAccount(slot));
  $('#btn-disconnect').addEventListener('click', () => disconnectAccount(slot));
}

function renderEmails(emails, account) {
  if (emails.length === 0) {
    renderContent(`
      <div class="state-empty">
        <p>No unread emails</p>
        <button class="btn-disconnect" id="btn-disconnect">Disconnect account</button>
      </div>
    `);
    $('#btn-disconnect').addEventListener('click', () => disconnectAccount(activeSlot));
    return;
  }

  const items = emails.map(e => `
    <div class="email-item" data-id="${e.id}" data-thread="${e.threadId}">
      <div class="email-from">${escapeHtml(parseFrom(e.from))}</div>
      <div class="email-subject">${escapeHtml(e.subject || '(no subject)')}</div>
      <div class="email-meta">
        <span class="email-snippet">${escapeHtml(e.snippet)}</span>
        <span class="email-time">${relativeTime(e.date)}</span>
      </div>
    </div>
  `).join('');

  const header = `
    <div class="actions-bar">
      <button class="btn-mark-all" id="btn-mark-all">Mark all as read</button>
      <button class="btn-disconnect" id="btn-disconnect">Disconnect</button>
    </div>
  `;

  renderContent(header + items);
  $('#btn-disconnect').addEventListener('click', () => disconnectAccount(activeSlot));
  $('#btn-mark-all').addEventListener('click', () => markAllRead(emails, account));

  $$('.email-item').forEach(el => {
    el.addEventListener('click', () => openEmail(el.dataset.id, el.dataset.thread, account));
  });
}

// --- Modal ---

async function openEmail(messageId, threadId, account) {
  const modal = $('#modal');
  const gmailUrl = `https://mail.google.com/mail/u/?authuser=${encodeURIComponent(account.email)}#inbox/${threadId}`;

  modal.hidden = false;
  document.body.classList.add('modal-open');
  $('#modal-subject').textContent = 'Loading...';
  $('#modal-meta').textContent = '';
  $('#modal-body').innerHTML = '<div class="state-loading">Loading email...</div>';
  $('#modal-open').href = gmailUrl;

  try {
    const [email] = await Promise.all([
      getEmailContent(account.accessToken, messageId),
      markAsRead(account.accessToken, messageId),
    ]);

    $('#modal-subject').textContent = email.subject || '(no subject)';
    $('#modal-meta').innerHTML =
      `<strong>${escapeHtml(parseFrom(email.from))}</strong><br>` +
      `To: ${escapeHtml(email.to)}<br>` +
      `${relativeTime(email.date)}`;

    if (email.isHtml) {
      const iframe = document.createElement('iframe');
      iframe.sandbox = 'allow-same-origin';
      $('#modal-body').innerHTML = '';
      $('#modal-body').appendChild(iframe);
      iframe.srcdoc = email.body;
      iframe.onload = () => {
        iframe.style.height = iframe.contentDocument.body.scrollHeight + 'px';
      };
    } else {
      $('#modal-body').innerHTML = `<pre>${escapeHtml(email.body)}</pre>`;
    }
  } catch (err) {
    $('#modal-body').innerHTML = `<div class="state-empty"><p>Error loading email</p></div>`;
  }
}

function closeModal() {
  $('#modal').hidden = true;
  document.body.classList.remove('modal-open');
  loadData();
}

$('#modal-back').addEventListener('click', closeModal);

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

// --- Actions ---

async function connectAccount(slot) {
  renderContent('<div class="state-loading">Connecting...</div>');
  try {
    await sendMsg({ type: 'authenticate', slot });
    await loadData();
  } catch (err) {
    renderContent(`
      <div class="state-connect">
        <p class="text-error">${escapeHtml(err.message)}</p>
        <button class="btn" id="btn-retry">Try Again</button>
      </div>
    `);
    $('#btn-retry').addEventListener('click', () => connectAccount(slot));
  }
}

async function markAllRead(emails, account) {
  const btn = $('#btn-mark-all');
  btn.disabled = true;
  btn.textContent = 'Marking...';
  try {
    await markAllAsRead(account.accessToken, emails.map(e => e.id));
    await loadData();
  } catch {
    btn.textContent = 'Failed - retry';
    btn.disabled = false;
  }
}

async function disconnectAccount(slot) {
  await sendMsg({ type: 'disconnect', slot });
  await loadData();
}

async function renderActiveAccount() {
  const account = accounts[activeSlot];
  if (!account) {
    renderConnect(activeSlot);
    return;
  }

  if (account.expired) {
    renderExpired(activeSlot);
    return;
  }

  renderContent('<div class="state-loading">Loading emails...</div>');
  try {
    const emails = await getUnreadEmails(account.accessToken);
    renderEmails(emails, account);
  } catch (err) {
    if (err.status === 401) {
      renderExpired(activeSlot);
    } else {
      renderContent(`<div class="state-empty"><p>Error loading emails</p></div>`);
    }
  }
}

async function loadData() {
  $('#modal').hidden = true;
  document.body.classList.remove('modal-open');
  const raw = await sendMsg({ type: 'refresh' }) || [];
  accounts = raw.filter(Boolean);

  // If no accounts, show connect prompt at slot 0
  if (accounts.length === 0) activeSlot = 0;

  // Clamp activeSlot
  if (activeSlot >= accounts.length) activeSlot = Math.max(0, accounts.length - 1);

  renderTabs();
  await renderActiveAccount();
}

// --- Init ---

loadData();
