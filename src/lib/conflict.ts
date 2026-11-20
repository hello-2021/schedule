import { normalizeTime } from './date';
import type { ScheduleEvent } from '../types';

const toMin = (t?: string): number | null => {
  if (!t) return null;
  const [h, m] = normalizeTime(t).split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return h * 60 + m;
};

/**
 * 找出和这条日程时间冲突的已有日程。
 *
 * 判定用严格相交：A 9:45 结束、B 9:45 开始算首尾相接，不算冲突。
 * 只有一方有时间的（比如只有截止时间）不参与判定——那种事本来就可以并着做。
 */
export function findConflicts(
  target: Pick<ScheduleEvent, 'id' | 'date' | 'startTime' | 'endTime'>,
  events: ScheduleEvent[],
): ScheduleEvent[] {
  const ts = toMin(target.startTime);
  if (ts === null) return [];
  const te = toMin(target.endTime) ?? ts + 60;

  return events.filter((e) => {
    if (e.id === target.id) return false;
    if (e.date !== target.date) return false;
    if (!e.startTime) return false;
    const s = toMin(e.startTime);
    if (s === null) return false;
    const en = toMin(e.endTime) ?? s + 60;
    return s < te && ts < en;
  });
}

/** 冲突提示文案：最多列三条，避免弹窗太长 */
export function describeConflicts(list: ScheduleEvent[]): string {
  const lines = list
    .slice(0, 3)
    .map((e) => `· ${e.title} ${e.startTime ?? ''}${e.endTime ? `–${e.endTime}` : ''}`)
    .join('\n');
  return list.length > 3 ? `${lines}\n…还有 ${list.length - 3} 条` : lines;
}
