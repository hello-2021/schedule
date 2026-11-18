import { useEffect, useRef } from 'react';
import { Animated, Easing, Platform, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { colors, radius } from '../theme/tokens';

interface Props {
  visible: boolean;
  /** 已录制秒数 */
  seconds: number;
  /** 手指上滑超过阈值，松手即取消 */
  cancelling?: boolean;
  /** 正在上传识别 */
  transcribing?: boolean;
}

const BARS = 18;

/**
 * 按住说话时的横条。
 *
 * 从右下角那个小加号「长」出来：宽度、高度、圆角一起补间，
 * 时长 320ms、曲线头尾平缓中间快，和卡片展开用的是同一套。
 *
 * 波形不是真频谱——真要接 AnalyserNode 成本高且收益小，
 * 这里用一个循环的 Animated.Value 给每根柱子不同的插值区间，
 * 视觉上错落就够，让人知道「它在听」。
 */
export default function VoiceBar({ visible, seconds, cancelling, transcribing }: Props) {
  const { width } = useWindowDimensions();
  const expand = useRef(new Animated.Value(0)).current;
  const pulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(expand, {
      toValue: visible ? 1 : 0,
      duration: visible ? 320 : 200,
      easing: Easing.bezier(0.65, 0, 0.35, 1),
      useNativeDriver: false, // 宽高是布局属性，不能走 native driver
    }).start();
  }, [visible, expand]);

  useEffect(() => {
    if (!visible) {
      pulse.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.timing(pulse, {
        toValue: 1,
        duration: 1000,
        easing: Easing.linear,
        useNativeDriver: false,
      }),
    );
    loop.start();
    return () => {
      loop.stop();
      pulse.setValue(0);
    };
  }, [visible, pulse]);

  if (!visible) return null;

  const barWidth = Math.min(width - 24, 360);

  const boxW = expand.interpolate({ inputRange: [0, 1], outputRange: [38, barWidth] });
  const boxR = expand.interpolate({ inputRange: [0, 1], outputRange: [12, 26] });
  const innerOpacity = expand.interpolate({ inputRange: [0, 0.6, 1], outputRange: [0, 0, 1] });

  const bg = cancelling ? '#DC2626' : colors.primary;

  return (
    <Animated.View
      style={[
        styles.bar,
        {
          width: boxW,
          borderRadius: boxR,
          backgroundColor: bg,
        },
      ]}
    >
      <Animated.View style={[styles.inner, { opacity: innerOpacity }]}>
        <View style={[styles.dot, transcribing && styles.dotIdle]} />
        <View style={styles.wave}>
          {Array.from({ length: BARS }, (_, i) => {
            const h = pulse.interpolate({
              inputRange: [0, 0.25, 0.5, 0.75, 1],
              outputRange: [5, 6 + ((i * 7) % 15), 6 + ((i * 11) % 9), 6 + ((i * 5) % 13), 5],
            });
            return <Animated.View key={i} style={[styles.barItem, { height: h }]} />;
          })}
        </View>
        <Text style={styles.time}>{transcribing ? '识别中' : `${seconds.toFixed(1)}"`}</Text>
      </Animated.View>

      <Animated.Text style={[styles.hint, { opacity: innerOpacity }]} pointerEvents="none">
        {cancelling ? '松开取消' : '松开发送 · 上滑取消'}
      </Animated.Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    right: 12,
    bottom: 12,
    height: 56,
    justifyContent: 'center',
    overflow: 'hidden',
    ...Platform.select({
      ios: {
        shadowColor: colors.primary,
        shadowOpacity: 0.28,
        shadowRadius: 14,
        shadowOffset: { width: 0, height: 4 },
      },
      android: { elevation: 6 },
      default: { boxShadow: '0 6px 18px rgba(79,70,229,0.28)' } as object,
    }),
  },
  inner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
  },
  dot: { width: 7, height: 7, borderRadius: 7, backgroundColor: '#FCA5A5' },
  dotIdle: { backgroundColor: '#FDE68A' },
  wave: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 3, height: 24 },
  barItem: { width: 3, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.88)' },
  time: {
    fontSize: 11.5,
    color: 'rgba(255,255,255,0.92)',
    fontVariant: ['tabular-nums'],
    width: 46,
    textAlign: 'right',
  },
  hint: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 2,
    fontSize: 8.5,
    color: 'rgba(255,255,255,0.65)',
    textAlign: 'center',
  },
});
