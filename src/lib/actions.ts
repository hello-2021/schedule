import dayjs from 'dayjs';

import { AIError, createProvider } from './ai/provider';
import { toDrafts, type Draft } from './parse';
import { buildTurnSystem } from './prompts';
import { normalizeTime } from './date';
import type { AIConfig, Course, EventKind, ScheduleEvent } from '../types';

/**
 * 一轮「说一句话」的意图。
 *
 * 和解析的区别：解析只产出新事件；这里先判断用户是要**新建 / 修改 / 删除**，
 * 因为语音入口同一个按钮要同时承担这三种操作。
 *
 * 安全约定：模型只负责「理解」，真正改数据由本地执行，
 * 而且修改/删除都必须先经过确认卡片。
 */

export type TurnIntent = 'create' | 'edit' | 'delete';

export interface TurnTarget {
  keywords: string[];
  date?: string;
  startTime?: string;
}

/** 修改时允许动的字段，其余一律忽略 */
export type TurnChanges = Partial<
  Pick<ScheduleEvent, 'title' | 'date' | 'startTime' | 'endTime' | 'location' | 'kind'>
>;

export interface Turn {
  intent: TurnIntent;
  target: TurnTarget;
  changes: TurnChanges;
  /** 只有 create 时有值 */
  drafts: Draft[];
}

const VALID_KINDS: EventKind[] = ['class', 'exam', 'deadline', 'arrangement', 'planned', 'other'];

function stripFence(raw: string): string {
  const s = raw.trim().replace(/^```(?:json)?/i, '');
  return s.replace(/```$/, '').trim();
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^\d{2}:\d{2}$/;

function readTarget(v: unknown): TurnTarget {
  const obj = (v ?? {}) as Record<string, unknown>;
  const keywords = Array.isArray(obj.keywords)
    ? obj.keywords.map((k) => String(k).trim()).filter(Boolean).slice(0, 5)
    : [];
  const date = typeof obj.date === 'string' && DATE_RE.test(obj.date.trim()) ? obj.date.trim() : undefined;
  const t = typeof obj.startTime === 'string' ? normalizeTime(obj.startTime.trim()) : '';
  return { keywords, date, startTime: TIME_RE.test(t) ? t : undefined };
}

function readChanges(v: unknown): TurnChanges {
  const obj = (v ?? {}) as Record<string, unknown>;
  const out: TurnChanges = {};

  if (typeof obj.title === 'string' && obj.title.trim()) out.title = obj.title.trim();
  if (typeof obj.date === 'string' && DATE_RE.test(obj.date.trim())) out.date = obj.date.trim();
  if (typeof obj.startTime === 'string') {
    const t = normalizeTime(obj.startTime.trim());
    if (TIME_RE.test(t)) out.startTime = t;
  }
  if (typeof obj.endTime === 'string') {
    const t = normalizeTime(obj.endTime.trim());
    if (TIME_RE.test(t)) out.endTime = t;
  }
  if (typeof obj.location === 'string' && obj.location.trim()) out.location = obj.location.trim();
  if (typeof obj.kind === 'string' && VALID_KINDS.includes(obj.kind as EventKind)) {
    out.kind = obj.kind as EventKind;
  }
  return out;
}

/** 一段文字（已由 ASR 转好）→ 这一轮的意图 */
export async function parseTurn(
  text: string,
  cfg: AIConfig,
  courses: Course[],
  profileSummary?: string,
): Promise<Turn> {
  const provider = createProvider(cfg);
  if (!provider) throw new AIError('需要先在设置里填写 API key', 'no-key');

  const now = dayjs();
  const system = buildTurnSystem({
    today: now.format('YYYY-MM-DD'),
    weekday: ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][now.day()],
    nowText: now.format('YYYY-MM-DD HH:mm:ss Z'),
    profileSummary,
    courses,
  });

  const raw = await provider.chat(
    [
      { role: 'system', content: system },
      { role: 'user', content: text },
    ],
    { json: true, temperature: 0.1 },
  );

  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(stripFence(raw)) as Record<string, unknown>;
  } catch {
    throw new AIError('模型返回的不是合法 JSON', 'bad-response');
  }

  const rawIntent = String(parsed.intent ?? '').trim();
  const intent: TurnIntent =
    rawIntent === 'edit' || rawIntent === 'delete' ? rawIntent : 'create';
  const target = readTarget(parsed.target);
  const changes = readChanges(parsed.changes);

  if (intent === 'create') {
    const drafts = toDrafts(raw, 'voice', text);
    return { intent, target, changes, drafts };
  }
  return { intent, target, changes, drafts: [] };
}

/**
 * 在本地找到要改/删的那条日程。
 *
 * 优先级：日期+时间完全吻合 > 日期吻合 > 只有关键词 > 全库唯一命中。
 * 找不到就返回 null，让 UI 提示「没找到」，绝不猜一条去改。
 */
export function resolveTarget(
  events: ScheduleEvent[],
  target: TurnTarget,
): ScheduleEvent | null {
  const pool = events.filter((e) => e.status === 'confirmed');
  const kw = target.keywords.map((k) => k.toLowerCase());

  const hasKw = (e: ScheduleEvent) => {
    if (kw.length === 0) return true;
    const hay = `${e.title} ${e.location ?? ''}`.toLowerCase();
    return kw.some((k) => hay.includes(k));
  };

  const score = (e: ScheduleEvent) => {
    let s = 0;
    if (!hasKw(e)) return -1;
    if (target.date && e.date === target.date) s += 4;
    if (target.startTime && e.startTime === target.startTime) s += 3;
    // 没有日期约束时，越靠近今天越优先
    if (!target.date) {
      const diff = Math.abs(dayjs(e.date).diff(dayjs(), 'day'));
      s += Math.max(0, 2 - diff / 14);
    }
    return s;
  };

  let best: ScheduleEvent | null = null;
  let bestScore = 0;
  for (const e of pool) {
    const s = score(e);
    if (s > bestScore) {
      best = e;
      bestScore = s;
    }
  }
  return best;
}
