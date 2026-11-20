import dayjs from 'dayjs';

import type { ScheduleEvent } from '../types';

/**
 * 极简 ICS 解析器。
 *
 * 面向的是「矿小助导出的课表」这类文件：一周上几次课，每个课是一个
 * 带 RRULE 的 VEVENT。所以只实现这些：
 * - 行折叠（以空格/Tab 开头的续行）
 * - VEVENT 块
 * - SUMMARY / LOCATION / DTSTART / DTEND / RRULE
 * - DTSTART 三种写法：本地时间、带 Z 的 UTC、VALUE=DATE 全天
 * - RRULE 的 FREQ=WEEKLY + COUNT / UNTIL / INTERVAL / BYDAY
 *
 * 不实现的：EXDATE、RECURRENCE-ID 覆盖、时区库换算、非 WEEKLY 的重复。
 * 遇到不认识的东西就跳过，绝不猜。
 */

export interface IcsEvent {
  title: string;
  location?: string;
  /** 'YYYY-MM-DD' */
  date: string;
  /** 'HH:mm'，全天事件为空 */
  startTime?: string;
  endTime?: string;
  /** 重复规则展开出来的后续场次 */
  occurrences: Array<{ date: string; startTime?: string; endTime?: string }>;
}

/** 展开重复时最多往外推多少周，防止一个没有 COUNT/UNTIL 的规则跑飞 */
const MAX_WEEKS = 30;

/** ICS 里会把长行折成多行，续行以空格或 tab 开头 */
function unfold(raw: string): string[] {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  for (const line of lines) {
    if (/^[ \t]/.test(line) && out.length > 0) out[out.length - 1] += line.slice(1);
    else out.push(line);
  }
  return out;
}

/** 拆出 KEY;PARAM=1:VALUE */
function splitLine(line: string): { key: string; params: Record<string, string>; value: string } | null {
  const idx = line.indexOf(':');
  if (idx < 0) return null;
  const head = line.slice(0, idx);
  const value = line.slice(idx + 1);
  const [key, ...rest] = head.split(';');
  const params: Record<string, string> = {};
  for (const p of rest) {
    const [k, v] = p.split('=');
    if (k) params[k.toUpperCase()] = v ?? '';
  }
  return { key: key.toUpperCase(), params, value };
}

interface ParsedDate {
  date: string;
  time?: string;
}

/**
 * 解析一个时间值。
 * 20260907T080000        → 本地 08:00
 * 20260907T000000Z       → UTC，换算到本地
 * 20260907;VALUE=DATE    → 全天
 */
function parseDate(value: string, params: Record<string, string>): ParsedDate | null {
  const v = value.trim();
  if (params.VALUE === 'DATE' || /^\d{8}$/.test(v)) {
    if (!/^\d{8}$/.test(v)) return null;
    return { date: `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}` };
  }
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/.exec(v);
  if (!m) return null;
  const [, y, mo, d, h, mi, , z] = m;
  if (z === 'Z') {
    // 没有装 dayjs 的 utc 插件，直接用 Date 把 UTC 换算成设备本地时间
    const utcMs = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), 0);
    const local = dayjs(utcMs);
    return { date: local.format('YYYY-MM-DD'), time: local.format('HH:mm') };
  }
  return { date: `${y}-${mo}-${d}`, time: `${h}:${mi}` };
}

interface RRule {
  freq?: string;
  count?: number;
  until?: string;
  interval: number;
  byDay: string[];
}

function parseRRule(value: string): RRule {
  const rule: RRule = { interval: 1, byDay: [] };
  for (const part of value.split(';')) {
    const [k, v] = part.split('=');
    if (!k || !v) continue;
    switch (k.toUpperCase()) {
      case 'FREQ':
        rule.freq = v.toUpperCase();
        break;
      case 'COUNT':
        rule.count = Number(v) || undefined;
        break;
      case 'UNTIL':
        rule.until = v.slice(0, 8);
        break;
      case 'INTERVAL':
        rule.interval = Number(v) || 1;
        break;
      case 'BYDAY':
        rule.byDay = v.split(',').map((s) => s.trim().toUpperCase());
        break;
      default:
        break;
    }
  }
  return rule;
}

