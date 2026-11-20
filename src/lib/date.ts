import dayjs from 'dayjs';

/** 网格覆盖整天：0:00 到 24:00，共 24 行 */
export const START_HOUR = 0;
export const HOUR_COUNT = 24;

/** 本周周一 00:00 */
export function mondayOf(d: dayjs.Dayjs): dayjs.Dayjs {
  const dow = d.day(); // 0=周日
  const diff = dow === 0 ? -6 : 1 - dow;
  return d.add(diff, 'day').startOf('day');
}

/** 周一 → 周日 的 7 个 'YYYY-MM-DD' */
export function weekDates(monday: dayjs.Dayjs): string[] {
  return Array.from({ length: 7 }, (_, i) => monday.add(i, 'day').format('YYYY-MM-DD'));
}

/** 该日期是学期第几周；没设开学日期就返回 null */
export function weekNumber(semesterStart: string, date: string): number | null {
  if (!semesterStart) return null;
  const s = dayjs(semesterStart);
  const d = dayjs(date);
  if (!s.isValid() || !d.isValid()) return null;
  const n = Math.floor(d.startOf('day').diff(s.startOf('day'), 'day') / 7) + 1;
  return n > 0 ? n : null;
}

/**
 * 没设开学日期时的兜底：按"当年第几周"算。
 * 不追求 ISO 标准的跨年精确，只要求每周数字会变，让用户知道翻到哪了。
 */
export function weekOfYear(d: dayjs.Dayjs): number {
  const start = d.startOf('year');
  return Math.floor(d.startOf('day').diff(start, 'day') / 7) + 1;
}

/** 表头要显示的那一小段：只有月日会变，星期不变 */
export function shortDate(d: string): string {
  return dayjs(d).format('M/D');
}

/**
 * 时间输入兜底：全角冒号、全角数字都收成半角。
 * 手机上中文输入法很容易打出「09：30」，直接用 split(':') 会得到 NaN，
 * 结果就是这条日程在网格里被静默丢弃（真机上遇到过）。
 */
export function normalizeTime(t?: string): string {
  if (!t) return '';
  return t
    .replace(/：/g, ':')
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .trim();
}

/** 'HH:mm' → 在网格里的位置（行号 + 行内偏移） */
export function positionOf(time: string): { row: number; offset: number } | null {
  const [h, m] = normalizeTime(time).split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  const row = h - START_HOUR;
  if (row < 0 || row >= HOUR_COUNT) return null;
  return { row, offset: m / 60 };
}

/** 两个 HH:mm 之间的分钟数，用来算块高度 */
export function minutesBetween(start: string, end: string): number {
  const [sh, sm] = normalizeTime(start).split(':').map(Number);
  const [eh, em] = normalizeTime(end).split(':').map(Number);
  return Math.max(0, eh * 60 + em - (sh * 60 + sm));
}
