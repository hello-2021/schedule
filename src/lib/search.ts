import dayjs from 'dayjs';

import { AIError, createProvider } from './ai/provider';
import { SEARCH_PICK_SYSTEM, SEARCH_QUERY_SYSTEM } from './prompts';
import type { AIConfig, EventKind, ScheduleEvent } from '../types';

/**
 * 搜索：自然语言 → 结构化条件 → 本地过滤。
 *
 * 为什么不让模型直接给结果：搜索结果必须是**确定**的（他不会想看到模型编出来的一条日程）。
 * 所以模型只负责把「下周的物理实验」翻译成 { keywords, from, to }，
 * 真正在本地数据上筛的是纯函数，可复现、可调试。
 */

/**
 * 搜索意图。
 *
 * find    找具体东西（有关键词）
 * browse  看某段时间里有什么（关键词为空，只按范围/类型）
 * summary 要一段总结（走模型挑选）
 */
export type SearchMode = 'find' | 'browse' | 'summary';

export interface SearchQuery {
  mode: SearchMode;
  keywords: string[];
  from?: string;
  to?: string;
  /** 时段过滤，'HH:mm'；只对有时间的事件生效 */
  fromTime?: string;
  toTime?: string;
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

  const rawMode = String(parsed.mode ?? '').trim();
  const mode: SearchMode =
    rawMode === 'browse' || rawMode === 'summary'
      ? rawMode
      : keywords.length > 0
        ? 'find'
        : 'browse';

  const timeOf = (v: unknown) => {
    const t = typeof v === 'string' ? v.trim() : '';
    return /^\d{2}:\d{2}$/.test(t) ? t : undefined;
  };

  return {
    mode,
    keywords,
    from: dateOf(parsed.from),
    to: dateOf(parsed.to),
    fromTime: timeOf(parsed.fromTime),
    toTime: timeOf(parsed.toTime),
    kinds,
  };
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
    if (q.fromTime || q.toTime) {
      // 没有具体时刻的事件（只有日期的截止）无法判断时段，排除掉更诚实
      if (!e.startTime) return false;
      if (q.fromTime && e.startTime < q.fromTime) return false;
      if (q.toTime && e.startTime >= q.toTime) return false;
    }
    return true;
  };
  const sorted = (list: ScheduleEvent[]) =>
    [...list].sort((a, b) =>
      (a.date + (a.startTime ?? '99:99')).localeCompare(b.date + (b.startTime ?? '99:99')),
    );

  const ranged = events.filter(inRange);
  // browse：用户就是想知道这段时间有什么，不要用关键词再筛一遍
  if (q.mode === 'browse' || q.keywords.length === 0) return sorted(ranged);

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

/** 候选压缩成一行一条，给模型挑选用；条数有上限，避免 token 失控 */
export function buildCandidates(list: ScheduleEvent[], max = 40): string[] {
  return list.slice(0, max).map((e) => `${e.id}|${e.date}|${e.startTime ?? '--:--'}|${e.kind}|${e.title}`);
}

/**
 * 第二步：让模型从候选里挑 id。
 *
 * 触发条件只有两个：用户要「总结」，或本地筛选结果为空但有时间范围。
 * 模型只回 id，数据仍是本地的，所以不会出现编造的日程。
 */
export async function pickByModel(
  question: string,
  candidates: ScheduleEvent[],
  cfg: AIConfig,
): Promise<{ ids: string[]; answer: string }> {
  if (candidates.length === 0) return { ids: [], answer: '' };
  const provider = createProvider(cfg);
  if (!provider) return { ids: candidates.map((e) => e.id), answer: '' };

  const raw = await provider.chat(
    [
      { role: 'system', content: SEARCH_PICK_SYSTEM },
      {
        role: 'user',
        content: `问题：${question}\n\n候选：\n${buildCandidates(candidates).join('\n')}`,
      },
    ],
    { json: true, temperature: 0 },
  );

  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ids: candidates.map((e) => e.id), answer: '' };
  }

  const ids = Array.isArray(parsed.ids)
    ? parsed.ids.map(String).filter((id) => candidates.some((e) => e.id === id))
    : [];
  const answer = typeof parsed.answer === 'string' ? parsed.answer.trim() : '';
  return { ids: ids.length > 0 ? ids : candidates.map((e) => e.id), answer };
}

