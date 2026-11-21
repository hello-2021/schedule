import dayjs from 'dayjs';
import { useMemo, useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { colors } from '../theme/tokens';
import MicroWheel from './MicroWheel';

const pad = (n: number) => String(n).padStart(2, '0');
const THIS_YEAR = dayjs().year();
const YEARS = Array.from({ length: 5 }, (_, i) => THIS_YEAR - 2 + i);
const MONTHS = Array.from({ length: 12 }, (_, i) => pad(i + 1));

const daysIn = (y: number, m: number) => dayjs(`${y}-${pad(m)}-01`).daysInMonth();

function split(value?: string): [number, number, number] {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec((value ?? '').trim());
  if (!m) {
    const now = dayjs();
    return [now.year(), now.month() + 1, now.date()];
  }
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

/**
 * 日期：三格横向微滚轮，高 44，和原来的输入框同高。
 *
 * 关键点：拖动是连续的、React 渲染是异步的。
 * 所以每个轮子的 onChange 都不能用渲染闭包里的 y/m/d，
 * 必须从 ref 里取**最新**的值，否则「滑年份」会把月/日重置回上一帧。
 */
export default function DateField({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}) {
  const [y, m, d] = useMemo(() => split(value), [value]);
  const latest = useRef(value);
  latest.current = value;

  const days = useMemo(
    () => Array.from({ length: daysIn(y, m) }, (_, i) => pad(i + 1)),
    [y, m],
  );
  const day = Math.min(d, days.length);

  const emit = (ny: number, nm: number, nd: number) =>
    onChange(`${ny}-${pad(nm)}-${pad(Math.min(nd, daysIn(ny, nm)))}`);

  const emitFromLatest = (patch: { y?: number; m?: number; d?: number }) => {
    const [cy, cm, cd] = split(latest.current);
    emit(patch.y ?? cy, patch.m ?? cm, patch.d ?? cd);
  };

  return (
    <View style={styles.row}>
      <MicroWheel
        values={YEARS.map(String)}
        index={Math.max(0, YEARS.indexOf(y))}
        onChange={(i) => emitFromLatest({ y: YEARS[i] })}
        width={44}
      />
      <Text style={styles.sep}>-</Text>
      <MicroWheel
        values={MONTHS}
        index={m - 1}
        onChange={(i) => emitFromLatest({ m: i + 1 })}
        width={32}
      />
      <Text style={styles.sep}>-</Text>
      <MicroWheel
        values={days}
        index={day - 1}
        onChange={(i) => emitFromLatest({ d: i + 1 })}
        width={32}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', height: 44 },
  sep: { fontSize: 12, color: colors.onSurface2, marginHorizontal: 1 },
});
