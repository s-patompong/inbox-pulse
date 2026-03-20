const BASE = 'https://gmail.googleapis.com/gmail/v1/users/me';

function headers(token) {
  return { Authorization: `Bearer ${token}` };
}

async function apiFetch(url, token, options = {}) {
  const { headers: extraHeaders, ...rest } = options;
  const res = await fetch(url, {
    headers: { ...headers(token), ...extraHeaders },
    ...rest,
  });
  if (!res.ok) {
    const err = new Error(`Gmail API ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

export async function getUnreadCount(token) {
  const data = await apiFetch(`${BASE}/labels/INBOX`, token);
  return data.messagesUnread || 0;
}

export async function getUserEmail(token) {
  const data = await apiFetch(`${BASE}/profile`, token);
  return data.emailAddress;
}

export async function getEmailContent(token, messageId) {
  const msg = await apiFetch(`${BASE}/messages/${messageId}?format=full`, token);
  const getHeader = name =>
    msg.payload?.headers?.find(h => h.name === name)?.value || '';

  // Extract body - prefer HTML, fall back to plain text
  let body = '';
  let isHtml = false;

  function findPart(part) {
    if (part.mimeType === 'text/html' && part.body?.data) {
      body = atob(part.body.data.replace(/-/g, '+').replace(/_/g, '/'));
      isHtml = true;
      return true;
    }
    if (part.mimeType === 'text/plain' && part.body?.data && !body) {
      body = atob(part.body.data.replace(/-/g, '+').replace(/_/g, '/'));
    }
    if (part.parts) part.parts.some(findPart);
    return isHtml;
  }

  findPart(msg.payload);

  return {
    id: msg.id,
    threadId: msg.threadId,
    from: getHeader('From'),
    to: getHeader('To'),
    subject: getHeader('Subject'),
    date: getHeader('Date'),
    body,
    isHtml,
  };
}

export async function markAsRead(token, messageId) {
  await apiFetch(`${BASE}/messages/${messageId}/modify`, token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ removeLabelIds: ['UNREAD'] }),
  });
}

export async function markAllAsRead(token, messageIds) {
  await Promise.all(messageIds.map(id => markAsRead(token, id)));
}

export async function getUnreadEmails(token, max = 20) {
  const listData = await apiFetch(
    `${BASE}/messages?q=is:unread+in:inbox&maxResults=${max}`,
    token
  );

  const messages = listData.messages || [];
  if (messages.length === 0) return [];

  // Batch fetch metadata for each message
  const results = await Promise.all(
    messages.map(m =>
      apiFetch(`${BASE}/messages/${m.id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`, token)
    )
  );

  return results.map(msg => {
    const getHeader = name =>
      msg.payload?.headers?.find(h => h.name === name)?.value || '';

    return {
      id: msg.id,
      threadId: msg.threadId,
      snippet: msg.snippet || '',
      from: getHeader('From'),
      subject: getHeader('Subject'),
      date: getHeader('Date'),
    };
  });
}
