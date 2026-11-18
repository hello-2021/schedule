import dayjs from 'dayjs';

import type { Course, EventKind, ScheduleEvent } from '../types';

/**
 * 兜底解析器。
 *
 * 主路径是「模型直接输出规范字段」，但模型有时会：
 * - 把日期写成「下周三」这种相对说法
 * - 把课程名写成「数1」这种简称
 * - 字段类型不对
 *
 * 这时候本地规则救一把：能修就修，修不了就丢。
 * 规则很简单，只覆盖最常见的几种说法，不追求全。
 * 它排在主路径后面，不参与正常流程。
 */

export type Draft = Omit<ScheduleEvent, 'id' | 'createdAt' | 'status'>;

const WEEKDAY_MAP: Record<string, number> = {
  一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 0, 天: 0,
};

const VALID_KINDS: EventKind[] = ['class', 'exam', 'deadline', 'arrangement', 'planned', 'other'];

/** '下周三' / '后天' / '11月29日' → 'YYYY-MM-DD' */
export function normalizeDate(raw?: string, iso?: string): string | null {
  if (iso) {
    const d = dayjs(iso);
    if (d.isValid()) return d.format('YYYY-MM-DD');
  }
  if (!raw || typeof raw !== 'string') return null;

  const s = raw.replace(/\s/g, '');
  const today = dayjs().startOf('day');

  if (/大后天/.test(s)) return today.add(3, 'day').format('YYYY-MM-DD');
  if (/后天/.test(s)) return today.add(2, 'day').format('YYYY-MM-DD');
  if (/明天|明日/.test(s)) return today.add(1, 'day').format('YYYY-MM-DD');
  if (/今天|今日/.test(s)) return today.format('YYYY-MM-DD');

  const nextWeek = s.match(/下(?:个)?(?:周|星期)([一二三四五六日天])/);
  if (nextWeek) return upcoming(today, WEEKDAY_MAP[nextWeek[1]], true).format('YYYY-MM-DD');

  const thisWeek = s.match(/(?:这|本)?(?:周|星期)([一二三四五六日天])/);
  if (thisWeek) return upcoming(today, WEEKDAY_MAP[thisWeek[1]], false).format('YYYY-MM-DD');

  const ymd = s.match(/(\d{4})[年/\-](\d{1,2})[月/\-](\d{1,2})/);
  if (ymd) {
    const d = dayjs(`${ymd[1]}-${pad(Number(ymd[2]))}-${pad(Number(ymd[3]))}`);
    if (d.isValid()) return d.format('YYYY-MM-DD');
  }

  const md = s.match(/(\d{1,2})[月/\-](\d{1,2})/);
  if (md) {
    const guess = dayjs().month(Number(md[1]) - 1).date(Number(md[2])).startOf('day');
    const d = guess.isBefore(today) ? guess.add(1, 'year') : guess;
    return d.format('YYYY-MM-DD');
  }

  return null;
}

function upcoming(base: dayjs.Dayjs, target: number, plusWeek: boolean): dayjs.Dayjs {
  const cur = base.day();
  let delta = (target - cur + 7) % 7;
  if (delta === 0) delta = 7; // 今天就是那天，算下一个
  if (plusWeek) delta += 7;
  return base.add(delta, 'day');
}

/** '下午2点' / '8:30' → 'HH:mm' */
export function normalizeTime(raw?: string): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const s = raw.replace(/\s/g, '');

  const hm = s.match(/(\d{1,2})[:：](\d{2})/);
  if (hm) {
    let h = Number(hm[1]);
    if (/下午|晚上|傍晚/.test(s) && h < 12) h += 12;
    if (/中午/.test(s) && h < 11) h += 12;
    return fmt(h, Number(hm[2]));
  }

  const cn = s.match(/(凌晨|早上|上午|中午|下午|傍晚|晚上|夜里)?(\d{1,2})[点时](半|\d{1,2}分?)?/);
  if (cn) {
    const part = cn[1] ?? '';
    let h = Number(cn[2]);
    const m = cn[3] === '半' ? 30 : cn[3] ? Number(cn[3].replace('分', '')) : 0;
    if ((part === '下午' || part === '傍晚' || part === '晚上' || part === '夜里') && h < 12) h += 12;
    if (part === '中午' && h < 11) h += 12;
    if (part === '凌晨' && h === 12) h = 0;
    return fmt(h, m);
  }

  return null;
}

function fmt(h: number, m: number): string {
  return `${pad(Math.min(23, Math.max(0, h)))}:${pad(Math.min(59, Math.max(0, m)))}`;
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** '数1' → '高等数学（1）'；只在这里跑，正常流程用不到 */
export function resolveCourse(text: string, courses: Course[]): string | null {
  const t = text.trim();
  if (!t || courses.length === 0) return null;

  for (const c of courses) if (t === c.name) return c.name;
  for (const c of courses) if (t.includes(c.name) || c.name.includes(t)) return c.name;

  const pairs: Array<{ alias: string; name: string }> = [];
  for (const c of courses) for (const a of c.aliases) if (a) pairs.push({ alias: a, name: c.name });
  pairs.sort((a, b) => b.alias.length - a.alias.length);
  for (const p of pairs) if (t.includes(p.alias)) return p.name;

  return null;
}

/** 主路径产出 0 条时，用本地规则从同一份 JSON 里尽量救 */
export function repairFromRaw(
  raw: string,
  courses: Course[],
  source: Draft['source'],
  fallbackSourceText: string,
): Draft[] {
  let parsed: any;
  try {
    parsed = JSON.parse(extractJson(raw));
  } catch {
    return [];
  }

  const list: any[] = Array.isArray(parsed?.events) ? parsed.events : [];
  const out: Draft[] = [];

  for (const e of list) {
    const rawTitle = String(e?.title ?? '').trim();
    if (!rawTitle) continue;

    const date = normalizeDate(e?.rawDate, e?.date);
    if (!date) continue;

    const title = resolveCourse(rawTitle, courses) ?? rawTitle;
    const start = normalizeTime(e?.startTime ?? e?.rawDate);
    const kind = (VALID_KINDS.includes(e?.kind) ? e.kind : 'other') as EventKind;

    out.push({
      title,
      kind,
      date,
      startTime: start ?? undefined,
      endTime: normalizeTime(e?.endTime) ?? undefined,
      location: typeof e?.location === 'string' && e.location.trim() ? e.location.trim() : undefined,
      source,
      sourceText:
        typeof e?.sourceText === 'string' && e.sourceText.trim()
          ? e.sourceText.trim()
          : fallbackSourceText,
      confidence: 0.45, // 兜底出来的结果，一律按低置信度处理
    });
  }

  return out;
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
