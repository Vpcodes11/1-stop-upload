// Snapchat Public Profile API (Stories + Spotlight).
// This API is allowlist-only. Flow (Snap's "Profile Asset Management"): encrypt the video with AES-256-CBC
// (PKCS#7) under a fresh key/IV → create a media object with them → upload the ciphertext in parts of up to
// 32 MB to add_path (action=ADD) → finalize_path (action=FINALIZE) → post the media id to Spotlight or Stories.
// add_path/finalize_path are paths on the same API host and carry their own ?action= query.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { config, redirectUri } from '../config.js';
import { external, request } from '../http.js';
import { accounts } from '../store.js';

const API = 'https://businessapi.snapchat.com';
const ENDPOINTS = {
  authorize: 'https://accounts.snapchat.com/login/oauth2/authorize',
  token: 'https://accounts.snapchat.com/login/oauth2/access_token',
  scope: 'snapchat-profile-api',
  myProfile: () => `${API}/v1/public_profiles/my_profile`,
  createMedia: (pid) => `${API}/v1/public_profiles/${pid}/media`,
  story: (pid) => `${API}/v1/public_profiles/${pid}/stories`,
  spotlight: (pid) => `${API}/v1/public_profiles/${pid}/spotlights`,
};
const CHUNK = 32 * 1024 * 1024;

export function authUrl(state) {
  const u = new URL(ENDPOINTS.authorize);
  u.search = new URLSearchParams({
    client_id: config.snap.clientId, redirect_uri: redirectUri('snapchat'), response_type: 'code', scope: ENDPOINTS.scope, state,
  });
  return external(u);
}

export async function handleCallback(code) {
  const t = await request(ENDPOINTS.token, {
    method: 'POST',
    form: { grant_type: 'authorization_code', client_id: config.snap.clientId, client_secret: config.snap.clientSecret, redirect_uri: redirectUri('snapchat'), code },
  });
  const me = await request(ENDPOINTS.myProfile(), { headers: { Authorization: `Bearer ${t.access_token}` } });
  const p = me.public_profile || me.public_profiles?.[0]?.public_profile || me;
  if (!p?.id) throw new Error('No Snapchat Public Profile found on this account.');
  return [accounts.upsert({
    id: `snapchat:${p.id}`, platform: 'snapchat', name: p.display_name || p.name || p.username || 'Snapchat profile',
    avatar: p.logo_urls?.original_logo_url || p.profile_image_url, profileId: p.id,
    token: t.access_token, refreshToken: t.refresh_token, expiresAt: Date.now() + (t.expires_in || 1800) * 1000,
  })];
}

async function freshToken(acc) {
  if (acc.expiresAt - Date.now() > 60_000) return acc.token;
  const t = await request(ENDPOINTS.token, {
    method: 'POST',
    form: { grant_type: 'refresh_token', client_id: config.snap.clientId, client_secret: config.snap.clientSecret, refresh_token: acc.refreshToken },
  });
  accounts.upsert({ id: acc.id, token: t.access_token, refreshToken: t.refresh_token || acc.refreshToken, expiresAt: Date.now() + t.expires_in * 1000 });
  return t.access_token;
}

async function uploadMedia(acc, token, file) {
  const key = crypto.randomBytes(32), iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv('aes-256-cbc', key, iv); // PKCS7 padding (Node default)
  const encrypted = Buffer.concat([cipher.update(fs.readFileSync(file)), cipher.final()]);
  const auth = { Authorization: `Bearer ${token}` };

  const created = await request(ENDPOINTS.createMedia(acc.profileId), {
    method: 'POST', headers: auth,
    json: { type: 'VIDEO', name: `bulkpost-${Date.now()}`, key: key.toString('base64'), iv: iv.toString('base64') },
  });
  const m = created.media_id ? created : created.media?.[0]?.media || created;
  const abs = (p) => (p.startsWith('http') ? p : `${API}${p}`);

  for (let i = 0, part = 1; i < encrypted.length; i += CHUNK, part++) {
    const fd = new FormData();
    fd.append('action', 'ADD');
    fd.append('part_number', String(part));
    fd.append('file', new Blob([encrypted.subarray(i, i + CHUNK)]), `part${part}`);
    await request(abs(m.add_path), { method: 'POST', headers: auth, body: fd });
  }
  const fin = new FormData();
  fin.append('action', 'FINALIZE');
  await request(abs(m.finalize_path), { method: 'POST', headers: auth, body: fin });
  return m.media_id || m.id;
}

export async function publish(acc, format, { file, caption }) {
  const token = await freshToken(acc);
  const mediaId = await uploadMedia(acc, token, file);
  const auth = { Authorization: `Bearer ${token}` };
  const r = format === 'spotlight'
    ? await request(ENDPOINTS.spotlight(acc.profileId), {
        method: 'POST', headers: auth,
        json: { media_id: mediaId, description: (caption || '').replace(/\s*\n+\s*/g, ' ').trim().slice(0, 160), locale: 'en_US' },
      })
    : await request(ENDPOINTS.story(acc.profileId), { method: 'POST', headers: auth, json: { media_id: mediaId } });
  return { id: r.spotlight_id || r.story_id || r.id || mediaId };
}
