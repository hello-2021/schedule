import AsyncStorage from '@react-native-async-storage/async-storage';
import dayjs from 'dayjs';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import AddCard, { type DraftEvent } from '../components/AddCard';
import ConfirmModal from '../components/ConfirmModal';
import EventDetail from '../components/EventDetail';
import PromptModal from '../components/PromptModal';
import ResultSheet from '../components/ResultSheet';
import VoiceBar from '../components/VoiceBar';
import WeekGrid from '../components/WeekGrid';
import { AIError, createProvider } from '../lib/ai/provider';
import type { Draft } from '../lib/fallback';
import { parseImage, parseText } from '../lib/parse';
import { mondayOf, weekDates, weekNumber } from '../lib/date';
import { useVoice } from '../lib/voice';
import { deriveCapability, selectByDate, useAppStore } from '../store/events';
import { colors, interaction, radius, spacing } from '../theme/tokens';
import type { ScheduleEvent } from '../types';

const TOAST_KEY = 'schedule:welcome-toast-shown';
/** 按住多久算「说话」，低于这个时长当作点击 */
const HOLD_MS = 250;
/** 上滑多少像素算取消 */
const CANCEL_DY = -60;

/** 自绘的提示框状态 */
interface AlertState {
  title: string;
  message?: string;
  confirmText?: string;
  onConfirm?: () => void;
}

