import dayjs from 'dayjs';
import { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import type { Draft } from '../lib/fallback';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, eventColors, motion, radius, spacing } from '../theme/tokens';

interface Props {
  visible: boolean;
  drafts: Draft[];
  onClose: () => void;
  /** 确认后把这批写进 store */
  onConfirm: (kept: Draft[]) => void;
  /** 单条删除 */
  onRemove: (index: number) => void;
  /** 单条编辑：先改再确认 */
  onEdit: (index: number) => void;
}

const DOT: Record<string, string> = {
  exam: eventColors.exam.bg,
  deadline: eventColors.deadline.bg,
  arrangement: eventColors.meeting.bg,
  class: eventColors.course[0].bg,
  planned: eventColors.planned.bg,
  other: eventColors.other.bg,
};

/**
 * 结果确认面板。
 * 只做三件事：看、删、确认。编辑放到下一版（点卡片进详情）。
 */
export default function ResultSheet({ visible, drafts, onClose, onConfirm, onRemove, onEdit }: Props) {
  const insets = useSafeAreaInsets();
  const slide = useRef(new Animated.Value(0)).current;
  /** 退场播完再卸载 */
  const [mounted, setMounted] = useState(visible);

  useEffect(() => {
    if (visible) setMounted(true);
    const c = visible ? motion.enter : motion.exit;
    Animated.timing(slide, {
      toValue: visible ? 1 : 0,
      duration: visible ? motion.durEnter : motion.durExit,
      easing: Easing.bezier(c[0], c[1], c[2], c[3]),
      useNativeDriver: Platform.OS !== 'web',
    }).start(({ finished }) => {
      if (finished && !visible) setMounted(false);
    });
  }, [visible, slide]);

  if (!mounted) return null;

  const translateY = slide.interpolate({ inputRange: [0, 1], outputRange: [420, 0] });

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <Animated.View style={[styles.scrim, { opacity: slide }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
      </Animated.View>
      <Animated.View style={[styles.sheet, { transform: [{ translateY }] }]}>
        <View style={styles.grab} />
        <View style={styles.head}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>识别到 {drafts.length} 条</Text>
            <Text style={styles.sub}>确认后加入日程，不需要的可以删掉</Text>
          </View>
          <Pressable
            onPress={onClose}
            style={({ pressed }) => [styles.close, pressed && { opacity: 0.6 }]}
            hitSlop={8}
          >
            <Text style={styles.closeIcon}>×</Text>
          </Pressable>
        </View>

        <ScrollView style={styles.list} contentContainerStyle={{ paddingBottom: 8 }}>
          {drafts.map((d, i) => (
            <View key={`${d.title}-${i}`} style={styles.card}>
              <View style={styles.cardHead}>
                <View style={[styles.dot, { backgroundColor: DOT[d.kind] ?? DOT.other }]} />
                <Text style={styles.cardTitle} numberOfLines={1}>
                  {d.title}
                </Text>
                <Text style={styles.conf}>{Math.round(d.confidence * 100)}%</Text>
                <Pressable
                  onPress={() => onEdit(i)}
                  hitSlop={8}
                  style={({ pressed }) => [styles.del, pressed && { opacity: 0.5 }]}
                >
                  <Text style={styles.delIcon}>编辑</Text>
                </Pressable>
                <Pressable
                  onPress={() => onRemove(i)}
                  hitSlop={8}
                  style={({ pressed }) => [styles.del, pressed && { opacity: 0.5 }]}
                >
                  <Text style={styles.delIcon}>删除</Text>
                </Pressable>
              </View>

              <Text style={styles.meta}>
                {dayjs(d.date).format('M/D')}
                {d.startTime ? ` ${d.startTime}` : ''}
                {d.endTime ? `–${d.endTime}` : ''}
                {d.location ? ` · ${d.location}` : ''}
              </Text>

              <Text style={styles.orig} numberOfLines={2}>
                {d.sourceText}
              </Text>
            </View>
          ))}
        </ScrollView>

        <View style={[styles.bottom, { paddingBottom: insets.bottom + 16 }]}>
          <Pressable
            onPress={() => onConfirm(drafts)}
            style={({ pressed }) => [styles.primary, pressed && styles.primaryPressed]}
          >
            <Text style={styles.primaryText}>全部加入日程</Text>
          </Pressable>
        </View>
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
    height: '58%',
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    paddingTop: 10,
    ...Platform.select({
      ios: {
        shadowColor: '#141428',
        shadowOpacity: 0.18,
        shadowRadius: 40,
        shadowOffset: { width: 0, height: -12 },
      },
      android: { elevation: 20 },
      default: { boxShadow: '0 -12px 40px rgba(20,20,40,0.18)' } as object,
    }),
  },
  grab: { width: 36, height: 4, borderRadius: 9, backgroundColor: '#DEDEE8', alignSelf: 'center' },
  head: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
  },
  title: { fontSize: 17, fontWeight: '600', color: colors.onSurface },
  sub: { fontSize: 11.5, color: colors.onSurface3, marginTop: 2 },
  close: {
    width: 28,
    height: 28,
    borderRadius: 99,
    backgroundColor: colors.surface3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeIcon: { fontSize: 16, color: colors.onSurface2, lineHeight: 18 },

  list: { flex: 1, paddingHorizontal: spacing.lg },

  card: {
    borderWidth: 1,
    borderColor: '#EFEFF6',
    borderRadius: 16,
    padding: spacing.md,
    marginBottom: 9,
  },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 7, height: 7, borderRadius: 7 },
  cardTitle: { flex: 1, fontSize: 14, fontWeight: '600', color: colors.onSurface },
  conf: {
    fontSize: 10,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 99,
    backgroundColor: '#ECFDF5',
    color: '#047857',
    overflow: 'hidden',
  },
  del: { paddingHorizontal: 4 },
  delIcon: { fontSize: 10.5, color: '#C25B5B' },

  meta: { fontSize: 12, color: colors.onSurface2, marginTop: 4 },
  orig: {
    fontSize: 10.5,
    color: '#B0B0BC',
    marginTop: 6,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: '#F4F4F9',
    lineHeight: 15,
  },

  bottom: { paddingHorizontal: spacing.lg, paddingTop: 6, paddingBottom: 26 },
  primary: {
    height: 44,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryPressed: { backgroundColor: colors.primaryDim, transform: [{ scale: 0.99 }] },
  primaryText: { color: '#fff', fontSize: 14, fontWeight: '600' },
});
