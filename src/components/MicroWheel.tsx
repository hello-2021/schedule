import { useMemo, useRef } from 'react';
import { PanResponder, StyleSheet, Text, View } from 'react-native';

import { colors } from '../theme/tokens';

/**
 * 微型滚轮：上下拖动手势切换数值。
 *
 * 用 PanResponder 而不是 ScrollView：
 * 卡片本身可纵向滚动，两个纵向 ScrollView 嵌套在 iOS 上会互相抢手势，
 * 之前那版就因此出过问题。这里不做真正的滚动，只按拖动距离换算步数——
 * 拖动 -20pt 就上一个值，+20pt 就下一个值，松手自然停在当前值上。
 *
 * 高度 44，三行：上一个是淡的、当前是深的、下一个是淡的，一看就知道能上下滑。
 */
interface Props {
  values: string[];
  index: number;
  onChange: (i: number) => void;
  width?: number;
  /** 每拖动多少 pt 换一个值 */
  step?: number;
}

export default function MicroWheel({ values, index, onChange, width = 32, step = 20 }: Props) {
  // 手势过程放在 ref 里，避免每次 move 都重建 responder
  const startIndex = useRef(0);
  const lastEmitted = useRef(-1);

  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dy) > 2 && Math.abs(g.dy) > Math.abs(g.dx),
        onPanResponderGrant: () => {
          startIndex.current = index;
          lastEmitted.current = index;
        },
        onPanResponderMove: (_, g) => {
          const delta = -Math.round(g.dy / step);
          const next = Math.max(0, Math.min(values.length - 1, startIndex.current + delta));
          if (next !== lastEmitted.current) {
            lastEmitted.current = next;
            onChange(next);
          }
        },
        onPanResponderTerminationRequest: () => false,
      }),
    // index / values 变了要重建，否则闭包里的起始值会过期
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [index, values.length, step],
  );

  const prev = values[index - 1];
  const cur = values[index];
  const next = values[index + 1];

  return (
    <View style={[styles.wrap, { width }]} {...pan.panHandlers}>
      <Text style={styles.side} numberOfLines={1}>
        {prev ?? ''}
      </Text>
      <Text style={styles.cur} numberOfLines={1}>
        {cur}
      </Text>
      <Text style={styles.side} numberOfLines={1}>
        {next ?? ''}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  side: {
    fontSize: 10,
    lineHeight: 13,
    color: '#C2C2CE',
    fontVariant: ['tabular-nums'],
  },
  cur: {
    fontSize: 15,
    lineHeight: 18,
    fontWeight: '600',
    color: colors.onSurface,
    fontVariant: ['tabular-nums'],
  },
});
