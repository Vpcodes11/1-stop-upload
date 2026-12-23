import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { jobs, accounts, MEDIA_DIR } from './store.js';
import { FORMATS } from './formats.js';
import { probe, render } from './transcode.js';
import { publishers } from './platforms/index.js';
import { config } from './config.js';

const running = new Set();

export async function createJob({ uploadPath, originalName, title, captions, tags, privacy, fit, targets, scheduledAt }) {
  const id = crypto.randomUUID();
  const dir = path.join(MEDIA_DIR, id);
  fs.mkdirSync(dir, { recursive: true });
  const src = path.join(dir, 'source' + (path.extname(originalName) || '.mp4'));
  fs.renameSync(uploadPath, src);
  const info = await probe(src);

  const job = {
    id, createdAt: Date.now(), scheduledAt: scheduledAt || null, title, captions, tags, privacy, fit,
    originalName, source: src, info, status: scheduledAt ? 'scheduled' : 'queued',
    targets: targets.map((t) => {
      const acc = accounts.get(t.accountId);
      const spec = FORMATS[acc?.platform]?.formats?.[t.format];
      const base = { key: `${t.accountId}|${t.format}`, accountId: t.accountId, accountName: acc?.name, platform: acc?.platform, format: t.format, formatLabel: spec?.label };
      if (!acc || !spec) return { ...base, status: 'error', error: 'Unknown account or format' };
      if (spec.minSec && info.duration < spec.minSec) return { ...base, status: 'skipped', error: `Video is ${info.duration.toFixed(1)}s; ${spec.label} needs at least ${spec.minSec}s` };
      return { ...base, status: 'queued' };
    }),
  };
  jobs.save(job);
  if (!scheduledAt) runJob(id);
  return job;
}

function update(id, fn) {
  const j = jobs.get(id);
  if (!j) return null; // job was deleted
  fn(j);
  jobs.save(j);
  return j;
}

function setTarget(id, key, patch) {
  update(id, (j) => { const t = j.targets.find((x) => x.key === key); if (t) Object.assign(t, patch); });
}

export async function runJob(id, { onlyKeys } = {}) {
  if (running.has(id)) return;
  running.add(id);
  try {
    const job = update(id, (j) => { j.status = 'running'; });
    if (!job) return;
    const dir = path.dirname(job.source);
    const todo = job.targets.filter((t) => (onlyKeys ? onlyKeys.includes(t.key) : t.status === 'queued'));
    const publishing = [];

    // Render sequentially (CPU-bound, cached per aspect/length), publish in parallel as each render is ready.
    for (const t of todo) {
      const spec = FORMATS[t.platform].formats[t.format];
      try {
        setTarget(id, t.key, { status: 'rendering', error: null });
        const r = await render({ input: job.source, outDir: dir, aspect: spec.aspect, fit: job.fit, maxSec: spec.maxSec, info: job.info });
        setTarget(id, t.key, { status: 'publishing', renderName: r.name, trimmed: r.trimmed });
        publishing.push(publishOne(job, t, r));
      } catch (e) {
        setTarget(id, t.key, { status: 'error', error: e.message });
      }
    }
    await Promise.allSettled(publishing);
  } finally {
    running.delete(id);
    update(id, (j) => {
      const s = j.targets.map((t) => t.status).filter((x) => x !== 'skipped');
      j.status = s.length && s.every((x) => x === 'done') ? 'done' : s.some((x) => x === 'done') ? 'partial' : 'failed';
    });
  }
}

async function publishOne(job, t, r) {
  const acc = accounts.get(t.accountId);
  const caption = job.captions?.[t.platform] || job.captions?.default || '';
  try {
    if (['facebook', 'instagram', 'threads'].includes(t.platform) && !config.publicUrl && !config.tunnelUrl) {
      throw new Error('No public link is up, so the platform cannot download the video. Check the Setup section, then Retry.');
    }
    const res = await publishers[t.platform](acc, t.format, {
      file: r.file,
      url: `${config.mediaBaseUrl}/media/${job.id}/${r.name}`,
      title: job.title, caption, tags: job.tags, privacy: job.privacy,
    });
    setTarget(job.id, t.key, { status: 'done', postId: res.id, link: res.link || null, doneAt: Date.now() });
  } catch (e) {
    console.error(`[${t.platform}/${t.format}]`, e.message);
    setTarget(job.id, t.key, { status: 'error', error: e.message });
  }
}

export function retryFailed(id) {
  const keys = jobs.get(id).targets.filter((t) => t.status === 'error' && t.platform).map((t) => t.key);
  runJob(id, { onlyKeys: keys });
}

// Scheduler + crash recovery
export function startScheduler() {
  for (const j of jobs.all()) if (j.status === 'running' || j.status === 'queued') {
    update(j.id, (x) => x.targets.forEach((t) => { if (['rendering', 'publishing'].includes(t.status)) t.status = 'queued'; }));
    runJob(j.id);
  }
  setInterval(() => {
    for (const j of jobs.all()) if (j.status === 'scheduled' && j.scheduledAt <= Date.now()) runJob(j.id);
  }, 30_000);
}
