// Facebook Pages + Instagram (professional accounts linked to a Page) via Facebook Login.
import { config, redirectUri } from '../config.js';
import { external, request, poll } from '../http.js';
import { accounts } from '../store.js';

const G = () => `https://graph.facebook.com/${config.meta.version}`;
const SCOPES = [
  'pages_show_list', 'pages_read_engagement', 'pages_manage_posts',
  'business_management', 'instagram_basic', 'instagram_content_publish',
];

export function authUrl(state) {
  const u = new URL(`https://www.facebook.com/${config.meta.version}/dialog/oauth`);
  u.search = new URLSearchParams({
    client_id: config.meta.appId, redirect_uri: redirectUri('facebook'), state, response_type: 'code',
    // "Facebook Login for Business" apps pick permissions in a saved configuration; classic apps list them.
    ...(config.meta.configId ? { config_id: config.meta.configId } : { scope: SCOPES.join(',') }),
  });
  return external(u);
}

export async function handleCallback(code) {
  const short = await request(`${G()}/oauth/access_token`, {
    query: { client_id: config.meta.appId, client_secret: config.meta.appSecret, redirect_uri: redirectUri('facebook'), code },
  });
  const long = await request(`${G()}/oauth/access_token`, {
    query: { grant_type: 'fb_exchange_token', client_id: config.meta.appId, client_secret: config.meta.appSecret, fb_exchange_token: short.access_token },
  });
  // Page tokens derived from a long-lived user token do not expire.
  const pages = await request(`${G()}/me/accounts`, {
    query: {
      access_token: long.access_token, limit: 100,
      fields: 'id,name,access_token,picture{url},instagram_business_account{id,username,profile_picture_url}',
    },
  });
  const added = [];
  for (const p of pages.data || []) {
    added.push(accounts.upsert({
      id: `facebook:${p.id}`, platform: 'facebook', name: p.name, avatar: p.picture?.data?.url,
      pageId: p.id, token: p.access_token,
    }));
    const ig = p.instagram_business_account;
    if (ig) {
      added.push(accounts.upsert({
        id: `instagram:${ig.id}`, platform: 'instagram', name: `@${ig.username}`, avatar: ig.profile_picture_url,
        igId: ig.id, token: p.access_token,
      }));
    }
  }
  if (!added.length) throw new Error('No Facebook Pages found. You must be an admin of a Page (Instagram must be a Business/Creator account linked to that Page).');
  return added;
}

// ---------- Facebook ----------
export async function publishFacebook(acc, format, { url, title, caption }) {
  if (format === 'story') {
    const start = await request(`${G()}/${acc.pageId}/video_stories`, {
      method: 'POST', form: { upload_phase: 'start', access_token: acc.token },
    });
    await request(`https://rupload.facebook.com/video-upload/${config.meta.version}/${start.video_id}`, {
      method: 'POST', headers: { Authorization: `OAuth ${acc.token}`, file_url: url },
    });
    const fin = await request(`${G()}/${acc.pageId}/video_stories`, {
      method: 'POST', form: { upload_phase: 'finish', video_id: start.video_id, access_token: acc.token },
    });
    return { id: fin.post_id || start.video_id };
  }
  if (format === 'reel') {
    const start = await request(`${G()}/${acc.pageId}/video_reels`, {
      method: 'POST', form: { upload_phase: 'start', access_token: acc.token },
    });
    await request(`https://rupload.facebook.com/video-upload/${config.meta.version}/${start.video_id}`, {
      method: 'POST', headers: { Authorization: `OAuth ${acc.token}`, file_url: url },
    });
    await request(`${G()}/${acc.pageId}/video_reels`, {
      method: 'POST',
      form: { upload_phase: 'finish', video_id: start.video_id, video_state: 'PUBLISHED', description: caption, access_token: acc.token },
    });
    return { id: start.video_id, link: `https://www.facebook.com/reel/${start.video_id}` };
  }
  // feed video (landscape or square)
  const r = await request(`https://graph-video.facebook.com/${config.meta.version}/${acc.pageId}/videos`, {
    method: 'POST', form: { file_url: url, title, description: caption, published: true, access_token: acc.token },
  });
  return { id: r.id, link: `https://www.facebook.com/${acc.pageId}/videos/${r.id}` };
}

// ---------- Instagram ----------
export async function publishInstagram(acc, format, { url, caption }) {
  const container = await request(`${G()}/${acc.igId}/media`, {
    method: 'POST',
    form: format === 'story'
      ? { media_type: 'STORIES', video_url: url, access_token: acc.token }
      : { media_type: 'REELS', video_url: url, caption, share_to_feed: true, access_token: acc.token },
  });
  await poll(async () => {
    const s = await request(`${G()}/${container.id}`, { query: { fields: 'status_code,status', access_token: acc.token } });
    if (s.status_code === 'ERROR' || s.status_code === 'EXPIRED') throw new Error(`Instagram processing failed: ${s.status || s.status_code}`);
    return s.status_code === 'FINISHED';
  });
  const pub = await request(`${G()}/${acc.igId}/media_publish`, {
    method: 'POST', form: { creation_id: container.id, access_token: acc.token },
  });
  let link;
  try { link = (await request(`${G()}/${pub.id}`, { query: { fields: 'permalink', access_token: acc.token } })).permalink; } catch {}
  return { id: pub.id, link };
}
