import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { colors } from '../theme/tokens';
import MicroWheel from './MicroWheel';

const pad = (n: number) => String(n).padStart(2, '0');
const HOURS = Array.from({ length: 24 }, (_, i) => pad(i));
const MINUTES = Array.from({ length: 60 }, (_, i) => pad(i));

function split(value?: string): [number, number] {
  const m = /^(\d{1,2})\s*[:：]\s*(\d{1,2})$/.exec((value ?? '').trim());
  if (!m) return [9, 0];
  return [Math.min(23, Number(m[1])), Math.min(59, Number(m[2]))];
}

/**
 * 时间：两格横向微滚轮（时 / 分），高 30。
 * 和日期同一套做法，保证「日期 + 开始 + 结束」稳定在一行里。
 */
export default function TimeField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [h, m] = useMemo(() => split(value), [value]);
  return (
    <View style={styles.row}>
      <MicroWheel
        values={HOURS}
        index={h}
        onChange={(i) => onChange(`${HOURS[i]}:${MINUTES[m]}`)}
        itemWidth={26}
      />
      <Text style={styles.sep}>:</Text>
      <MicroWheel
        values={MINUTES}
        index={m}
        onChange={(i) => onChange(`${HOURS[h]}:${MINUTES[i]}`)}
        itemWidth={26}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', height: 30 },
  sep: { fontSize: 12, color: colors.onSurface2, marginHorizontal: 1 },
});
