const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtDur = (s) => (s >= 3600 ? `${Math.round(s / 3600)}h` : s >= 60 ? `${Math.round(s / 60)} min` : `${Math.round(s)}s`);
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
const ago = (t) => { const s = (Date.now() - t) / 1000; return s < 60 ? 'just now' : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 86400 ? `${Math.floor(s / 3600)} h ago` : new Date(t).toLocaleDateString(); };

// Platform marks (simple, recognisable glyphs)
const ICON = {
  facebook: '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M14 8h3V4h-3c-2.8 0-4.5 1.8-4.5 4.6V11H7v4h2.5v9h4v-9h3l.5-4h-3.5V8.8c0-.5.3-.8.5-.8z"/></svg>',
  instagram: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><rect x="3.5" y="3.5" width="17" height="17" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.3" cy="6.7" r=".6" fill="currentColor"/></svg>',
  threads: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M16.5 11.5c-.4-3-2.3-4.5-4.6-4.5-2.8 0-4.7 2.2-4.7 5s1.9 5 4.8 5c2.4 0 3.8-1.4 3.8-3.2 0-1.9-1.7-2.8-3.6-2.8-1.6 0-2.7.8-2.7 2s1.1 1.9 2.4 1.9c2.4 0 3.9-1.9 3.9-4.6"/><path d="M18.5 7.5A8 8 0 1 0 19.4 16"/></svg>',
  youtube: '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M9.5 7.8v8.4l7-4.2z"/></svg>',
  snapchat: '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 3.5c2.9 0 4.8 2.2 4.8 5v2.2l1.6-.5c.6-.2 1.1.6.5 1l-1.9 1.2c.5 1.6 1.8 2.9 3.3 3.4.5.2.4.8-.1 1-.8.3-1.7.4-2 .8-.2.4-.1 1-.6 1.1-.8.2-1.6-.3-2.6.2-1 .6-1.7 1.6-3 1.6s-2-1-3-1.6c-1-.5-1.8 0-2.6-.2-.5-.1-.4-.7-.6-1.1-.3-.4-1.2-.5-2-.8-.5-.2-.6-.8-.1-1 1.5-.5 2.8-1.8 3.3-3.4L5.1 11.2c-.6-.4-.1-1.2.5-1l1.6.5V8.5c0-2.8 1.9-5 4.8-5z"/></svg>',
};
const pf = (p, sm) => `<span class="pf ${p}${sm ? ' sm' : ''}">${ICON[p] || ''}</span>`;
const PROVIDERS = [
  { key: 'facebook', label: 'Facebook & Instagram', platforms: ['facebook', 'instagram'], blurb: 'Facebook Pages and the Instagram accounts linked to them' },
  { key: 'threads', label: 'Threads', platforms: ['threads'], blurb: 'Your Threads profile' },
  { key: 'youtube', label: 'YouTube', platforms: ['youtube'], blurb: 'Your YouTube channel' },
  { key: 'snapchat', label: 'Snapchat', platforms: ['snapchat'], blurb: 'Your Snapchat Public Profile (needs Snap approval)' },
];
const ORDER = ['facebook', 'instagram', 'threads', 'youtube', 'snapchat'];
const providerOf = (platform) => (platform === 'instagram' ? 'facebook' : platform);

let META, ACCOUNTS = [], JOBS = [], FILE = null, DURATION = null;
const selected = new Set(); // "accountId|format"

function toast(msg, isError) {
  const t = $('#toast');
  t.textContent = msg; t.className = 'toast' + (isError ? ' error' : ''); t.hidden = false;
  clearTimeout(t._h); t._h = setTimeout(() => (t.hidden = true), isError ? 9000 : 3500);
}
async function api(path, opts = {}) {
  const r = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...opts });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
}

// ---------- tabs ----------
function showTab() {
  let t = location.hash.slice(1);
  if (!['post', 'history', 'accounts'].includes(t)) t = ACCOUNTS.length ? 'post' : 'accounts';
  $$('.tab').forEach((s) => (s.hidden = s.id !== `tab-${t}`));
  $$('.tabs a').forEach((a) => a.classList.toggle('on', a.dataset.tab === t));
}
window.addEventListener('hashchange', showTab);

