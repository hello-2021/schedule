import { File } from 'expo-file-system';

import type { AIConfig } from '../../types';
import {
  AIError,
  type AIProvider,
  type AudioInput,
  type ChatMessage,
  type ChatOptions,
  type ContentPart,
  type ProviderCapability,
} from './provider';

const DEFAULT_BASE = 'https://api.deepseek.com';
const MODEL = 'deepseek-flash';

/**
 * 清掉 key 里的不可见字符。
 *
 * 从网页/微信复制 key 时很容易带进空格、换行、零宽空格（\u200B），
 * 这些字符肉眼看不见，但会让 Authorization 头多出几个字节，
 * 服务端直接判 401。trim() 只能去普通空白，零宽字符去不掉，所以自己洗一遍。
 */
function cleanKey(raw?: string): string {
  return (raw ?? '').replace(/[\s\u200B-\u200D\uFEFF]/g, '');
}

/** 把内部消息格式转成 OpenAI 兼容格式 */
function toApiMessages(messages: ChatMessage[]) {
  return messages.map((m) => {
    if (typeof m.content === 'string') return { role: m.role, content: m.content };
    const parts = m.content.map((p: ContentPart) =>
      p.type === 'text'
        ? { type: 'text', text: p.text }
        : { type: 'image_url', image_url: { url: p.dataUrl } },
    );
    return { role: m.role, content: parts };
  });
}

/**
 * 手搓 multipart。
 *
 * 为什么要自己拼：录音结束后是本地文件 uri，而全局 FormData 是 React Native 的实现，
 * 它的 part 只认 `{ uri, name, type }`；但 Expo 的 fetch 会把这个 FormData 再转成
 * Uint8Array，转换器只认 Blob 或者带 `bytes()` 的对象，于是抛
 * `Unsupported FormDataPart implementation`。
 * 干脆绕开 FormData，按 multipart 格式自己拼字节，两边都不依赖。
 */
async function buildMultipartParts(uri: string): Promise<{ body: Uint8Array; contentType: string }> {
  const bytes = new Uint8Array(await new File(uri).bytes());
  const boundary = `----schedule-${Date.now().toString(36)}`;
  const head = new TextEncoder().encode(
    `--${boundary}\r\n` +
      'Content-Disposition: form-data; name="file"; filename="speech.wav"\r\n' +
      'Content-Type: audio/wav\r\n\r\n',
  );
  const tail = new TextEncoder().encode(`\r\n--${boundary}--\r\n`);

  const body = new Uint8Array(head.length + bytes.length + tail.length);
  body.set(head, 0);
  body.set(bytes, head.length);
  body.set(tail, head.length + bytes.length);

  return { body, contentType: `multipart/form-data; boundary=${boundary}` };
}

/** 把 HTTP 状态码翻译成业务错误 */
function mapError(status: number, body: string): AIError {
  if (status === 401 || status === 403) {
    return new AIError('API key 无效或已过期，去设置里点「测试连接」确认', 'no-key');
  }
  if (status === 402 || /insufficient/i.test(body)) {
    return new AIError('账户余额不足', 'bad-response');
  }
  if (status === 429) {
    return new AIError('请求太频繁，稍后再试', 'rate-limit');
  }
  if (status >= 500) {
    return new AIError('服务端暂时不可用', 'network');
  }
  return new AIError(`请求失败：${body.slice(0, 200)}`, 'bad-response');
}

async function withTimeout<T>(p: (signal: AbortSignal) => Promise<T>, ms = 60_000): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await p(ctrl.signal);
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') {
      throw new AIError('请求超时', 'network');
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

class DeepSeekProvider implements AIProvider {
  readonly name = 'deepseek';
  readonly supports: ProviderCapability = {
    chat: true,
    vision: true,
    asr: true,
    stream: false,
    asrStream: false,
  };

  private base: string;
  private key: string;

  constructor(cfg: AIConfig) {
    const clean = cleanKey(cfg.apiKey);
    if (!clean) throw new AIError('未配置 API key', 'no-key');
    this.key = clean;
    this.base = (cfg.endpoint?.trim() || DEFAULT_BASE).replace(/\/$/, '');
  }

  async chat(messages: ChatMessage[], opts: ChatOptions = {}): Promise<string> {
    const payload: Record<string, unknown> = {
      model: MODEL,
      messages: toApiMessages(messages),
      temperature: opts.temperature ?? 0.2,
    };
    // 开启 JSON 输出模式：模型只返回 JSON 对象，不包 markdown
    if (opts.json) payload.response_format = { type: 'json_object' };
    if (opts.maxTokens) payload.max_tokens = opts.maxTokens;

    return withTimeout(async (signal) => {
      const res = await fetch(`${this.base}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.key}`,
        },
        body: JSON.stringify(payload),
        signal,
      });

      const text = await res.text();
      if (!res.ok) throw mapError(res.status, text);

      let json: any;
      try {
        json = JSON.parse(text);
      } catch {
        throw new AIError('返回体不是 JSON', 'bad-response');
      }
      const content = json?.choices?.[0]?.message?.content;
      if (typeof content !== 'string') {
        throw new AIError('返回结构异常', 'bad-response');
      }
      return content;
    });
  }

  /**
   * 语音识别。
   * 限制：只吃 16-bit PCM WAV 或 Ogg Opus，≤8MiB，≤120 秒，非流式。
   */
  async asr(audio: AudioInput): Promise<string> {
    // Web 走标准 FormData（浏览器自己带 boundary）；原生自己拼 multipart
    let body: FormData | Uint8Array;
    let contentType: string | undefined;

    if (audio.kind === 'blob') {
      const form = new FormData();
      form.append('file', audio.blob, 'speech.wav');
      body = form;
    } else {
      const parts = await buildMultipartParts(audio.uri);
      body = parts.body;
      contentType = parts.contentType;
    }

    return withTimeout(async (signal) => {
      const res = await fetch(`${this.base}/v1/tools/asr`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.key}`,
          ...(contentType ? { 'Content-Type': contentType } : {}),
        },
        body: body as BodyInit,
        signal,
      });

      const text = await res.text();
      if (!res.ok) throw mapError(res.status, text);

      try {
        const json = JSON.parse(text);
        if (typeof json?.text !== 'string') throw new Error('no text');
        return json.text;
      } catch {
        throw new AIError('识别结果解析失败', 'bad-response');
      }
    }, 120_000);
  }
}

export function createDeepSeekProvider(cfg: AIConfig): AIProvider {
  return new DeepSeekProvider(cfg);
}
