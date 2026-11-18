import { Platform } from 'react-native';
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
 */
const NATIVE_OPTIONS = {
  extension: '.wav',
  sampleRate: 16000,
  numberOfChannels: 1,
  bitRate: 128000,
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
 */
export function useVoice() {
  const isWeb = Platform.OS === 'web';
  const nativeRecorder = useAudioRecorder(NATIVE_OPTIONS);
  let startedAt = 0;

  const start = async (): Promise<void> => {
    if (isWeb) {
      await startWebRecording();
      startedAt = Date.now();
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
    startedAt = Date.now();
  };

  const stop = async (): Promise<VoiceResult | null> => {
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
    return { uri, durationMs: Date.now() - startedAt };
  };

  return { start, stop, isWeb };
}
