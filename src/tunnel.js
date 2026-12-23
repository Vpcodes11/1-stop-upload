// When no public URL is configured, open a free Cloudflare quick tunnel so Instagram/Threads/Facebook
// can download rendered videos from this computer. Only /media is served through it (see server.js).
import fs from 'node:fs';
import { bin, install, Tunnel } from 'cloudflared';
import { config, setTunnelUrl } from './config.js';

export const tunnelState = { status: 'off', error: '' };

let attempts = 0;
const retry = () => { if (attempts < 10) setTimeout(startTunnel, Math.min(60_000, 5_000 * 2 ** attempts)); };

export async function startTunnel() {
  if (config.publicUrl || process.env.DISABLE_TUNNEL) { tunnelState.status = 'off'; return; }
  attempts++;
  tunnelState.status = 'starting';
  try {
    if (!fs.existsSync(bin)) { console.log('Downloading cloudflared (one-time)…'); await install(bin); }
    const t = Tunnel.quick(config.localUrl);
    const url = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Cloudflare did not hand out a tunnel URL within 45s')), 45_000);
      t.on('url', (u) => {
        // ignore Cloudflare's own API host that shows up in log/error lines
        if (/^https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com$/.test(u)) { clearTimeout(timer); resolve(u); }
      });
      t.on('exit', (c) => { clearTimeout(timer); reject(new Error(`cloudflared exited (${c})`)); });
      t.on('error', (e) => { clearTimeout(timer); reject(e); });
    });
    setTunnelUrl(url);
    tunnelState.status = 'on';
    console.log(`Public media URL: ${url}`);
    attempts = 0;
    t.on('exit', () => { tunnelState.status = 'starting'; setTunnelUrl(''); retry(); });
    process.on('exit', () => t.stop());
  } catch (e) {
    tunnelState.status = 'error';
    tunnelState.error = `${e.message}. Retrying… (check your internet connection / firewall)`;
    console.error('Tunnel failed:', e.message);
    retry();
  }
}
