import { useRef } from 'react';
import { Animated, Platform } from 'react-native';
import {
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  type RecordingOptions,
} from 'expo-audio';

import {
  startRecording as startWebRecording,
  stopRecording as stopWebRecording,
  toWav16k,
} from './audio';

/**
 * 录音的统一入口。
 *
 * 三个平台走两条路：
 * - Web：`MediaRecorder` 录 WebM/Opus → 用 WebAudio 解码 → 重采样 16k → 封 WAV
 * - iOS：`AVAudioRecorder` 直接录 **LinearPCM WAV 16k 单声道**，可以原样上传
 * - Android：`MediaRecorder` **不支持 WAV**，只能出 m4a/webm，需要转码（见下方说明）
 *
 * 为什么 Web 和 iOS 能统一：DeepSeek 的 ASR 只吃 16-bit PCM WAV 或 Ogg Opus。
 * iOS 的 lpcm 正好就是 16-bit PCM，封装成 .wav 即可；Web 录出来不是，所以要转。
 *
 * Android 的硬限制：`MediaRecorder.OutputFormat` 只有 3gp / mpeg4 / aac_adts /
 * amrnb / amrwb / webm，没有 WAV，也没有 Ogg。所以安卓端要么：
 *   1. 在 WebView 里用 AudioContext 转码（可行，但要引入 react-native-webview）
 *   2. 服务端转码（违背「BYOK 直连」的设计）
 *   3. ffmpeg-kit（包体 +30MB，不值）
 * 目前 Android 走第 1 条的坑还没填，`stop()` 会返回 m4a，后端会拒。
 */

/**
 * iOS/Android 的录制参数。
 * - iOS 用 lpcm（LinearPCM），输出就是 16-bit PCM，封成 .wav 可直接喂 ASR
 * - Android 只能 mpeg4/aac，先存着，转码方案待补
 * - web 用 MediaRecorder 的 webm/opus，后续再转码
 *
 * `isMeteringEnabled` 打开后 `getStatus().metering` 才有值（dBFS，-160…0），
 * 波形直接拿它画，不再用假循环。
 */
const NATIVE_OPTIONS = {
  extension: '.wav',
  sampleRate: 16000,
  numberOfChannels: 1,
  bitRate: 128000,
  isMeteringEnabled: true,
  ios: {
    extension: '.wav',
    sampleRate: 16000,
    // IOSOutputFormat.LINEARPCM 的字符串值就是 'lpcm'
    outputFormat: 'lpcm',
    audioQuality: 96,
    linearPCMBitDepth: 16,
    linearPCMIsBigEndian: false,
    linearPCMIsFloat: false,
  },
  android: {
    extension: '.m4a',
    outputFormat: 'mpeg4',
    audioEncoder: 'aac',
    sampleRate: 16000,
    bitRate: 64000,
  },
  web: {
    mimeType: 'audio/webm',
    bitsPerSecond: 128000,
  },
} as unknown as RecordingOptions;

/** 轮询间隔：40ms ≈ 25fps。人眼对 15fps 以上的高低变化才会觉得「跟手」，
 *  16fps 的采样在快语速下会跳格，25fps 就顺了；再快 JS 线程不划算 */
const METER_INTERVAL = 40;
/** 认为「有声音」的最小声压。语音通常在 -45 ~ -10 dBFS */
const METER_FLOOR_DB = -52;

export interface VoiceResult {
  /** Web 才有：解码好、已经转成 WAV 的 Blob */
  blob?: Blob;
  /** 原生才有：本地文件 uri */
  uri?: string;
  durationMs: number;
}

/**
 * 录音控制器。
 * 必须在组件里调用（内部用了 expo-audio 的 hook）。
 *
 * `level` 是喂给波形的 Animated.Value（0–1），用 setValue 推进，
 * 不走 React state，所以录音时整页不会因为音量变化重渲染。
 */
export function useVoice() {
  const isWeb = Platform.OS === 'web';
  const nativeRecorder = useAudioRecorder(NATIVE_OPTIONS);
  const startedAt = useRef(0);

  const level = useRef(new Animated.Value(0)).current;
  const meterTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopMetering = () => {
    if (meterTimer.current) {
      clearInterval(meterTimer.current);
      meterTimer.current = null;
    }
  };

  const startMetering = () => {
    stopMetering();
    let smooth = 0;
    meterTimer.current = setInterval(() => {
      const db = nativeRecorder.getStatus()?.metering;
      const target =
        typeof db === 'number' ? Math.max(0, Math.min(1, (db - METER_FLOOR_DB) / -METER_FLOOR_DB)) : 0;
      // 起音快、回落慢，声音停下来时波形是收回去而不是瞬间塌掉
      smooth += (target - smooth) * (target > smooth ? 0.6 : 0.22);
      level.setValue(smooth);
    }, METER_INTERVAL);
  };

  const start = async (): Promise<void> => {
    if (isWeb) {
      await startWebRecording();
      startedAt.current = Date.now();
      return;
    }

    const perm = await requestRecordingPermissionsAsync();
    if (!perm.granted) {
      throw new Error('没有麦克风权限，去系统设置里打开');
    }
    // iOS 必须切到 playAndRecord，否则录制走不到麦克风
    await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
    await nativeRecorder.prepareToRecordAsync();
    nativeRecorder.record();
    startedAt.current = Date.now();
    startMetering();
  };

  const stop = async (): Promise<VoiceResult | null> => {
    stopMetering();
    level.setValue(0);

    if (isWeb) {
      const rec = await stopWebRecording();
      if (!rec) return null;
      // Web 录出来不是 WAV，必须转；转完再上传
      const wav = await toWav16k(rec.blob);
      return { blob: wav, durationMs: rec.durationMs };
    }

    await nativeRecorder.stop();
    const uri = nativeRecorder.uri;
    if (!uri) return null;
    return { uri, durationMs: Date.now() - startedAt.current };
  };

  return { start, stop, isWeb, level, hasMetering: !isWeb };
}
