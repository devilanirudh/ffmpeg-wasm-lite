# ffmpeg-wasm-lite

A minimal, pre-built [FFmpeg.wasm](https://github.com/ffmpegwasm/ffmpeg.wasm) distribution optimized for **client-side video compression in the browser**.

| | ffmpeg.wasm (full) | ffmpeg-wasm-lite |
|---|---|---|
| WASM size | ~32 MB | **~7.3 MB** |
| Core JS | ~180 KB | ~84 KB |
| Codecs | Everything | x264 encoder + common decoders |
| Use case | General purpose | Video → compressed MP4 |
| Cloudflare Pages (25 MB limit) | Won't deploy | Works perfectly |

## What's included

**Encoder:** libx264 (H.264)

**Decoders:** h264, hevc, mpeg4, mpeg1/2, vp8, vp9, av1, wmv1/2/3, vc1, mjpeg, prores, flv, rawvideo, theora, gif, msmpeg4v1/2/3

**Demuxers:** mov/mp4, matroska/webm, avi, flv, mpegts, mpegps, asf/wmv, rawvideo, concat, ogg, gif, image2

**Muxer:** mp4

**Filters:** scale, fps, format, null

This covers virtually all video formats users will upload (iPhone, Android, screen recordings, webcam, old cameras) and compresses them to H.264 MP4.

## Quick Start

### Option 1: Self-host the pre-built files

Copy the files from `dist/` into your project's public directory:

```
your-project/
  public/
    ffmpeg-lite/
      ffmpeg-core.js    (84 KB)
      ffmpeg-core.wasm  (7.3 MB)
    vendor/
      ffmpeg-worker.js  (4 KB)
```

Then use the helper:

```typescript
import { compressVideo } from './video-compress';

const input = document.querySelector('input[type="file"]');
input.addEventListener('change', async (e) => {
  const file = e.target.files[0];
  const compressed = await compressVideo(file, (progress) => {
    console.log(progress.stage, progress.percent + '%', progress.message);
  });
  console.log('Compressed:', compressed.size / 1024 / 1024, 'MB');
});
```

### Option 2: Use from CDN (jsDelivr)

```html
<!-- No install needed, reference directly -->
<script>
  const CORE_URL = 'https://cdn.jsdelivr.net/gh/devilanirudh/ffmpeg-wasm-lite@main/dist/umd/ffmpeg-core.js';
  const WASM_URL = 'https://cdn.jsdelivr.net/gh/devilanirudh/ffmpeg-wasm-lite@main/dist/umd/ffmpeg-core.wasm';
</script>
```

## How the worker works

The official `@ffmpeg/ffmpeg` library creates an ES module worker internally, which breaks in many bundlers (Vite, webpack) and hosting environments (Cloudflare Pages) due to CORS and `importScripts` restrictions.

This project includes `ffmpeg-worker.js` — a **classic web worker** that uses `importScripts()` to load the FFmpeg core, completely bypassing the problematic module worker creation in `@ffmpeg/ffmpeg`. This is why it works reliably everywhere.

## Example: Video compression helper

See `examples/video-compress.ts` for a complete, production-ready compression helper that:

- Accepts files up to 500 MB
- Targets 8 MB output using adaptive CRF and resolution scaling
- Eagerly loads the WASM in the background on page load
- Shows progress callbacks for UI integration
- Falls back to aggressive compression if the first pass exceeds the target

## COOP/COEP Headers

FFmpeg.wasm requires `SharedArrayBuffer`. For this to work, your server must send these headers:

```
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: credentialless
```

For **Cloudflare Pages**, create a `public/_headers` file:

```
/*
  Cross-Origin-Opener-Policy: same-origin
  Cross-Origin-Embedder-Policy: credentialless
```

For **Vite** dev server, add to `vite.config.ts`:

```typescript
export default defineConfig({
  server: {
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'credentialless',
    },
  },
});
```

## Building from source

If you want to customize the build (add/remove codecs), you can rebuild the WASM:

### Prerequisites

- Docker with BuildKit support
- ~8 GB free disk space
- ~15-30 min build time (faster on more cores)

### Build

```bash
cd docker
make prd
```

Output goes to `docker/packages/core/dist/umd/`:
- `ffmpeg-core.js`
- `ffmpeg-core.wasm`

### Customizing codecs

Edit `docker/Dockerfile` — the `--enable-decoder`, `--enable-demuxer`, etc. flags control what's included. Remove decoders you don't need to shrink the WASM further, or add encoders (like libvpx for WebM output) to expand capabilities.

## Why this exists

The official `@ffmpeg/ffmpeg` npm package bundles a **32 MB WASM** file that includes every codec FFmpeg supports. For the common use case of "compress user-uploaded video to a reasonable size before sending to a server," you don't need VP8/VP9/AV1 *encoders*, subtitle rendering, or audio codecs. You just need to *decode* whatever the user throws at you and *encode* to H.264 MP4.

This project strips FFmpeg down to exactly that — broad input format support with a single, efficient output codec.

### Cloudflare Pages & other edge platforms

If you're deploying to **Cloudflare Pages** (25 MB per-file limit), **Vercel** (50 MB serverless limit), or similar edge platforms, the full 32 MB `ffmpeg-core.wasm` simply won't deploy. At **7.3 MB**, this lite build fits comfortably within those limits while still supporting virtually every input video format your users will upload. If you're building any video tool on these platforms — compression, trimming, format conversion — this is purpose-built for you.

## License

- FFmpeg: LGPL v2.1+ / GPL v2+ (this build uses `--enable-gpl` for x264)
- x264: GPL v2+
- Build scripts and Emscripten bindings: from [ffmpeg.wasm](https://github.com/ffmpegwasm/ffmpeg.wasm) (MIT, Copyright © ffmpegwasm)
- `ffmpeg-worker.js`: adapted from [@ffmpeg/ffmpeg](https://github.com/ffmpegwasm/ffmpeg.wasm/tree/main/packages/ffmpeg) (MIT, Copyright © ffmpegwasm)
- This project's wrapper code (`video-compress.ts`): MIT
