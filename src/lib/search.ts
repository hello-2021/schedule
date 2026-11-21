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

  /**
   * 关键词清洗。
   *
   * 语音转出来是一整句（「今晚我。有什么事要干？」），模型有时把整句塞进 keywords，
   * 那样本地永远匹配不到。这里按标点切开、去掉疑问词/人称词，只留能在标题里找到的词；
   * 一个都留不下就当作「没有关键词、只按时间筛」。
   */
  const STOP = new Set([
    '我', '我们', '你', '他', '她', '的', '了', '有', '是', '在', '什么', '啥', '哪些', '哪个',
    '怎么', '要', '干', '做', '安排', '日程', '事情', '事', '吗', '呢', '吧', '啊',
    '今晚', '今天', '明天', '这周', '下周', '最近',
  ]);
  const rawKeywords = Array.isArray(parsed.keywords) ? parsed.keywords.map((k) => String(k)) : [];
  const keywords = Array.from(
    new Set(
      rawKeywords
        .join(' ')
        .split(/[\s，。、？！,.?!;；:：()（）]+/)
        .map((w) => w.trim())
        .filter((w) => w.length > 0 && w.length <= 6 && !STOP.has(w)),
    ),
  );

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

  const inRange = (e: ScheduleEvent) => {
    if (e.status !== 'confirmed') return false;
    if (q.kinds.length > 0 && !q.kinds.includes(e.kind)) return false;
    if (from && e.date < from) return false;
    if (to && e.date > to) return false;
    return true;
  };
  const sorted = (list: ScheduleEvent[]) =>
    [...list].sort((a, b) =>
      (a.date + (a.startTime ?? '99:99')).localeCompare(b.date + (b.startTime ?? '99:99')),
    );

  const ranged = events.filter(inRange);
  if (q.keywords.length === 0) return sorted(ranged);

  const matched = ranged.filter((e) => q.keywords.some((k) => matchKeyword(e, k)));
  /**
   * 关键词一个都没命中、但有时间范围时，退回「这段时间里的全部日程」。
   *
   * 例子：说「今晚有什么要干」——关键词被清空或匹配不到，但用户其实想看今晚的所有事，
   * 包括没有具体时间的截止。返回空列表是最差的结果。
   */
  if (matched.length === 0 && (from || to)) return sorted(ranged);
  return sorted(matched);
}
