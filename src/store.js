// Tiny JSON-file persistence. Fine for a single-user tool; swap for a DB if you go multi-user.
import fs from 'node:fs';
import path from 'node:path';

export const DATA_DIR = path.resolve(process.env.DATA_DIR || 'data');
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
export const MEDIA_DIR = path.join(DATA_DIR, 'media');
for (const d of [DATA_DIR, UPLOAD_DIR, MEDIA_DIR]) fs.mkdirSync(d, { recursive: true });

function file(name) {
  const p = path.join(DATA_DIR, `${name}.json`);
  return {
    read: (fallback) => {
      try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return fallback; }
    },
    write: (v) => {
      fs.writeFileSync(p + '.tmp', JSON.stringify(v, null, 2));
      fs.renameSync(p + '.tmp', p);
    },
  };
}

const accountsFile = file('accounts');
const settingsFile = file('settings');

export const settings = {
  get: () => settingsFile.read({}),
  set: (patch) => {
    const cur = settingsFile.read({});
    for (const [k, v] of Object.entries(patch)) { if (v === null || v === '') delete cur[k]; else cur[k] = v; }
    settingsFile.write(cur); return cur;
  },
};
const jobsFile = file('jobs');

// accounts: { [id]: { id, platform, name, avatar, tokens..., meta... } }
export const accounts = {
  all: () => Object.values(accountsFile.read({})),
  get: (id) => accountsFile.read({})[id],
  upsert: (acc) => { const a = accountsFile.read({}); a[acc.id] = { ...a[acc.id], ...acc }; accountsFile.write(a); return a[acc.id]; },
  remove: (id) => { const a = accountsFile.read({}); delete a[id]; accountsFile.write(a); },
};

export const jobs = {
  all: () => Object.values(jobsFile.read({})).sort((x, y) => y.createdAt - x.createdAt),
  get: (id) => jobsFile.read({})[id],
  save: (job) => { const j = jobsFile.read({}); j[job.id] = job; jobsFile.write(j); return job; },
  remove: (id) => { const j = jobsFile.read({}); delete j[id]; jobsFile.write(j); },
};
