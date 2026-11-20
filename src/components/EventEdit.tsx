import dayjs from 'dayjs';
import { useEffect, useRef, useState } from 'react';

import { normalizeTime } from '../lib/date';
import { DateTimeButton, InlineScroller } from './DateTimeField';
import {
  Animated,
  Easing,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, motion, radius, spacing, typography } from '../theme/tokens';
import type { EventKind, ScheduleEvent } from '../types';

const KINDS: Array<{ key: EventKind; label: string; color: string }> = [
  { key: 'class', label: '课程', color: '#DBEAFE' },
  { key: 'arrangement', label: '安排', color: '#BAE6FD' },
  { key: 'exam', label: '考试', color: '#FECACA' },
  { key: 'deadline', label: '截止', color: '#FDE68A' },
  { key: 'other', label: '其它', color: '#E5E7EB' },
];

interface Props {
  /** 为 null 时不显示 */
  event: ScheduleEvent | null;
  onClose: () => void;
  onSave: (patch: Partial<ScheduleEvent>) => void;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^\d{1,2}:\d{2}$/;

/**
 * 编辑已有日程。
 *
 * 只改「内容」：标题、日期、时间、地点、类型。
 * 保存时把 locked 置为 true —— 这是 data-model 里的约定：
 * 用户手动改过的事件，自动排程不许再动它。
 */
export default function EventEdit({ event, onClose, onSave }: Props) {
  const insets = useSafeAreaInsets();
  const slide = useRef(new Animated.Value(0)).current;
  const [mounted, setMounted] = useState(!!event);

  const [title, setTitle] = useState('');
  const [date, setDate] = useState('');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [openField, setOpenField] = useState<'date' | 'start' | 'end' | null>(null);
  const [place, setPlace] = useState('');
  const [kind, setKind] = useState<EventKind>('arrangement');
  const [err, setErr] = useState('');

  const visible = !!event;

  useEffect(() => {
    if (event) {
      setMounted(true);
      setTitle(event.title);
      setDate(event.date);
      setStart(event.startTime ?? '');
      setEnd(event.endTime ?? '');
      setPlace(event.location ?? '');
      setKind(event.kind);
      setErr('');
    }
    const c = visible ? motion.enter : motion.exit;
    Animated.timing(slide, {
      toValue: visible ? 1 : 0,
      duration: visible ? motion.durEnter : motion.durExit,
      easing: Easing.bezier(c[0], c[1], c[2], c[3]),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished && !visible) setMounted(false);
    });
  }, [event, visible, slide]);

  if (!mounted) return null;

  const translateY = slide.interpolate({ inputRange: [0, 1], outputRange: [320, 0] });
  const isDeadline = kind === 'deadline';

  const submit = () => {
    const t = title.trim();
    if (!t) {
      setErr('标题不能为空');
      return;
    }
    if (!DATE_RE.test(date.trim()) || !dayjs(date.trim()).isValid()) {
      setErr('日期要写成 2026-11-20 这样');
      return;
    }
    const s = start.trim();
    if (s && !TIME_RE.test(s)) {
      setErr('开始时间要写成 09:30 这样');
      return;
    }
    const e = end.trim();
    if (!isDeadline && e && !TIME_RE.test(e)) {
      setErr('结束时间要写成 10:30 这样');
      return;
    }

    onSave({
      title: t,
      date: date.trim(),
      startTime: normalizeTime(s) || undefined,
      endTime: isDeadline ? undefined : normalizeTime(e) || undefined,
      location: place.trim() || undefined,
      kind,
      locked: true,
    });
  };