/** 展开一个 VEVENT 的重复场次（不含首场） */
function expand(rule: RRule, first: ParsedDate): ParsedDate[] {
  const out: ParsedDate[] = [];
  if (rule.freq !== 'WEEKLY') return out;

  const until = rule.until
    ? `${rule.until.slice(0, 4)}-${rule.until.slice(4, 6)}-${rule.until.slice(6, 8)}`
    : null;
  const start = dayjs(first.date);

  for (let i = 1; i <= MAX_WEEKS; i++) {
    if (rule.count !== undefined && i >= rule.count) break;
    const next = start.add(i * rule.interval, 'week');
    if (until && next.isAfter(dayjs(until).endOf('day'))) break;
    out.push({ date: next.format('YYYY-MM-DD'), time: first.time });
  }
  return out;
}

/** 解析整份 ICS，返回按标题聚类的课表事件 */
export function parseIcs(raw: string): IcsEvent[] {
  const lines = unfold(raw);
  const events: IcsEvent[] = [];

  let inEvent = false;
  let summary = '';
  let location = '';
  let start: ParsedDate | null = null;
  let endTime: string | undefined;
  let rrule: RRule | null = null;

  const flush = () => {
    if (!summary || !start) return;
    const { date: _omit, ...rest } = start as ParsedDate & { date: string };
    events.push({
      title: summary,
      location: location || undefined,
      date: start!.date,
      startTime: start!.time,
      endTime,
      occurrences: rrule ? expand(rrule, start!) : [],
    });
    void _omit;
  };

  for (const line of lines) {
    const upper = line.toUpperCase();
    if (upper.startsWith('BEGIN:VEVENT')) {
      inEvent = true;
      summary = '';
      location = '';
      start = null;
      endTime = undefined;
      rrule = null;
      continue;
    }
    if (upper.startsWith('END:VEVENT')) {
      if (inEvent) flush();
      inEvent = false;
      continue;
    }
    if (!inEvent) continue;

    const parsed = splitLine(line);
    if (!parsed) continue;

    switch (parsed.key) {
      case 'SUMMARY':
        summary = parsed.value.replace(/\\,/g, ',').replace(/\\n/gi, ' ').trim();
        break;
      case 'LOCATION':
        location = parsed.value.replace(/\\,/g, ',').replace(/\\n/gi, ' ').trim();
        break;
      case 'DTSTART':
        start = parseDate(parsed.value, parsed.params);
        break;
      case 'DTEND': {
        const d = parseDate(parsed.value, parsed.params);
        endTime = d?.time;
        break;
      }
      case 'RRULE':
        rrule = parseRRule(parsed.value);
        break;
      default:
        break;
    }
  }

  return events;
}

/**
 * 校区名放到括号里。
 * 矿小助导出的地点常写成「南湖校区博5-B106」，日历里读起来太长，
 * 统一成「博5-B106(南湖校区)」。
 */
export function normalizeLocation(raw?: string): string | undefined {
  if (!raw) return undefined;
  const campus = '南湖校区';
  let s = raw.trim();
  if (!s.includes(campus)) return s;

  s = s
    .replace(new RegExp(`[（(]?${campus}[）)]?`, 'g'), ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return s ? `${s}(${campus})` : campus;
}

/** 把 ICS 事件摊平成可以直接入库的日程（kind=class，source=course-import） */
export function toScheduleEvents(
  icsEvents: IcsEvent[],
  opts: { deadline?: string } = {},
): Array<Omit<ScheduleEvent, 'id' | 'createdAt' | 'status'>> {
  const out: Array<Omit<ScheduleEvent, 'id' | 'createdAt' | 'status'>> = [];
  const horizon = opts.deadline ? dayjs(opts.deadline).endOf('day') : null;

  for (const e of icsEvents) {
    const all = [{ date: e.date, startTime: e.startTime }, ...e.occurrences];
    for (const o of all) {
      if (horizon && dayjs(o.date).isAfter(horizon)) continue;
      out.push({
        title: e.title,
        kind: 'class',
        date: o.date,
        startTime: o.startTime,
        endTime: e.endTime,
        location: normalizeLocation(e.location),
        source: 'course-import',
        sourceText: '课表导入',
        confidence: 1,
      });
    }
  }
  return out;
}

/** 从导入结果里提炼课程名（用于别名表） */
export function coursesFromIcs(icsEvents: IcsEvent[]): Array<{ name: string; aliases: string[] }> {
  const seen = new Map<string, { name: string; aliases: string[] }>();
  for (const e of icsEvents) {
    if (!seen.has(e.title)) seen.set(e.title, { name: e.title, aliases: [] });
  }
  return Array.from(seen.values());
}