// ---------- setup dialog ----------
const copyField = (v) => `<div class="copy"><input readonly value="${esc(v)}"><button type="button" class="btn" data-copy="${esc(v)}">Copy</button></div>`;
const link = (u, t) => `<a href="${u}" target="_blank" rel="noopener">${t || u.replace(/^https:\/\//, '')}</a>`;

const GUIDES = {
  facebook: {
    title: 'Facebook + Instagram',
    fields: [['metaAppId', 'App ID'], ['metaAppSecret', 'App secret', true], ['metaConfigId', 'Configuration ID (only with Facebook Login for Business)', false, 'Leave empty for classic Facebook Login']],
    steps: (m) => `<ol>
      <li>Open ${link('https://developers.facebook.com/apps')} and click <b>Create app</b>. Pick the use cases for managing a <b>Facebook Page</b> and <b>Instagram content</b> (app type <b>Business</b> if asked).</li>
      <li>In the app's <b>Facebook Login</b> settings, paste this into <b>Valid OAuth Redirect URIs</b>:${copyField(m.redirectUris.facebook)}</li>
      <li>Under <b>Use cases → Customize</b>, add these permissions: <code>pages_show_list</code> <code>pages_read_engagement</code> <code>pages_manage_posts</code> <code>business_management</code> <code>instagram_basic</code> <code>instagram_content_publish</code>.</li>
      <li>If your app uses <b>Facebook Login for Business</b>, create a <b>Configuration</b> (user access token) with those permissions and paste its ID in the last box below. Otherwise leave that box empty.</li>
      <li>Go to <b>App settings → Basic</b> and copy the <b>App ID</b> and <b>App secret</b> below.</li>
      <li>Your Instagram must be a <b>Professional</b> (Business or Creator) account <b>linked to your Facebook Page</b>.</li>
    </ol>
    <div class="note">While the app is in <b>Development</b> mode, only you (the app's admin) can connect. That is all you need to post to your own accounts, so no App Review is needed.</div>`,
  },
  threads: {
    title: 'Threads',
    fields: [['threadsAppId', 'Threads App ID'], ['threadsAppSecret', 'Threads App secret', true]],
    steps: (m) => `<ol>
      <li>Open ${link('https://developers.facebook.com/apps')}, <b>Create app</b>, and choose the use case <b>Access the Threads API</b>.</li>
      <li>In <b>Use cases → Access the Threads API → Customize</b>, enable <code>threads_basic</code> and <code>threads_content_publish</code>.</li>
      <li>In its <b>Settings</b>, paste this into <b>Redirect Callback URLs</b> (and the uninstall/delete fields if required):${copyField(m.redirectUris.threads)}</li>
      <li>Under <b>App roles → Roles</b>, add your Threads account as a <b>Threads Tester</b>, then accept the invite in the Threads app (Settings → Account → Website permissions).</li>
      <li>Copy the <b>Threads App ID</b> and <b>Threads App secret</b> (shown in the use case settings) below.</li>
    </ol>
    ${m.publicUrl ? '' : `<div class="note">Running on your computer: Threads only accepts https, so this redirect URL uses your temporary public link. <b>It changes every time you restart BulkPost.</b> If Connect fails, paste the new URL into Meta again. You only need to connect once; posting keeps working.</div>`}`,
  },
  youtube: {
    title: 'YouTube',
    fields: [['googleClientId', 'Client ID'], ['googleClientSecret', 'Client secret', true]],
    steps: (m) => `<ol>
      <li>Open ${link('https://console.cloud.google.com/projectcreate')} and create a project.</li>
      <li>Enable ${link('https://console.cloud.google.com/apis/library/youtube.googleapis.com', 'YouTube Data API v3')} for it.</li>
      <li>Open ${link('https://console.cloud.google.com/auth/overview', 'Google Auth Platform')}, set it up (audience <b>External</b>), and add your own Google account under <b>Audience → Test users</b>.</li>
      <li>Go to ${link('https://console.cloud.google.com/auth/clients', 'Clients')} → <b>Create client</b> → type <b>Web application</b>. Under <b>Authorized redirect URIs</b> add:${copyField(m.redirectUris.youtube)}</li>
      <li>Copy the <b>Client ID</b> and <b>Client secret</b> below.</li>
    </ol>
    <div class="note">Google keeps videos uploaded by an unverified project <b>private</b>. To post publicly, submit the project for the YouTube API audit (free) from the same console. Until then, uploads work but stay private.</div>`,
  },
  snapchat: {
    title: 'Snapchat',
    fields: [['snapClientId', 'OAuth Client ID'], ['snapClientSecret', 'OAuth Client secret', true]],
    steps: (m) => `<div class="note">Snapchat only lets <b>approved partners</b> post through its API (the Public Profile API). Apply for access first. Until Snap approves you, Snapchat posts will fail even with correct keys.</div><ol>
      <li>Make sure your Snapchat account has a <b>Public Profile</b>.</li>
      <li>Request Public Profile API access from Snap (${link('https://developers.snap.com')} → Marketing API → Public Profile API).</li>
      <li>In ${link('https://business.snapchat.com')} → <b>Business Details → OAuth Apps</b>, create an app with this redirect URI:${copyField(m.redirectUris.snapchat)}</li>
      <li>Copy the <b>Client ID</b> and <b>Client secret</b> below.</li>
    </ol>`,
  },
  advanced: {
    title: 'Advanced',
    fields: [['publicBaseUrl', 'Public URL (only if you host BulkPost on your own https domain)', false, 'https://bulkpost.example.com'],
             ['appPassword', 'Dashboard password (required when hosted on the internet)', true]],
    steps: (m) => `<p class="muted">On your own computer, leave the Public URL empty. BulkPost opens a temporary public link by itself. If you host it on a server (e.g. Render), that host's URL is picked up automatically.</p>`,
  },
};

