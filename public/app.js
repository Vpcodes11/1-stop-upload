const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtDur = (s) => (s >= 3600 ? `${Math.round(s / 3600)}h` : s >= 60 ? `${Math.round(s / 60)}min` : `${s}s`);

const PROVIDERS = [
  { key: 'facebook', label: 'Facebook + Instagram', dots: ['facebook', 'instagram'] },
  { key: 'threads', label: 'Threads', dots: ['threads'] },
  { key: 'youtube', label: 'YouTube', dots: ['youtube'] },
  { key: 'snapchat', label: 'Snapchat', dots: ['snapchat'] },
];

let META, ACCOUNTS = [], FILE = null, DURATION = null;
const selected = new Set(); // "accountId|format"

function toast(msg, isError) {
  const t = $('#toast');
  t.textContent = msg; t.className = 'toast' + (isError ? ' error' : ''); t.hidden = false;
  clearTimeout(t._h); t._h = setTimeout(() => (t.hidden = true), isError ? 9000 : 4000);
}

async function api(path, opts = {}) {
  const r = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...opts });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
}


// ---------- setup ----------
const copyField = (v) => `<div class="copy"><input readonly value="${esc(v)}"><button type="button" data-copy="${esc(v)}">Copy</button></div>`;
const link = (u, t) => `<a href="${u}" target="_blank" rel="noopener">${t || u.replace(/^https:\/\//, '')}</a>`;