  return (
    <Modal transparent animationType="none" visible={mounted} onRequestClose={onClose}>
      <View style={styles.fill}>
        <Animated.View style={[styles.scrim, { opacity: slide }]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        </Animated.View>

        <Animated.View
          style={[
            styles.sheet,
            { paddingBottom: insets.bottom + spacing.lg, transform: [{ translateY }] },
          ]}
        >
          <View style={styles.grab} />
          <Text style={styles.headTitle}>编辑日程</Text>

          <ScrollView
            style={{ alignSelf: 'stretch' }}
            contentContainerStyle={styles.body}
            keyboardShouldPersistTaps="handled"
          >
            <View style={styles.field}>
              <Text style={styles.label}>标题</Text>
              <TextInput
                style={styles.input}
                value={title}
                onChangeText={setTitle}
                placeholder="要做什么"
                placeholderTextColor="#BEBECB"
              />
            </View>

            <View style={styles.row}>
              <DateTimeButton
                label="日期"
                value={date}
                width={110}
                active={openField === 'date'}
                onPress={() => setOpenField(openField === 'date' ? null : 'date')}
              />
              <DateTimeButton
                label={isDeadline ? '截止' : '开始'}
                value={start}
                width={80}
                active={openField === 'start'}
                onPress={() => setOpenField(openField === 'start' ? null : 'start')}
              />
              {isDeadline ? null : (
                <DateTimeButton
                  label="结束"
                  value={end}
                  width={78}
                  active={openField === 'end'}
                  onPress={() => setOpenField(openField === 'end' ? null : 'end')}
                />
              )}
            </View>

            {openField ? (
              <InlineScroller
                mode={openField === 'date' ? 'date' : 'time'}
                value={openField === 'date' ? date : openField === 'start' ? start : end}
                onChange={
                  openField === 'date' ? setDate : openField === 'start' ? setStart : setEnd
                }
              />
            ) : null}

            <View style={styles.field}>
              <Text style={styles.label}>地点</Text>
              <TextInput
                style={styles.input}
                value={place}
                onChangeText={setPlace}
                placeholder="可选"
                placeholderTextColor="#BEBECB"
              />
            </View>

            <View style={styles.kinds}>
              {KINDS.map((k) => {
                const on = kind === k.key;
                return (
                  <Pressable
                    key={k.key}
                    onPress={() => setKind(k.key)}
                    style={({ pressed }) => [
                      styles.kind,
                      on && styles.kindOn,
                      pressed && { opacity: 0.7 },
                    ]}
                  >
                    <View style={[styles.kindDot, { backgroundColor: k.color }]} />
                    <Text style={[styles.kindText, on && styles.kindTextOn]}>{k.label}</Text>
                  </Pressable>
                );
              })}
            </View>

            {err ? <Text style={styles.err}>{err}</Text> : null}
          </ScrollView>

          <View style={styles.actions}>
            <Pressable
              onPress={onClose}
              style={({ pressed }) => [styles.ghost, pressed && { opacity: 0.7 }]}
            >
              <Text style={styles.ghostText}>取消</Text>
            </Pressable>
            <Pressable
              onPress={submit}
              style={({ pressed }) => [styles.primary, pressed && { opacity: 0.85 }]}
            >
              <Text style={styles.primaryText}>保存</Text>
            </Pressable>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, justifyContent: 'flex-end' },
  scrim: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.scrim,
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    paddingTop: 10,
    maxHeight: '86%',
  },
  grab: { width: 36, height: 4, borderRadius: 9, backgroundColor: '#DEDEE8', alignSelf: 'center' },
  headTitle: {
    ...typography.cardTitle,
    color: colors.onSurface,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
  },
  body: { padding: spacing.lg, gap: spacing.md },
  field: { gap: 4 },
  label: { ...typography.meta, color: colors.onSurface3 },
  row: { flexDirection: 'row', gap: spacing.sm },
  input: {
    height: 40,
    borderRadius: radius.md,
    backgroundColor: colors.surface2,
    paddingHorizontal: spacing.md,
    fontSize: 14,
    color: colors.onSurface,
  },
  kinds: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  kind: {
    height: 32,
    paddingHorizontal: 12,
    flexDirection: 'row',
    gap: 6,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.outline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  kindOn: { backgroundColor: colors.primaryContainer, borderColor: 'transparent' },
  kindDot: { width: 7, height: 7, borderRadius: 7 },
  kindText: { fontSize: 13, color: colors.onSurface2 },
  kindTextOn: { color: colors.onPrimaryContainer, fontWeight: '600' },
  err: { ...typography.caption, color: colors.danger },
  actions: { flexDirection: 'row', gap: spacing.sm, paddingHorizontal: spacing.lg },
  ghost: {
    flex: 1,
    height: 46,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.outline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ghostText: { fontSize: 15, color: colors.onSurface2 },
  primary: {
    flex: 2,
    height: 46,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryText: { color: '#fff', fontSize: 15, fontWeight: '600' },
});
