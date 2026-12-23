import { spawn } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import ffmpegStatic from 'ffmpeg-static';
import ffprobeStatic from 'ffprobe-static';
import { SIZES } from './formats.js';

const FFMPEG = process.env.FFMPEG_PATH || ffmpegStatic || 'ffmpeg';
const FFPROBE = process.env.FFPROBE_PATH || ffprobeStatic?.path || 'ffprobe';

function run(bin, args) {
  return new Promise((resolve, reject) => {
    const p = spawn(bin, args);
    let out = '', err = '';
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (err += d));
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error(`${path.basename(bin)} failed: ${err.slice(-800)}`))));
  });
}

export async function probe(file) {
  const out = await run(FFPROBE, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file]);
  const j = JSON.parse(out);
  const v = j.streams.find((s) => s.codec_type === 'video');
  if (!v) throw new Error('No video stream found in upload');
  return {
    duration: Number(j.format.duration || v.duration || 0),
    width: v.width,
    height: v.height,
    hasAudio: j.streams.some((s) => s.codec_type === 'audio'),
  };
}

/**
 * Render one platform-ready MP4 (H.264 High / AAC / 30fps / faststart).
 * fit: 'blur' keeps the whole frame on a blurred background, 'crop' fills the frame by cropping.
 */
export async function render({ input, outDir, aspect, fit = 'blur', maxSec, info }) {
  const { w, h } = SIZES[aspect];
  const dur = maxSec && info.duration > maxSec ? maxSec : null;
  const name = `${aspect}-${fit}${dur ? `-${dur}s` : ''}.mp4`;
  const out = path.join(outDir, name);
  if (fs.existsSync(out)) return { file: out, name, trimmed: !!dur };

  const tail = `setsar=1,fps=30,format=yuv420p`;
  const vf = fit === 'crop'
    ? `[0:v]scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},${tail}[v]`
    : `[0:v]split=2[bg][fg];` +
      `[bg]scale=${w / 4}:${h / 4}:force_original_aspect_ratio=increase,crop=${w / 4}:${h / 4},boxblur=10:2,scale=${w}:${h}[bgb];` +
      `[fg]scale=${w}:${h}:force_original_aspect_ratio=decrease[fgs];` +
      `[bgb][fgs]overlay=(W-w)/2:(H-h)/2,${tail}[v]`;

  const args = ['-y', '-i', input];
  if (!info.hasAudio) args.push('-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100');
  args.push(
    '-filter_complex', vf,
    '-map', '[v]', '-map', info.hasAudio ? '0:a:0' : '1:a:0',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-profile:v', 'high', '-level', '4.1',
    '-maxrate', '10M', '-bufsize', '20M', '-g', '60',
    '-c:a', 'aac', '-b:a', '128k', '-ar', '44100', '-ac', '2',
    '-movflags', '+faststart', '-shortest',
  );
  if (dur) args.push('-t', String(dur));
  else if (!info.hasAudio) args.push('-t', String(info.duration));
  args.push(out + '.part.mp4');
  await run(FFMPEG, args);
  fs.renameSync(out + '.part.mp4', out);
  return { file: out, name, trimmed: !!dur };
}
