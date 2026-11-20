import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { colors } from '../theme/tokens';
import WheelPicker from './WheelPicker';

const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
const MINUTES = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'));

/** '09:30' → [9, 30]，容错空串与全角 */
function split(value?: string): [number, number] {
  const m = /^(\d{1,2})\s*[:：]\s*(\d{1,2})$/.exec((value ?? '').trim());
  if (!m) return [9, 0];
  return [Math.min(23, Number(m[1])), Math.min(59, Number(m[2]))];
}

interface Props {
  value: string;
  onChange: (v: string) => void;
  /** 单列宽度，默认 44（刚好放两个数字） */
  width?: number;
}

/**
 * 时间输入：两列滚轮直接嵌在卡片里，不弹层。
 *
 * 为什么不做弹层：选时间是这张卡片上的高频动作，弹层要多一次「弹出-确认-关闭」，
 * 而且 Modal 叠 Modal 在 iOS 上本来就容易出问题。直接躺在卡片上，滑一下就定了。
 *
 * 滚轮从根上消掉输入错误：中文输入法打出的全角冒号、多余空格都不存在了。
 */
export default function TimeField({ value, onChange, width = 44 }: Props) {
  const [h, m] = useMemo(() => split(value), [value]);

  return (
    <View style={styles.wrap}>
      <WheelPicker
        values={HOURS}
        index={h}
        width={width}
        itemHeight={22}
        visible={3}
        onChange={(i) => onChange(`${HOURS[i]}:${MINUTES[m]}`)}
      />
      <Text style={styles.colon}>:</Text>
      <WheelPicker
        values={MINUTES}
        index={m}
        width={width}
        itemHeight={22}
        visible={3}
        onChange={(i) => onChange(`${HOURS[h]}:${MINUTES[i]}`)}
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
  colon: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.onSurface2,
    marginHorizontal: 1,
    marginBottom: 1,
  },
});
