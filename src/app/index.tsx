import AsyncStorage from '@react-native-async-storage/async-storage';
import dayjs from 'dayjs';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import AddCard, { type DraftEvent } from '../components/AddCard';
import ConfirmModal from '../components/ConfirmModal';
import EventDetail from '../components/EventDetail';
import EventEdit from '../components/EventEdit';
import PromptModal from '../components/PromptModal';
import OverlapSheet from '../components/OverlapSheet';
import ResultSheet from '../components/ResultSheet';
import SettingsIcon from '../components/SettingsIcon';
import VoiceBar from '../components/VoiceBar';
import WeekGrid from '../components/WeekGrid';
import { AIError, createProvider } from '../lib/ai/provider';
import type { Draft } from '../lib/fallback';
import { parseImage, parseText } from '../lib/parse';
import { mondayOf, weekDates, weekNumber, weekOfYear } from '../lib/date';
import { useVoice } from '../lib/voice';
import { deriveCapability, selectByDate, useAppStore } from '../store/events';
import { colors, motion, radius, spacing } from '../theme/tokens';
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
  /** 传 null 表示只有确认按钮 */
  cancelText?: string | null;
  /** 危险操作：确认按钮变红 */
  danger?: boolean;
  onConfirm?: () => void;
}

export default function HomeScreen() {
  const router = useRouter();
  const events = useAppStore((s) => s.events);
  const settings = useAppStore((s) => s.settings);
  const aiConfig = useAppStore((s) => s.aiConfig);
  const profile = useAppStore((s) => s.profile);
  const addCandidates = useAppStore((s) => s.addCandidates);
  const confirm = useAppStore((s) => s.confirm);
  const removeEvent = useAppStore((s) => s.removeEvent);
  const updateEvent = useAppStore((s) => s.updateEvent);

  const cap = useMemo(() => deriveCapability(aiConfig), [aiConfig]);
  const voice = useVoice();
  const insets = useSafeAreaInsets();
  const { width: winW, height: winH } = useWindowDimensions();
  /** 横屏：底栏让位，周视图撑满 */
  const landscape = winW > winH;

  /**
   * 底部控件的位置。
   * 不放进 SafeAreaView：绝对定位的子元素在不同平台上对 padding 的解释不一致，
   * 直接拿 insets 算坐标，屏幕底边到按钮的距离是个确定值。
   * +20 让按钮离开底部上滑手势区（系统手势区约 24pt），又不至于浮得太高。
   */
  /** 底部栏：周视图在这里收住；横屏时不要这一条 */
  const bottomBarH = landscape ? 0 : insets.bottom + 64;
  /** 控件在底部栏里的垂直位置 */
  const bottomInset = insets.bottom + 10;
  const sideInset = 20;

  const [weekOffset, setWeekOffset] = useState(0);
  /** 多选：批量删除日程用 */
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [showAdd, setShowAdd] = useState(false);

  /* 解析流程 */
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [showResult, setShowResult] = useState(false);
  const [showPrompt, setShowPrompt] = useState(false);
  const [busy, setBusy] = useState(false);
  /**
   * 相册调起中。
   * 从点下按钮一直保持到选择器返回（取消/选完），中间不熄灭：
   * 之前一等到卡片关掉就置 false，会漏出「正在识别截图」的错误文案。
   */
  const [pickOpening, setPickOpening] = useState(false);
  /** 加载提示的透明度：进出都淡，不要「啪」地出现 */
  const loadingOp = useRef(new Animated.Value(0)).current;
  const loading = pickOpening || (busy && !showPrompt);

  useEffect(() => {
    const c = loading ? motion.enter : motion.exit;
    Animated.timing(loadingOp, {
      toValue: loading ? 1 : 0,
      duration: loading ? motion.durEnter : motion.durExit,
      easing: Easing.bezier(c[0], c[1], c[2], c[3]),
      useNativeDriver: Platform.OS !== 'web',
    }).start();
  }, [loading, loadingOp]);

  /* 语音 */
  const [recording, setRecording] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [seconds, setSeconds] = useState(0);

  /* 详情 */
  const [selected, setSelected] = useState<ScheduleEvent | null>(null);
  /* 编辑中的事件 */
  const [editing, setEditing] = useState<ScheduleEvent | null>(null);
  /* 完全重叠的日程：网格里只画一格，点开列全部 */
  const [overlapList, setOverlapList] = useState<ScheduleEvent[]>([]);

  /* 自绘提示（替代 Alert） */
  const [alertState, setAlertState] = useState<AlertState | null>(null);

  /**
   * 上一周 / 本周 / 下一周，一次算好交给 WeekGrid。
   * 三屏都要渲染，所以邻居周的数据必须提前存在，不能等滑动时才查。
   */
  const weeks = useMemo(
    () =>
      [-1, 0, 1].map((d) => {
        const monday = mondayOf(dayjs().add(weekOffset + d, 'week'));
        const dates = weekDates(monday);
        const label = weekNumber(settings.semesterStart, dates[0]) ?? weekOfYear(monday);
        return { dates, label };
      }),
    [weekOffset, settings.semesterStart],
  );
  const isThisWeek = weekOffset === 0;
  const byDate = useMemo(() => selectByDate(events), [events]);

  /* ---------------- 首次提示 ---------------- */
  const [toastOpen, setToastOpen] = useState(false);
  const toastY = useRef(new Animated.Value(-90)).current;

  const toggleSelect = useCallback((members: ScheduleEvent[]) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      const allSelected = members.every((m) => next.has(m.id));
      for (const m of members) {
        if (allSelected) next.delete(m.id);
        else next.add(m.id);
      }
      return next;
    });
  }, []);

  const exitSelect = useCallback(() => {
    setSelectMode(false);
    setSelectedIds(new Set());
  }, []);

  /** 真正执行删除 */
  const deleteSelected = useCallback(() => {
    for (const id of selectedIds) removeEvent(id);
    exitSelect();
  }, [selectedIds, removeEvent, exitSelect]);

  /** 删除前问一次：批量删不可撤销，误触代价太大 */
  const askDeleteSelected = useCallback(() => {
    if (selectedIds.size === 0) return;
    showAlert(
      `删除选中的 ${selectedIds.size} 条日程？`,
      '删掉之后不能恢复，要留的话先在设置里导出备份。',
      deleteSelected,
      '删除',
      { cancelText: '取消', danger: true },
    );
  }, [selectedIds.size, deleteSelected]);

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
    extra?: { cancelText?: string | null; danger?: boolean },
  ) => {
    setAlertState({ title, message, onConfirm, confirmText, ...extra });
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
  /**
   * 系统相册必须等添加卡片真正退场之后再 present。
   *
   * 之前的做法是「关卡片 → 死等 320ms → 弹相册」，代价是点了之后要愣一下。
   * 现在改成等 Modal 的 onDismiss（iOS 的退场完成回调）再弹，中间不留固定延迟；
   * Android 没有 onDismiss，用一个短兜底定时器。
   */
  const pendingPick = useRef(false);

  const runPickImage = async () => {
    pendingPick.current = false;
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
      const ds = await parseImage(dataUrl, aiConfig, settings.courses, undefined, profile?.summary);
      setDrafts(ds);
      setShowResult(true);
    } catch (e) {
      handleError(e);
    } finally {
      setBusy(false);
      setPickOpening(false);
    }
  };

  const pickImage = () => {
    if (!requireKey()) return;
    pendingPick.current = true;
    setPickOpening(true);
    setShowAdd(false);
    // 兜底：万一 onDismiss 没来（Android / 取消退场），也别把用户卡在那
    setTimeout(() => {
      if (pendingPick.current) void runPickImage();
    }, Platform.OS === 'ios' ? 600 : 120);
  };

  const onCardDismiss = () => {
    if (pendingPick.current) void runPickImage();
  };

  /* ---------------- 一句话 ---------------- */
  const submitSentence = async (text: string) => {
    setBusy(true);
    try {
      const ds = await parseText(text, aiConfig, settings.courses, profile?.summary);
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

      const t0 = Date.now();
      const text = await provider.asr(input);
      const t1 = Date.now();
      if (!text.trim()) throw new AIError('没听清，再说一次', 'bad-response');

      const ds = await parseText(text, aiConfig, settings.courses, profile?.summary);
      const t2 = Date.now();
      // 语音链路是两个串行请求：先 ASR 出文字，再让模型抽事件。
      // 慢的时候先看这两段各花多久，别猜。
      if (__DEV__) {
        console.log(
          `[voice] 录音 ${(rec.durationMs / 1000).toFixed(1)}s → ASR ${t1 - t0}ms → 解析 ${t2 - t1}ms，产出 ${ds.length} 条`,
        );
      }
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
      <View style={[styles.gridArea, { paddingTop: insets.top, paddingBottom: bottomBarH }]}>
        <WeekGrid
          weeks={weeks}
          events={byDate}
          isThisWeek={isThisWeek}
          onSwipeWeek={swipeWeek}
          onPressEvent={(e) => setSelected(e)}
          onPressOverlap={setOverlapList}
          selectMode={selectMode}
          selectedIds={selectedIds}
          onToggleSelect={toggleSelect}
        />
      </View>

      {/* 底部栏：和顶部日期栏呼应，给周视图一个明确的收口 */}
      {landscape ? null : (
        <View style={[styles.bottomBar, { height: bottomBarH }]} pointerEvents="none" />
      )}

      {/* 提示条压在周表头下面，不再盖住「第 N 周」和日期 */}
      {toastOpen ? (
        <Animated.View
          style={[
            styles.toast,
            { top: insets.top + 52 + 6, transform: [{ translateY: toastY }] },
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
          styles.soft,
          { left: insets.left + sideInset, bottom: bottomInset },
          pressed && styles.softPressed,
        ]}
        hitSlop={12}
      >
        <SettingsIcon size={22} />
      </Pressable>

      {/* 左下角：批量选择；删除是它右边隔壁的独立按钮 */}
      <Pressable
        onPress={() => {
          if (selectMode) return;
          setSelectedIds(new Set());
          setSelectMode(true);
        }}
        style={({ pressed }) => [
          styles.batchBtn,
          styles.soft,
          {
            left: insets.left + sideInset + 48,
            bottom: bottomInset,
          },
          pressed && !selectMode && styles.softPressed,
          selectMode && { opacity: 0.5 },
        ]}
        hitSlop={8}
      >
        <Text style={styles.batchBtnText}>批量选择</Text>
      </Pressable>

      {selectMode ? (
        <Pressable
          onPress={askDeleteSelected}
          disabled={selectedIds.size === 0}
          style={({ pressed }) => [
            styles.deleteBtn,
            styles.soft,
            {
              left: insets.left + sideInset + 48 + 92,
              bottom: bottomInset,
            },
            pressed && styles.softPressed,
            selectedIds.size === 0 && { opacity: 0.45 },
          ]}
          hitSlop={8}
        >
          <Text style={styles.deleteBtnText}>
            {selectedIds.size > 0 ? `删除 ${selectedIds.size}` : '删除'}
          </Text>
        </Pressable>
      ) : null}

      {/* 多选时的「完成」：和加号同一行，都在底栏里 */}
      {selectMode ? (
        <Pressable
          onPress={exitSelect}
          style={({ pressed }) => [
            styles.doneBtn,
            styles.soft,
            { right: insets.right + sideInset + 64, bottom: bottomInset },
            pressed && styles.softPressed,
          ]}
          hitSlop={8}
        >
          <Text style={styles.doneBtnText}>完成</Text>
        </Pressable>
      ) : null}

      {/* 加载提示：调相册和识别截图时都要有回应，不能让人对着一张静止的表格等 */}
      <Animated.View
        style={[styles.loadingWrap, { opacity: loadingOp }]}
        pointerEvents="none"
      >
          <View style={styles.loadingCard}>
            <ActivityIndicator color={colors.primary} />
            <Text style={styles.loadingText}>
              {pickOpening ? '正在打开相册…' : '正在识别截图…'}
            </Text>
          </View>
      </Animated.View>

      {/* 不在本周时，右下角加号左边浮出「回到本周」 */}
      {!isThisWeek && !selectMode ? (
        <BackToNow
          bottom={bottomInset + 4}
          right={insets.right + sideInset + 68}
          onPress={() => setWeekOffset(0)}
        />
      ) : null}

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
        onDismiss={onCardDismiss}
        onChat={() => {
          if (!requireKey()) return;
          // 同理：等卡片 dismiss 完再弹下一个 Modal
          setShowAdd(false);
          setTimeout(() => setShowPrompt(true), Platform.OS === 'ios' ? 320 : 60);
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

      <OverlapSheet
        items={overlapList}
        onClose={() => setOverlapList([])}
        onPick={(e) => {
          // 不清空重叠列表：详情关掉之后要能回到这张列表
          setSelected(e);
        }}
      />

      <EventDetail
        event={selected}
        onClose={() => setSelected(null)}
        onEdit={(e) => {
          // 详情保留在下面，编辑关掉后回到详情，而不是一路退回首页
          setEditing(e);
        }}
        onDelete={(id) => {
          removeEvent(id);
          setSelected(null);
        }}
      />

      <EventEdit
        event={editing}
        onClose={() => setEditing(null)}
        onSave={(patch) => {
          if (!editing) return;
          updateEvent(editing.id, patch);
          // 详情页用的是 selected 里的快照，保存后同步过去，关掉编辑立刻能看到新值
          setSelected({ ...editing, ...patch });
          setEditing(null);
        }}
      />

      {/* 通用提示：Web 上 Alert 不生效，所以自己画一个 */}
      <ConfirmModal
        visible={!!alertState}
        title={alertState?.title ?? ''}
        message={alertState?.message}
        confirmText={alertState?.confirmText ?? '知道了'}
        cancelText={alertState?.cancelText ?? null}
        danger={alertState?.danger ?? false}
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

/**
 * 「回到本周」。
 * 只在翻到别的周时出现，位置在右下角加号左边。
 */
function BackToNow({
  bottom,
  right,
  onPress,
}: {
  bottom: number;
  right: number;
  onPress: () => void;
}) {
  const anim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    // 直接在最终位置渐显，不做位移：小胶囊滑上来反而像「飞过来」
    Animated.timing(anim, {
      toValue: 1,
      duration: 220,
      easing: Easing.bezier(0.22, 1, 0.36, 1),
      useNativeDriver: Platform.OS !== 'web',
    }).start();
  }, [anim]);

  return (
    <Animated.View
      pointerEvents="box-none"
      style={[styles.backNowWrap, { bottom, right, opacity: anim }]}
    >
      <Pressable
        onPress={onPress}
        style={({ pressed }) => [styles.backNow, pressed && styles.backNowPressed]}
      >
        <Text style={styles.backNowText}>回到本周</Text>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surface2 },
  /** 周表区域：只吃顶部安全区，底部留给悬浮控件 */
  gridArea: { flex: 1 },
  bottomBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.outline,
  },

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
    backgroundColor: '#23232B',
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

  batchBtn: {
    position: 'absolute',
    height: 40,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  batchBtnText: { fontSize: 13, fontWeight: '600', color: colors.onSurface2 },
  deleteBtn: {
    position: 'absolute',
    height: 40,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteBtnText: { fontSize: 13, fontWeight: '600', color: colors.danger },
  doneBtn: {
    position: 'absolute',
    height: 42,
    paddingHorizontal: 20,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  doneBtnText: { fontSize: 14, fontWeight: '600', color: colors.primary },
  /** 轻拟物：底色比背景略深，左上亮边、右下暗边，阴影很浅 */
  soft: {
    backgroundColor: '#EFF0F7',
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderBottomWidth: 1,
    borderRightWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.95)',
    borderLeftColor: 'rgba(255,255,255,0.95)',
    borderBottomColor: 'rgba(188,193,214,0.85)',
    borderRightColor: 'rgba(188,193,214,0.85)',
    ...Platform.select({
      ios: {
        shadowColor: '#AEB4CB',
        shadowOpacity: 0.5,
        shadowRadius: 5,
        shadowOffset: { width: 2, height: 3 },
      },
      android: { elevation: 2 },
      default: { boxShadow: '2px 3px 6px rgba(174,180,203,0.5), -1px -1px 3px rgba(255,255,255,0.9)' } as object,
    }),
  },
  /** 按下去：光照方向翻过来，像真的被按凹 */
  softPressed: {
    backgroundColor: '#E7E8F1',
    borderTopColor: 'rgba(188,193,214,0.85)',
    borderLeftColor: 'rgba(188,193,214,0.85)',
    borderBottomColor: 'rgba(255,255,255,0.95)',
    borderRightColor: 'rgba(255,255,255,0.95)',
    shadowOpacity: 0.16,
    shadowRadius: 2,
    shadowOffset: { width: 1, height: 1 },
  },
  settingsBtn: {
    position: 'absolute',
    width: 40,
    height: 40,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },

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
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    // 轻拟物：亮边在上、暗边在下，阴影只留一点点接触感，不再「浮」起来
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.45)',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(38,32,120,0.55)',
    ...Platform.select({
      ios: {
        shadowColor: '#3B3499',
        shadowOpacity: 0.28,
        shadowRadius: 4,
        shadowOffset: { width: 1, height: 3 },
      },
      android: { elevation: 2 },
      default: { boxShadow: '1px 3px 5px rgba(59,52,153,0.28)' } as object,
    }),
  },
  fabIcon: { color: '#fff', fontSize: 19, lineHeight: 22, fontWeight: '400' },
  /** 录音时按钮留在原地但不显示 */
  fabHidden: { opacity: 0 },

  loadingWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: radius.lg,
    backgroundColor: '#FFFFFF',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.outline,
    ...Platform.select({
      ios: {
        shadowColor: '#20203A',
        shadowOpacity: 0.14,
        shadowRadius: 16,
        shadowOffset: { width: 0, height: 6 },
      },
      android: { elevation: 6 },
      default: { boxShadow: '0 6px 16px rgba(32,32,58,0.14)' } as object,
    }),
  },
  loadingText: { fontSize: 12.5, color: colors.onSurface2 },

  /** 「回到本周」：居中、半透明，压在日程上也看得见底下的格子 */
  backNowWrap: {
    position: 'absolute',
    // 靠右下角，紧挨着加号左侧
    alignItems: 'flex-end',
    // 不设 zIndex：这里的层级交给渲染顺序，结果面板 / 详情面板在它后面渲染，自然盖住它
  },
  backNow: {
    height: 30,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#EFF0F7',
    borderWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.95)',
    borderLeftColor: 'rgba(255,255,255,0.95)',
    borderBottomColor: 'rgba(188,193,214,0.85)',
    borderRightColor: 'rgba(188,193,214,0.85)',
    ...Platform.select({
      ios: {
        shadowColor: '#AEB4CB',
        shadowOpacity: 0.45,
        shadowRadius: 4,
        shadowOffset: { width: 1, height: 2 },
      },
      default: {},
    }),
    // 用不透明底色 + 亮暗边框做轻拟物；不再用半透明 + shadow，
    // 那样 RN 新架构每帧都要从 alpha 推形状，会刷 shadow 警告
  },
  backNowPressed: {
    backgroundColor: '#E7E8F1',
    borderTopColor: 'rgba(188,193,214,0.85)',
    borderLeftColor: 'rgba(188,193,214,0.85)',
    borderBottomColor: 'rgba(255,255,255,0.95)',
    borderRightColor: 'rgba(255,255,255,0.95)',
  },
  backNowText: { fontSize: 12, fontWeight: '600', color: colors.primary },
});