let SETTINGS = {};
async function openSetup(key) {
  SETTINGS = await api('/api/settings');
  const g = GUIDES[key];
  $('#dlgTitle').textContent = key === 'advanced' ? 'Advanced settings' : `Set up ${g.title}`;
  $('#dlgMsg').textContent = '';
  $('#dlgBody').innerHTML = g.steps(META) + g.fields.map(([f, label, secret, ph]) => `
    <label class="field"><span>${esc(label)}</span>
      <input name="${f}" ${secret ? 'type="password" autocomplete="new-password"' : 'autocomplete="off"'}
        value="${secret ? '' : esc(SETTINGS[f] || '')}"
        placeholder="${secret && SETTINGS[f]?.set ? 'Saved. Leave empty to keep it' : esc(ph || '')}"></label>`).join('');
  $('#dlg').dataset.key = key;
  $('#dlg').showModal();
}
$('#dlgBody').addEventListener('click', (e) => {
  const v = e.target.dataset.copy; if (!v) return;
  navigator.clipboard.writeText(v).catch(() => {});
  e.target.textContent = 'Copied'; setTimeout(() => (e.target.textContent = 'Copy'), 1500);
});
$('#dlgSave').addEventListener('click', async (e) => {
  e.preventDefault();
  const body = Object.fromEntries($$('#dlgBody input[name]').map((i) => [i.name, i.value]));
  try {
    META = await api('/api/settings', { method: 'POST', body: JSON.stringify(body) });
    $('#dlg').close();
    renderAccounts();
    const k = $('#dlg').dataset.key;
    toast(k !== 'advanced' && META.providers[k] ? `Saved. Now click Connect.` : 'Saved');
  } catch (err) { $('#dlgMsg').textContent = err.message; }
});
$('#advancedBtn').onclick = () => openSetup('advanced');

