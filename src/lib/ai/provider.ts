import type { AIConfig } from '../../types';

/**
 * AI 能力抽象。
 *
 * 现在只有 DeepSeek 一个实现。接口按"以后可能换供应商 / 接本地 ASR / 走服务商代理"来设计，
 * 但当下不实现多余的分支——`?` 标记的就是预留位。
 */

export type ChatRole = 'system' | 'user' | 'assistant';

export type ContentPart =
  | { type: 'text'; text: string }
  | { type: 'image'; dataUrl: string };

export interface ChatMessage {
  role: ChatRole;
  /** 纯文本直接传字符串；带图传数组 */
  content: string | ContentPart[];
}

export interface ChatOptions {
  /** 要模型输出 JSON */
  json?: boolean;
  temperature?: number;
  maxTokens?: number;
}

/** 音频入参：Web 传 Blob/File，原生传本地 uri */
export type AudioInput =
  | { kind: 'blob'; blob: Blob }
  | { kind: 'uri'; uri: string };

export interface ProviderCapability {
  chat: boolean;
  vision: boolean;
  asr: boolean;
  /** 流式输出（预留） */
  stream: boolean;
  /** 流式识别（预留） */
  asrStream: boolean;
}

export interface AIProvider {
  readonly name: string;
  readonly supports: ProviderCapability;

  chat(messages: ChatMessage[], opts?: ChatOptions): Promise<string>;

  /** 预留：逐字返回 */
  chatStream?(messages: ChatMessage[], opts?: ChatOptions): AsyncIterable<string>;

  asr?(audio: AudioInput): Promise<string>;

  /** 预留：边说边出字 */
  asrStream?(audio: AsyncIterable<Uint8Array>): AsyncIterable<string>;
}

/** 从配置造 provider；没配就返回 null，调用方据此降级 */
export function createProvider(cfg: AIConfig): AIProvider | null {
  if (cfg.mode === 'none') return null;

  // 服务商模式预留：届时 endpoint 指向代理，key 由服务商下发
  if (cfg.mode === 'service') {
    return null; // TODO: ServiceProvider
  }

  switch (cfg.provider) {
    case 'deepseek':
      // 延迟 import 避免把实现打进入口包
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      return require('./deepseek').createDeepSeekProvider(cfg) as AIProvider;
    default:
      return null;
  }
}

/** 统一错误：UI 层只需要判断 message */
export class AIError extends Error {
  constructor(
    message: string,
    readonly code:
      | 'no-key'
      | 'network'
      | 'rate-limit'
      | 'bad-response'
      | 'unsupported',
  ) {
    super(message);
    this.name = 'AIError';
  }
}
