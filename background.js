import { getUnreadCount, getUserEmail } from './gmail.js';

const SCOPES = 'https://www.googleapis.com/auth/gmail.modify';
const POLL_INTERVAL = 2; // minutes
const MAX_ACCOUNTS = 5;

// --- Storage helpers ---

async function getAccounts() {
  const { accounts } = await chrome.storage.local.get('accounts');
  return Array.isArray(accounts) ? accounts.filter(Boolean) : [];
}

async function saveAccounts(accounts) {
  await chrome.storage.local.set({ accounts });
}

// --- Auth ---

function buildAuthUrl(clientId, redirectUri, interactive) {
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'token',
    scope: SCOPES,
    prompt: interactive ? 'select_account consent' : 'none',
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
}

function parseTokenFromRedirect(redirectUrl) {
  const hash = new URL(redirectUrl.replace('#', '?')).searchParams;
  const accessToken = hash.get('access_token');
  const expiresIn = Number(hash.get('expires_in') || 3600);
  if (!accessToken) throw new Error('No access token in redirect');
  return { accessToken, expiresAt: Date.now() + expiresIn * 1000 };
}

async function authenticate(slot, interactive = true) {
  const manifest = chrome.runtime.getManifest();
  const clientId = manifest.oauth2.client_id;
  const redirectUri = chrome.identity.getRedirectURL();
  const url = buildAuthUrl(clientId, redirectUri, interactive);

  const redirectUrl = await chrome.identity.launchWebAuthFlow({
    url,
    interactive,
  });

  const { accessToken, expiresAt } = parseTokenFromRedirect(redirectUrl);
  const email = await getUserEmail(accessToken);

  // Duplicate check
  const accounts = await getAccounts();
  const duplicate = accounts.some((a, i) => a?.email === email && i !== slot);
  if (duplicate) {
    throw new Error(`${email} is already connected`);
  }

  if (accounts.length >= MAX_ACCOUNTS) {
    throw new Error(`Maximum ${MAX_ACCOUNTS} accounts allowed`);
  }

  // Expand array if needed
  while (accounts.length <= slot) accounts.push(null);
  accounts[slot] = { email, accessToken, expiresAt };
  await saveAccounts(accounts);
  await updateBadge();
  return accounts[slot];
}

async function disconnect(slot) {
  const accounts = await getAccounts();
  if (slot >= 0 && slot < accounts.length) {
    accounts.splice(slot, 1);
  }
  await saveAccounts(accounts);
  await updateBadge();
}

// --- Token refresh ---

async function ensureValidToken(account) {
  if (!account) return null;
  if (account.expiresAt > Date.now() + 60_000) return account;

  // Try silent re-auth
  try {
    const manifest = chrome.runtime.getManifest();
    const clientId = manifest.oauth2.client_id;
    const redirectUri = chrome.identity.getRedirectURL();
    const url = buildAuthUrl(clientId, redirectUri, false);

    const redirectUrl = await chrome.identity.launchWebAuthFlow({
      url,
      interactive: false,
    });

    const { accessToken, expiresAt } = parseTokenFromRedirect(redirectUrl);
    account.accessToken = accessToken;
    account.expiresAt = expiresAt;
    return account;
  } catch {
    account.expired = true;
    return account;
  }
}

// --- Badge ---

async function updateBadge() {
  const accounts = await getAccounts();
  let total = 0;

  for (let i = 0; i < accounts.length; i++) {
    if (!accounts[i]) continue;
    const account = await ensureValidToken(accounts[i]);
    accounts[i] = account;
    if (account && !account.expired) {
      try {
        const count = await getUnreadCount(account.accessToken);
        accounts[i].unreadCount = count;
        total += count;
      } catch (err) {
        if (err.status === 401) accounts[i].expired = true;
      }
    }
  }

  await saveAccounts(accounts);

  const text = total > 0 ? String(total) : '';
  await chrome.action.setBadgeText({ text });
  await chrome.action.setBadgeBackgroundColor({ color: '#DB4437' });
}

// --- Alarm ---

chrome.alarms.create('poll', { periodInMinutes: POLL_INTERVAL });

chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === 'poll') updateBadge();
});

// --- Messages from popup ---

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  const handle = async () => {
    switch (msg.type) {
      case 'authenticate':
        return await authenticate(msg.slot);
      case 'disconnect':
        await disconnect(msg.slot);
        return { ok: true };
      case 'refresh':
        await updateBadge();
        return await getAccounts();
      case 'getAccounts':
        return await getAccounts();
      default:
        return { error: 'Unknown message type' };
    }
  };

  handle()
    .then(result => sendResponse({ result }))
    .catch(err => sendResponse({ error: err.message }));

  return true; // keep channel open for async response
});

// Initial badge update on install/startup
updateBadge();
