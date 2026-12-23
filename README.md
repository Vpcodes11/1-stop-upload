# BulkPost

Upload one video and publish it to **Facebook, Instagram, Threads, YouTube and Snapchat**, in every format each platform supports.

| Platform  | Formats                                  | Output |
|-----------|------------------------------------------|--------|
| Facebook  | Reel · Story · Feed video · Square video | 9:16 · 9:16 · 16:9 · 1:1 |
| Instagram | Reel · Story                             | 9:16 |
| Threads   | Video post                               | 9:16 |
| YouTube   | Short · Regular video                    | 9:16 (auto `#Shorts`) · 16:9 |
| Snapchat  | Spotlight · Story                        | 9:16 |

Every output is re-encoded to H.264/AAC MP4 at 30fps. You choose **fit with blurred background** or **crop to fill**. Videos that are too long are trimmed, and formats the video is too short for are skipped. You also get a caption per platform, scheduling, live status with links to each post, and retrying failed posts.

## Run on your computer (easiest)

1. Install **Node.js LTS** from https://nodejs.org (one time).
2. Unzip BulkPost and double-click the launcher:
   - **Windows:** `start.bat`
   - **Mac:** `start.command` (the first time: right-click → Open)
   - **Linux:** `./start.sh`
3. The dashboard opens at http://localhost:3000. Under **Setup**, click **Set up** next to each platform and follow the steps on screen (about 5 minutes each). Then click **Connect**.

You don't need a server or domain. BulkPost opens a free temporary Cloudflare link by itself, so Instagram, Threads and Facebook can download your videos. Only the video files are reachable through that link; the dashboard is not. Keep the app running while posts publish and for scheduled posts.

## Run on a server (24/7, for scheduling)

- **Render:** push this folder to GitHub, then go to render.com → New → Blueprint and pick the repo. `render.yaml` sets everything up and asks you for a dashboard password.
- **Docker:** `docker build -t bulkpost . && docker run -p 3000:3000 -e PUBLIC_BASE_URL=https://your.domain -e APP_PASSWORD=... -v bulkpost-data:/app/data bulkpost`

When hosted, every page needs the password (any username works).

## Platform notes

- **Facebook/Instagram:** Instagram must be a Business or Creator account linked to your Facebook Page. Leave the Meta app in Development mode to post to your own accounts; no App Review needed.
- **Threads:** Threads only accepts https redirect URLs, so when running locally the redirect uses the temporary link, which **changes on every restart**. If Connect fails, update it in Meta (the Setup dialog shows the current one). Once you're connected, posting keeps working.
- **YouTube:** Google keeps uploads from an unverified project **private** until the project passes the free YouTube API audit. Daily quota is roughly 6 uploads.
- **Snapchat:** posting needs Snap's **allowlist approval** for the Public Profile API. The flow is built from Snap's documented steps (encrypted upload, then Story or Spotlight). Endpoint paths are in one `ENDPOINTS` object in `src/platforms/snapchat.js` so you can check them against the docs Snap gives you.

## Structure

```
server.js              Express: Setup + OAuth + upload API, public /media
src/formats.js         Formats per platform, size and duration rules
src/transcode.js       ffmpeg rendering (bundled, nothing to install)
src/jobs.js            render → publish pipeline, retries, scheduler
src/tunnel.js          automatic Cloudflare quick tunnel for local use
src/platforms/*.js     one module per platform
public/                dashboard (no build step)
data/                  settings, tokens, videos: keep private
```

## Testing with dummy data

```bash
npm run test:e2e
```

This runs the real app, real ffmpeg and a headless browser against fake Facebook, Instagram, Threads, YouTube and Snapchat APIs (`tests/mock-platforms.mjs`). The test enters keys, connects all accounts through OAuth, publishes one video to all 11 formats, retries a simulated outage, and checks the size, length and codec of every video each fake platform received. It needs Playwright: `npm i -D playwright && npx playwright install chromium`.
