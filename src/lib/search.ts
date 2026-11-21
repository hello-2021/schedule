import dayjs from 'dayjs';

import { AIError, createProvider } from './ai/provider';
import { SEARCH_QUERY_SYSTEM } from './prompts';
import type { AIConfig, EventKind, ScheduleEvent } from '../types';

/**
 * 搜索：自然语言 → 结构化条件 → 本地过滤。
 *
 * 为什么不让模型直接给结果：搜索结果必须是**确定**的（他不会想看到模型编出来的一条日程）。
 * 所以模型只负责把「下周的物理实验」翻译成 { keywords, from, to }，
 * 真正在本地数据上筛的是纯函数，可复现、可调试。
 */

export interface SearchQuery {
  keywords: string[];
  from?: string;
  to?: string;
  kinds: EventKind[];
}

const VALID_KINDS: EventKind[] = ['class', 'exam', 'deadline', 'arrangement', 'planned', 'other'];

export async function parseSearchQuery(
  text: string,
  cfg: AIConfig,
): Promise<SearchQuery> {
  const provider = createProvider(cfg);
  if (!provider) throw new AIError('需要先在设置里填写 API key', 'no-key');

  const now = dayjs();
  const system = SEARCH_QUERY_SYSTEM.replace('{NOW}', now.format('YYYY-MM-DD HH:mm:ss Z')).replace(
    '{WEEKDAY}',
    ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][now.day()],
  );

  const raw = await provider.chat(
    [
      { role: 'system', content: system },
      { role: 'user', content: text },
    ],
    { json: true, temperature: 0 },
  );

  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new AIError('没听懂要搜什么，换个说法试试', 'bad-response');
  }

  const keywords = Array.isArray(parsed.keywords)
    ? parsed.keywords.map((k) => String(k).trim()).filter(Boolean)
    : [];

  const dateOf = (v: unknown) => {
    const s = typeof v === 'string' ? v.trim() : '';
    return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : undefined;
  };

  const kinds = Array.isArray(parsed.kinds)
    ? (parsed.kinds.map(String).filter((k) => VALID_KINDS.includes(k as EventKind)) as EventKind[])
    : [];

  return { keywords, from: dateOf(parsed.from), to: dateOf(parsed.to), kinds };
}

/** 纯文本关键词匹配（不经过模型，输入时就实时用） */
export function matchKeyword(e: ScheduleEvent, kw: string): boolean {
  const q = kw.trim().toLowerCase();
  if (!q) return true;
  const hay = [e.title, e.location ?? '', e.sourceText ?? '']
    .join(' ')
    .toLowerCase();
  return hay.includes(q);
}

/** 按条件筛选；同一条日程可以命中多个条件 */
export function runSearch(events: ScheduleEvent[], q: SearchQuery): ScheduleEvent[] {
  const from = q.from;
  const to = q.to;
  return events
    .filter((e) => e.status === 'confirmed')
    .filter((e) => {
      if (q.kinds.length > 0 && !q.kinds.includes(e.kind)) return false;
      if (from && e.date < from) return false;
      if (to && e.date > to) return false;
      if (q.keywords.length === 0) return true;
      return q.keywords.some((k) => matchKeyword(e, k));
    })
    .sort((a, b) => (a.date + (a.startTime ?? '99:99')).localeCompare(b.date + (b.startTime ?? '99:99')));
}
