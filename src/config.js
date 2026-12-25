// Settings come from the in-app Setup screen (data/settings.json) first, then .env.
import 'dotenv/config';
import { settings } from './store.js';

const PORT = Number(process.env.PORT || 3000);
const pick = (key, envKey) => settings.get()[key] || process.env[envKey] || '';
const trim = (u) => (u || '').replace(/\/+$/, '');

let tunnelUrl = '';
export const setTunnelUrl = (u) => { tunnelUrl = trim(u); };

export const config = {
  port: PORT,
  localUrl: `http://localhost:${PORT}`,
  // Fixed public URL: Setup screen > .env > hosting platform's own variable (Render / Railway)
  get publicUrl() {
    return trim(pick('publicBaseUrl', 'PUBLIC_BASE_URL') || process.env.RENDER_EXTERNAL_URL ||
      (process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}` : ''));
  },
  get tunnelUrl() { return tunnelUrl; },
  // URL platforms download videos from: fixed public URL > auto tunnel > localhost (won't work for Meta)
  get mediaBaseUrl() { return this.publicUrl || tunnelUrl || this.localUrl; },
  get appPassword() { return pick('appPassword', 'APP_PASSWORD'); },
  meta: {
    get appId() { return pick('metaAppId', 'META_APP_ID'); },
    get appSecret() { return pick('metaAppSecret', 'META_APP_SECRET'); },
    get configId() { return pick('metaConfigId', 'META_CONFIG_ID'); },
    version: process.env.META_GRAPH_VERSION || 'v21.0',
  },
  threads: {
    get appId() { return pick('threadsAppId', 'THREADS_APP_ID'); },
    get appSecret() { return pick('threadsAppSecret', 'THREADS_APP_SECRET'); },
  },
  google: {
    get clientId() { return pick('googleClientId', 'GOOGLE_CLIENT_ID'); },
    get clientSecret() { return pick('googleClientSecret', 'GOOGLE_CLIENT_SECRET'); },
  },
  snap: {
    get clientId() { return pick('snapClientId', 'SNAP_CLIENT_ID'); },
    get clientSecret() { return pick('snapClientSecret', 'SNAP_CLIENT_SECRET'); },
  },
};

// Threads and Snapchat only accept https redirect URLs, so when running locally they go through the tunnel.
export const HTTPS_ONLY = ['threads', 'snapchat'];
export const redirectUri = (provider) => {
  const base = config.publicUrl || (HTTPS_ONLY.includes(provider) && config.tunnelUrl) || config.localUrl;
  return `${base}/auth/${provider}/callback`;
};

// Keys the Setup screen may edit, and which of them are secret (never sent back to the browser).
export const SETTING_KEYS = {
  publicBaseUrl: false, appPassword: true,
  metaAppId: false, metaAppSecret: true, metaConfigId: false,
  threadsAppId: false, threadsAppSecret: true,
  googleClientId: false, googleClientSecret: true,
  snapClientId: false, snapClientSecret: true,
};