export default function HomeScreen() {
  const router = useRouter();
  const events = useAppStore((s) => s.events);
  const settings = useAppStore((s) => s.settings);
  const aiConfig = useAppStore((s) => s.aiConfig);
  const addCandidates = useAppStore((s) => s.addCandidates);
  const confirm = useAppStore((s) => s.confirm);
  const removeEvent = useAppStore((s) => s.removeEvent);

  const cap = useMemo(() => deriveCapability(aiConfig), [aiConfig]);
  const voice = useVoice();
  const insets = useSafeAreaInsets();

  /**
   * 底部控件的位置。
   * 不放进 SafeAreaView：绝对定位的子元素在不同平台上对 padding 的解释不一致，
   * 直接拿 insets 算坐标，屏幕底边到按钮的距离是个确定值。
   * +26 是为了让 FAB 离开底部上滑手势的触发区（系统手势区约 24pt）。
   */
  const bottomInset = insets.bottom + 26;
  const sideInset = 18;

  const [weekOffset, setWeekOffset] = useState(0);
  const [showAdd, setShowAdd] = useState(false);

  /* 解析流程 */
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [showResult, setShowResult] = useState(false);
  const [showPrompt, setShowPrompt] = useState(false);
  const [busy, setBusy] = useState(false);

  /* 语音 */
  const [recording, setRecording] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [seconds, setSeconds] = useState(0);

  /* 详情 */
  const [selected, setSelected] = useState<ScheduleEvent | null>(null);

  /* 自绘提示（替代 Alert） */
  const [alertState, setAlertState] = useState<AlertState | null>(null);

  const monday = useMemo(() => mondayOf(dayjs().add(weekOffset, 'week')), [weekOffset]);
  const week = useMemo(() => weekDates(monday), [monday]);
  const wn = weekNumber(settings.semesterStart, week[0]);
  const byDate = useMemo(() => selectByDate(events), [events]);

  /* ---------------- 首次提示 ---------------- */
  const [toastOpen, setToastOpen] = useState(false);
  const toastY = useRef(new Animated.Value(-90)).current;

  const hideToast = useCallback(() => {
    Animated.timing(toastY, {
      toValue: -110,
      duration: 260,
      easing: Easing.bezier(0.4, 0, 0.2, 1),
      useNativeDriver: Platform.OS !== 'web',
    }).start(() => {
      setToastOpen(false);
      void AsyncStorage.setItem(TOAST_KEY, '1');
    });
  }, [toastY]);

  useEffect(() => {
    let alive = true;
    (async () => {
      const shown = await AsyncStorage.getItem(TOAST_KEY);
      if (!alive || shown === '1' || cap.key) return;
      setToastOpen(true);
      requestAnimationFrame(() => {
        Animated.timing(toastY, {
          toValue: 0,
          duration: 320,
          easing: Easing.bezier(0.22, 1, 0.36, 1),
          useNativeDriver: Platform.OS !== 'web',
        }).start();
      });
    })();
    return () => {
      alive = false;
    };
  }, [cap.key, toastY]);

  useEffect(() => {
    if (!toastOpen) return;
    const t = setTimeout(hideToast, 6000);
    return () => clearTimeout(t);
  }, [toastOpen, hideToast]);

  /* ---------------- 错误处理 ---------------- */
  /**
   * 不用 RN 的 Alert：它在 React Native Web 上是空实现，
   * 弹不出来，用户的感受就是「点了没反应」，错误被静默吞掉。
   */
  const showAlert = (
    title: string,
    message?: string,
    onConfirm?: () => void,
    confirmText = '知道了',
  ) => {
    setAlertState({ title, message, onConfirm, confirmText });
  };

  const handleError = (e: unknown) => {
    const msg = e instanceof AIError ? e.message : String((e as Error)?.message ?? e);
    if (e instanceof AIError && e.code === 'no-key') {
      showAlert('还没有填 API key', '去设置里填一下，语音、截图和一句话添加才能用。', () =>
        router.push('/settings'),
      );
      return;
    }
    showAlert('没成功', msg);
  };

  const requireKey = (): boolean => {
    if (cap.key) return true;
    showAlert('还没有填 API key', '去设置里填一下，语音、截图和一句话添加才能用。', () =>
      router.push('/settings'),
    );
    return false;
  };

  /* ---------------- 手填 ---------------- */
  const save = (d: DraftEvent) => {
    const ids = addCandidates([
      {
        title: d.title,
        kind: d.kind,
        date: d.date,
        startTime: d.startTime,
        endTime: d.endTime,
        location: d.location,
        source: 'manual',
        sourceText: '手动创建',
        confidence: 1,
      },
    ]);
    ids.forEach((id) => confirm(id));
    setShowAdd(false);
  };

  /* ---------------- 截图识别 ---------------- */
  const pickImage = async () => {
    if (!requireKey()) return;
    setShowAdd(false);
    try {
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.8,
        base64: true,
      });
      if (res.canceled) return;
      const asset = res.assets?.[0];
      if (!asset?.base64) return;

      const mime = asset.mimeType || 'image/jpeg';
      const dataUrl = `data:${mime};base64,${asset.base64}`;

      setBusy(true);
      const ds = await parseImage(dataUrl, aiConfig, settings.courses);
      setDrafts(ds);
      setShowResult(true);
    } catch (e) {
      handleError(e);
    } finally {
      setBusy(false);
    }
  };

  /* ---------------- 一句话 ---------------- */
  const submitSentence = async (text: string) => {
    setBusy(true);
    try {
      const ds = await parseText(text, aiConfig, settings.courses);
      setShowPrompt(false);
      setDrafts(ds);
      setShowResult(true);
    } catch (e) {
      handleError(e);
    } finally {
      setBusy(false);
    }
  };

  /* ---------------- 语音 ---------------- */
  const recState = useRef({ active: false, cancelled: false });
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const holdRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pressAt = useRef(0);
  /** 按下时按钮轻微收缩：给手指一个「被接收了」的反馈 */
  const fabPress = useRef(new Animated.Value(0)).current;

  const animatePress = (to: number) => {
    Animated.timing(fabPress, {
      toValue: to,
      duration: to ? 120 : 180,
      easing: Easing.bezier(0.22, 1, 0.36, 1),
      useNativeDriver: Platform.OS !== 'web',
    }).start();
  };

  const clearTick = () => {
    if (tickRef.current) {
      clearInterval(tickRef.current);
      tickRef.current = null;
    }
  };

  const beginVoice = async () => {
    if (recState.current.active) return;
    if (!requireKey()) return;

    try {
      await voice.start();
      recState.current = { active: true, cancelled: false };
      setRecording(true);
      setCancelling(false);
      setSeconds(0);
      clearTick();
      tickRef.current = setInterval(() => setSeconds((s) => s + 0.1), 100);
    } catch (e) {
      handleError(e);
    }
  };

  const endVoice = async (cancelled: boolean) => {
    clearTick();
    recState.current.active = false;
    setRecording(false);
    setCancelling(false);

    const rec = await voice.stop().catch(() => null);
    if (cancelled || !rec) return;

    // 太短的录音多半是误触
    if (rec.durationMs < 400) return;

    setTranscribing(true);
    try {
      const provider = createProvider(aiConfig);
      if (!provider?.asr) throw new AIError('当前 provider 不支持语音识别', 'unsupported');

      const input = rec.blob
        ? ({ kind: 'blob', blob: rec.blob } as const)
        : ({ kind: 'uri', uri: rec.uri! } as const);

      const text = await provider.asr(input);
      if (!text.trim()) throw new AIError('没听清，再说一次', 'bad-response');

      const ds = await parseText(text, aiConfig, settings.courses);
      setDrafts(ds);
      setShowResult(true);
    } catch (e) {
      handleError(e);
    } finally {
      setTranscribing(false);
    }
  };

  /**
   * 主按钮的手势。
   * 用 PanResponder 而不是 Pressable 的 onLongPress：
   * 因为要在按住期间跟踪手指位移来判断「上滑取消」，Pressable 拿不到 move 事件。
   */
  const fabPan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onPanResponderGrant: () => {
          animatePress(1);
          pressAt.current = Date.now();
          holdRef.current = setTimeout(() => {
            void beginVoice();
          }, HOLD_MS);
        },
        onPanResponderMove: (_, g) => {
          if (!recState.current.active) return;
          const shouldCancel = g.dy < CANCEL_DY;
          recState.current.cancelled = shouldCancel;
          setCancelling(shouldCancel);
        },
        onPanResponderRelease: (_, g) => {
          animatePress(0);
          if (holdRef.current) {
            clearTimeout(holdRef.current);
            holdRef.current = null;
          }
          const held = Date.now() - pressAt.current;

          if (recState.current.active) {
            void endVoice(g.dy < CANCEL_DY);
            return;
          }
          // 没到长按时长，当作点击
          if (held < HOLD_MS) setShowAdd(true);
        },
        onPanResponderTerminate: () => {
          animatePress(0);
          if (holdRef.current) {
            clearTimeout(holdRef.current);
            holdRef.current = null;
          }
          if (recState.current.active) void endVoice(true);
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [aiConfig, settings.courses],
  );

  /* ---------------- 结果入库 ---------------- */
  const commitDrafts = (kept: Draft[]) => {
    if (kept.length === 0) {
      setShowResult(false);
      return;
    }
    const ids = addCandidates(kept);
    ids.forEach((id) => confirm(id));
    setShowResult(false);
    setDrafts([]);
    const first = dayjs(kept[0].date);
    const diffWeeks = first.startOf('week').diff(dayjs().startOf('week'), 'week');
    setWeekOffset(diffWeeks);
  };

  const swipeWeek = useCallback((delta: 1 | -1) => {
    setWeekOffset((v) => v + delta);
  }, []);

  return (
    <View style={styles.root}>
      <View style={[styles.gridArea, { paddingTop: insets.top }]}>
        <WeekGrid
          week={week}
          events={byDate}
          weekLabel={wn}
          onSwipeWeek={swipeWeek}
          onPressEvent={(e) => setSelected(e)}
        />
      </View>

      {/* 提示条压在周表头下面，不再盖住「第 N 周」和日期 */}
      {toastOpen ? (
        <Animated.View
          style={[
            styles.toast,
            { top: insets.top + 46 + 6, transform: [{ translateY: toastY }] },
          ]}
        >
          <Text style={styles.toastText} numberOfLines={2}>
            请前往设置页面填写 API key 以开启 AI 功能
          </Text>
          <Pressable
            onPress={() => {
              hideToast();
              router.push('/settings');
            }}
            style={({ pressed }) => [styles.toastBtn, pressed && styles.pressedBtn]}
          >
            <Text style={styles.toastBtnText}>去设置</Text>
          </Pressable>
        </Animated.View>
      ) : null}

      <Pressable
        onPress={() => router.push('/settings')}
        style={({ pressed }) => [
          styles.settingsBtn,
          { left: insets.left + sideInset, bottom: bottomInset },
          pressed && styles.settingsBtnPressed,
        ]}
        hitSlop={12}
      >
        <Text style={styles.settingsIcon}>⚙</Text>
      </Pressable>

      {/* 主按钮：点击 = 手动添加，按住 = 说话。
          录音时不能卸载：卸载就等于丢掉 PanResponder，手指抬起的事件再也收不到，
          会出现「松手不停」——所以只把它藏起来，让 VoiceBar 盖在上面。 */}
      <Animated.View
        style={[
          styles.fabWrap,
          { right: insets.right + sideInset, bottom: bottomInset },
          recording || transcribing ? styles.fabHidden : null,
          {
            transform: [
              { scale: fabPress.interpolate({ inputRange: [0, 1], outputRange: [1, 0.94] }) },
            ],
          },
        ]}
        {...fabPan.panHandlers}
      >
        <View style={styles.fab}>
          <Text style={styles.fabIcon}>＋</Text>
        </View>
      </Animated.View>

      {/* 语音条：从按钮的位置长出来 */}
      <VoiceBar
        visible={recording || transcribing}
        seconds={seconds}
        level={voice.level}
        hasMetering={voice.hasMetering}
        cancelling={cancelling}
        transcribing={transcribing}
        right={insets.right + sideInset}
        bottom={bottomInset}
      />

      <AddCard
        visible={showAdd}
        onClose={() => setShowAdd(false)}
        onSave={save}
        onPickImage={pickImage}
        onChat={() => {
          if (!requireKey()) return;
          setShowAdd(false);
          setShowPrompt(true);
        }}
      />

      <PromptModal
        visible={showPrompt}
        title="说一句话就行"
        busy={busy}
        onCancel={() => setShowPrompt(false)}
        onSubmit={submitSentence}
      />

      <ResultSheet
        visible={showResult}
        drafts={drafts}
        onClose={() => setShowResult(false)}
        onRemove={(i) => setDrafts((list) => list.filter((_, idx) => idx !== i))}
        onConfirm={commitDrafts}
      />

      <EventDetail
        event={selected}
        onClose={() => setSelected(null)}
        onDelete={(id) => {
          removeEvent(id);
          setSelected(null);
        }}
      />

      {/* 通用提示：Web 上 Alert 不生效，所以自己画一个 */}
      <ConfirmModal
        visible={!!alertState}
        title={alertState?.title ?? ''}
        message={alertState?.message}
        confirmText={alertState?.confirmText ?? '知道了'}
        cancelText={null}
        onCancel={() => setAlertState(null)}
        onConfirm={() => {
          const fn = alertState?.onConfirm;
          setAlertState(null);
          fn?.();
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surface2 },
  /** 周表区域：只吃顶部安全区，底部留给悬浮控件 */
  gridArea: { flex: 1 },

  toast: {
    position: 'absolute',
    left: 12,
    right: 12,
    zIndex: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingLeft: spacing.md,
    paddingRight: 6,
    paddingVertical: 8,
    borderRadius: radius.lg,
    backgroundColor: 'rgba(27,27,31,0.9)',
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOpacity: 0.18,
        shadowRadius: 16,
        shadowOffset: { width: 0, height: 6 },
      },
      android: { elevation: 10 },
      default: { boxShadow: '0 8px 24px rgba(0,0,0,0.18)' } as object,
    }),
  },
  toastText: { flex: 1, fontSize: 11.5, color: '#fff', lineHeight: 16 },
  toastBtn: {
    height: 26,
    paddingHorizontal: 10,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toastBtnText: { color: '#fff', fontSize: 11, fontWeight: '600' },
  pressedBtn: { opacity: 0.75, transform: [{ scale: 0.96 }] },

  settingsBtn: {
    position: 'absolute',
    width: 32,
    height: 32,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  settingsBtnPressed: {
    opacity: interaction.pressOpacity,
    transform: [{ scale: interaction.pressScale }],
    backgroundColor: 'rgba(27,27,31,0.06)',
  },
  settingsIcon: { fontSize: 16, lineHeight: 19, color: '#5A5A66' },

  /** 手势容器：和按钮同大小，避免 responder 抢到整屏 */
  fabWrap: {
    position: 'absolute',
    width: 44,
    height: 44,
  },
  fab: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: 'rgba(79,70,229,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fabIcon: { color: '#fff', fontSize: 19, lineHeight: 22, fontWeight: '400' },
  /** 录音时按钮留在原地但不显示 */
  fabHidden: { opacity: 0 },
});
