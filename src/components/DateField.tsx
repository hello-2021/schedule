import dayjs from 'dayjs';
import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { colors } from '../theme/tokens';
import WheelPicker from './WheelPicker';

const pad = (n: number) => String(n).padStart(2, '0');

/** 可选年份：今年前后各两年，够用又不至于滚太久 */
const THIS_YEAR = dayjs().year();
const YEARS = Array.from({ length: 5 }, (_, i) => THIS_YEAR - 2 + i);
const MONTHS = Array.from({ length: 12 }, (_, i) => pad(i + 1));

function daysIn(year: number, month: number): number {
  return dayjs(`${year}-${pad(month)}-01`).daysInMonth();
}

function split(value?: string): [number, number, number] {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec((value ?? '').trim());
  if (!m) {
    const now = dayjs();
    return [now.year(), now.month() + 1, now.date()];
  }
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

interface Props {
  value: string;
  onChange: (v: string) => void;
}

/**
 * 日期输入：年 / 月 / 日三列滚轮，嵌在卡片里。
 *
 * 和 TimeField 同一套做法——不弹层、不用键盘。
 * 日期靠手打「2026-11-20」在手机上是十几个键，滚轮快得多，也不会打错格式。
 */
export default function DateField({ value, onChange }: Props) {
  const [y, m, d] = useMemo(() => split(value), [value]);

  // 年/月一变，日要跟着收窄（比如 2 月没有 31）
  const days = useMemo(
    () => Array.from({ length: daysIn(y, m) }, (_, i) => pad(i + 1)),
    [y, m],
  );
  const day = Math.min(d, days.length);

  const emit = (ny: number, nm: number, nd: number) => {
    const max = daysIn(ny, nm);
    onChange(`${ny}-${pad(nm)}-${pad(Math.min(nd, max))}`);
  };

  return (
    <View style={styles.wrap}>
      <WheelPicker
        values={YEARS.map(String)}
        index={Math.max(0, YEARS.indexOf(y))}
        width={56}
        itemHeight={22}
        visible={3}
        onChange={(i) => emit(YEARS[i], m, day)}
      />
      <Text style={styles.sep}>-</Text>
      <WheelPicker
        values={MONTHS}
        index={m - 1}
        width={30}
        itemHeight={22}
        visible={3}
        onChange={(i) => emit(y, i + 1, day)}
      />
      <Text style={styles.sep}>-</Text>
      <WheelPicker
        values={days}
        index={day - 1}
        width={30}
        itemHeight={22}
        visible={3}
        onChange={(i) => emit(y, m, i + 1)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 66,
  },
  sep: { fontSize: 14, color: colors.onSurface2, marginHorizontal: 1, marginBottom: 1 },
});
