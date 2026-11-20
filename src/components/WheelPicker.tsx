
import { useEffect, useRef } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { colors } from '../theme/tokens';

/**
 * 滚轮选择器。
 *
 * 原生没有跨平台的滚轮控件（iOS 的 Picker 在 Android 上长得完全不同），
 * 所以用 ScrollView + snapToInterval 自己搭：每项等高，松手吸附到最近的整项。
 * 中间那条高亮带只是视觉提示，真正的判定是滚动结束后的 offset。
 */
interface Props {
  values: string[];
  index: number;
  onChange: (index: number) => void;
  width?: number;
  itemHeight?: number;
  visible?: number;
}

export default function WheelPicker({
  values,
  index,
  onChange,
  width = 64,
  itemHeight = 34,
  visible = 5,
}: Props) {
  const pad = ((visible - 1) / 2) * itemHeight;
  /** 只用到 scrollTo 一个方法，用最小接口声明，避免 ScrollView 泛型在 RN 0.88 里的类型噪音 */
  const scrollRef = useRef<{ scrollTo?: (o: { y: number; animated?: boolean }) => void } | null>(
    null,
  );

  // contentOffset 在部分平台上不生效（Web / Android 首帧），挂载后显式定位一次
  useEffect(() => {
    const id = setTimeout(() => {
      scrollRef.current?.scrollTo?.({ y: index * itemHeight, animated: false });
    }, 0);
    return () => clearTimeout(id);
    // 只在挂载时定位：后续滚动由用户手势控制
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const commit = (y: number) => {
    const i = Math.max(0, Math.min(values.length - 1, Math.round(y / itemHeight)));
    if (i !== index) onChange(i);
  };

  return (
    <View style={{ width, height: itemHeight * visible }}>
      {/* 中间的高亮带 */}
      <View
        pointerEvents="none"
        style={[styles.band, { top: pad, height: itemHeight }]}
      />
      <ScrollView
        showsVerticalScrollIndicator={false}
        ref={scrollRef as never}
        snapToInterval={itemHeight}
        nestedScrollEnabled
        directionalLockEnabled
        decelerationRate="fast"
        contentContainerStyle={{ paddingVertical: pad }}
        onMomentumScrollEnd={(e) => commit(e.nativeEvent.contentOffset.y)}
        onScrollEndDrag={(e) => commit(e.nativeEvent.contentOffset.y)}
      >
        {values.map((v, i) => (
          <View key={v} style={{ height: itemHeight, justifyContent: 'center' }}>
            <Text
              style={[
                styles.item,
                i === index ? styles.itemActive : null,
              ]}
            >
              {v}
            </Text>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  band: {
    position: 'absolute',
    left: 0,
    right: 0,
    borderRadius: 8,
    backgroundColor: '#F1F1F8',
  },
  item: {
    textAlign: 'center',
    fontSize: 16,
    color: '#A9A9B8',
    fontVariant: ['tabular-nums'],
  },
  itemActive: { color: colors.onSurface, fontWeight: '600' },
});
