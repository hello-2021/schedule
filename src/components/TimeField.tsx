import { useMemo, useRef } from 'react';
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
  /**
   * 拖动一个轮子时，另一个轮子的值必须取**最新**的。
   * 之前用渲染闭包里的 m / h，拖动是连续的、渲染是异步的，
   * 于是「滑小时」回调里拿到的还是旧分钟 —— 表现就是分钟被重置。
   */
  const latest = useRef(value);
  latest.current = value;

  return (
    <View style={styles.row}>
      <MicroWheel
        values={HOURS}
        index={h}
        onChange={(i) => onChange(`${HOURS[i]}:${MINUTES[split(latest.current)[1]]}`)}
        width={32}
      />
      <Text style={styles.sep}>:</Text>
      <MicroWheel
        values={MINUTES}
        index={m}
        onChange={(i) => onChange(`${HOURS[split(latest.current)[0]]}:${MINUTES[i]}`)}
        width={32}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', height: 44 },
  sep: { fontSize: 12, color: colors.onSurface2, marginHorizontal: 1 },
});
