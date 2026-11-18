import { Platform } from 'react-native';

/**
 * 录音 + 转码。
 *
 * 为什么要转码：DeepSeek 的 ASR 接口只吃 **16-bit PCM WAV** 或 **Ogg Opus**。
 * 浏览器 MediaRecorder 默认产出的是 WebM 容器的 Opus（`audio/webm;codecs=opus`），
 * 虽然编码格式是 Opus，但容器不是 Ogg，直接上传会被拒。
 * 所以这里用 WebAudio 解码成 PCM，重采样到 16kHz 单声道，再手工封成 WAV。
 *
 * 16kHz 是语音识别的标准采样率：再高对识别精度没帮助，只会让文件变大（8MiB 上限）。
 */

export interface RecordedAudio {
  blob: Blob;
  /** 实际时长，用于 UI 显示和判断是否太短 */
  durationMs: number;
}

/** 当前平台支不支持录音 */
export function isRecordingSupported(): boolean {
  if (Platform.OS !== 'web') return false;
  if (typeof navigator === 'undefined') return false;
  return Boolean(navigator.mediaDevices?.getUserMedia) && typeof MediaRecorder !== 'undefined';
}

let recorder: MediaRecorder | null = null;
let mediaStream: MediaStream | null = null;
let chunks: BlobPart[] = [];
let startedAt = 0;

/** 开始录音。重复调用会先停掉上一次，避免设备被占住 */
export async function startRecording(): Promise<void> {
  if (!isRecordingSupported()) {
    throw new Error('当前环境不支持录音');
  }
  await stopRecording().catch(() => undefined);

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
    },
  });

  // 优先 opus；浏览器不支持就交给它自己挑默认格式
  const preferred = 'audio/webm;codecs=opus';
  const mimeType = MediaRecorder.isTypeSupported(preferred) ? preferred : '';

  const rec = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
  chunks = [];
  rec.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };
  rec.start(120); // 每 120ms 切一片，松手能更快拿到数据

  recorder = rec;
  mediaStream = stream;
  startedAt = Date.now();
}

/** 停止录音，返回原始 Blob（还没转码） */
export async function stopRecording(): Promise<RecordedAudio | null> {
  const rec = recorder;
  if (!rec || rec.state === 'inactive') {
    releaseStream();
    recorder = null;
    return null;
  }

  const stopped = new Promise<void>((resolve) => {
    rec.onstop = () => resolve();
  });

  rec.stop();
  await stopped;

  const durationMs = Date.now() - startedAt;
  const type = rec.mimeType || 'audio/webm';
  const blob = new Blob(chunks, { type });

  recorder = null;
  releaseStream();
  chunks = [];

  if (blob.size === 0) return null;
  return { blob, durationMs };
}

function releaseStream() {
  mediaStream?.getTracks().forEach((t) => t.stop());
  mediaStream = null;
}

/**
 * 任意音频 Blob → 16kHz 单声道 16-bit PCM WAV。
 * 这是 ASR 接口唯一可靠的输入格式。
 */
export async function toWav16k(blob: Blob): Promise<Blob> {
  const arrayBuffer = await blob.arrayBuffer();

  // 先解码成原始 PCM。decodeAudioData 需要真实音频数据，坏文件会抛错
  const decodeCtx = new AudioContext();
  let decoded: AudioBuffer;
  try {
    decoded = await decodeCtx.decodeAudioData(arrayBuffer);
  } finally {
    void decodeCtx.close();
  }

  const targetRate = 16000;
  const frames = Math.max(1, Math.ceil(decoded.duration * targetRate));

  // 用 OfflineAudioContext 做重采样 + 下混成单声道
  const offline = new OfflineAudioContext(1, frames, targetRate);
  const source = offline.createBufferSource();
  source.buffer = decoded;
  source.connect(offline.destination);
  source.start();
  const rendered = await offline.startRendering();

  return encodeWav(rendered);
}

/** 把 AudioBuffer 封成标准的 44 字节头 + PCM 数据 */
function encodeWav(buffer: AudioBuffer): Blob {
  const samples = buffer.getChannelData(0);
  const sampleRate = buffer.sampleRate;
  const bytesPerSample = 2;
  const blockAlign = bytesPerSample; // 单声道
  const dataSize = samples.length * bytesPerSample;
  const headerSize = 44;

  const out = new ArrayBuffer(headerSize + dataSize);
  const view = new DataView(out);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // fmt 块长度
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // 单声道
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true); // 字节率
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true); // 位深
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  // float(-1..1) → int16
  let offset = headerSize;
  for (let i = 0; i < samples.length; i++, offset += 2) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }

  return new Blob([out], { type: 'audio/wav' });
}

/** 目前只做 Web；App 端要接 expo-audio，录制参数需直接指定 WAV */
export function recordingUnsupportedReason(): string {
  return Platform.OS === 'web'
    ? '这个浏览器不支持录音，换成 Chrome 或 Edge'
    : '手机端的录音还在接，先用「说一句话」打字';
}
