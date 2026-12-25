// End-to-end test with dummy data: real app + real ffmpeg + headless browser, fake platform APIs.
// Run: npm run test:e2e   (needs Playwright + Chromium: npm i -D playwright && npx playwright install chromium)
import { spawn, execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import ffmpegPath from 'ffmpeg-static';
import { startMock } from './mock-platforms.mjs';

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { console.error('Playwright is not installed: npm i -D playwright && npx playwright install chromium'); process.exit(2); }

const APP_PORT = 3100, MOCK_PORT = 4010;
const APP = `http://localhost:${APP_PORT}`;
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'bulkpost-e2e-'));
const shotDir = process.env.SHOT_DIR || work;
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? '  ✓' : '  ✗'} ${name}${detail ? `  (${detail})` : ''}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (p, opts) => (await fetch(APP + p, opts)).json();

// ---------- dummy videos ----------
console.log('Making dummy videos…');
const mkVideo = (name, secs) => {
  const f = path.join(work, name);
  execFileSync(ffmpegPath, ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30', '-f', 'lavfi', '-i', 'sine=frequency=440',
    '-t', String(secs), '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', f]);
  return f;
};
const longVideo = mkVideo('dummy-promo.mp4', 70);   // 70s landscape: longer than Stories/Spotlight (60s)
const tinyVideo = mkVideo('dummy-tiny.mp4', 2);     // 2s: too short for Instagram Reels (3s min)

// ---------- start mock platforms + app ----------
const mock = await startMock(MOCK_PORT);
const appProc = spawn(process.execPath, ['server.js'], {
  env: { ...process.env, PORT: APP_PORT, DATA_DIR: path.join(work, 'data'), MOCK_API_URL: `http://localhost:${MOCK_PORT}`,
    PUBLIC_BASE_URL: APP, DISABLE_TUNNEL: '1', NO_OPEN: '1', APP_PASSWORD: '' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let appLog = ''; appProc.stdout.on('data', (d) => (appLog += d)); appProc.stderr.on('data', (d) => (appLog += d));
for (let i = 0; i < 50 && !appLog.includes('running'); i++) await sleep(200);

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1100, height: 1000 } });
const pageErrors = []; page.on('pageerror', (e) => pageErrors.push(e.message));
let exitCode = 1;

async function waitJob(id, done = (j) => !['queued', 'running', 'scheduled'].includes(j.status), timeout = 8 * 60_000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { const j = await api(`/api/jobs/${id}`); if (done(j)) return j; await sleep(1500); }
  throw new Error(`job ${id} timed out`);
}

