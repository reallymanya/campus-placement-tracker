export const gmailReadScope = 'https://www.googleapis.com/auth/gmail.readonly';

let identityLoad;

export function loadGoogleIdentity() {
  if (window.google?.accounts?.oauth2) return Promise.resolve(window.google.accounts.oauth2);
  identityLoad ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.onload = () => window.google?.accounts?.oauth2
      ? resolve(window.google.accounts.oauth2)
      : reject(new Error('Google sign-in could not start.'));
    script.onerror = () => reject(new Error('Google sign-in could not load. You can paste an email instead.'));
    document.head.append(script);
  }).catch(error => {
    identityLoad = undefined;
    throw error;
  });
  return identityLoad;
}

async function gmailGet(token, path, query) {
  const response = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/${path}?${query}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (response.status === 401) throw Object.assign(new Error('Gmail access expired. Connect again to continue.'), { expired: true });
  if (!response.ok) throw new Error('Gmail could not complete the request. Check that the Gmail API and read access are enabled.');
  return response.json();
}

function header(payload, name) {
  return payload?.headers?.find(item => item.name.toLowerCase() === name)?.value ?? '';
}

export async function searchGmail(token, query) {
  const list = await gmailGet(token, 'messages', new URLSearchParams({ q: query, maxResults: '10' }));
  const matches = await Promise.all((list.messages ?? []).map(async ({ id }) => {
    const params = new URLSearchParams([['format', 'metadata'], ['metadataHeaders', 'Subject'], ['metadataHeaders', 'From']]);
    const { payload } = await gmailGet(token, `messages/${encodeURIComponent(id)}`, params);
    return { id, subject: header(payload, 'subject'), from: header(payload, 'from') };
  }));
  return { matches, more: Boolean(list.nextPageToken) };
}

function bodyParts(part) {
  if (!part || part.filename) return [];
  return [part, ...(part.parts ?? []).flatMap(bodyParts)];
}

function decodeMessage(data) {
  return new TextDecoder().decode(Uint8Array.from(atob(data.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0)));
}

export async function readGmail(token, id) {
  const { payload, snippet } = await gmailGet(token, `messages/${encodeURIComponent(id)}`, new URLSearchParams({ format: 'full' }));
  const parts = bodyParts(payload);
  function read(mimeType) {
    return parts.filter(part => part.mimeType === mimeType && part.body?.data)
      .map(part => decodeMessage(part.body.data)).join('\n');
  }
  let text = read('text/plain');
  if (!text) {
    const template = document.createElement('template');
    template.innerHTML = read('text/html');
    template.content.querySelectorAll('script, style').forEach(node => node.remove());
    template.content.querySelectorAll('p, div, li, br').forEach(node => node.after('\n'));
    text = template.content.textContent || snippet || '';
  }
  return { subject: header(payload, 'subject'), from: header(payload, 'from'), text };
}
