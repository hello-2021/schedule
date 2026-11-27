import dayjs from 'dayjs';
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { TurnChanges } from '../lib/actions';
import { colors, motion, spacing, typography } from '../theme/tokens';
import type { ScheduleEvent } from '../types';

/**
 * 修改 / 删除的确认卡片。
 *
 * 为什么一定要确认：这两种操作会**改动已有数据**，语音识别错一个词就可能删错。
 * 所以卡片必须把「要动哪一条、把它改成什么」写清楚，默认按钮是取消。
 */

interface Props {
  visible: boolean;
  intent: 'edit' | 'delete';
  event: ScheduleEvent | null;
  changes: TurnChanges;
  onCancel: () => void;
  onConfirm: () => void;
  /** 修改时：打开手动编辑，用户可以自己再调字段 */
  onEdit: () => void;
}

const FIELD_LABEL: Record<keyof TurnChanges, string> = {
  title: '标题',
  date: '日期',
  startTime: '开始',
  endTime: '结束',
  location: '地点',
  kind: '类型',
};

function before(event: ScheduleEvent, key: keyof TurnChanges): string {
  const v = event[key];
  if (key === 'date' && v) return dayjs(String(v)).format('MM/DD');
  return v ? String(v) : '—';
}

export default function ActionConfirm({
  visible,
  intent,
  event,
  changes,
  onCancel,
  onConfirm,
  onEdit,
}: Props) {
  const insets = useSafeAreaInsets();
  const slide = useRef(new Animated.Value(0)).current;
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

  if (!mounted || !event) return null;

  const isDelete = intent === 'delete';
  const fields = Object.keys(changes) as Array<keyof TurnChanges>;

  return (
    <View style={styles.overlay}>
      <Pressable style={styles.backdrop} onPress={onCancel} />
      <Animated.View
        style={[
          styles.sheet,
          {
            paddingBottom: insets.bottom + spacing.lg,
            transform: [
              { translateY: slide.interpolate({ inputRange: [0, 1], outputRange: [320, 0] }) },
            ],
            opacity: slide,
          },
        ]}
      >
        <View style={styles.handle} />
        <Text style={styles.title}>{isDelete ? '要删除这条日程吗？' : '要这样修改吗？'}</Text>
        <Text style={styles.subtitle}>
          {isDelete ? '删除后无法撤销' : '确认后立即生效'}
        </Text>

        <View style={styles.card}>
          <View style={styles.cardHead}>
            <Text style={styles.cardTitle} numberOfLines={1}>
              {event.title}
            </Text>
            <Text style={styles.cardMeta}>
              {dayjs(event.date).format('MM/DD')} {event.startTime ?? ''}
              {event.endTime ? `–${event.endTime}` : ''}
            </Text>
          </View>
          {event.location ? <Text style={styles.cardMeta}>{event.location}</Text> : null}
        </View>

        {!isDelete && fields.length > 0 ? (
          <View style={styles.diff}>
            {fields.map((k) => (
              <View key={k} style={styles.diffRow}>
                <Text style={styles.diffLabel}>{FIELD_LABEL[k]}</Text>
                <Text style={styles.diffOld}>{before(event, k)}</Text>
                <Text style={styles.diffArrow}>→</Text>
                <Text style={styles.diffNew}>
                  {k === 'date' ? dayjs(String(changes[k])).format('MM/DD') : String(changes[k] ?? '—')}
                </Text>
              </View>
            ))}
          </View>
        ) : null}

        <View style={styles.actions}>
          <Pressable
            onPress={onCancel}
            style={({ pressed }) => [styles.btn, pressed && { opacity: 0.7 }]}
          >
            <Text style={styles.btnText}>取消</Text>
          </Pressable>
          {!isDelete ? (
            <Pressable
              onPress={onEdit}
              style={({ pressed }) => [styles.btn, pressed && { opacity: 0.7 }]}
            >
              <Text style={styles.btnText}>编辑</Text>
            </Pressable>
          ) : null}
          <Pressable
            onPress={onConfirm}
            style={({ pressed }) => [
              styles.btn,
              styles.btnPrimary,
              isDelete && styles.btnDanger,
              pressed && { opacity: 0.85 },
            ]}
          >
            <Text style={[styles.btnText, styles.btnTextPrimary]}>
              {isDelete ? '删除' : '确认修改'}
            </Text>
          </Pressable>
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    justifyContent: 'flex-end',
  },
  backdrop: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    backgroundColor: 'rgba(16,16,24,0.28)',
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
  },
  handle: {
    width: 36,
    height: 4,
    borderRadius: 4,
    backgroundColor: colors.outline,
    alignSelf: 'center',
    marginBottom: spacing.md,
  },
  title: { ...typography.cardTitle, fontSize: 17, color: colors.onSurface },
  subtitle: { ...typography.caption, fontSize: 11.5, color: colors.onSurface2, marginTop: 2 },

  card: {
    marginTop: spacing.md,
    backgroundColor: '#F7F7FC',
    borderRadius: 10,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    gap: 2,
  },
  cardHead: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  cardTitle: { ...typography.body, fontSize: 14, fontWeight: '600', color: colors.onSurface },
  cardMeta: { ...typography.caption, fontSize: 11, color: colors.onSurface2 },

  diff: { marginTop: spacing.md, gap: 6 },
  diffRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  diffLabel: { ...typography.caption, fontSize: 11, color: colors.onSurface2, width: 34 },
  diffOld: { ...typography.caption, fontSize: 12, color: '#9a9aac', textDecorationLine: 'line-through' },
  diffArrow: { ...typography.caption, fontSize: 11, color: colors.onSurface2 },
  diffNew: { ...typography.body, fontSize: 13, color: colors.primary, fontWeight: '600' },

  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.lg },
  btn: {
    flex: 1,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface2,
  },
  btnPrimary: { backgroundColor: colors.primary },
  btnDanger: { backgroundColor: colors.danger },
  btnText: { ...typography.body, fontSize: 14, color: colors.onSurface },
  btnTextPrimary: { color: '#fff', fontWeight: '600' },
});
