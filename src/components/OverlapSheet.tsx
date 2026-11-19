import dayjs from 'dayjs';
import { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, eventColors, motion, radius, spacing } from '../theme/tokens';
import type { ScheduleEvent } from '../types';

const KIND_COLOR: Record<string, string> = {
  class: eventColors.course[0].bg,
  exam: eventColors.exam.bg,
  deadline: eventColors.deadline.bg,
  arrangement: eventColors.meeting.bg,
  planned: eventColors.planned.bg,
  other: eventColors.other.bg,
};

interface Props {
  items: ScheduleEvent[];
  onClose: () => void;
  onPick: (e: ScheduleEvent) => void;
}

/**
 * 同一时间段完全重叠的日程。
 * 网格里只能画一个格子，所以这里一次性把它们列出来，点任意一条进详情。
 */
export default function OverlapSheet({ items, onClose, onPick }: Props) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const visible = items.length > 0;
  const slide = useRef(new Animated.Value(0)).current;
  const [mounted, setMounted] = useState(visible);

  useEffect(() => {
    if (visible) setMounted(true);
    const c = visible ? motion.enter : motion.exit;
    Animated.timing(slide, {
      toValue: visible ? 1 : 0,
      duration: visible ? motion.durEnter : motion.durExit,
      easing: Easing.bezier(c[0], c[1], c[2], c[3]),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished && !visible) setMounted(false);
    });
  }, [visible, slide]);

  if (!mounted) return null;

  const translateY = slide.interpolate({ inputRange: [0, 1], outputRange: [320, 0] });
  const first = items[0];

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <Animated.View style={[styles.scrim, { opacity: slide }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
      </Animated.View>

      <Animated.View
        style={[
          styles.sheet,
          {
            maxHeight: height * 0.5,
            paddingBottom: insets.bottom + spacing.lg,
            transform: [{ translateY }],
          },
        ]}
      >
        <View style={styles.grab} />
        <View style={styles.head}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>这段时间有 {items.length} 条日程</Text>
            <Text style={styles.sub}>
              {first ? `${dayjs(first.date).format('M月D日')}　` : ''}
              {first?.startTime ?? ''}
              {first?.endTime ? `–${first.endTime}` : ''}
            </Text>
          </View>
          <Pressable onPress={onClose} hitSlop={8} style={({ pressed }) => [pressed && { opacity: 0.6 }]}>
            <Text style={styles.closeIcon}>×</Text>
          </Pressable>
        </View>

        <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: spacing.lg }}>
          {items.map((e) => (
            <Pressable
              key={e.id}
              onPress={() => onPick(e)}
              style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}
            >
              <View style={[styles.dot, { backgroundColor: KIND_COLOR[e.kind] ?? KIND_COLOR.other }]} />
              <View style={{ flex: 1 }}>
                <Text style={styles.rowTitle} numberOfLines={1}>
                  {e.title}
                </Text>
                <Text style={styles.rowMeta} numberOfLines={1}>
                  {e.location ? `${e.location} · ` : ''}
                  {e.sourceText ?? ''}
                </Text>
              </View>
              <Text style={styles.chev}>›</Text>
            </Pressable>
          ))}
        </ScrollView>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  scrim: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.scrim,
  },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    paddingTop: 10,
  },
  grab: { width: 36, height: 4, borderRadius: 9, backgroundColor: '#DEDEE8', alignSelf: 'center' },
  head: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
  },
  title: { fontSize: 16, fontWeight: '600', color: colors.onSurface },
  sub: { fontSize: 11.5, color: colors.onSurface3, marginTop: 2 },
  closeIcon: { fontSize: 20, color: colors.onSurface2, paddingHorizontal: 4 },

  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 11,
    borderTopWidth: 1,
    borderTopColor: '#F2F2F8',
  },
  dot: { width: 8, height: 8, borderRadius: 8 },
  rowTitle: { fontSize: 14, fontWeight: '600', color: colors.onSurface },
  rowMeta: { fontSize: 11, color: colors.onSurface3, marginTop: 2 },
  chev: { fontSize: 18, color: colors.onSurface3 },
});
