import dayjs from 'dayjs';
import { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, radius, spacing, typography } from '../theme/tokens';
import type { EventKind } from '../types';

const KINDS: Array<{ key: EventKind; label: string; color: string }> = [
  { key: 'arrangement', label: '安排', color: '#BAE6FD' },
  { key: 'exam', label: '考试', color: '#FECACA' },
  { key: 'deadline', label: '截止', color: '#FDE68A' },
  { key: 'other', label: '其它', color: '#E5E7EB' },
];

export interface DraftEvent {
  title: string;
  date: string;
  startTime?: string;
  endTime?: string;
  location?: string;
  kind: EventKind;
}

interface Props {
  visible: boolean;
  onClose: () => void;
  onSave: (d: DraftEvent) => void;
  /** 从截图识别：交给父组件选图 + 解析 */
  onPickImage?: () => void;
  /** 用一句话生成：交给父组件弹输入框 */
  onChat?: () => void;
}

export default function AddCard({ visible, onClose, onSave, onPickImage, onChat }: Props) {
  const insets = useSafeAreaInsets();
  const slide = useRef(new Animated.Value(0)).current;
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(dayjs().format('YYYY-MM-DD'));
  const [start, setStart] = useState('09:00');
  const [end, setEnd] = useState('10:00');
  const [place, setPlace] = useState('');
  const [kind, setKind] = useState<EventKind>('arrangement');

  useEffect(() => {
    if (visible) {
      Animated.timing(slide, {
        toValue: 1,
        duration: 280,
        easing: Easing.bezier(0.65, 0, 0.35, 1),
        useNativeDriver: Platform.OS !== 'web',
      }).start();
    } else {
      slide.setValue(0);
    }
  }, [visible, slide]);

  const translateY = slide.interpolate({ inputRange: [0, 1], outputRange: [28, 0] });
  const opacity = slide;

  const save = () => {
    const t = title.trim();
    if (!t) return;
    onSave({
      title: t,
      date,
      startTime: start || undefined,
      endTime: end || undefined,
      location: place.trim() || undefined,
      kind,
    });
    setTitle('');
    setPlace('');
  };

  if (!visible) return null;

  return (
    <Modal transparent animationType="none" visible={visible} onRequestClose={onClose}>
      <View style={styles.fill}>
        <Pressable style={styles.scrim} onPress={onClose} />
        {/* 键盘弹起时整张卡片上移，不会被输入法压住 */}
        <KeyboardAvoidingView
          style={styles.kav}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          pointerEvents="box-none"
        >
          <Animated.View
            style={[
              styles.wrap,
              {
                marginBottom: insets.bottom + 10,
                transform: [{ translateY }],
                opacity,
              },
            ]}
            pointerEvents="box-none"
          >
            <View style={styles.card}>
          <Text style={styles.title}>添加日程</Text>
          <Text style={styles.sub}>直接填，或让下面的入口帮你填</Text>

          <View style={styles.field}>
            <Text style={styles.label}>标题</Text>
            <TextInput
              style={styles.input}
              value={title}
              onChangeText={setTitle}
              placeholder="要做什么"
              placeholderTextColor="#BEBECB"
              autoFocus
            />
          </View>

          <View style={styles.row}>
            <View style={[styles.field, { flex: 1 }]}>
              <Text style={styles.label}>日期</Text>
              <TextInput
                style={styles.input}
                value={date}
                onChangeText={setDate}
                placeholder="2026-11-20"
                placeholderTextColor="#BEBECB"
              />
            </View>
            <View style={[styles.field, { width: 78 }]}>
              <Text style={styles.label}>开始</Text>
              <TextInput
                style={styles.input}
                value={start}
                onChangeText={setStart}
                placeholder="09:00"
                placeholderTextColor="#BEBECB"
              />
            </View>
            <View style={[styles.field, { width: 78 }]}>
              <Text style={styles.label}>结束</Text>
              <TextInput
                style={styles.input}
                value={end}
                onChangeText={setEnd}
                placeholder="10:00"
                placeholderTextColor="#BEBECB"
              />
            </View>
          </View>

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
                    pressed && styles.kindPressed,
                  ]}
                >
                  <View style={[styles.kindDot, { backgroundColor: k.color }]} />
                  <Text style={[styles.kindText, on && styles.kindTextOn]}>{k.label}</Text>
                </Pressable>
              );
            })}
          </View>

          {/* 两个辅助入口：都不用手填 */}
          <View style={styles.auxRow}>
            <Pressable
              onPress={onPickImage}
              style={({ pressed }) => [styles.aux, pressed && styles.auxPressed]}
            >
              <Text style={styles.auxIcon}>▣</Text>
              <Text style={styles.auxText}>图片识别</Text>
            </Pressable>
            <Pressable
              onPress={onChat}
              style={({ pressed }) => [styles.aux, pressed && styles.auxPressed]}
            >
              <Text style={styles.auxIcon}>◉</Text>
              <Text style={styles.auxText}>说一句话</Text>
            </Pressable>
          </View>

          <Pressable
            onPress={save}
            style={({ pressed }) => [styles.save, pressed && styles.savePressed]}
          >
            <Text style={styles.saveText}>保存</Text>
          </Pressable>
        </View>
          </Animated.View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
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
  fill: { flex: 1 },
  kav: { flex: 1, justifyContent: 'flex-end' },
  wrap: {
    alignItems: 'center',
    paddingHorizontal: 20,
  },
  card: {
    width: '100%',
    maxWidth: 340,
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.md,
    gap: spacing.sm,
    ...Platform.select({
      ios: {
        shadowColor: '#141428',
        shadowOpacity: 0.22,
        shadowRadius: 52,
        shadowOffset: { width: 0, height: 20 },
      },
      android: { elevation: 16 },
      default: { boxShadow: '0 20px 52px rgba(20,20,40,0.22)' } as object,
    }),
  },
  title: { ...typography.cardTitle, color: colors.onSurface },
  sub: { ...typography.caption, color: colors.onSurface3, marginTop: -4 },

  field: { gap: 3 },
  row: { flexDirection: 'row', gap: spacing.sm },
  label: { ...typography.meta, color: colors.onSurface3 },
  input: {
    height: 36,
    borderRadius: radius.md,
    backgroundColor: colors.surface2,
    paddingHorizontal: spacing.md,
    fontSize: 13.5,
    color: colors.onSurface,
  },

  kinds: { flexDirection: 'row', gap: 6 },
  kind: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    height: 30,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.outline,
  },
  kindOn: { backgroundColor: colors.primaryContainer, borderColor: 'transparent' },
  kindPressed: { opacity: 0.7 },
  kindDot: { width: 7, height: 7, borderRadius: 7 },
  kindText: { fontSize: 12, color: colors.onSurface2 },
  kindTextOn: { color: colors.onPrimaryContainer, fontWeight: '600' },

  auxRow: { flexDirection: 'row', gap: spacing.sm, marginTop: 2 },
  aux: {
    flex: 1,
    height: 38,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.outline,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  auxPressed: { backgroundColor: colors.primaryContainer, borderColor: 'transparent' },
  auxIcon: { fontSize: 13, color: colors.primary },
  auxText: { fontSize: 12.5, color: colors.onPrimaryContainer, fontWeight: '500' },

  save: {
    height: 42,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  savePressed: { backgroundColor: colors.primaryDim, transform: [{ scale: 0.99 }] },
  saveText: { color: '#fff', fontSize: 14, fontWeight: '600' },
});
