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
import BottomBar from '../components/BottomBar';
import ConfirmModal from '../components/ConfirmModal';
import EventDetail from '../components/EventDetail';
import ActionConfirm from '../components/ActionConfirm';
import EventEdit from '../components/EventEdit';
import OverlapSheet from '../components/OverlapSheet';
import ResultSheet from '../components/ResultSheet';
import VoiceBar from '../components/VoiceBar';
import ListView from '../components/ListView';
import WeekGrid from '../components/WeekGrid';
import { AIError, createProvider } from '../lib/ai/provider';
import type { Draft } from '../lib/fallback';
import { parseImage } from '../lib/parse';
import { parseTurn, resolveTarget, type TurnChanges } from '../lib/actions';
import { mondayOf, weekDates, weekNumber, weekOfYear } from '../lib/date';
import { useVoice } from '../lib/voice';
import { describeConflicts, findConflicts } from '../lib/conflict';
import { configureNotificationHandler, syncReminders } from '../lib/notify';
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
  const [busy, setBusy] = useState(false);
  /**
   * 相册调起中。
   * 从点下按钮一直保持到选择器返回（取消/选完），中间不熄灭：
   * 之前一等到卡片关掉就置 false，会漏出「正在识别截图」的错误文案。
   */
  const [pickOpening, setPickOpening] = useState(false);
  /** 加载提示的透明度：进出都淡，不要「啪」地出现 */
  const loadingOp = useRef(new Animated.Value(0)).current;
  const loading = pickOpening || busy;

  /** 通知：注册前台展示策略；日程或开关变化时整体重排提醒 */
  useEffect(() => {
    configureNotificationHandler();
  }, []);

  useEffect(() => {
    void syncReminders(events, settings.notify?.enabled ?? false, settings.notify?.beforeMin ?? 10);
  }, [events, settings.notify?.enabled, settings.notify?.beforeMin]);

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
  /** 语音/文字要求修改或删除时的待确认动作 */
  const [pendingAction, setPendingAction] = useState<{
    intent: 'edit' | 'delete';
    event: ScheduleEvent;
    changes: TurnChanges;
  } | null>(null);
  /** 正在改的草稿下标（结果确认面板里点编辑） */
  const [editingDraft, setEditingDraft] = useState<number | null>(null);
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

  /**
   * 列表的日期序列。
   *
   * 不做"学期制"——这个日程表应该全年可用，所以默认覆盖**整年**：
   * 从有日程的年份 / 今年的 1 月 1 日，到最晚日程年份 / 今年的 12 月 31 日。
   * 一次渲染 365 天左右的空壳是可行的（每天只有一个标题 + 一行提示），
   * 不追求无限滚动，是为了保证"任何时候打开，年初到年末都在"。
   */
  const listDates = useMemo(() => {
    const today = dayjs();
    const years = [today.year(), ...events.map((e) => dayjs(e.date).year())];
    const startYear = Math.min(...years);
    const endYear = Math.max(...years);
    const out: string[] = [];
    let cur = dayjs(`${startYear}-01-01`);
    const end = dayjs(`${endYear}-12-31`);
    while (cur.isBefore(end) || cur.isSame(end, 'day')) {
      out.push(cur.format('YYYY-MM-DD'));
      cur = cur.add(1, 'day');
    }
    return out;
  }, [events]);

  /**
   * 周 / 列表 切换。
   *
   * 这一版先做交叉淡入（120ms 出 / 180ms 入），把两个视图与数据打通；
   * 下一版再加「每个日程块从列宽矩形飞到列表行」的几何插值层，
   * 避免为了动画先写一堆测量代码、把数据流搅乱。
   */
  const [view, setView] = useState<'week' | 'list'>('week');
  const viewFade = useRef(new Animated.Value(1)).current;
  /** 切入列表要滚到的那一天 */
  const [listFocusDate, setListFocusDate] = useState<string | null>(null);
  /** 列表视口顶部那一天：切回周视图时据此定位 */
  const [listTopDate, setListTopDate] = useState<string | null>(null);
  const VIEW_FADE_OUT = 130;
  const VIEW_FADE_IN = 200;

  /**
   * 周 / 列表 切换时的落点：
   * 周 → 列表：本周落在今天；其它周落在那一周的周一。
   * 列表 → 周：按列表视口顶部那一天所在的周。
   */
  const toggleView = useCallback(() => {
    if (view === 'week') {
      // 周 → 列表：不做交叉淡入（那是双重动画，会闪）。列表自己负责亮起来。
      setListFocusDate(weekOffset === 0 ? dayjs().format('YYYY-MM-DD') : weeks[1].dates[0]);
      setView('list');
    } else {
      const topDate = listTopDate ?? dayjs().format('YYYY-MM-DD');
      const diff = mondayOf(dayjs(topDate)).diff(mondayOf(dayjs()), 'week');
      setWeekOffset(diff);
      setView('week');
    }
  }, [view, weekOffset, weeks, listTopDate]);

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

  /** 当前这一页（本周视图里正在看的那一周）的全部日程 id */
  const thisWeekIds = useMemo(() => {
    const ids = new Set<string>();
    for (const d of weeks[1]?.dates ?? []) {
      for (const e of byDate[d] ?? []) ids.add(e.id);
    }
    return ids;
  }, [weeks, byDate]);

  const allThisWeekSelected =
    thisWeekIds.size > 0 && [...thisWeekIds].every((id) => selectedIds.has(id));

  const toggleSelectAllThisWeek = useCallback(() => {
    setSelectedIds((prev) => {
      const ids = [...thisWeekIds];
      const all = ids.length > 0 && ids.every((id) => prev.has(id));
      const next = new Set(prev);
      for (const id of ids) {
        if (all) next.delete(id);
        else next.add(id);
      }
      return next;
    });
  }, [thisWeekIds]);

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
  /** 保存前查冲突：有重叠就提醒一次，确认了才写 */
  const saveWithConflictCheck = (drafts: DraftEvent[], done: () => void) => {
    const all = useAppStore.getState().events;
    const hits = drafts.flatMap((d) => findConflicts({ id: '', date: d.date, startTime: d.startTime, endTime: d.endTime }, all));
    if (hits.length === 0) {
      done();
      return;
    }
    const unique = Array.from(new Map(hits.map((h) => [h.id, h])).values());
    showAlert(
      '和已有日程时间重叠',
      `${describeConflicts(unique)}\n\n仍然要加进去吗？`,
      done,
      '仍然添加',
      { cancelText: '取消', danger: true },
    );
  };

  const save = (d: DraftEvent) => {
    saveWithConflictCheck([d], () => {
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
    });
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
  /**
   * 一句话 / 语音的统一入口。
   *
   * 先判断用户是要新建、修改还是删除已有日程；
   * 修改与删除都只弹确认卡片，确认后才落库。
   */
  const applyTurn = async (text: string) => {
    const turn = await parseTurn(text, aiConfig, settings.courses, profile?.summary);
    if (turn.intent === 'create') {
      if (turn.drafts.length === 0) {
        throw new AIError('没听出要记什么，说具体点试试', 'bad-response');
      }
      setDrafts(turn.drafts);
      setShowResult(true);
      return;
    }
    const target = resolveTarget(events, turn.target);
    if (!target) {
      throw new AIError(
        turn.intent === 'delete' ? '没找到要删的那条，说具体点试试' : '没找到要改的那条，说具体点试试',
        'bad-response',
      );
    }
    setPendingAction({ intent: turn.intent, event: target, changes: turn.changes });
  };

  const submitSentence = async (text: string) => {
    setBusy(true);
    try {
      await applyTurn(text);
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

      await applyTurn(text);
      const t2 = Date.now();
      // 语音链路是两个串行请求：先 ASR 出文字，再让模型抽事件。
      // 慢的时候先看这两段各花多久，别猜。
      if (__DEV__) {
        console.log(`[voice] 录音 ${(rec.durationMs / 1000).toFixed(1)}s → ASR ${t1 - t0}ms → 解析 ${t2 - t1}ms`);
      }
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
    saveWithConflictCheck(kept, () => {
      const ids = addCandidates(kept);
      ids.forEach((id) => confirm(id));
      setShowResult(false);
      setDrafts([]);
      const first = dayjs(kept[0].date);
      const diffWeeks = first.startOf('week').diff(dayjs().startOf('week'), 'week');
      setWeekOffset(diffWeeks);
    });
  };

  const swipeWeek = useCallback((delta: 1 | -1) => {
    setWeekOffset((v) => v + delta);
  }, []);

  return (
    <View style={styles.root}>
      <View style={[styles.gridArea, { paddingTop: insets.top, paddingBottom: bottomBarH }]}>
        <View style={{ flex: 1 }}>
          {view === 'week' ? (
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
          ) : (
            <ListView
              dates={listDates}
              focusDate={listFocusDate}
              onTopDateChange={setListTopDate}
              events={byDate}
              onPressEdit={(e) => setEditing(e)}
              onPressDelete={(e) => {
                showAlert(
                  '删除这条日程？',
                  `${e.title} ${e.startTime ?? ''}`.trim(),
                  () => removeEvent(e.id),
                  '删除',
                  { cancelText: '取消', danger: true },
                );
              }}
              onPressDeadlines={setOverlapList}
              bottomInset={bottomBarH}
              topInset={0}
              semesterStart={settings.semesterStart}
            />
          )}
        </View>
      </View>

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

      {/* 底栏：分格工具栏。加号槽位里是原本那个「点按添加 / 按住说话」的按钮 */}
      <BottomBar
        selecting={selectMode}
        selectedCount={selectedIds.size}
        canBackToNow={!isThisWeek}
        height={bottomBarH}
        safeBottom={insets.bottom}
        leftInset={insets.left}
        rightInset={insets.right}
        voiceActive={recording || transcribing}
        voiceOverlay={
          <VoiceInline
            visible={recording || transcribing}
            seconds={seconds}
            level={voice.level}
            hasMetering={voice.hasMetering}
            cancelling={cancelling}
            transcribing={transcribing}
          />
        }
        onSettings={() => router.push('/settings')}
        onSelect={() => {
          if (selectMode) return;
          setSelectedIds(new Set());
          setSelectMode(true);
        }}
        onDelete={askDeleteSelected}
        onSearch={() => router.push('/search')}
        view={view}
        onToggleView={toggleView}
        onSelectAll={toggleSelectAllThisWeek}
        allSelected={allThisWeekSelected}
        onBackToNow={() => setWeekOffset(0)}
        onDone={exitSelect}
        onAdd={() => setShowAdd(true)}
        addSlot={
          <Animated.View
            style={[
              styles.fabSlot,
              {
                transform: [
                  { scale: fabPress.interpolate({ inputRange: [0, 1], outputRange: [1, 0.94] }) },
                ],
              },
            ]}
            {...fabPan.panHandlers}
          >
            <View style={styles.addRing}>
              <Text style={styles.addGlyph}>＋</Text>
            </View>
          </Animated.View>
        }
      />

      <AddCard
        visible={showAdd}
        onClose={() => setShowAdd(false)}
        onSave={save}
        onPickImage={pickImage}
        onDismiss={onCardDismiss}
        onSentence={(text) => {
          setShowAdd(false);
          void submitSentence(text);
        }}
      />

      <ResultSheet
        visible={showResult}
        drafts={drafts}
        onClose={() => setShowResult(false)}
        onRemove={(i) => setDrafts((list) => list.filter((_, idx) => idx !== i))}
        onEdit={(i) => setEditingDraft(i)}
        onConfirm={commitDrafts}
      />

      {/* 修改 / 删除已有日程：先确认，再落库 */}
      <ActionConfirm
        visible={!!pendingAction}
        intent={pendingAction?.intent ?? 'delete'}
        event={pendingAction?.event ?? null}
        changes={pendingAction?.changes ?? {}}
        onCancel={() => setPendingAction(null)}
        onEdit={() => {
          if (!pendingAction) return;
          setEditing({ ...pendingAction.event, ...pendingAction.changes });
          setPendingAction(null);
        }}
        onConfirm={() => {
          if (!pendingAction) return;
          if (pendingAction.intent === 'delete') {
            removeEvent(pendingAction.event.id);
          } else {
            updateEvent(pendingAction.event.id, pendingAction.changes);
            setSelected({ ...pendingAction.event, ...pendingAction.changes });
          }
          setPendingAction(null);
        }}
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
        event={
          editingDraft !== null && drafts[editingDraft]
            ? {
                id: `draft-${editingDraft}`,
                title: drafts[editingDraft].title,
                kind: drafts[editingDraft].kind,
                date: drafts[editingDraft].date,
                startTime: drafts[editingDraft].startTime,
                endTime: drafts[editingDraft].endTime,
                location: drafts[editingDraft].location,
                source: drafts[editingDraft].source,
                sourceText: drafts[editingDraft].sourceText,
                confidence: drafts[editingDraft].confidence,
                status: 'pending',
                createdAt: new Date().toISOString(),
              }
            : editing
        }
        onClose={() => {
          setEditing(null);
          setEditingDraft(null);
        }}
        onSave={(patch) => {
          if (editingDraft !== null) {
            setDrafts((list) => list.map((d, idx) => (idx === editingDraft ? { ...d, ...patch } : d)));
            setEditingDraft(null);
            return;
          }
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

/** 录音时盖在底栏上的一整条：白底 + 波形 + 提示，按钮点不到（被盖住且被禁用） */
function VoiceInline(props: {
  visible: boolean;
  seconds: number;
  level: Animated.Value;
  hasMetering: boolean;
  cancelling: boolean;
  transcribing: boolean;
}) {
  return (
    <View style={styles.voiceInline}>
      <VoiceBar {...props} inline />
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

  batchBtnText: { fontSize: 13, fontWeight: '600', color: colors.onSurface2 },
  deleteBtnText: { fontSize: 13, fontWeight: '600', color: colors.danger },
  doneBtnText: { fontSize: 14, fontWeight: '600', color: colors.primary },
  /** 轻拟物：底色比背景略深，左上亮边、右下暗边，阴影很浅 */
  /** 按下去：光照方向翻过来，像真的被按凹 */

  voiceInline: { flex: 1, backgroundColor: colors.surface },
  /** 加号槽位：撑满底栏那一格，手势就挂在这里 */
  fabSlot: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  addRing: {
    width: 30,
    height: 30,
    borderRadius: radius.pill,
    borderWidth: 1.2,
    borderColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addGlyph: { fontSize: 16, lineHeight: 18, color: colors.primary, fontWeight: '400' },
  /** 手势容器：和按钮同大小，避免 responder 抢到整屏 */
  loadingWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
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

  /** 「回到本周」：居中、半透明，压在日程上也看得见底下的格子 */});