// ---------- accounts tab ----------
function renderAccounts() {
  $('#providers').innerHTML = PROVIDERS.map((p) => {
    const ready = META.providers[p.key];
    const accs = ACCOUNTS.filter((a) => providerOf(a.platform) === p.key);
    const status = accs.length ? `<span class="dot ok"></span>${accs.length} connected` : ready ? '<span class="dot wait"></span>Ready to connect' : '<span class="dot no"></span>Not set up';
    const action = !ready
      ? `<button class="btn primary" data-setup="${p.key}">Set up</button>`
      : `<a class="btn ${accs.length ? '' : 'primary'} connect" href="/auth/${p.key}">${accs.length ? 'Reconnect' : 'Connect'}</a>`;
    return `<div class="prov">
      <div class="prov-head"><span class="pf-stack">${p.platforms.map((x) => pf(x)).join('')}</span>
        <div class="t"><b>${p.label}</b><span class="muted small">${status}</span></div>
        ${ready ? `<button class="icon-btn" data-setup="${p.key}" title="Edit API keys" aria-label="Edit API keys">⚙</button>` : ''}
        ${action}</div>
      ${accs.length ? accs.map((a) => `<div class="prov-acc">${pf(a.platform, 1)}<span class="nm">${esc(a.name)}</span>
        <button class="link small" data-remove="${esc(a.id)}">Disconnect</button></div>`).join('') : `<div class="prov-acc muted small" style="padding-top:6px">${p.blurb}</div>`}
    </div>`;
  }).join('');

  const L = META.publicUrl ? ['ok', `Public address: ${META.publicUrl}`]
    : META.tunnel?.status === 'on' ? ['ok', 'Public link is on. Platforms can fetch your videos.']
    : META.tunnel?.status === 'starting' ? ['wait', 'Opening a public link…']
    : ['bad', META.tunnel?.error || 'No public link. Instagram, Threads and Facebook need one.'];
  $('#linkStatus').innerHTML = `<span class="dot ${L[0]}"></span><span>${esc(L[1])}</span>${META.mediaReachable ? '<button class="link small" id="testPublic">Test</button>' : ''}`;

  const total = ACCOUNTS.length;
  $('#accBadge').hidden = !total; $('#accBadge').textContent = total;
  // A problem with the public link matters when posting, so surface it on every tab.
  const needLink = ACCOUNTS.some((a) => ['facebook', 'instagram', 'threads'].includes(a.platform)) && !META.mediaReachable && META.tunnel?.status !== 'starting';
  $('#alert').hidden = !needLink;
  $('#alert').innerHTML = needLink ? `<div><b>Public link is down.</b> Instagram, Threads and Facebook can't fetch your videos until it's back. ${esc(META.tunnel?.error || '')}</div>` : '';
  clearTimeout(renderAccounts._t);
  if (!META.publicUrl && META.tunnel?.status !== 'on') renderAccounts._t = setTimeout(async () => { META = await api('/api/meta'); renderAccounts(); }, 5000);
}

$('#providers').addEventListener('click', async (e) => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.setup) openSetup(b.dataset.setup);
  if (b.dataset.remove && confirm('Disconnect this account?')) {
    await api(`/api/accounts/${encodeURIComponent(b.dataset.remove)}`, { method: 'DELETE' });
    [...selected].forEach((k) => k.startsWith(b.dataset.remove + '|') && selected.delete(k));
    await loadAccounts();
  }
});
$('#linkStatus').addEventListener('click', async (e) => {
  if (e.target.id !== 'testPublic') return;
  e.target.textContent = 'Testing…';
  const r = await api('/api/check-public');
  e.target.textContent = 'Test';
  toast(r.ok ? 'Public link works' : `Public link not reachable: ${r.error}`, !r.ok);
});

async function loadAccounts() {
  ACCOUNTS = (await api('/api/accounts')).sort((a, b) => ORDER.indexOf(a.platform) - ORDER.indexOf(b.platform));
  renderAccounts(); renderTargets(); renderOverrides();
  $('#noAccounts').hidden = ACCOUNTS.length > 0;
  $('#composer').hidden = ACCOUNTS.length === 0;
}

