import express from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config, redirectUri, SETTING_KEYS, HTTPS_ONLY } from './src/config.js';
import { accounts, jobs, settings, UPLOAD_DIR, MEDIA_DIR } from './src/store.js';
import { FORMATS } from './src/formats.js';
import { providers } from './src/platforms/index.js';
import { createJob, retryFailed, startScheduler, runJob } from './src/jobs.js';
import { startTunnel, tunnelState } from './src/tunnel.js';

const app = express();
app.set('trust proxy', 1);

// Rendered videos must be publicly fetchable by the platforms' servers (unguessable UUID paths, no auth).
app.use('/media', express.static(MEDIA_DIR, { index: false, dotfiles: 'deny' }));
fs.writeFileSync(path.join(MEDIA_DIR, 'ping.txt'), 'bulkpost-ok');

// ---------- access control ----------
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
const isLocal = (req) => LOCAL_HOSTS.has(req.hostname);
const isTunnel = (req) => config.tunnelUrl && req.hostname === new URL(config.tunnelUrl).hostname;

app.use((req, res, next) => {
  // The quick tunnel exists only to serve /media and OAuth callbacks; never expose the dashboard through it.
  if (isTunnel(req)) return /^\/auth\/[a-z]+\/callback$/.test(req.path) ? next() : res.status(404).send('Not found');
  const pw = config.appPassword;
  if (!pw) {
    if (isLocal(req)) return next();
    return res.status(403).send('<h3>BulkPost is reachable from the internet but has no password.</h3><p>Set the <code>APP_PASSWORD</code> environment variable on your server and restart.</p>');
  }
  const [, b64] = (req.headers.authorization || '').split(' ');
  const pass = b64 ? Buffer.from(b64, 'base64').toString().split(':').slice(1).join(':') : '';
  const a = crypto.createHash('sha256').update(pass).digest(), b = crypto.createHash('sha256').update(pw).digest();
  if (crypto.timingSafeEqual(a, b)) return next();
  res.set('WWW-Authenticate', 'Basic realm="BulkPost"').status(401).send('Password required (any username)');
});

app.use(express.json());
app.use(express.static('public'));

// ---------- OAuth ----------
// One-time state tokens kept server-side, so login can start on localhost and come back through the tunnel.
const oauthStates = new Map();
const newState = (provider) => {
  const s = crypto.randomBytes(16).toString('hex');
  oauthStates.set(s, { provider, exp: Date.now() + 15 * 60 * 1000 });
  return s;
};
const takeState = (s, provider) => {
  const v = oauthStates.get(s); oauthStates.delete(s);
  return v && v.provider === provider && v.exp > Date.now();
};
const homeUrl = () => config.publicUrl || config.localUrl;
app.get('/auth/:provider', (req, res) => {
  const p = providers[req.params.provider];
  if (!p) return res.status(404).send('Unknown provider');
  if (!p.configured()) return res.redirect(`/?setup=${req.params.provider}&error=${encodeURIComponent('Add your API keys for this platform first')}`);
  if (!process.env.MOCK_API_URL && HTTPS_ONLY.includes(req.params.provider) && !redirectUri(req.params.provider).startsWith('https://')) {
    return res.redirect(`/?error=${encodeURIComponent('This platform needs an https address. Wait for the public link to come up (top of the page) or set a Public URL in Setup.')}`);
  }
  res.redirect(p.authUrl(newState(req.params.provider)));
});

app.get('/auth/:provider/callback', async (req, res) => {
  const p = providers[req.params.provider];
  try {
    if (!p) throw new Error('Unknown provider');
    if (req.query.error) throw new Error(req.query.error_description || req.query.error_message || req.query.error);
    if (!takeState(req.query.state, req.params.provider)) throw new Error('Login link expired, please click Connect again');
    const added = await p.handleCallback(req.query.code);
    res.redirect(`${homeUrl()}/?connected=${encodeURIComponent(added.map((a) => a.name).join(', '))}`);
  } catch (e) {
    console.error('OAuth error', e.message);
    res.redirect(`${homeUrl()}/?error=${encodeURIComponent(e.message)}`);
  }
});

// ---------- API ----------
const publicAccount = ({ token, refreshToken, ...a }) => a;

