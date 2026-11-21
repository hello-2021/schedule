import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, typography } from '../theme/tokens';

/**
 * 搜索建议轮播。
 *
 * 这些是「用户可能想问的话」，不是热词 —— 所以按句子写，和语音说出来的语感一致。
 * 随机顺序、不立刻重复同一条，读起来才不像广告轮播。
 */
const SUGGESTIONS = [
  '今晚有什么安排',
  '这周有哪些截止',
  '下周的物理实验',
  '最近要考试吗',
  '明天上午有课吗',
  '这周忙不忙',
  '什么时候交高数作业',
  '找一个组会',
];

const HOLD_MS = 3600;
const FADE_OUT_MS = 140;
const FADE_IN_MS = 240;

function nextIndex(cur: number): number {
  if (SUGGESTIONS.length <= 1) return 0;
  let n = cur;
  while (n === cur) n = Math.floor(Math.random() * SUGGESTIONS.length);
  return n;
}

export default function SearchHint({ onPick }: { onPick?: (text: string) => void }) {
  const [index, setIndex] = useState(() => Math.floor(Math.random() * SUGGESTIONS.length));
  const fade = useRef(new Animated.Value(1)).current;
  const shift = useRef(new Animated.Value(0)).current;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const tick = () => {
      // 先淡淡地退场（微微上移），再换成下一条，从下方微微升起
      Animated.parallel([
        Animated.timing(fade, {
          toValue: 0,
          duration: FADE_OUT_MS,
          useNativeDriver: Platform.OS !== 'web',
        }),
        Animated.timing(shift, {
          toValue: -8,
          duration: FADE_OUT_MS,
          useNativeDriver: Platform.OS !== 'web',
        }),
      ]).start(({ finished }) => {
        if (!finished) return;
        setIndex((cur) => nextIndex(cur));
        shift.setValue(8);
        Animated.parallel([
          Animated.timing(fade, {
            toValue: 1,
            duration: FADE_IN_MS,
            easing: Easing.bezier(0.32, 0.72, 0.24, 1),
            useNativeDriver: Platform.OS !== 'web',
          }),
          Animated.timing(shift, {
            toValue: 0,
            duration: FADE_IN_MS,
            easing: Easing.bezier(0.32, 0.72, 0.24, 1),
            useNativeDriver: Platform.OS !== 'web',
          }),
        ]).start();
        timer.current = setTimeout(tick, HOLD_MS);
      });
    };

    timer.current = setTimeout(tick, HOLD_MS);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <View style={styles.wrap} pointerEvents={onPick ? 'auto' : 'none'}>
      <Text style={styles.label}>试着问</Text>
      <Pressable onPress={() => onPick?.(SUGGESTIONS[index])} hitSlop={8}>
        <Animated.View
          style={{ opacity: fade, transform: [{ translateY: shift }] }}
        >
          <Text style={styles.text} numberOfLines={1}>
            {SUGGESTIONS[index]}
          </Text>
        </Animated.View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', gap: 6 },
  label: { ...typography.caption, fontSize: 10.5, color: '#b9b9c6', letterSpacing: 0.4 },
  text: {
    ...typography.body,
    fontSize: 15,
    color: colors.onSurface2,
    letterSpacing: 0.2,
  },
});