try {
  // 1. Setup screen: enter dummy API keys for each platform
  console.log('\n1. Setup (dummy API keys)');
  await page.goto(APP);
  const keys = { facebook: ['metaAppId', 'metaAppSecret'], threads: ['threadsAppId', 'threadsAppSecret'], youtube: ['googleClientId', 'googleClientSecret'], snapchat: ['snapClientId', 'snapClientSecret'] };
  for (const [p, [idF, secF]] of Object.entries(keys)) {
    await page.click(`[data-setup="${p}"]`);
    await page.fill(`input[name=${idF}]`, `dummy-${p}-id`);
    await page.fill(`input[name=${secF}]`, `dummy-${p}-secret`);
    await page.click('#dlgSave');
    await page.waitForSelector('#dlg', { state: 'hidden' });
  }
  const meta = await api('/api/meta');
  check('Keys saved for all 4 providers', Object.values(meta.providers).every(Boolean));
  const settings = await api('/api/settings');
  check('Secrets are never sent back to the browser', !JSON.stringify(settings).includes('dummy-facebook-secret'));

  // 2. Connect accounts through each OAuth flow
  console.log('\n2. Connect accounts (OAuth)');
  for (const p of ['facebook', 'threads', 'youtube', 'snapchat']) {
    await page.click(`a.connect[href="/auth/${p}"]`);
    await page.waitForURL((u) => u.pathname === "/" && !u.search);
    await page.waitForSelector('#toast:not([hidden])');
    const t = await page.textContent('#toast');
    check(`Connect ${p}`, t.startsWith('Connected'), t);
  }
  const accounts = await api('/api/accounts');
  check('5 accounts connected (FB Page, Instagram, Threads, YouTube, Snapchat)', accounts.length === 5, accounts.map((a) => a.name).join(', '));
  check('Tokens are never sent to the browser', !JSON.stringify(accounts).match(/token/i));

  // 3. Compose + publish to every format
  console.log('\n3. Publish one video to all 11 formats');
  await page.goto(`${APP}/#post`); await page.reload();
  await page.setInputFiles('#file', longVideo);
  await page.waitForFunction(() => document.querySelector('#fileMeta').textContent.includes('1:10'));
  await page.fill('#title', 'Dummy Coffee — Winter Menu');
  await page.fill('#caption', 'New winter drinks are here ☕\n#coffee');
  await page.click('.more summary');
  await page.fill('#tags', 'coffee, winter');
  await page.fill('#overrideFields textarea[data-p="youtube"]', 'YouTube-only description');
  await page.selectOption('#privacy', 'unlisted');
  await page.click('#selAll');
  const nSel = await page.$$eval('#targets input:checked', (els) => els.length);
  check('All 11 formats selectable', nSel === 11, `${nSel} selected`);
  const trimmedNotes = await page.$$eval('.chip.warn', (els) => els.map((e) => e.textContent.trim().replace(/\s+/g, ' ')));
  check('UI warns which formats get trimmed', trimmedNotes.length === 4, trimmedNotes.join(' | '));
  await page.screenshot({ path: path.join(shotDir, 'e2e-1-compose.png'), fullPage: true });
  await page.click('#publish');
  await page.waitForSelector('#toast:not([hidden])');

  const [job] = await api('/api/jobs');
  let j = await waitJob(job.id);
  const failed = j.targets.filter((t) => t.status === 'error');
  check('First run: 10 posted, Threads hit the simulated outage', j.status === 'partial' && failed.length === 1 && failed[0].platform === 'threads',
    failed.map((t) => `${t.platform}: ${t.error}`).join('; '));

  // 4. Retry failed from the UI
  console.log('\n4. Retry failed post');
  await page.goto(`${APP}/#history`); await page.reload();
  await page.click(`[data-retry="${job.id}"]`);
  await sleep(500);
  j = await waitJob(job.id, (x) => !['queued', 'running'].includes(x.status) && !x.targets.some((t) => ['rendering', 'publishing'].includes(t.status)));
  check('After retry all 11 are done', j.status === 'done' && j.targets.every((t) => t.status === 'done'), j.targets.map((t) => `${t.platform}/${t.format}:${t.status}`).join(' '));
  check('Post links shown', j.targets.filter((t) => t.link).length >= 8, `${j.targets.filter((t) => t.link).length} links`);
  await page.reload(); await sleep(800);
  await page.screenshot({ path: path.join(shotDir, 'e2e-2-activity.png'), fullPage: true });

  // 5. What did each fake platform actually receive?
  console.log('\n5. Videos received by each platform');
  const expected = [
    ['facebook', 'reel', 1080, 1920, 70], ['facebook', 'story', 1080, 1920, 60], ['facebook', 'video', 1920, 1080, 70], ['facebook', 'square', 1080, 1080, 70],
    ['instagram', 'reel', 1080, 1920, 70], ['instagram', 'story', 1080, 1920, 60],
    ['threads', 'video', 1080, 1920, 70],
    ['youtube', 'short', 1080, 1920, 70], ['youtube', 'video', 1920, 1080, 70],
    ['snapchat', 'spotlight', 1080, 1920, 60], ['snapchat', 'story', 1080, 1920, 60],
  ];
  const posts = mock.log.posts;
  for (const [pf, fmt, w, h, dur] of expected) {
    const p = posts.find((x) => x.platform === pf && x.format === fmt);
    const ok = p && p.width === w && p.height === h && Math.abs(p.duration - dur) <= 0.5 && p.codec === 'h264' && p.audio === 'aac' && p.fps === '30/1';
    check(`${pf} ${fmt}`, ok, p ? `${p.width}×${p.height}, ${p.duration}s, ${p.codec}/${p.audio}, ${p.fps}fps` : 'not received');
  }
  check('Exactly 11 posts, no duplicates', posts.length === 11, `${posts.length} posts`);
  const yt = posts.filter((p) => p.platform === 'youtube');
  check('YouTube: per-platform caption, tags, unlisted', yt.every((p) => p.caption === 'YouTube-only description' && p.privacy === 'unlisted' && p.tags?.join() === 'coffee,winter'));
  check('YouTube Short title gets #Shorts', yt.find((p) => p.format === 'short')?.title.endsWith('#Shorts'));
  check('Other platforms got the main caption', posts.filter((p) => ['facebook', 'instagram', 'threads'].includes(p.platform) && p.caption !== undefined && p.format !== 'story')
    .every((p) => p.caption === 'New winter drinks are here ☕\n#coffee'));
  check('Snapchat upload was encrypted and decrypted correctly', posts.filter((p) => p.platform === 'snapchat').length === 2);
  const fbConsent = mock.log.tokens.find((t) => t.consent === 'fb-code');
  check('Facebook login asks only for needed permissions', fbConsent?.scope?.includes('pages_manage_posts') && !fbConsent.scope.includes('publish_video'), fbConsent?.scope);
  check('Snapchat post ids are saved', j.targets.filter((t) => t.platform === 'snapchat').every((t) => /^snap\d+/.test(t.postId || '')));
  check('Meta platforms downloaded from the public /media URL', posts.filter((p) => ['facebook', 'instagram', 'threads'].includes(p.platform)).every((p) => p.source.startsWith(`${APP}/media/`)));

  // 6. Edge cases
  console.log('\n6. Edge cases');
  const fd = new FormData();
  fd.append('payload', JSON.stringify({ title: 'Tiny', captions: { default: 'x' }, targets: [{ accountId: 'instagram:IG1', format: 'reel' }, { accountId: 'youtube:UC_DUMMY', format: 'short' }] }));
  fd.append('video', new Blob([fs.readFileSync(tinyVideo)]), 'tiny.mp4');
  const tiny = await api('/api/jobs', { method: 'POST', body: fd });
  const tj = await waitJob(tiny.id);
  check('2s video: Instagram Reel skipped (min 3s), YouTube Short still posts',
    tj.targets.find((t) => t.platform === 'instagram').status === 'skipped' && tj.targets.find((t) => t.platform === 'youtube').status === 'done');

  const fd2 = new FormData();
  fd2.append('payload', JSON.stringify({ title: 'Later', captions: { default: 'y' }, scheduledAt: Date.now() + 3600e3, targets: [{ accountId: 'facebook:PAGE1', format: 'square' }] }));
  fd2.append('video', new Blob([fs.readFileSync(tinyVideo)]), 'later.mp4');
  const sched = await api('/api/jobs', { method: 'POST', body: fd2 });
  check('Scheduled post waits', (await api(`/api/jobs/${sched.id}`)).status === 'scheduled');
  await api(`/api/jobs/${sched.id}/run-now`, { method: 'POST' });
  check('"Post now" publishes it', (await waitJob(sched.id)).status === 'done');

  const bad = await fetch(`${APP}/api/jobs`, { method: 'POST', body: new FormData() });
  check('Upload without a video is rejected', bad.status === 400);
  // fetch() drops custom Host headers, so use a raw request to pretend to be an outside visitor
  const status = (p, host) => new Promise((r) => http.get({ host: 'localhost', port: APP_PORT, path: p, headers: { Host: host } }, (res) => { res.resume(); r(res.statusCode); }));
  check('Dashboard blocked for non-local visitors without a password', (await status('/api/settings', 'attacker.example.com')) === 403);
  check('Rendered videos stay downloadable for platforms', (await status('/media/ping.txt', 'attacker.example.com')) === 200);

  check('No browser errors', pageErrors.length === 0, pageErrors.join('; '));
  check('Mock saw no malformed requests', mock.log.errors.length === 0, mock.log.errors.join('; '));

  exitCode = results.every((r) => r.ok) ? 0 : 1;
} catch (e) {
  console.error('\nTest crashed:', e);
  console.error(appLog.slice(-2000));
} finally {
  await browser.close(); appProc.kill(); mock.close();
  const passed = results.filter((r) => r.ok).length;
  console.log(`\n${passed}/${results.length} checks passed. Screenshots: ${shotDir}`);
  if (exitCode !== 0) for (const r of results.filter((x) => !x.ok)) console.log(`FAILED: ${r.name} ${r.detail}`);
  process.exit(exitCode);
}
