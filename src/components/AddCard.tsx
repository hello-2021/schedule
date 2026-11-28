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

import DateField from './DateField';
import TimeField from './TimeField';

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
  /** 用一句话生成：在本卡片内直接输入，提交后交回父组件解析 */
  onSentence?: (text: string) => void;
  /** 卡片真正退场后回调（iOS 的 Modal 才有 onDismiss）：用来接着弹系统相册 */
  onDismiss?: () => void;
}

export default function AddCard({
  visible,
  onClose,
  onSave,
  onPickImage,
  onSentence,
  onDismiss,
}: Props) {
  const insets = useSafeAreaInsets();
  const slide = useRef(new Animated.Value(0)).current;
  /**
   * 卡片内两种形态：表单 / 一句话。
   * 之前「说一句话」是关掉卡片再弹另一个 Modal，两个 Modal 前后脚出现，
   * iOS 会拒绝第二次 present，表现就是闪一下消失。现在就地切换，不换 Modal。
   */
  const [mode, setMode] = useState<'form' | 'chat'>('form');
  /** 新旧两种形态的透明度：切过去先淡出、换形态后再淡入 */
  const contentFade = useRef(new Animated.Value(1)).current;
  /**
   * 卡片高度自己管。
   *
   * 之前交给 Reanimated 的 layout 过渡，但卡片是 flex-end 贴底布局：
   * 高度一变，flex 会先把卡片顶到新位置，动画再从那个位置"回放"，
   * 所以看到的是「先跳上去再补动画」。现在外层固定高度、内容自然撑开，
   * 高度用 JS 驱动的 timing 从旧值补到新值，贴底布局下就是上边框平滑移动。
   */
  const height = useRef(new Animated.Value(0)).current;
  const heightKnown = useRef(false);
  /** 还没量到内容高度前，容器不设高度（交给内容撑开），否则卡片会是 0 高 */
  const [hasHeight, setHasHeight] = useState(false);
  const pendingResize = useRef(false);

  const onContentLayout = (e: { nativeEvent: { layout: { height: number } } }) => {
    const h = e.nativeEvent.layout.height;
    if (!h) return;
    if (!heightKnown.current) {
      heightKnown.current = true;
      height.setValue(h);
      setHasHeight(true);
      return;
    }
    if (!pendingResize.current) return;
    pendingResize.current = false;
    Animated.timing(height, {
      toValue: h,
      duration: 260,
      // 非线性：起手快、收尾软
      easing: Easing.bezier(0.22, 1, 0.36, 1),
      useNativeDriver: false,
    }).start();
  };

  useEffect(() => {
    contentFade.setValue(0);
    Animated.timing(contentFade, {
      toValue: 1,
      duration: 200,
      useNativeDriver: Platform.OS !== 'web',
    }).start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);
  const [sentence, setSentence] = useState('');
  /**
   * 形态切换的淡入淡出：
   * 先淡出 140ms → 换形态 → 由上面的 effect 淡入 200ms。
   * 不用 entering/exiting 是因为退场中的旧内容仍占布局，
   * 卡片会先被撑高再缩回，看起来像「先变高再上移」。
   */

  const switchMode = (next: 'form' | 'chat') => {
    if (next === mode) return;
    Animated.timing(contentFade, {
      toValue: 0,
      duration: 140,
      useNativeDriver: Platform.OS !== 'web',
    }).start(() => {
      pendingResize.current = true;
      setMode(next);
    });
  };
  /** 关的时候先播退场再卸载，不然卡片是「啪」一下消失的 */
  const [mounted, setMounted] = useState(visible);
  /** 键盘顶起来的高度（负值向上），自己动画，不用 KeyboardAvoidingView */
  const kb = useRef(new Animated.Value(0)).current;
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(dayjs().format('YYYY-MM-DD'));
  const [start, setStart] = useState('09:00');
  const [end, setEnd] = useState('10:00');
  const [place, setPlace] = useState('');
  const [kind, setKind] = useState<EventKind>('arrangement');

  useEffect(() => {
    if (visible) {
      setMounted(true);
      /**
       * 每次打开都回到"现在"：
       * 开始时间取当前整分（不取整点，免得把 21:40 填成 22:00），结束默认 +1 小时；
       * 日期也回到今天，避免上一次填的日期残留到下一次。
       */
      const now = dayjs();
      const startAt = now.minute() >= 55 ? now.add(5, 'minute').startOf('minute') : now.startOf('minute');
      setDate(now.format('YYYY-MM-DD'));
      setStart(startAt.format('HH:mm'));
      setEnd(startAt.add(1, 'hour').format('HH:mm'));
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
   *
   * Android 也必须自己顶：RN 的 Modal 是独立 dialog 窗口，Activity 的 adjustResize
   * 管不到它，所以键盘会直接盖住卡片。用 didShow/didHide（Will 事件只有 iOS 有）。
   */
  useEffect(() => {
    if (!visible) return;
    const isIOS = Platform.OS === 'ios';
    const lift = (h: number, duration: number, to: number) =>
      Animated.timing(kb, {
        toValue: to,
        duration,
        easing: Easing.bezier(0.22, 1, 0.36, 1),
        useNativeDriver: true,
      }).start();

    const show = Keyboard.addListener(isIOS ? 'keyboardWillShow' : 'keyboardDidShow', (e) => {
      // iOS 要减掉底部安全区（卡片本来就在安全区之上）；Android 的键盘高度已含导航区
      const offset = isIOS
        ? -(e.endCoordinates.height - insets.bottom + 8)
        : -(e.endCoordinates.height - 8);
      lift(e.endCoordinates.height, Math.max(160, e.duration || (isIOS ? 250 : 180)), offset);
    });
    const hide = Keyboard.addListener(isIOS ? 'keyboardWillHide' : 'keyboardDidHide', (e) => {
      lift(0, Math.max(140, e.duration || (isIOS ? 220 : 160)), 0);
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
            <Animated.View style={[styles.cardClip, hasHeight ? { height } : null]}>
          <View style={styles.card} onLayout={onContentLayout}>
          <Text style={styles.title}>添加日程</Text>
          <Text style={styles.sub}>直接填，或让下面的入口帮你填</Text>

          {mode === 'form' ? (
            <Animated.View style={[styles.formBlock, { opacity: contentFade }]}>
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
            <View style={[styles.field, { width: 116 }]}>
              <Text style={styles.label}>日期</Text>
              <DateField value={date} onChange={setDate} />
            </View>
            {/* 截止只有「什么时候到点」，没有时长，所以不显示结束 */}
            <View style={[styles.field, { width: 92 }]}>
              <Text style={styles.label}>{kind === 'deadline' ? '截止' : '开始'}</Text>
              <TimeField value={start} onChange={setStart} />
            </View>
            {kind === 'deadline' ? null : (
              <View style={[styles.field, { width: 92 }]}>
                <Text style={styles.label}>结束</Text>
                <TimeField value={end} onChange={setEnd} />
              </View>
            )}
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
              onPress={() => switchMode('chat')}
              style={({ pressed }) => [styles.aux, pressed && styles.auxPressed]}
            >
              <Text style={styles.auxIcon}>◉</Text>
              <Text style={styles.auxText}>自然语言添加</Text>
            </Pressable>
          </View>


          <Pressable
            onPress={save}
            style={({ pressed }) => [styles.save, pressed && styles.savePressed]}
          >
            <Text style={styles.saveText}>保存</Text>
          </Pressable>
            </Animated.View>
          ) : null}

          {mode === 'chat' ? (
            <Animated.View style={[styles.chatBox, { opacity: contentFade }]}>
              <Text style={styles.label}>自然语言添加</Text>
              <TextInput
                style={styles.chatInput}
                value={sentence}
                onChangeText={setSentence}
                placeholder="下周三下午三点开组会，在博五 302"
                placeholderTextColor="#BEBECB"
                multiline
              />
              <View style={styles.chatActions}>
                <Pressable
                  onPress={() => {
                    setSentence('');
                    switchMode('form');
                  }}
                  style={({ pressed }) => [styles.chatBtn, pressed && { opacity: 0.6 }]}
                >
                  <Text style={styles.chatBtnText}>返回</Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    const t = sentence.trim();
                    if (!t) return;
                    setSentence('');
                    onSentence?.(t);
                  }}
                  disabled={!sentence.trim()}
                  style={({ pressed }) => [
                    styles.chatBtn,
                    styles.chatBtnPrimary,
                    !sentence.trim() && { opacity: 0.45 },
                    pressed && { opacity: 0.85 },
                  ]}
                >
                  <Text style={[styles.chatBtnText, styles.chatBtnTextPrimary]}>解析</Text>
                </Pressable>
              </View>
            </Animated.View>
          ) : null}
          </View>
            </Animated.View>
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
  /** 高度由 JS 驱动补间，这里只负责裁切，避免内容溢出 */
  cardClip: { width: '100%', maxWidth: 340, overflow: 'hidden', borderRadius: radius.card },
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

  /** 表单块：卡片原来的 gap 在包裹层上，这里要补回来，否则控件会挤在一起 */
  formBlock: { gap: spacing.md },
  chatBox: { gap: 6, marginTop: 2 },
  chatInput: {
    minHeight: 72,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.outline,
    backgroundColor: colors.surface2,
    padding: 10,
    fontSize: 14,
    color: colors.onSurface,
    textAlignVertical: 'top',
  },
  chatActions: { flexDirection: 'row', gap: 8 },
  chatBtn: {
    flex: 1,
    height: 38,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface2,
  },
  chatBtnPrimary: { backgroundColor: colors.primary },
  chatBtnText: { fontSize: 14, color: colors.onSurface2 },
  chatBtnTextPrimary: { color: '#fff', fontWeight: '600' },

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