function status() {
  return {
    formats: FORMATS,
    providers: Object.fromEntries(Object.entries(providers).map(([k, v]) => [k, v.configured()])),
    publicUrl: config.publicUrl,
    mediaBaseUrl: config.mediaBaseUrl,
    mediaReachable: !!(config.publicUrl || config.tunnelUrl),
    tunnel: tunnelState,
    redirectUris: Object.fromEntries(Object.keys(providers).map((k) => [k, redirectUri(k)])),
    localUrl: config.localUrl,
  };
}
app.get('/api/meta', (_req, res) => res.json(status()));

// Can the outside world download our videos? (fetches our own public /media URL)
app.get('/api/check-public', async (_req, res) => {
  if (!config.publicUrl && !config.tunnelUrl) return res.json({ ok: false, error: 'No public address yet' });
  try {
    const r = await fetch(`${config.mediaBaseUrl}/media/ping.txt`, { signal: AbortSignal.timeout(15000) });
    const t = await r.text();
    res.json({ ok: r.ok && t === 'bulkpost-ok', error: r.ok ? '' : `HTTP ${r.status}` });
  } catch (e) {
    res.json({ ok: false, error: e.cause?.code || e.message });
  }
});

app.get('/api/settings', (_req, res) => {
  const s = settings.get();
  const out = {};
  for (const [k, secret] of Object.entries(SETTING_KEYS)) {
    out[k] = secret ? { set: !!s[k] } : s[k] || '';
  }
  res.json(out);
});

app.post('/api/settings', (req, res) => {
  const patch = {};
  for (const [k, secret] of Object.entries(SETTING_KEYS)) {
    if (!(k in req.body)) continue;
    const v = String(req.body[k] ?? '').trim();
    if (secret && v === '') continue; // empty secret field = keep current value
    patch[k] = v;
  }
  if (patch.publicBaseUrl && !/^https:\/\/[^/]+/.test(patch.publicBaseUrl)) {
    return res.status(400).json({ error: 'Public URL must start with https://' });
  }
  settings.set(patch);
  res.json(status());
});

app.get('/api/accounts', (_req, res) => res.json(accounts.all().map(publicAccount)));
app.delete('/api/accounts/:id', (req, res) => { accounts.remove(req.params.id); res.json({ ok: true }); });

const upload = multer({ dest: UPLOAD_DIR, limits: { fileSize: 4 * 1024 ** 3 } });

app.post('/api/jobs', upload.single('video'), async (req, res) => {
  try {
    if (!req.file) throw new Error('No video uploaded');
    const body = JSON.parse(req.body.payload || '{}');
    if (!body.targets?.length) throw new Error('Pick at least one account and format');
    const job = await createJob({
      uploadPath: req.file.path, originalName: req.file.originalname,
      title: body.title || '', captions: body.captions || {}, tags: body.tags || [],
      privacy: body.privacy || 'public', fit: body.fit === 'crop' ? 'crop' : 'blur',
      targets: body.targets, scheduledAt: body.scheduledAt ? Number(body.scheduledAt) : null,
    });
    res.json(job);
  } catch (e) {
    if (req.file && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
    res.status(400).json({ error: e.message });
  }
});

app.get('/api/jobs', (_req, res) => res.json(jobs.all().slice(0, 50)));
app.get('/api/jobs/:id', (req, res) => { const j = jobs.get(req.params.id); j ? res.json(j) : res.status(404).end(); });
app.post('/api/jobs/:id/retry', (req, res) => { retryFailed(req.params.id); res.json({ ok: true }); });
app.post('/api/jobs/:id/run-now', (req, res) => { runJob(req.params.id); res.json({ ok: true }); });
app.delete('/api/jobs/:id', (req, res) => {
  const j = jobs.get(req.params.id);
  if (j) fs.rmSync(path.join(MEDIA_DIR, j.id), { recursive: true, force: true });
  jobs.remove(req.params.id);
  res.json({ ok: true });
});

app.listen(config.port, async () => {
  console.log(`\n  BulkPost is running → open ${homeUrl()}\n`);
  startScheduler();
  const onServer = process.env.RENDER || process.env.RAILWAY_ENVIRONMENT || process.env.NO_OPEN || !process.stdout.isTTY;
  if (!onServer) {
    const cmd = process.platform === 'win32' ? 'cmd' : process.platform === 'darwin' ? 'open' : 'xdg-open';
    const args = process.platform === 'win32' ? ['/c', 'start', '', homeUrl()] : [homeUrl()];
    import('node:child_process').then(({ spawn }) => spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref());
  }
  await startTunnel();
});
