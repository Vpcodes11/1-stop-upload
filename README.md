# BulkPost

Upload one video and publish it to **Facebook, Instagram, Threads, YouTube and Snapchat**, in every format each platform supports.

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/Vpcodes11/1-stop-upload)

| Platform  | Formats                                  | Output |
|-----------|------------------------------------------|--------|
| Facebook  | Reel · Story · Feed video · Square video | 9:16 · 9:16 · 16:9 · 1:1 |
| Instagram | Reel · Story                             | 9:16 |
| Threads   | Video post                               | 9:16 |
| YouTube   | Short · Regular video                    | 9:16 (auto `#Shorts`) · 16:9 |
| Snapchat  | Spotlight · Story                        | 9:16 |

Every output is re-encoded to H.264/AAC MP4 at 30fps. You choose **Fit** (blurred background, nothing cut off) or **Crop**. Videos that are too long are cut to each format's limit, and formats the video is too short for are skipped.

## How it works

The app has three tabs:

- **Accounts:** set up each platform once (**Set up**, then **Connect**). Everything is entered in the app; no files to edit.
- **Post:** add a video, tick the formats for each account, write a caption, then **Publish**. **More options** has scheduling, YouTube visibility, tags and a different caption per platform.
- **History:** each post shows a progress bar and its status per platform, a link to each live post, and **Retry failed**.

## Run on your computer

1. Install **Node.js LTS** from https://nodejs.org (one time).
2. Download this repo (green **Code** button → **Download ZIP**), unzip it, and double-click:
   - **Windows:** `start.bat`
   - **Mac:** `start.command` (the first time: right-click → Open)
   - **Linux:** `./start.sh`
3. The app opens at http://localhost:3000. Go to **Accounts** and follow the steps for each platform.

There's no server or domain to set up. BulkPost opens a free temporary Cloudflare link by itself, so Instagram, Threads and Facebook can download your videos. Only the video files are reachable through that link; the dashboard is not. Keep the app running while posts publish, and for scheduled posts.

## Run 24/7 on a server

- **Render:** click **Deploy to Render** above (or render.com → New → Blueprint → this repo). It asks you for a dashboard password. It uses the paid Starter plan with a disk, so your accounts and settings survive restarts.
- **Docker:** `docker build -t bulkpost . && docker run -p 3000:3000 -e PUBLIC_BASE_URL=https://your.domain -e APP_PASSWORD=... -v bulkpost-data:/app/data bulkpost`

When hosted, every page asks for the password (any username works).

## Platform notes

- **Facebook/Instagram:** Instagram must be a Business or Creator account linked to your Facebook Page. Leave the Meta app in Development mode to post to your own accounts; no App Review is needed. If your app uses *Facebook Login for Business*, paste its Configuration ID in the setup dialog.
- **Threads:** Threads only accepts https redirect links. When running on your computer, the redirect goes through the temporary link, which **changes on every restart**. If Connect fails, paste the new link into Meta (the setup dialog shows the current one). Once you're connected, posting keeps working.
- **YouTube:** Google keeps uploads from an unverified project **private** until it passes the free YouTube API audit. The default quota allows about 6 uploads a day.
- **Snapchat:** posting needs Snap's **allowlist approval** for the Public Profile API. Uploads follow Snap's "Profile Asset Management" flow: AES-256-CBC encryption, 32 MB parts, then Spotlight or Story. Spotlight posts go through Snap's review before they go live.

## Testing with dummy data

```bash
npm run test:e2e
```

This runs the real app, real ffmpeg and a headless browser against fake Facebook, Instagram, Threads, YouTube and Snapchat APIs (`tests/mock-platforms.mjs`). It enters keys, connects every account, publishes one video to all 11 formats, retries a simulated outage, and checks the size, length and codec of each video every fake platform received. It needs Playwright: `npm i -D playwright && npx playwright install chromium`.

## Structure

```
server.js              Express: settings, OAuth, upload API, public /media
src/formats.js         Formats per platform, size and duration rules
src/transcode.js       ffmpeg rendering (bundled, nothing to install)
src/jobs.js            render → publish pipeline, retries, scheduler
src/tunnel.js          automatic Cloudflare link for local use
src/platforms/*.js     one module per platform
public/                dashboard (no build step)
tests/                 mock platforms + end-to-end test
data/                  settings, tokens, videos: keep private
```
