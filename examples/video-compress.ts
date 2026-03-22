import { fetchFile, toBlobURL } from "@ffmpeg/util";

let workerRef: Worker | null = null;
let loadPromise: Promise<void> | null = null;
let msgId = 0;
const resolves: Record<number, (v: any) => void> = {};
const rejects: Record<number, (e: any) => void> = {};
let progressCbs: Array<(p: { progress: number; time: number }) => void> = [];

export type CompressProgress = {
  stage: "loading" | "compressing" | "done" | "error";
  percent: number;
  message: string;
};

function send(type: string, data?: any): Promise<any> {
  return new Promise((resolve, reject) => {
    const id = msgId++;
    resolves[id] = resolve;
    rejects[id] = reject;
    workerRef!.postMessage({ id, type, data });
  });
}

/**
 * Initialize FFmpeg by loading the WASM core and spawning the worker.
 *
 * @param basePath - URL path where ffmpeg-core.js and ffmpeg-core.wasm are hosted.
 *                   Defaults to `${window.location.origin}/ffmpeg-lite`.
 * @param workerPath - URL or import.meta path to ffmpeg-worker.js.
 *                     Defaults to `../vendor/ffmpeg-worker.js` resolved via import.meta.url.
 */
export function initFFmpeg(
  basePath?: string,
  workerPath?: string
): Promise<void> {
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    const base = basePath || `${window.location.origin}/ffmpeg-lite`;
    const workerSrc =
      workerPath ||
      new URL("../vendor/ffmpeg-worker.js", import.meta.url).href;

    const [coreURL, wasmURL, workerBlob] = await Promise.all([
      toBlobURL(`${base}/ffmpeg-core.js`, "text/javascript"),
      toBlobURL(`${base}/ffmpeg-core.wasm`, "application/wasm"),
      fetch(workerSrc).then((r) => r.blob()),
    ]);

    const workerURL = URL.createObjectURL(workerBlob);
    const worker = new Worker(workerURL);
    workerRef = worker;

    worker.onmessage = ({ data: { id, type, data } }) => {
      if (type === "PROGRESS") {
        progressCbs.forEach((cb) => cb(data));
      } else if (type === "ERROR") {
        rejects[id]?.(new Error(data));
        delete resolves[id];
        delete rejects[id];
      } else {
        resolves[id]?.(data);
        delete resolves[id];
        delete rejects[id];
      }
    };

    await send("LOAD", { coreURL, wasmURL });
  })();

  loadPromise.catch(() => {
    loadPromise = null;
    workerRef?.terminate();
    workerRef = null;
  });

  return loadPromise;
}

// Eagerly start loading on page load
if (typeof window !== "undefined") {
  initFFmpeg().catch(() => {});
}

const TARGET_SIZE_MB = 8;
const MAX_INPUT_MB = 500;

/**
 * Compress a video file to ~8 MB H.264 MP4 using FFmpeg.wasm.
 *
 * @param file - Input video file (any common format)
 * @param onProgress - Optional callback for progress updates
 * @returns Compressed File object (video/mp4)
 */
export async function compressVideo(
  file: File,
  onProgress?: (p: CompressProgress) => void
): Promise<File> {
  const inputMB = file.size / (1024 * 1024);

  if (inputMB <= TARGET_SIZE_MB + 1) return file;

  if (inputMB > MAX_INPUT_MB) {
    throw new Error(
      `Video is ${inputMB.toFixed(0)} MB — max input is ${MAX_INPUT_MB} MB.`
    );
  }

  onProgress?.({
    stage: "loading",
    percent: 10,
    message: "Preparing compression engine...",
  });

  try {
    await initFFmpeg();
  } catch (e) {
    console.error("FFmpeg init failed:", e);
    throw new Error(
      "Could not load the compression engine. " +
        "Try a hard refresh (Cmd+Shift+R) or use a Chromium-based browser."
    );
  }

  onProgress?.({
    stage: "compressing",
    percent: 5,
    message: "Reading video file...",
  });

  const inputName = "input" + getExtension(file.name);
  const outputName = "output.mp4";

  const inputData = await fetchFile(file);
  await send("WRITE_FILE", { path: inputName, data: inputData });

  let lastPercent = 5;
  const onProg = ({ progress }: { progress: number }) => {
    const pct = Math.min(95, Math.max(5, Math.round(progress * 90 + 5)));
    if (pct > lastPercent) {
      lastPercent = pct;
      onProgress?.({
        stage: "compressing",
        percent: pct,
        message: `Compressing... ${pct}%`,
      });
    }
  };
  progressCbs.push(onProg);

  onProgress?.({
    stage: "compressing",
    percent: 10,
    message: "Compressing video...",
  });

  const args = buildFFmpegArgs(inputName, outputName, inputMB);
  await send("EXEC", { args, timeout: -1 });

  progressCbs = progressCbs.filter((cb) => cb !== onProg);

  const data: Uint8Array = await send("READ_FILE", {
    path: outputName,
    encoding: "binary",
  });
  await send("DELETE_FILE", { path: inputName }).catch(() => {});
  await send("DELETE_FILE", { path: outputName }).catch(() => {});

  const blob = new Blob([data], { type: "video/mp4" });
  const outputMB = blob.size / (1024 * 1024);

  // If first pass still too large, do an aggressive second pass
  if (outputMB > TARGET_SIZE_MB + 1) {
    onProgress?.({
      stage: "compressing",
      percent: 50,
      message: "Compressing harder...",
    });

    const inputData2 = await fetchFile(file);
    await send("WRITE_FILE", { path: inputName, data: inputData2 });

    progressCbs.push(onProg);
    await send("EXEC", {
      args: buildFFmpegArgs(inputName, outputName, inputMB, true),
      timeout: -1,
    });
    progressCbs = progressCbs.filter((cb) => cb !== onProg);

    const data2: Uint8Array = await send("READ_FILE", {
      path: outputName,
      encoding: "binary",
    });
    await send("DELETE_FILE", { path: inputName }).catch(() => {});
    await send("DELETE_FILE", { path: outputName }).catch(() => {});

    const blob2 = new Blob([data2], { type: "video/mp4" });
    const outMB2 = blob2.size / (1024 * 1024);
    onProgress?.({
      stage: "done",
      percent: 100,
      message: `Compressed to ${outMB2.toFixed(1)} MB`,
    });
    return new File(
      [blob2],
      file.name.replace(/\.[^.]+$/, "_compressed.mp4"),
      { type: "video/mp4" }
    );
  }

  onProgress?.({
    stage: "done",
    percent: 100,
    message: `Compressed to ${outputMB.toFixed(1)} MB`,
  });
  return new File([blob], file.name.replace(/\.[^.]+$/, "_compressed.mp4"), {
    type: "video/mp4",
  });
}

function buildFFmpegArgs(
  input: string,
  output: string,
  inputMB: number,
  aggressive = false
): string[] {
  const crf = aggressive ? "32" : inputMB > 50 ? "28" : "23";
  const args = ["-i", input];

  if (aggressive || inputMB > 80) args.push("-vf", "scale=640:-2");
  else if (inputMB > 30) args.push("-vf", "scale=720:-2");
  else if (inputMB > 15) args.push("-vf", "scale=1280:-2");

  args.push(
    "-c:v", "libx264",
    "-preset", "fast",
    "-crf", crf,
    "-an",
    "-movflags", "+faststart",
    "-y", output
  );
  return args;
}

function getExtension(name: string): string {
  const match = name.match(/\.[^.]+$/);
  return match ? match[0].toLowerCase() : ".mp4";
}
