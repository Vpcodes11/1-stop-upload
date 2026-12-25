// Fake Facebook / Instagram / Threads / YouTube / Snapchat APIs for end-to-end testing.
// The app reaches it through MOCK_API_URL (see src/http.js → external()). Every received video is
// downloaded or reassembled and probed with ffprobe, so the test can check what each platform got.
import express from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import ffprobe from 'ffprobe-static';

export function startMock(port) {
  const app = express();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bulkpost-mock-'));
  const log = { posts: [], tokens: [], errors: [] };
  const state = { failThreadsPublishOnce: true, ytUploads: {}, snapMedia: {}, containers: {}, fbVideos: {} };
  let n = 1000;
  const id = () => String(++n);
  const V = 'v21.0';

  const probe = (file) => {
    const j = JSON.parse(execFileSync(ffprobe.path, ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', file]));
    const v = j.streams.find((s) => s.codec_type === 'video');
    return {
      width: v.width, height: v.height, codec: v.codec_name, fps: v.r_frame_rate,
      audio: j.streams.find((s) => s.codec_type === 'audio')?.codec_name || null,
      duration: Math.round(Number(j.format.duration) * 10) / 10,
    };
  };
  const download = async (url) => {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`could not download ${url}: ${r.status}`);
    const f = path.join(tmp, `${id()}.mp4`);
    fs.writeFileSync(f, Buffer.from(await r.arrayBuffer()));
    return { file: f, url };
  };
  const need = (cond, res, msg) => { if (!cond) { log.errors.push(msg); res.status(400).json({ error: { message: msg } }); } return cond; };
  const tokenOf = (req) => req.body?.access_token || req.query.access_token || (req.headers.authorization || '').replace(/^(Bearer|OAuth) /, '');
  const record = (platform, format, video, extra = {}) => log.posts.push({ platform, format, ...probe(video.file), source: video.url, ...extra });

  app.use(express.urlencoded({ extended: true }));
  app.use(express.json());

  // ---------- OAuth "consent screens": approve instantly ----------
  const consent = (code) => (req, res) => {
    const u = new URL(req.query.redirect_uri);
    u.searchParams.set('code', code); u.searchParams.set('state', req.query.state);
    log.tokens.push({ consent: code, scope: req.query.scope, config_id: req.query.config_id });
    res.redirect(u.toString());
  };
  app.get(`/www.facebook.com/${V}/dialog/oauth`, consent('fb-code'));
  app.get('/threads.net/oauth/authorize', consent('th-code'));
  app.get('/accounts.google.com/o/oauth2/v2/auth', consent('g-code'));
  app.get('/accounts.snapchat.com/login/oauth2/authorize', consent('snap-code'));

  // ---------- Meta: Facebook + Instagram ----------
  const G = `/graph.facebook.com/${V}`;
  app.get(`${G}/oauth/access_token`, (req, res) => {
    if (req.query.code) return need(req.query.code === 'fb-code', res, 'bad fb code') && res.json({ access_token: 'fb-short' });
    need(req.query.fb_exchange_token === 'fb-short', res, 'bad exchange') && res.json({ access_token: 'fb-long', expires_in: 5184000 });
  });
  app.get(`${G}/me/accounts`, (req, res) => need(tokenOf(req) === 'fb-long', res, 'bad user token') && res.json({
    data: [{
      id: 'PAGE1', name: 'Dummy Coffee Shop', access_token: 'page-token',
      picture: { data: { url: '' } },
      instagram_business_account: { id: 'IG1', username: 'dummy.coffee', profile_picture_url: '' },
    }],
  }));

  // Reels + Stories: start → rupload (hosted file_url) → finish
  for (const kind of ['video_reels', 'video_stories']) {
    app.post(`${G}/:page/${kind}`, async (req, res) => {
      if (!need(tokenOf(req) === 'page-token', res, `${kind}: bad page token`)) return;
      if (req.body.upload_phase === 'start') { const vid = id(); state.fbVideos[vid] = { kind }; return res.json({ video_id: vid, upload_url: `https://rupload.facebook.com/video-upload/${V}/${vid}` }); }
      const v = state.fbVideos[req.body.video_id];
      if (!need(v?.video, res, `${kind}: finish before upload`)) return;
      record('facebook', kind === 'video_reels' ? 'reel' : 'story', v.video, { caption: req.body.description });
      res.json({ success: true, post_id: id() });
    });
  }
  app.post(`/rupload.facebook.com/video-upload/${V}/:vid`, async (req, res) => {
    const v = state.fbVideos[req.params.vid];
    if (!need(v && req.headers.authorization === 'OAuth page-token' && req.headers.file_url, res, 'rupload: bad request')) return;
    try { v.video = await download(req.headers.file_url); res.json({ success: true }); } catch (e) { need(false, res, e.message); }
  });
  app.post(`/graph-video.facebook.com/${V}/:page/videos`, async (req, res) => {
    if (!need(tokenOf(req) === 'page-token' && req.body.file_url, res, 'fb video: bad request')) return;
    try {
      const v = await download(req.body.file_url);
      const p = probe(v.file);
      record('facebook', p.width === p.height ? 'square' : 'video', v, { caption: req.body.description, title: req.body.title });
      res.json({ id: id() });
    } catch (e) { need(false, res, e.message); }
  });

  // Instagram: container → status poll → publish
  app.post(`${G}/:ig/media`, async (req, res) => {
    if (!need(tokenOf(req) === 'page-token' && req.body.video_url, res, 'ig media: bad request')) return;
    const c = id();
    state.containers[c] = { polls: 0, type: req.body.media_type, caption: req.body.caption };
    try { state.containers[c].video = await download(req.body.video_url); res.json({ id: c }); } catch (e) { need(false, res, e.message); }
  });
  app.post(`${G}/:ig/media_publish`, (req, res) => {
    const c = state.containers[req.body.creation_id];
    if (!need(c && c.polls >= 2, res, 'ig publish before FINISHED')) return;
    record('instagram', c.type === 'STORIES' ? 'story' : 'reel', c.video, { caption: c.caption });
    const mid = id(); res.json({ id: mid });
  });
  app.get(`${G}/:obj`, (req, res) => {
    const c = state.containers[req.params.obj];
    if (c) { c.polls++; return res.json({ status_code: c.polls >= 2 ? 'FINISHED' : 'IN_PROGRESS' }); }
    res.json({ permalink: `https://www.instagram.com/reel/MOCK${req.params.obj}/` });
  });

  // ---------- Threads ----------
  app.post('/graph.threads.net/oauth/access_token', (req, res) => need(req.body.code === 'th-code', res, 'bad threads code') && res.json({ access_token: 'th-short', user_id: 'TH1' }));
  app.get('/graph.threads.net/access_token', (req, res) => need(req.query.access_token === 'th-short', res, 'bad threads exchange') && res.json({ access_token: 'th-long', expires_in: 5184000 }));
  app.get('/graph.threads.net/v1.0/me', (req, res) => need(tokenOf(req) === 'th-long', res, 'bad threads token') && res.json({ id: 'TH1', username: 'dummy.coffee', threads_profile_picture_url: '' }));
  app.post('/graph.threads.net/v1.0/:uid/threads', async (req, res) => {
    if (!need(tokenOf(req) === 'th-long' && req.body.media_type === 'VIDEO', res, 'threads: bad request')) return;
    const c = id(); state.containers[c] = { polls: 0, caption: req.body.text };
    try { state.containers[c].video = await download(req.body.video_url); res.json({ id: c }); } catch (e) { need(false, res, e.message); }
  });
  app.post('/graph.threads.net/v1.0/:uid/threads_publish', (req, res) => {
    if (state.failThreadsPublishOnce) { // simulate a temporary platform error to test "Retry failed"
      state.failThreadsPublishOnce = false;
      return res.status(500).json({ error: { message: 'Mock: temporary Threads outage' } });
    }
    const c = state.containers[req.body.creation_id];
    if (!need(c && c.polls >= 2, res, 'threads publish before FINISHED')) return;
    record('threads', 'video', c.video, { caption: c.caption });
    res.json({ id: id() });
  });
  app.get('/graph.threads.net/v1.0/:obj', (req, res) => {
    const c = state.containers[req.params.obj];
    if (c) { c.polls++; return res.json({ status: c.polls >= 2 ? 'FINISHED' : 'IN_PROGRESS' }); }
    res.json({ permalink: `https://www.threads.net/@dummy.coffee/post/MOCK${req.params.obj}` });
  });

  // ---------- YouTube ----------
  app.post('/oauth2.googleapis.com/token', (req, res) => {
    if (req.body.grant_type === 'authorization_code') return need(req.body.code === 'g-code', res, 'bad google code') && res.json({ access_token: 'yt-token', refresh_token: 'yt-refresh', expires_in: 3599 });
    need(req.body.refresh_token === 'yt-refresh', res, 'bad refresh') && res.json({ access_token: 'yt-token', expires_in: 3599 });
  });
  app.get('/www.googleapis.com/youtube/v3/channels', (req, res) => need(tokenOf(req) === 'yt-token', res, 'bad yt token') &&
    res.json({ items: [{ id: 'UC_DUMMY', snippet: { title: 'Dummy Coffee TV', thumbnails: { default: { url: '' } } } }] }));
  app.post('/www.googleapis.com/upload/youtube/v3/videos', (req, res) => {
    if (!need(tokenOf(req) === 'yt-token' && req.query.uploadType === 'resumable', res, 'yt init: bad request')) return;
    const up = id(); state.ytUploads[up] = { meta: req.body, size: Number(req.headers['x-upload-content-length']) };
    res.set('Location', `http://localhost:${port}/__yt_upload/${up}`).status(200).end();
  });
  app.put('/__yt_upload/:up', express.raw({ type: '*/*', limit: '2gb' }), (req, res) => {
    const u = state.ytUploads[req.params.up];
    if (!need(u && tokenOf(req) === 'yt-token' && req.body.length === u.size, res, 'yt upload: size/token mismatch')) return;
    const f = path.join(tmp, `${id()}.mp4`); fs.writeFileSync(f, req.body);
    const p = probe(f);
    record('youtube', p.height > p.width ? 'short' : 'video', { file: f, url: 'PUT upload' },
      { title: u.meta.snippet.title, caption: u.meta.snippet.description, tags: u.meta.snippet.tags, privacy: u.meta.status.privacyStatus });
    res.json({ id: `yt${id()}` });
  });

  // ---------- Snapchat (encrypted multipart upload) ----------
  app.post('/accounts.snapchat.com/login/oauth2/access_token', (req, res) => need(req.body.code === 'snap-code' || req.body.refresh_token === 'snap-refresh', res, 'bad snap code') &&
    res.json({ access_token: 'snap-token', refresh_token: 'snap-refresh', expires_in: 1800 }));
  const S = '/businessapi.snapchat.com/v1/public_profiles';
  app.get(`${S}/my_profile`, (req, res) => need(tokenOf(req) === 'snap-token', res, 'bad snap token') && res.json({ public_profile: { id: 'SNAP1', display_name: 'Dummy Coffee' } }));
  app.post(`${S}/:pid/media`, (req, res) => {
    if (!need(tokenOf(req) === 'snap-token' && req.body.key && req.body.iv, res, 'snap media: missing key/iv')) return;
    const m = id(); state.snapMedia[m] = { key: req.body.key, iv: req.body.iv, parts: {} };
    const base = `/us/v1/public_profiles/${req.params.pid}/media/${m}/multipart-upload-v2`;
    res.json({ request_status: 'SUCCESS', media_id: m, add_path: `${base}?action=ADD`, finalize_path: `${base}?action=FINALIZE` });
  });
  app.post('/businessapi.snapchat.com/us/v1/public_profiles/:pid/media/:m/multipart-upload-v2', multer({ storage: multer.memoryStorage() }).single('file'), (req, res) => {
    const m = state.snapMedia[req.params.m];
    if (!need(m && tokenOf(req) === 'snap-token', res, 'snap upload: bad request')) return;
    if (!need(req.query.action === req.body.action, res, `snap upload: ?action=${req.query.action} vs body ${req.body.action}`)) return;
    if (req.body.action === 'ADD') { m.parts[req.body.part_number] = req.file.buffer; return res.json({ result: 'ok' }); }
    // FINALIZE: reassemble + decrypt; a bad key/iv or missing part fails here
    try {
      const enc = Buffer.concat(Object.keys(m.parts).sort((a, b) => a - b).map((k) => m.parts[k]));
      const d = crypto.createDecipheriv('aes-256-cbc', Buffer.from(m.key, 'base64'), Buffer.from(m.iv, 'base64'));
      const f = path.join(tmp, `${id()}.mp4`); fs.writeFileSync(f, Buffer.concat([d.update(enc), d.final()]));
      m.video = { file: f, url: 'encrypted upload' }; res.json({ result: 'ok' });
    } catch (e) { need(false, res, `snap finalize: ${e.message}`); }
  });
  for (const [route, format] of [['stories', 'story'], ['spotlights', 'spotlight']]) {
    app.post(`${S}/:pid/${route}`, (req, res) => {
      const m = state.snapMedia[req.body.media_id];
      if (!need(m?.video, res, `snap ${route}: media not finalized`)) return;
      if (format === 'spotlight' && !need(req.body.locale && !/\n/.test(req.body.description || ''), res, 'spotlight: needs locale and a one-line description')) return;
      record('snapchat', format, m.video, { caption: req.body.description });
      res.json({ request_status: 'SUCCESS', [format === 'spotlight' ? 'spotlight_id' : 'story_id']: `snap${id()}` });
    });
  }

  app.get('/__log', (_req, res) => res.json(log));
  app.use((req, res) => { log.errors.push(`unmocked ${req.method} ${req.path}`); res.status(404).json({ error: { message: `mock: no route ${req.method} ${req.path}` } }); });

  return new Promise((resolve) => { const srv = app.listen(port, () => resolve({ log, close: () => srv.close() })); });
}