// ---------- post tab ----------
function note(spec) {
  if (DURATION == null) return {};
  if (spec.minSec && DURATION < spec.minSec) return { text: `needs ${spec.minSec}s+`, disabled: true };
  if (DURATION > spec.maxSec) return { text: `cut to ${fmtDur(spec.maxSec)}`, warn: true };
  return {};
}
function renderTargets() {
  $('#targets').innerHTML = ACCOUNTS.map((a) => {
    const p = META.formats[a.platform];
    const chips = Object.entries(p.formats).map(([k, spec]) => {
      const key = `${a.id}|${k}`; const n = note(spec);
      if (n.disabled) selected.delete(key);
      return `<label class="chip ${n.warn ? 'warn' : ''}"><input type="checkbox" data-key="${esc(key)}" ${selected.has(key) ? 'checked' : ''} ${n.disabled ? 'disabled' : ''}>
        ${esc(spec.label)}${n.text ? ` <small>${esc(n.text)}</small>` : ''}</label>`;
    }).join('');
    return `<div class="trow"><div class="who">${pf(a.platform)}<div>${esc(a.name)}<small>${esc(p.label)}</small></div></div><div class="chips">${chips}</div></div>`;
  }).join('');
  updateSummary();
}
$('#targets').addEventListener('change', (e) => {
  const k = e.target.dataset.key; if (!k) return;
  e.target.checked ? selected.add(k) : selected.delete(k);
  updateSummary();
});
$('#selAll').onclick = () => {
  const boxes = $$('#targets input:not(:disabled)');
  const all = boxes.every((i) => i.checked);
  boxes.forEach((i) => (all ? selected.delete(i.dataset.key) : selected.add(i.dataset.key)));
  renderTargets();
};

function updateSummary() {
  const n = selected.size;
  const platforms = new Set([...selected].map((k) => ACCOUNTS.find((a) => a.id === k.split('|')[0])?.platform));
  $('#titleField').hidden = n > 0 && !platforms.has('youtube') && !platforms.has('facebook');
  const boxes = $$('#targets input:not(:disabled)');
  $('#selAll').textContent = boxes.length && boxes.every((i) => i.checked) ? 'Clear' : 'Select all';
  $('#summary').textContent = !FILE ? 'Add a video to continue' : n ? `${n} post${n > 1 ? 's' : ''} to ${platforms.size} platform${platforms.size > 1 ? 's' : ''}` : 'Pick where to post';
  $('#publish').disabled = !FILE || !n;
  $('#publish .lbl').textContent = $('#schedule').value ? 'Schedule' : n > 1 ? `Publish ${n} posts` : 'Publish';
}
$('#schedule').addEventListener('input', updateSummary);

function renderOverrides() {
  const platforms = [...new Set(ACCOUNTS.map((a) => a.platform))];
  const prev = Object.fromEntries($$('#overrideFields textarea').map((t) => [t.dataset.p, t.value]));
  $('#overrideFields').innerHTML = platforms.length ? `<div class="field"><span>Different caption per platform <em>optional</em></span></div>` + platforms.map((p) => `
    <label class="field"><span style="display:flex;align-items:center;gap:8px">${pf(p, 1)} ${esc(META.formats[p].label)}</span>
    <textarea rows="2" data-p="${p}" placeholder="Same as main caption">${esc(prev[p] || '')}</textarea></label>`).join('') : '';
}

