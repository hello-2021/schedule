import { useEffect, useRef } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { colors } from '../theme/tokens';

/**
 * 微型滚轮（上下滑）。
 *
 * 高度只有两行（默认 44pt），正好塞进原来那一行输入框的位置，
 * 不会把「日期 / 开始 / 结束」撑成两行。
 *
 * 卡片本身也能纵向滚，所以这里开了 nestedScrollEnabled：
 * 手指落在滚轮上时滚轮接管，落在别处时卡片接管。
 */
interface Props {
  values: string[];
  index: number;
  onChange: (i: number) => void;
  width?: number;
  itemHeight?: number;
  /** 可见行数，2 表示当前行 + 一行预兆 */
  visible?: number;
}

export default function MicroWheel({
  values,
  index,
  onChange,
  width = 32,
  itemHeight = 22,
  visible = 2,
}: Props) {
  const ref = useRef<{ scrollTo?: (o: { y: number; animated?: boolean }) => void } | null>(null);
  const pad = ((visible - 1) / 2) * itemHeight;

  useEffect(() => {
    const id = setTimeout(() => {
      ref.current?.scrollTo?.({ y: index * itemHeight, animated: false });
    }, 0);
    return () => clearTimeout(id);
    // 只在挂载时对齐一次，之后交给手势
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const commit = (y: number) => {
    const i = Math.max(0, Math.min(values.length - 1, Math.round(y / itemHeight)));
    if (i !== index) onChange(i);
  };

  return (
    <View style={{ height: itemHeight * visible, width, overflow: 'hidden' }}>
      <ScrollView
        ref={ref as never}
        showsVerticalScrollIndicator={false}
        snapToInterval={itemHeight}
        decelerationRate="fast"
        nestedScrollEnabled
        directionalLockEnabled
        contentContainerStyle={{ paddingVertical: pad }}
        onMomentumScrollEnd={(e) => commit(e.nativeEvent.contentOffset.y)}
        onScrollEndDrag={(e) => commit(e.nativeEvent.contentOffset.y)}
      >
        {values.map((v, i) => (
          <View
            key={v}
            style={{ height: itemHeight, alignItems: 'center', justifyContent: 'center' }}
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
  item: { fontSize: 14, color: '#B9B9C6', fontVariant: ['tabular-nums'] },
  itemActive: { color: colors.onSurface, fontWeight: '600' },
});
