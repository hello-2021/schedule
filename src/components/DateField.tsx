import dayjs from 'dayjs';
import { useMemo } from 'react';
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
 * 日期：三格横向微滚轮，高 30，和原来的输入框一样高。
 * 滑一下就换，不用键盘、不弹层，也不会把这一行撑成两行。
 */
export default function DateField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [y, m, d] = useMemo(() => split(value), [value]);
  const days = useMemo(
    () => Array.from({ length: daysIn(y, m) }, (_, i) => pad(i + 1)),
    [y, m],
  );
  const day = Math.min(d, days.length);

  const emit = (ny: number, nm: number, nd: number) =>
    onChange(`${ny}-${pad(nm)}-${pad(Math.min(nd, daysIn(ny, nm)))}`);

  return (
    <View style={styles.row}>
      <MicroWheel
        values={YEARS.map(String)}
        index={Math.max(0, YEARS.indexOf(y))}
        onChange={(i) => emit(YEARS[i], m, day)}
        itemWidth={38}
      />
      <Text style={styles.sep}>-</Text>
      <MicroWheel values={MONTHS} index={m - 1} onChange={(i) => emit(y, i + 1, day)} itemWidth={26} />
      <Text style={styles.sep}>-</Text>
      <MicroWheel values={days} index={day - 1} onChange={(i) => emit(y, m, i + 1)} itemWidth={26} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', height: 30 },
  sep: { fontSize: 12, color: colors.onSurface2, marginHorizontal: 1 },
});
