import { config, redirectUri } from '../config.js';
import { external, request, poll } from '../http.js';
import { accounts } from '../store.js';

const API = 'https://graph.threads.net/v1.0';

export function authUrl(state) {
  const u = new URL('https://threads.net/oauth/authorize');
  u.search = new URLSearchParams({
    client_id: config.threads.appId, redirect_uri: redirectUri('threads'),
    scope: 'threads_basic,threads_content_publish', response_type: 'code', state,
  });
  return external(u);
}

export async function handleCallback(code) {
  const short = await request('https://graph.threads.net/oauth/access_token', {
    method: 'POST',
    form: { client_id: config.threads.appId, client_secret: config.threads.appSecret, grant_type: 'authorization_code', redirect_uri: redirectUri('threads'), code },
  });
  const long = await request('https://graph.threads.net/access_token', {
    query: { grant_type: 'th_exchange_token', client_secret: config.threads.appSecret, access_token: short.access_token },
  });
  const me = await request(`${API}/me`, { query: { fields: 'id,username,threads_profile_picture_url', access_token: long.access_token } });
  return [accounts.upsert({
    id: `threads:${me.id}`, platform: 'threads', name: `@${me.username}`, avatar: me.threads_profile_picture_url,
    userId: me.id, token: long.access_token, expiresAt: Date.now() + long.expires_in * 1000,
  })];
}

// Long-lived tokens last 60 days; refresh when within 7 days of expiry.
async function freshToken(acc) {
  if (acc.expiresAt && acc.expiresAt - Date.now() < 7 * 864e5) {
    const r = await request('https://graph.threads.net/refresh_access_token', {
      query: { grant_type: 'th_refresh_token', access_token: acc.token },
    });
    accounts.upsert({ id: acc.id, token: r.access_token, expiresAt: Date.now() + r.expires_in * 1000 });
    return r.access_token;
  }
  return acc.token;
}

export async function publish(acc, _format, { url, caption }) {
  const token = await freshToken(acc);
  const c = await request(`${API}/${acc.userId}/threads`, {
    method: 'POST', form: { media_type: 'VIDEO', video_url: url, text: caption?.slice(0, 500), access_token: token },
  });
  await poll(async () => {
    const s = await request(`${API}/${c.id}`, { query: { fields: 'status,error_message', access_token: token } });
    if (s.status === 'ERROR' || s.status === 'EXPIRED') throw new Error(`Threads processing failed: ${s.error_message || s.status}`);
    return s.status === 'FINISHED';
  });
  const pub = await request(`${API}/${acc.userId}/threads_publish`, { method: 'POST', form: { creation_id: c.id, access_token: token } });
  let link;
  try { link = (await request(`${API}/${pub.id}`, { query: { fields: 'permalink', access_token: token } })).permalink; } catch {}
  return { id: pub.id, link };
}
