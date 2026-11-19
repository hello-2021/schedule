import dayjs from 'dayjs';

import { AIError, createProvider } from './ai/provider';
import { repairFromRaw, type Draft } from './fallback';
import { buildParseSystem, buildVisionSystem } from './prompts';
import type { AIConfig, Course, EventKind, RawParseResult } from '../types';

export type { Draft };

/**
 * 解析主路径。
 *
 * 分工：
 * 1. 模型负责「理解」——把口语变成规范课名、绝对日期、24 小时制时间；
 * 2. 这里只负责「校验」——字段不合规就丢，不猜测；
 * 3. 主路径一条都没产出时，交给 fallback.ts 用本地规则再救一次；
 * 4. 兜底也救不回来，就抛错，由 UI 提示用户重说。
 */

const VALID_KINDS: EventKind[] = ['class', 'exam', 'deadline', 'arrangement', 'planned', 'other'];

function contextOf(courses: Course[], profileSummary?: string) {
  const now = dayjs();
  return {
    today: now.format('YYYY-MM-DD'),
    weekday: ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][now.day()],
    // 精确到秒 + 时区偏移：模型才能算「半小时后」「今晚十点」这种相对时间
    nowText: now.format('YYYY-MM-DD HH:mm:ss Z'),
    profileSummary,
    courses,
  };
}

/** 一段文字 → 草稿 */
export async function parseText(
  text: string,
  cfg: AIConfig,
  courses: Course[],
  profileSummary?: string,
): Promise<Draft[]> {
  const provider = createProvider(cfg);
  if (!provider) throw new AIError('需要先在设置里填写 API key', 'no-key');

  const out = await provider.chat(
    [
      { role: 'system', content: buildParseSystem(contextOf(courses, profileSummary)) },
      { role: 'user', content: text },
    ],
    { json: true, temperature: 0.1 },
  );

  const primary = toDrafts(out, 'chat', text);
  if (primary.length > 0) return primary;
  return repairFromRaw(out, courses, 'chat', text);
}

/** 一张图（base64 data URL）→ 草稿 */
export async function parseImage(
  dataUrl: string,
  cfg: AIConfig,
  courses: Course[],
  hint?: string,
  profileSummary?: string,
): Promise<Draft[]> {
  const provider = createProvider(cfg);
  if (!provider) throw new AIError('需要先在设置里填写 API key', 'no-key');

  const out = await provider.chat(
    [
      { role: 'system', content: buildVisionSystem(contextOf(courses, profileSummary)) },
      {
        role: 'user',
        content: [
          { type: 'text', text: hint || '读出这张图里的日程安排' },
          { type: 'image', dataUrl },
        ],
      },
    ],
    { json: true, temperature: 0.1 },
  );

  const primary = toDrafts(out, 'image', '截图识别');
  if (primary.length > 0) return primary;
  return repairFromRaw(out, courses, 'image', '截图识别');
}

/** 严格校验：字段不合格直接丢，不做修补 */
export function toDrafts(
  raw: string,
  source: Draft['source'],
  fallbackSourceText: string,
): Draft[] {
  let parsed: RawParseResult;
  try {
    parsed = JSON.parse(extractJson(raw)) as RawParseResult;
  } catch {
    throw new AIError('模型返回的不是合法 JSON', 'bad-response');
  }

  const list = Array.isArray(parsed?.events) ? parsed.events : [];
  const drafts: Draft[] = [];

  for (const e of list) {
    if (!e || typeof e.title !== 'string') continue;
    const title = e.title.trim();
    if (!title) continue;

    const date = typeof e.date === 'string' ? e.date.trim() : '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !dayjs(date).isValid()) continue;

    const kind = (VALID_KINDS.includes(e.kind as EventKind) ? e.kind : 'other') as EventKind;
    const start = normTime(e.startTime);
    const end = normTime(e.endTime);

    drafts.push({
      title,
      kind,
      date,
      startTime: start || undefined,
      endTime: end || undefined,
      location: typeof e.location === 'string' && e.location.trim() ? e.location.trim() : undefined,
      source,
      sourceText:
        typeof e.sourceText === 'string' && e.sourceText.trim()
          ? e.sourceText.trim()
          : fallbackSourceText,
      confidence: clamp(e.confidence),
    });
  }

  drafts.sort((a, b) => b.confidence - a.confidence);
  return drafts;
}

function normTime(v?: string): string | null {
  if (!v || typeof v !== 'string') return null;
  const m = v.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

function clamp(n: unknown): number {
  const v = typeof n === 'number' ? n : Number(n);
  if (!Number.isFinite(v)) return 0.6;
  return Math.min(1, Math.max(0, v));
}

function extractJson(s: string): string {
  const trimmed = s.trim();
  const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) return fence[1].trim();
  const first = trimmed.indexOf('{');
  const last = trimmed.lastIndexOf('}');
  if (first >= 0 && last > first) return trimmed.slice(first, last + 1);
  return trimmed;
}
