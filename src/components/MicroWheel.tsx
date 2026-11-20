import { useEffect, useRef } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { colors } from '../theme/tokens';

/**
 * 微型横向滚轮。
 *
 * 为什么是横向：卡片本身是纵向可滚的（编辑页在 ScrollView 里），
 * 纵向滚轮会和卡片抢手势；横向滚轮不会，滑动方向天然分开。
 *
 * 为什么这么矮：它要嵌在原来那一行 30pt 的输入框里，不能把布局撑高。
 * 中间是当前值，左右各露出一半，提示「还能滑」。
 */
interface Props {
  values: string[];
  index: number;
  onChange: (i: number) => void;
  /** 单个值的格子宽度，数字越长给得越宽 */
  itemWidth?: number;
  height?: number;
}

export default function MicroWheel({
  values,
  index,
  onChange,
  itemWidth = 32,
  height = 30,
}: Props) {
  const ref = useRef<{ scrollTo?: (o: { x: number; animated?: boolean }) => void } | null>(null);

  useEffect(() => {
    const id = setTimeout(() => {
      ref.current?.scrollTo?.({ x: index * itemWidth, animated: false });
    }, 0);
    return () => clearTimeout(id);
    // 只在挂载时对齐一次，后续交给手势
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <View style={{ height, width: itemWidth, overflow: 'hidden' }}>
      <ScrollView
        ref={ref as never}
        horizontal
        showsHorizontalScrollIndicator={false}
        snapToInterval={itemWidth}
        decelerationRate="fast"
        directionalLockEnabled
        contentContainerStyle={{ paddingHorizontal: 0 }}
        onMomentumScrollEnd={(e) => {
          const i = Math.round(e.nativeEvent.contentOffset.x / itemWidth);
          if (i !== index && i >= 0 && i < values.length) onChange(i);
        }}
        onScrollEndDrag={(e) => {
          const i = Math.round(e.nativeEvent.contentOffset.x / itemWidth);
          if (i !== index && i >= 0 && i < values.length) onChange(i);
        }}
      >
        {values.map((v, i) => (
          <View
            key={v}
            style={{ width: itemWidth, height, alignItems: 'center', justifyContent: 'center' }}
          >
            <Text style={[styles.item, i === index && styles.itemActive]} numberOfLines={1}>
              {v}
            </Text>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  item: { fontSize: 13, color: '#B9B9C6', fontVariant: ['tabular-nums'] },
  itemActive: { color: colors.onSurface, fontWeight: '600' },
});
