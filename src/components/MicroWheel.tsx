import { useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, PanResponder, StyleSheet, Text, View } from 'react-native';

import { colors } from '../theme/tokens';

/**
 * 微型滚轮（上下拖），手感参照 UIPickerView。
 *
 * 两条原则：
 * 1. 拖动时**不触发 React 渲染**：位移交给 Animated.Value + native driver，
 *    只有吸附完成才回调一次 onChange。上一版每跨一格就 setState，
 *    父组件跟着重渲染，所以越滑越卡。
 * 2. 收尾用非线性曲线（两端缓、中间快），和 iOS 滚轮吸附一致。
 *
 * 渲染策略：只画当前值上下各两行（5 行）的窗口，视口高 3 行，
 * 中间一行就是选中值。窗口随 index 变化重建，所以不用关心 60 个分钟数字的性能。
 */
const ROW = 16;
const VIEWPORT_ROWS = 3;

interface Props {
  values: string[];
  index: number;
  onChange: (i: number) => void;
  width?: number;
  rowHeight?: number;
}

export default function MicroWheel({ values, index, onChange, width = 32, rowHeight = ROW }: Props) {
  const offset = useRef(new Animated.Value(index * rowHeight)).current;
  const indexRef = useRef(index);
  const startOffset = useRef(index * rowHeight);
  indexRef.current = index;

  const snapTo = (target: number) => {
    Animated.timing(offset, {
      toValue: target * rowHeight,
      duration: 220,
      // 两端缓、中间稍快：前半段起势、后半段收尾
      easing: Easing.bezier(0.34, 0.72, 0.06, 1),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished && target !== indexRef.current) onChange(target);
    });
  };

  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dy) > 1 && Math.abs(g.dy) > Math.abs(g.dx),
        onPanResponderGrant: () => {
          offset.stopAnimation((v: number) => {
            startOffset.current = v;
          });
        },
        onPanResponderMove: (_, g) => {
          const max = (values.length - 1) * rowHeight;
          offset.setValue(Math.max(0, Math.min(max, startOffset.current - g.dy)));
        },
        onPanResponderRelease: (_, g) => {
          // 带一点速度预判：甩得越狠，多走一格
          const projected = startOffset.current - g.dy - g.vy * 16;
          const max = values.length - 1;
          const target = Math.max(0, Math.min(max, Math.round(projected / rowHeight)));
          snapTo(target);
        },
        onPanResponderTerminate: () => snapTo(indexRef.current),
        onPanResponderTerminationRequest: () => false,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [values.length, rowHeight],
  );

  // 外部值变化（换日期导致天数收窄等）时归位
  useEffect(() => {
    offset.setValue(index * rowHeight);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index]);

  // 全部值都渲染：滚动时不会出现「窗口重建」的跳变，遮罩负责上下渐隐
  const rows = useMemo(() => values.map((_, i) => i), [values.length]);

  /** 视口 3 行；把第 index 行对到中间那一格 */
  const translateY = useMemo(
    () => Animated.subtract(new Animated.Value(((VIEWPORT_ROWS - 1) / 2) * rowHeight), offset),
    [offset, rowHeight],
  );

  return (
    <View style={[styles.wrap, { width, height: rowHeight * VIEWPORT_ROWS }]} {...pan.panHandlers}>
      <Animated.View style={{ transform: [{ translateY }] }}>
        {rows.map((i) => (
          <View key={i} style={[styles.row, { height: rowHeight }]}>
            <Text style={[styles.item, i === index ? styles.itemActive : null]} numberOfLines={1}>
              {values[i]}
            </Text>
          </View>
        ))}
      </Animated.View>
      {/* 上下遮罩：越靠边越淡，做出滚轮渐隐的边界 */}
      <View pointerEvents="none" style={styles.maskTop}>
        {[0.82, 0.56, 0.28].map((o, i) => (
          <View key={i} style={[styles.maskLayer, { backgroundColor: `rgba(255,255,255,${o})` }]} />
        ))}
      </View>
      <View pointerEvents="none" style={styles.maskBottom}>
        {[0.28, 0.56, 0.82].map((o, i) => (
          <View key={i} style={[styles.maskLayer, { backgroundColor: `rgba(255,255,255,${o})` }]} />
        ))}
      </View>

      {/* 中间选中那一格的底纹 */}
      <View
        pointerEvents="none"
        style={[styles.band, { height: rowHeight, top: rowHeight * ((VIEWPORT_ROWS - 1) / 2) }]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { justifyContent: 'flex-start', overflow: 'hidden' },
  row: { alignItems: 'center', justifyContent: 'center' },
  item: { fontSize: 13, color: '#B9B9C6', fontVariant: ['tabular-nums'] },
  itemActive: { color: colors.onSurface, fontWeight: '600' },
  maskTop: { position: 'absolute', left: 0, right: 0, top: 0, height: 18, zIndex: 2 },
  maskBottom: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 18, zIndex: 2 },
  maskLayer: { flex: 1 },
  band: {
    position: 'absolute',
    left: 0,
    right: 0,
    borderRadius: 4,
    backgroundColor: 'rgba(79,70,229,0.06)',
  },
});
