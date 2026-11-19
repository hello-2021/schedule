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

import ConfirmModal from './ConfirmModal';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, eventColors, motion, radius, spacing, typography } from '../theme/tokens';
import type { EventKind, EventSource, ScheduleEvent } from '../types';

interface Props {
  /** 为 null 时不显示；从有到无会先播退场动画再卸载 */
  event: ScheduleEvent | null;
  onClose: () => void;
  onDelete: (id: string) => void;
  onEdit: (e: ScheduleEvent) => void;
}

const SOURCE_LABEL: Record<EventSource, string> = {
  manual: '手动添加',
  voice: '语音添加',
  image: '截图识别',
  chat: '一句话生成',
  'course-import': '课表导入',
  'auto-plan': '自动排期',
};

const KIND_LABEL: Record<EventKind, string> = {
  class: '课程',
  exam: '考试',
  deadline: '截止',
  arrangement: '安排',
  planned: '计划',
  other: '其它',
};

function kindColor(kind: EventKind) {
  switch (kind) {
    case 'exam':
      return eventColors.exam;
    case 'deadline':
      return eventColors.deadline;
    case 'arrangement':
      return eventColors.meeting;
    case 'planned':
      return eventColors.planned;
    case 'class':
      return eventColors.course[0];
    default:
      return eventColors.other;
  }
}

/**
 * 日程详情。
 *
 * 关闭动画的关键：不能因为 event 变 null 就直接 return null，
 * 那样组件被卸载，退场动画根本没机会播。
 * 所以内部维护 mounted + shown：event 变 null 时先播动画，播完再卸载。
 */
export default function EventDetail({ event, onClose, onDelete, onEdit }: Props) {
  const insets = useSafeAreaInsets();
  const slide = useRef(new Animated.Value(0)).current;
  const [mounted, setMounted] = useState(false);
  const [shown, setShown] = useState<ScheduleEvent | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  useEffect(() => {
    if (event) {
      setShown(event);
      setMounted(true);
      Animated.timing(slide, {
        toValue: 1,
        duration: motion.durEnter,
        easing: Easing.bezier(...motion.enter),
        useNativeDriver: Platform.OS !== 'web',
      }).start();
      return;
    }

    // 退场：播完再卸载
    Animated.timing(slide, {
      toValue: 0,
      duration: motion.durExit,
      easing: Easing.bezier(...motion.exit),
      useNativeDriver: Platform.OS !== 'web',
    }).start(() => {
      setMounted(false);
      setShown(null);
    });
  }, [event, slide]);

  if (!mounted || !shown) return null;

  const translateY = slide.interpolate({ inputRange: [0, 1], outputRange: [360, 0] });
  const scrimOpacity = slide.interpolate({ inputRange: [0, 1], outputRange: [0, 1] });
  const c = kindColor(shown.kind);
  const day = dayjs(shown.date);

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <Animated.View style={[styles.scrimWrap, { opacity: scrimOpacity }]}>
        <Pressable style={styles.scrim} onPress={onClose} />
      </Animated.View>

      <Animated.View style={[styles.sheet, { transform: [{ translateY }] }]}>
        <View style={styles.grab} />

        <View style={styles.head}>
          <View style={[styles.bar, { backgroundColor: c.bg }]} />
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>{shown.title}</Text>
            <Text style={styles.sub}>
              {KIND_LABEL[shown.kind]} · {SOURCE_LABEL[shown.source]}
            </Text>
          </View>
          <Pressable
            onPress={onClose}
            hitSlop={8}
            style={({ pressed }) => [styles.close, pressed && { opacity: 0.6 }]}
          >
            <Text style={styles.closeIcon}>×</Text>
          </Pressable>
        </View>

        <ScrollView style={styles.body} contentContainerStyle={{ paddingBottom: 12 }}>
          <View style={styles.row}>
            <Text style={styles.k}>时间</Text>
            <Text style={styles.v}>
              {day.format('M月D日')}
              {shown.startTime ? `　${shown.startTime}` : ''}
              {shown.endTime ? `–${shown.endTime}` : ''}
            </Text>
          </View>

          {shown.location ? (
            <View style={styles.row}>
              <Text style={styles.k}>地点</Text>
              <Text style={styles.v}>{shown.location}</Text>
            </View>
          ) : null}

          <View style={styles.row}>
            <Text style={styles.k}>置信度</Text>
            <Text style={styles.v}>{Math.round(shown.confidence * 100)}%</Text>
          </View>

          {shown.sourceText ? (
            <View style={styles.origBox}>
              <Text style={styles.origLabel}>来源原文</Text>
              <Text style={styles.origText}>{shown.sourceText}</Text>
            </View>
          ) : null}
        </ScrollView>

        <View style={[styles.bottom, { paddingBottom: insets.bottom + 12 }]}>
          <View style={styles.actions}>
            <Pressable
              onPress={() => onEdit(shown)}
              style={({ pressed }) => [styles.edit, pressed && { opacity: 0.75 }]}
            >
              <Text style={styles.editText}>编辑</Text>
            </Pressable>
            <Pressable
              onPress={() => setConfirmOpen(true)}
              style={({ pressed }) => [styles.danger, pressed && styles.dangerPressed]}
            >
              <Text style={styles.dangerText}>删除这条</Text>
            </Pressable>
          </View>
        </View>
      </Animated.View>

      <ConfirmModal
        visible={confirmOpen}
        title="删除这条日程？"
        message={shown.title}
        confirmText="删除"
        danger
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => {
          setConfirmOpen(false);
          onDelete(shown.id);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  scrimWrap: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  scrim: { flex: 1, backgroundColor: colors.scrim },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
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
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
  },
  bar: { width: 4, height: 30, borderRadius: 2 },
  title: { fontSize: 17, fontWeight: '600', color: colors.onSurface },
  sub: { ...typography.meta, color: colors.onSurface3, marginTop: 3 },
  close: {
    width: 28,
    height: 28,
    borderRadius: 99,
    backgroundColor: colors.surface3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeIcon: { fontSize: 16, color: colors.onSurface2, lineHeight: 18 },

  body: { maxHeight: 260, paddingHorizontal: spacing.lg },
  row: {
    flexDirection: 'row',
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: '#F4F4F9',
  },
  k: { width: 56, ...typography.label, color: colors.onSurface3 },
  v: { flex: 1, ...typography.body, color: colors.onSurface },

  origBox: {
    marginTop: spacing.md,
    backgroundColor: colors.surface2,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  origLabel: { ...typography.meta, color: colors.onSurface3, marginBottom: 4 },
  origText: { ...typography.caption, color: colors.onSurface2, lineHeight: 18 },

  bottom: { paddingHorizontal: spacing.lg, paddingTop: 8, paddingBottom: 26 },
  actions: { flexDirection: 'row', gap: spacing.sm },
  edit: {
    width: 88,
    height: 42,
    borderRadius: radius.md,
    backgroundColor: colors.primaryContainer,
    alignItems: 'center',
    justifyContent: 'center',
  },
  editText: { fontSize: 14, color: colors.onPrimaryContainer, fontWeight: '600' },
  danger: {
    flex: 1,
    height: 42,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: '#F3C9C9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dangerPressed: { backgroundColor: '#FEF2F2' },
  dangerText: { fontSize: 14, color: '#B91C1C' },
});
