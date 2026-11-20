import dayjs from 'dayjs';
import { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Keyboard,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DateTimeButton, InlineScroller } from './DateTimeField';

import { normalizeTime } from '../lib/date';

import { colors, motion, radius, spacing, typography } from '../theme/tokens';
import type { EventKind } from '../types';

const KINDS: Array<{ key: EventKind; label: string; color: string }> = [
  { key: 'class', label: '课程', color: '#DBEAFE' },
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
  /** 卡片真正退场后回调（iOS 的 Modal 才有 onDismiss）：用来接着弹系统相册 */
  onDismiss?: () => void;
}

export default function AddCard({ visible, onClose, onSave, onPickImage, onChat, onDismiss }: Props) {
  const insets = useSafeAreaInsets();
  const slide = useRef(new Animated.Value(0)).current;
  /** 关的时候先播退场再卸载，不然卡片是「啪」一下消失的 */
  const [mounted, setMounted] = useState(visible);
  /** 键盘顶起来的高度（负值向上），自己动画，不用 KeyboardAvoidingView */
  const kb = useRef(new Animated.Value(0)).current;
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(dayjs().format('YYYY-MM-DD'));
  const [start, setStart] = useState('09:00');
  const [end, setEnd] = useState('10:00');
  const [place, setPlace] = useState('');
  /** 当前展开的原生选择器：同一时间只开一个 */
  const [openField, setOpenField] = useState<'date' | 'start' | 'end' | null>(null);
  const [kind, setKind] = useState<EventKind>('arrangement');

  useEffect(() => {
    if (visible) {
      setMounted(true);
      Animated.timing(slide, {
        toValue: 1,
        duration: motion.durEnter,
        easing: Easing.bezier(...motion.enter),
        useNativeDriver: Platform.OS !== 'web',
      }).start();
      return;
    }
    Animated.timing(slide, {
      toValue: 0,
      duration: motion.durExit,
      easing: Easing.bezier(...motion.exit),
      useNativeDriver: Platform.OS !== 'web',
    }).start(({ finished }) => {
      if (finished) {
        setMounted(false);
        // 关掉时把键盘位移一起清掉，下次打开不会从半空掉下来
        kb.setValue(0);
      }
    });
  }, [visible, slide, kb]);

  /**
   * 自己跟键盘走。
   *
   * KeyboardAvoidingView 在这个 Modal 里会「先跳一下再补间」，收起时又会直接弹回底部，
   * 看起来像闪了一下。这里直接拿系统的起止高度和时长做补间，起落都是连续的。
   * Android 交给系统 adjustResize，不重复顶一次。
   */
  useEffect(() => {
    if (!visible || Platform.OS !== 'ios') return;
    const show = Keyboard.addListener('keyboardWillShow', (e) => {
      Animated.timing(kb, {
        toValue: -(e.endCoordinates.height - insets.bottom + 8),
        duration: Math.max(180, e.duration || 250),
        easing: Easing.bezier(0.22, 1, 0.36, 1),
        useNativeDriver: true,
      }).start();
    });
    const hide = Keyboard.addListener('keyboardWillHide', (e) => {
      Animated.timing(kb, {
        toValue: 0,
        duration: Math.max(160, e.duration || 220),
        easing: Easing.bezier(0.4, 0, 0.2, 1),
        useNativeDriver: true,
      }).start();
    });
    return () => {
      show.remove();
      hide.remove();
    };
  }, [visible, kb, insets.bottom]);

  const translateY = slide.interpolate({ inputRange: [0, 1], outputRange: [28, 0] });
  const opacity = slide;

  const save = () => {
    const t = title.trim();
    if (!t) return;
    onSave({
      title: t,
      date,
      startTime: normalizeTime(start) || undefined,
      // 截止没有区间，结束时间不要带进去
      endTime: kind === 'deadline' ? undefined : normalizeTime(end) || undefined,
      location: place.trim() || undefined,
      kind,
    });
    setTitle('');
    setPlace('');
  };

  if (!mounted) return null;

  return (
    <Modal
      transparent
      animationType="none"
      visible={mounted}
      onRequestClose={onClose}
      onDismiss={onDismiss}
    >
      <View style={styles.fill}>
        <Animated.View style={[styles.scrim, { opacity: slide }]} pointerEvents="box-none">
          <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        </Animated.View>
        {/* 键盘弹起时整张卡片跟着走，位移和系统键盘的起落时长对齐 */}
        <View style={styles.kav} pointerEvents="box-none">
          <Animated.View
            style={[
              styles.wrap,
              {
                marginBottom: insets.bottom + 10,
                transform: [{ translateY: Animated.add(translateY, kb) }],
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
            <DateTimeButton
              label="日期"
              value={date}
              width={110}
              active={openField === 'date'}
              onPress={() => setOpenField(openField === 'date' ? null : 'date')}
            />
            {/* 截止只有「什么时候到点」，没有时长，所以不显示结束 */}
            <DateTimeButton
              label={kind === 'deadline' ? '截止' : '开始'}
              value={start}
              width={80}
              active={openField === 'start'}
              onPress={() => setOpenField(openField === 'start' ? null : 'start')}
            />
            {kind === 'deadline' ? null : (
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
        </View>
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