// file
const drop = $('#drop');
['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
drop.addEventListener('drop', (e) => e.dataTransfer.files[0] && setFile(e.dataTransfer.files[0]));
$('#file').addEventListener('change', (e) => e.target.files[0] && setFile(e.target.files[0]));
$('#changeFile').onclick = () => $('#file').click();

function setFile(f) {
  if (!f.type.startsWith('video/')) return toast('That is not a video file', true);
  FILE = f; DURATION = null;
  const url = URL.createObjectURL(f);
  drop.hidden = true; $('#picked').hidden = false;
  $('#fileName').textContent = f.name;
  $('#fileMeta').textContent = `${(f.size / 1024 / 1024).toFixed(1)} MB`;
  $$('.frame video').forEach((v) => { v.src = url; v.play().catch(() => {}); });
  const v = $('.frame video.fg');
  v.onloadedmetadata = () => {
    DURATION = Math.round(v.duration * 10) / 10;
    $('#fileMeta').textContent = `${clock(DURATION)} · ${v.videoWidth}×${v.videoHeight} · ${(f.size / 1024 / 1024).toFixed(1)} MB`;
    renderTargets();
  };
  if (!$('#title').value) $('#title').value = f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
  updateSummary();
}
$$('input[name=fit]').forEach((r) => r.addEventListener('change', () => $('#frames').classList.toggle('crop', r.value === 'crop' && r.checked)));

// publish
$('#publish').onclick = () => {
  const captions = { default: $('#caption').value };
  $$('#overrideFields textarea').forEach((t) => t.value.trim() && (captions[t.dataset.p] = t.value));
  const sched = $('#schedule').value ? new Date($('#schedule').value).getTime() : null;
  if (sched && sched < Date.now()) return toast('That time is in the past', true);
  const payload = {
    title: $('#title').value, captions,
    tags: $('#tags').value.split(',').map((s) => s.trim()).filter(Boolean),
    privacy: $('#privacy').value, fit: $('input[name=fit]:checked').value, scheduledAt: sched,
    targets: [...selected].map((k) => { const i = k.lastIndexOf('|'); return { accountId: k.slice(0, i), format: k.slice(i + 1) }; }),
  };
  const fd = new FormData();
  fd.append('payload', JSON.stringify(payload));
  fd.append('video', FILE);
  const btn = $('#publish'), fill = $('#publish .fill');
  btn.disabled = true; $('#publish .lbl').textContent = 'Uploading…';
  const xhr = new XMLHttpRequest();
  xhr.upload.onprogress = (e) => { if (e.lengthComputable) fill.style.width = `${(e.loaded / e.total) * 100}%`; };
  const done = () => { fill.style.width = '0'; updateSummary(); };
  xhr.onload = () => {
    let res = {}; try { res = JSON.parse(xhr.responseText); } catch {}
    if (xhr.status >= 400) { done(); return toast(res.error || 'Upload failed', true); }
    resetForm(); done();
    toast(sched ? 'Scheduled' : 'Uploaded. Publishing now…');
    location.hash = 'history';
    loadJobs();
  };
  xhr.onerror = () => { done(); toast('Network error during upload', true); };
  xhr.open('POST', '/api/jobs'); xhr.send(fd);
};
function resetForm() {
  FILE = null; DURATION = null; $('#file').value = '';
  drop.hidden = false; $('#picked').hidden = true;
  $$('.frame video').forEach((v) => { v.removeAttribute('src'); v.load(); });
  ['#title', '#caption', '#tags', '#schedule'].forEach((s) => ($(s).value = ''));
  $$('#overrideFields textarea').forEach((t) => (t.value = ''));
  renderTargets();
}

// ---------- history tab ----------
const ACTIVE = ['queued', 'running', 'rendering', 'publishing'];
const LABEL = { queued: 'Waiting', rendering: 'Converting', publishing: 'Uploading', done: 'Posted', error: 'Failed', skipped: 'Skipped', running: 'Working', partial: 'Some failed', failed: 'Failed', scheduled: 'Scheduled' };
let pollTimer;

function renderJobs() {
  const running = JOBS.filter((j) => ACTIVE.includes(j.status)).length;
  $('#histBadge').hidden = !running; $('#histBadge').textContent = running;
  if (!JOBS.length) { $('#jobs').innerHTML = `<div class="empty"><h2>Nothing posted yet</h2><p>Your posts and their status show up here.</p><a class="btn primary" href="#post">Make a post</a></div>`; return; }
  $('#jobs').innerHTML = JOBS.map((j) => {
    const ts = j.targets.filter((t) => t.status !== 'skipped');
    const c = (s) => ts.filter((t) => s.includes(t.status)).length;
    const d = c(['done']), e = c(['error']), w = ts.length - d - e;
    const pct = (x) => (ts.length ? (x / ts.length) * 100 : 0);
    const busy = ACTIVE.includes(j.status);
    const platforms = [...new Set(j.targets.map((t) => t.platform).filter(Boolean))];
    const sumText = j.status === 'scheduled' ? `Goes out ${new Date(j.scheduledAt).toLocaleString()}`
      : busy ? `${d} of ${ts.length} posted…` : e ? `${d} of ${ts.length} posted, ${e} failed` : `All ${d} posted`;
    const open = busy || e > 0 ? 'open' : '';
    return `<div class="job">
      <div class="job-top"><div class="t"><b>${esc(j.title || j.originalName)}</b>
        <div class="muted small">${ago(j.createdAt)} · ${j.info?.duration ? clock(j.info.duration) : ''}</div></div>
        <span class="pf-stack">${platforms.map((p) => pf(p, 1)).join('')}</span></div>
      ${j.status === 'scheduled' ? '' : `<div class="progress"><i class="d" style="width:${pct(d)}%"></i><i class="e" style="width:${pct(e)}%"></i><i class="w" style="width:${busy ? pct(w) : 0}%"></i></div>`}
      <div class="job-sum"><span>${sumText}</span><span>
        ${j.status === 'scheduled' ? `<button class="link small" data-run="${j.id}">Post now</button>` : ''}
        ${e && !busy ? `<button class="link small" data-retry="${j.id}">Retry failed</button>` : ''}
        <button class="link small" data-del="${j.id}" style="color:var(--muted)">${j.status === 'scheduled' ? 'Cancel' : 'Remove'}</button></span></div>
      <details ${open}><summary>Details</summary><div class="tlist">${j.targets.map((t) => `
        <div class="titem">${pf(t.platform, 1)}<span class="nm">${esc(t.accountName)} · ${esc(t.formatLabel || t.format)}${t.trimmed ? ' <span class="muted small">(cut)</span>' : ''}</span>
          ${t.link ? `<a class="small" href="${esc(t.link)}" target="_blank" rel="noopener">View</a>` : ''}
          <span class="pill ${t.status}">${LABEL[t.status] || t.status}</span>
          ${t.error ? `<div class="why ${t.status === 'skipped' ? 'skip' : ''}">${esc(t.error)}</div>` : ''}</div>`).join('')}
      </div></details></div>`;
  }).join('');
}

async function loadJobs() {
  JOBS = await api('/api/jobs');
  // keep open/closed state of details across refreshes
  const openIds = new Set($$('.job details[open]').map((d) => d.closest('.job').querySelector('[data-del]')?.dataset.del));
  renderJobs();
  $$('.job').forEach((el) => { const id = el.querySelector('[data-del]')?.dataset.del; if (openIds.has(id)) el.querySelector('details').open = true; });
  clearTimeout(pollTimer);
  if (JOBS.some((j) => ACTIVE.includes(j.status) || j.targets.some((t) => ACTIVE.includes(t.status)))) pollTimer = setTimeout(loadJobs, 2500);
  else if (JOBS.some((j) => j.status === 'scheduled')) pollTimer = setTimeout(loadJobs, 30000);
}
$('#jobs').addEventListener('click', async (e) => {
  const d = e.target.dataset;
  if (d.retry) await api(`/api/jobs/${d.retry}/retry`, { method: 'POST' });
  if (d.run) await api(`/api/jobs/${d.run}/run-now`, { method: 'POST' });
  if (d.del && confirm('Remove this from history? Published posts stay live.')) await api(`/api/jobs/${d.del}`, { method: 'DELETE' });
  if (d.retry || d.run || d.del) setTimeout(loadJobs, 300);
});

// ---------- boot ----------
(async () => {
  const q = new URLSearchParams(location.search);
  if (q.get('connected')) { toast(`Connected ${q.get('connected')}`); location.hash = 'accounts'; }
  if (q.get('error')) { toast(q.get('error'), true); location.hash = 'accounts'; }
  if (q.size) history.replaceState(null, '', '/' + location.hash);
  META = await api('/api/meta');
  await loadAccounts();
  showTab();
  if (q.get('setup')) openSetup(q.get('setup'));
  await loadJobs();
})();
