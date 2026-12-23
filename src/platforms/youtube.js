import fs from 'node:fs';
import { Readable } from 'node:stream';
import { config, redirectUri } from '../config.js';
import { external, request } from '../http.js';
import { accounts } from '../store.js';

const SCOPES = 'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly';

export function authUrl(state) {
  const u = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  u.search = new URLSearchParams({
    client_id: config.google.clientId, redirect_uri: redirectUri('youtube'), response_type: 'code',
    scope: SCOPES, access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true', state,
  });
  return external(u);
}

export async function handleCallback(code) {
  const t = await request('https://oauth2.googleapis.com/token', {
    method: 'POST',
    form: { code, client_id: config.google.clientId, client_secret: config.google.clientSecret, redirect_uri: redirectUri('youtube'), grant_type: 'authorization_code' },
  });
  const ch = await request('https://www.googleapis.com/youtube/v3/channels', {
    query: { part: 'snippet', mine: 'true' }, headers: { Authorization: `Bearer ${t.access_token}` },
  });
  const c = ch.items?.[0];
  if (!c) throw new Error('This Google account has no YouTube channel.');
  return [accounts.upsert({
    id: `youtube:${c.id}`, platform: 'youtube', name: c.snippet.title, avatar: c.snippet.thumbnails?.default?.url,
    channelId: c.id, token: t.access_token, refreshToken: t.refresh_token, expiresAt: Date.now() + t.expires_in * 1000,
  })];
}

async function freshToken(acc) {
  if (acc.expiresAt - Date.now() > 60_000) return acc.token;
  const t = await request('https://oauth2.googleapis.com/token', {
    method: 'POST',
    form: { client_id: config.google.clientId, client_secret: config.google.clientSecret, refresh_token: acc.refreshToken, grant_type: 'refresh_token' },
  });
  accounts.upsert({ id: acc.id, token: t.access_token, expiresAt: Date.now() + t.expires_in * 1000 });
  return t.access_token;
}

export async function publish(acc, format, { file, title, caption, tags, privacy }) {
  const token = await freshToken(acc);
  const isShort = format === 'short';
  let ytTitle = (title || 'Untitled').slice(0, 100);
  if (isShort && !/#shorts/i.test(ytTitle) && ytTitle.length <= 92) ytTitle += ' #Shorts';
  const size = fs.statSync(file).size;

  const init = await request('https://www.googleapis.com/upload/youtube/v3/videos', {
    method: 'POST', raw: true,
    query: { uploadType: 'resumable', part: 'snippet,status' },
    headers: {
      Authorization: `Bearer ${token}`, 'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': 'video/mp4', 'X-Upload-Content-Length': String(size),
    },
    body: JSON.stringify({
      snippet: { title: ytTitle, description: caption || '', tags: tags?.length ? tags : undefined, categoryId: '22' },
      status: { privacyStatus: privacy || 'public', selfDeclaredMadeForKids: false },
    }),
  });
  if (!init.ok) {
    const t = await init.text(); let m = t; try { m = JSON.parse(t).error.message; } catch {}
    throw new Error(`YouTube: ${init.status} ${m.slice(0, 300)}`);
  }
  const uploadUrl = init.headers.get('location');

  const v = await request(uploadUrl, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'video/mp4', 'Content-Length': String(size) },
    body: Readable.toWeb(fs.createReadStream(file)),
  });
  return { id: v.id, link: isShort ? `https://youtube.com/shorts/${v.id}` : `https://youtu.be/${v.id}` };
}