const GUIDES = {
  facebook: {
    title: 'Facebook + Instagram',
    fields: [['metaAppId', 'App ID'], ['metaAppSecret', 'App secret', true]],
    steps: (m) => `<ol>
      <li>Open ${link('https://developers.facebook.com/apps')} and click <b>Create app</b>. Pick the use cases for managing a <b>Facebook Page</b> and <b>Instagram content</b> (app type <b>Business</b> if asked).</li>
      <li>Add the product <b>Facebook Login for Business</b> (or Facebook Login). In its <b>Settings</b>, paste this into <b>Valid OAuth Redirect URIs</b>:${copyField(m.redirectUris.facebook)}</li>
      <li>Under <b>Use cases → Customize</b>, add these permissions: <code>pages_show_list</code> <code>pages_read_engagement</code> <code>pages_manage_posts</code> <code>publish_video</code> <code>business_management</code> <code>instagram_basic</code> <code>instagram_content_publish</code>.</li>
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
async function loadSettings() { SETTINGS = await api('/api/settings'); }

function renderSetup() {
  const pub = META.publicUrl
    ? { st: 'ok', t: 'Public address', d: META.publicUrl }
    : META.tunnel.status === 'on' ? { st: 'ok', t: 'Temporary public link is on', d: `${META.mediaBaseUrl} — platforms download your videos from here (only video files are reachable)` }
    : META.tunnel.status === 'starting' ? { st: 'wait', t: 'Opening a public link…', d: 'Needed so Instagram, Threads and Facebook can fetch your videos' }
    : { st: 'bad', t: 'No public link', d: META.tunnel.error || 'Instagram, Threads and Facebook need one. Restart the app or set a Public URL under Advanced.' };
  const rows = [
    `<div class="srow"><span class="st ${pub.st}">${pub.st === 'ok' ? '✓' : pub.st === 'wait' ? '…' : '!'}</span>
      <div class="txt">${esc(pub.t)}<small>${esc(pub.d)}</small></div>
      ${META.mediaReachable ? '<button class="ghost" id="testPublic">Test</button>' : ''}</div>`,
    ...['facebook', 'threads', 'youtube', 'snapchat'].map((k) => {
      const ok = META.providers[k];
      return `<div class="srow"><span class="st ${ok ? 'ok' : 'no'}">${ok ? '✓' : ''}</span>
        <div class="txt">${GUIDES[k].title}<small>${ok ? 'API keys saved' : 'Needs API keys (one-time, ~5 minutes)'}</small></div>
        <button class="${ok ? 'ghost' : ''}" data-setup="${k}">${ok ? 'Edit' : 'Set up'}</button></div>`;
    }),
  ];
  $('#setupList').innerHTML = rows.join('');
  clearTimeout(renderSetup._t);
  if (!META.publicUrl && META.tunnel.status !== 'on') renderSetup._t = setTimeout(refreshMeta, 5000);
}

async function refreshMeta() { META = await api('/api/meta'); renderSetup(); renderConnect(); }

$('#setupList').addEventListener('click', async (e) => {
  if (e.target.dataset.setup) openSetup(e.target.dataset.setup);
  if (e.target.id === 'testPublic') {
    e.target.textContent = 'Testing…';
    const r = await api('/api/check-public');
    e.target.textContent = 'Test';
    toast(r.ok ? 'Public link works ✓ — platforms can reach your videos' : `Public link not reachable: ${r.error}`, !r.ok);
  }
});
$('#advancedBtn').onclick = () => openSetup('advanced');

async function openSetup(key) {
  await loadSettings();
  const g = GUIDES[key];
  $('#dlgTitle').textContent = `Set up ${g.title}`;
  $('#dlgMsg').textContent = '';
  $('#dlgBody').innerHTML = g.steps(META) + g.fields.map(([f, label, secret, ph]) => `
    <label class="field"><span>${esc(label)}</span>
      <input name="${f}" ${secret ? 'type="password" autocomplete="new-password"' : 'autocomplete="off"'}
        value="${secret ? '' : esc(SETTINGS[f] || '')}"
        placeholder="${secret && SETTINGS[f]?.set ? '•••••••• saved — leave empty to keep' : esc(ph || '')}"></label>`).join('');
  $('#dlg').dataset.key = key;
  $('#dlg').showModal();
}

$('#dlgBody').addEventListener('click', (e) => {
  const v = e.target.dataset.copy;
  if (v) { navigator.clipboard.writeText(v); e.target.textContent = 'Copied'; setTimeout(() => (e.target.textContent = 'Copy'), 1500); }
});

$('#dlgSave').addEventListener('click', async (e) => {
  e.preventDefault();
  const body = Object.fromEntries([...$('#dlgBody').querySelectorAll('input[name]')].map((i) => [i.name, i.value]));
  try {
    META = await api('/api/settings', { method: 'POST', body: JSON.stringify(body) });
    $('#dlg').close();
    renderSetup(); renderConnect();
    const k = $('#dlg').dataset.key;
    toast(k !== 'advanced' && META.providers[k] ? `Saved. Now click “Connect ${GUIDES[k].title}”.` : 'Saved');
  } catch (err) { $('#dlgMsg').textContent = err.message; }
});

// ---------- accounts ----------
function renderConnect() {
  $('#connectRow').innerHTML = PROVIDERS.map((p) => {
    const ok = META.providers[p.key];
    return `<a class="connect ${ok ? '' : 'off'}" href="${ok ? `/auth/${p.key}` : '#'}" data-needsetup="${ok ? '' : p.key}" title="${ok ? '' : 'Set up API keys first'}">
      ${p.dots.map((d) => `<span class="dot ${d}"></span>`).join('')} Connect ${p.label}</a>`;
  }).join('');
}

$('#connectRow').addEventListener('click', (e) => {
  const a = e.target.closest('a'); if (a?.dataset.needsetup) { e.preventDefault(); openSetup(a.dataset.needsetup); }
});

const avatar = (a) => (a.avatar ? `<img src="${esc(a.avatar)}" alt="" referrerpolicy="no-referrer">` : `<span class="ph"></span>`);

function renderAccounts() {
  $('#accountList').innerHTML = ACCOUNTS.map((a) => `
    <span class="acct">${avatar(a)}<span class="dot ${a.platform}"></span> ${esc(a.name)}
      <button data-remove="${esc(a.id)}" title="Disconnect">✕</button></span>`).join('') ||
    '<span class="muted">No accounts connected yet.</span>';
}

$('#accountList').addEventListener('click', async (e) => {
  const id = e.target.dataset.remove;
  if (!id || !confirm('Disconnect this account?')) return;
  await api(`/api/accounts/${encodeURIComponent(id)}`, { method: 'DELETE' });
  [...selected].forEach((k) => k.startsWith(id + '|') && selected.delete(k));
  await loadAccounts();
});

async function loadAccounts() {
  ACCOUNTS = await api('/api/accounts');
  const order = ['facebook', 'instagram', 'threads', 'youtube', 'snapchat'];
  ACCOUNTS.sort((a, b) => order.indexOf(a.platform) - order.indexOf(b.platform));
  renderAccounts(); renderTargets(); renderOverrides();
}

// ---------- targets ----------
function formatNote(spec) {
  if (DURATION == null) return `≤ ${fmtDur(spec.maxSec)}`;
  if (spec.minSec && DURATION < spec.minSec) return { warn: true, text: `needs ≥ ${spec.minSec}s`, disabled: true };
  if (DURATION > spec.maxSec) return { warn: true, text: `trimmed to ${fmtDur(spec.maxSec)}` };
  return '';
}

function renderTargets() {
  if (!ACCOUNTS.length) { $('#targets').innerHTML = '<p class="muted">Connect an account first.</p>'; updateSummary(); return; }
  $('#targets').innerHTML = ACCOUNTS.map((a) => {
    const p = META.formats[a.platform];
    const fmts = Object.entries(p.formats).map(([k, spec]) => {
      const key = `${a.id}|${k}`;
      let n = formatNote(spec); if (typeof n === 'string') n = { text: n };
      if (n.disabled) selected.delete(key);
      return `<label class="fmt ${n.warn ? 'warn' : ''}"><input type="checkbox" data-key="${esc(key)}" ${selected.has(key) ? 'checked' : ''} ${n.disabled ? 'disabled' : ''}>
        ${esc(spec.label)} <small>${esc(n.text)}</small></label>`;
    }).join('');
    return `<div class="trow"><div class="who">${avatar(a)}<div>${esc(a.name)}<small>${esc(p.label)}</small></div></div><div class="fmts">${fmts}</div></div>`;
  }).join('');
  updateSummary();
}

$('#targets').addEventListener('change', (e) => {
  const k = e.target.dataset.key; if (!k) return;
  e.target.checked ? selected.add(k) : selected.delete(k);
  updateSummary();
});
$('#selAll').onclick = () => { document.querySelectorAll('#targets input:not(:disabled)').forEach((i) => selected.add(i.dataset.key)); renderTargets(); };
$('#selNone').onclick = () => { selected.clear(); renderTargets(); };

function updateSummary() {
  const n = selected.size;
  $('#summary').textContent = !FILE ? 'Choose a video' : n ? `${n} post${n > 1 ? 's' : ''} across ${new Set([...selected].map((k) => k.split('|')[0])).size} account(s)` : 'Nothing selected';
  $('#publish').disabled = !FILE || !n;
  $('#publish').textContent = $('#schedule').value ? 'Schedule' : 'Publish';
}
$('#schedule').addEventListener('input', updateSummary);

function renderOverrides() {
  const platforms = [...new Set(ACCOUNTS.map((a) => a.platform))];
  const prev = Object.fromEntries([...document.querySelectorAll('#overrideFields textarea')].map((t) => [t.dataset.p, t.value]));
  $('#overrideFields').innerHTML = platforms.map((p) => `
    <label class="field"><span><span class="dot ${p}"></span> ${esc(META.formats[p].label)}</span>
    <textarea rows="2" data-p="${p}" placeholder="Leave empty to use the main caption">${esc(prev[p] || '')}</textarea></label>`).join('') ||
    '<p class="muted">Connect accounts to customise per platform.</p>';
}

// ---------- file ----------
const drop = $('#drop');
['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
drop.addEventListener('drop', (e) => e.dataTransfer.files[0] && setFile(e.dataTransfer.files[0]));
$('#file').addEventListener('change', (e) => e.target.files[0] && setFile(e.target.files[0]));

function setFile(f) {
  if (!f.type.startsWith('video/')) return toast('That is not a video file', true);
  FILE = f;
  const url = URL.createObjectURL(f);
  $('.drop-empty').hidden = true; $('.drop-file').hidden = false;
  $('#fileName').textContent = f.name;
  $('#fileMeta').textContent = `${(f.size / 1024 / 1024).toFixed(1)} MB`;
  $('#previews').hidden = false;
  document.querySelectorAll('.frame video').forEach((v) => { v.src = url; v.play().catch(() => {}); });
  const v = $('.frame video.fg');
  v.onloadedmetadata = () => {
    DURATION = Math.round(v.duration * 10) / 10;
    $('#fileMeta').textContent += ` · ${v.videoWidth}×${v.videoHeight} · ${DURATION}s`;
    renderTargets();
  };
  if (!$('#title').value) $('#title').value = f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
  updateSummary();
}

document.querySelectorAll('input[name=fit]').forEach((r) => r.addEventListener('change', () => {
  $('#previews').classList.toggle('crop', $('input[name=fit]:checked').value === 'crop');
}));

// ---------- publish ----------
$('#publish').onclick = () => {
  const captions = { default: $('#caption').value };
  document.querySelectorAll('#overrideFields textarea').forEach((t) => t.value.trim() && (captions[t.dataset.p] = t.value));
  const sched = $('#schedule').value ? new Date($('#schedule').value).getTime() : null;
  if (sched && sched < Date.now()) return toast('Schedule time is in the past', true);
  const payload = {
    title: $('#title').value, captions,
    tags: $('#tags').value.split(',').map((s) => s.trim()).filter(Boolean),
    privacy: $('#privacy').value, fit: $('input[name=fit]:checked').value, scheduledAt: sched,
    targets: [...selected].map((k) => { const i = k.lastIndexOf('|'); return { accountId: k.slice(0, i), format: k.slice(i + 1) }; }),
  };
  const fd = new FormData();
  fd.append('payload', JSON.stringify(payload));
  fd.append('video', FILE);

  const xhr = new XMLHttpRequest();
  const bar = $('#progress');
  bar.hidden = false; $('#publish').disabled = true;
  xhr.upload.onprogress = (e) => { if (e.lengthComputable) bar.firstElementChild.style.width = `${(e.loaded / e.total) * 100}%`; };
  xhr.onload = () => {
    bar.hidden = true; bar.firstElementChild.style.width = '0';
    let res = {}; try { res = JSON.parse(xhr.responseText); } catch {}
    if (xhr.status >= 400) { toast(res.error || 'Upload failed', true); updateSummary(); return; }
    toast(sched ? 'Scheduled ✓' : 'Uploaded — rendering & publishing…');
    resetForm(); loadJobs();
  };
  xhr.onerror = () => { bar.hidden = true; toast('Network error during upload', true); updateSummary(); };
  xhr.open('POST', '/api/jobs'); xhr.send(fd);
};

function resetForm() {
  FILE = null; DURATION = null; $('#file').value = '';
  $('.drop-empty').hidden = false; $('.drop-file').hidden = true; $('#previews').hidden = true;
  document.querySelectorAll('.frame video').forEach((v) => { v.removeAttribute('src'); v.load(); });
  ['#title', '#caption', '#tags', '#schedule'].forEach((s) => ($(s).value = ''));
  document.querySelectorAll('#overrideFields textarea').forEach((t) => (t.value = ''));
  renderTargets();
}

// ---------- jobs ----------
const ACTIVE = ['queued', 'running', 'rendering', 'publishing'];
let pollTimer;

async function loadJobs() {
  const list = await api('/api/jobs');
  $('#jobs').innerHTML = list.map((j) => `
    <div class="job">
      <div class="job-head">
        <div><strong>${esc(j.title || j.originalName)}</strong>
          <span class="badge ${j.status}">${j.status}</span>
          <div class="muted" style="font-size:13px">${j.scheduledAt && j.status === 'scheduled' ? 'Scheduled for ' + new Date(j.scheduledAt).toLocaleString() : new Date(j.createdAt).toLocaleString()}
            · ${j.info?.width}×${j.info?.height} · ${j.info?.duration?.toFixed(1)}s</div></div>
        <div class="job-actions">
          ${j.status === 'scheduled' ? `<button class="ghost" data-run="${j.id}">Post now</button>` : ''}
          ${j.targets.some((t) => t.status === 'error' && t.platform) && !ACTIVE.includes(j.status) ? `<button class="ghost" data-retry="${j.id}">Retry failed</button>` : ''}
          <button class="ghost" data-del="${j.id}">${j.status === 'scheduled' ? 'Cancel' : 'Delete'}</button>
        </div>
      </div>
      <div class="tlist">${j.targets.map((t) => `
        <div class="titem"><span class="dot ${t.platform}"></span> ${esc(t.accountName)} · ${esc(t.formatLabel || t.format)}
          <span class="badge ${t.status}">${t.status}</span>
          ${t.trimmed ? '<small class="muted">trimmed</small>' : ''}
          ${t.link ? `<a href="${esc(t.link)}" target="_blank" rel="noopener">View post ↗</a>` : ''}
          ${t.error ? `<div class="err">${esc(t.error)}</div>` : ''}</div>`).join('')}
      </div>
    </div>`).join('') || '<p class="muted">No posts yet.</p>';

  clearTimeout(pollTimer);
  if (list.some((j) => ACTIVE.includes(j.status) || j.targets.some((t) => ACTIVE.includes(t.status)))) pollTimer = setTimeout(loadJobs, 3000);
  else if (list.some((j) => j.status === 'scheduled')) pollTimer = setTimeout(loadJobs, 30000);
}

$('#jobs').addEventListener('click', async (e) => {
  const d = e.target.dataset;
  if (d.retry) await api(`/api/jobs/${d.retry}/retry`, { method: 'POST' });
  if (d.run) await api(`/api/jobs/${d.run}/run-now`, { method: 'POST' });
  if (d.del && confirm('Remove this from the list? Published posts stay live.')) await api(`/api/jobs/${d.del}`, { method: 'DELETE' });
  if (d.retry || d.run || d.del) setTimeout(loadJobs, 300);
});

// ---------- boot ----------
(async () => {
  const q = new URLSearchParams(location.search);
  if (q.get('connected')) toast(`Connected: ${q.get('connected')}`);
  if (q.get('error')) toast(q.get('error'), true);
  if (q.size) history.replaceState(null, '', '/');
  META = await api('/api/meta');
  renderSetup();
  renderConnect();
  if (q.get('setup')) openSetup(q.get('setup'));
  await loadAccounts();
  await loadJobs();
})();