/**
 * 打字时的本地查询解析。
 *
 * 为什么需要它：打字是不会经过模型的（省 token、也保证即时），
 * 但「今天」「今晚」「这周截止」这类词本身不是标题里的内容，
 * 直接当关键词去匹配标题永远是零结果。这里先把这些词抽成日期/类型条件，
 * 剩下才是关键词；抽完没有关键词就退化成 browse（按范围列出来）。
 */
export function parseTypedQuery(text: string): SearchQuery {
  const now = dayjs();
  let rest = text.trim();
  let from: string | undefined;
  let to: string | undefined;
  const kinds: EventKind[] = [];

  const takeDate = (words: string[], start: dayjs.Dayjs, end?: dayjs.Dayjs) => {
    for (const w of words) {
      if (rest.includes(w)) {
        rest = rest.replace(w, ' ');
        from = start.format('YYYY-MM-DD');
        to = (end ?? start).format('YYYY-MM-DD');
        return true;
      }
    }
    return false;
  };

  // 一周从周一开始（dayjs 默认是周日），否则「这周」会多出周日、少掉周一
  const thisMon = now.subtract((now.day() + 6) % 7, 'day').startOf('day');
  if (!takeDate(['今晚', '今天', '今日', '今早'], now)) {
    if (!takeDate(['明天', '明日'], now.add(1, 'day'))) {
      if (!takeDate(['后天'], now.add(2, 'day'))) {
        if (!takeDate(['昨天', '昨晚'], now.subtract(1, 'day'))) {
          if (!takeDate(['这周', '本周', '这一周'], thisMon, thisMon.add(6, 'day'))) {
            if (!takeDate(['下周'], thisMon.add(7, 'day'), thisMon.add(13, 'day'))) {
              takeDate(['上周'], thisMon.subtract(7, 'day'), thisMon.subtract(1, 'day'));
            }
          }
        }
      }
    }
  }

  let fromTime: string | undefined;
  let toTime: string | undefined;
  const timeWords: Array<[string[], string, string]> = [
    [['早上', '清晨'], '05:00', '09:00'],
    [['上午'], '05:00', '12:00'],
    [['中午'], '11:00', '14:00'],
    [['下午'], '12:00', '18:00'],
    [['晚上', '夜里'], '18:00', '24:00'],
  ];
  for (const [words, a, b] of timeWords) {
    for (const w of words) {
      if (rest.includes(w)) {
        rest = rest.replace(w, ' ');
        fromTime = a;
        toTime = b;
        break;
      }
    }
    if (fromTime) break;
  }

  const kindWords: Array<[string[], EventKind]> = [
    [['截止', 'ddl', 'DDL', 'due', '要交'], 'deadline'],
    [['考试', '测验', '期末'], 'exam'],
    [['上课', '课程'], 'class'],
    [['开会', '组会', '面试', '体检'], 'arrangement'],
  ];
  for (const [words, kind] of kindWords) {
    for (const w of words) {
      if (rest.includes(w)) {
        rest = rest.replace(w, ' ');
        if (!kinds.includes(kind)) kinds.push(kind);
        break;
      }
    }
  }

  const keywords = Array.from(
    new Set(
      rest
        .split(/[\s，。、？！,.?!;；:：()（）]+/)
        .map((w) => w.trim().toLowerCase())
        .filter((w) => w.length > 0 && w.length <= 8),
    ),
  );

  const mode: SearchMode = keywords.length > 0 && !from && !to && kinds.length === 0 ? 'find' : 'browse';

  // 有关键词也有条件时，仍然先按条件筛、再用关键词收窄（视为 find）
  return {
    mode: keywords.length > 0 ? 'find' : mode,
    keywords,
    from,
    to,
    fromTime,
    toTime,
    kinds,
  };
}
