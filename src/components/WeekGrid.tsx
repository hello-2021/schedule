import dayjs from 'dayjs';
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  LayoutChangeEvent,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';

import { normalizeTime, shortDate } from '../lib/date';
import { colors, eventColors, layout } from '../theme/tokens';
import type { ScheduleEvent } from '../types';

const SIDEBAR_W = layout.sidebarWidth;
const TIME_W = 18;

/**
 * 松手后带着手指的速度冲出去，然后长尾减速——后段慢的时间要比普通 ease-out 更长，
 * 所以用一条「前段很快逼近终点、后段长时间贴过去」的曲线。
 */

/** |vy| 超过它才算「想翻页」，慢拖和停住都不翻 */
const FLICK_VY = 0.3;

/**
 * 换周与滚轮共用同一条曲线：两端缓、中间稍快，收尾柔和。
 * 控制点取自 iOS 的 easeInEaseOut 手感（起势快、末端长尾）。
 */
const SWIPE_EASE = Easing.bezier(0.34, 0.72, 0.06, 1);

/** 一天的分段结果（layoutDay 的返回类型，抽到模块级供子组件复用） */
type BarItem = {
  kind: 'bar';
  key: string;
  e: ScheduleEvent;
  top: number;
  height: number;
  showTitle: boolean;
};
type ZoneItem = {
  kind: 'zone';
  key: string;
  members: ScheduleEvent[];
  top: number;
  height: number;
  identical: boolean;
};
type DayLayout = {
  bars: BarItem[];
  zones: ZoneItem[];
  /** 只有截止时间的日程：用圆点标注，不占时间块 */
  deadlines: ScheduleEvent[];
  totalH: number;
};
const EMPTY_LAYOUT: DayLayout = { bars: [], zones: [], deadlines: [], totalH: 0 };

/** '#RRGGBB' + 透明度 → rgba 字符串；用来做淡化的边框 */
function alpha(hex: string, a: number): string {
  const h = hex.replace('#', '');
  if (h.length !== 6) return hex;
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${a})`;
}

/** 多选参数缺省时的稳定引用，避免每次渲染都换新 Set 把 memo 打穿 */
const EMPTY_IDS: Set<string> = new Set();
const noop = () => {};

/**
 * 左栏只在这些整点标数字。
 * 原来写的是「每 3 小时标一个」（03/06/09…），按你给的表换成白名单，其余留空。
 */
const HOUR_LABELS = [2, 6, 8, 10, 12, 14, 16, 18, 19, 21, 23];

export interface WeekPage {
  dates: string[];
  label: number | null;
}

interface Props {
  /** 上一周 / 当前周 / 下一周，三屏常驻，滑到哪都是画好的表 */
  weeks: WeekPage[];
  events: Record<string, ScheduleEvent[]>;
  /** 当前这周就是本周：周数后面挂「（本周）」 */
  isThisWeek: boolean;
  onPressEvent?: (e: ScheduleEvent) => void;
  /** 同一时间段有多条完全重叠的日程时，一次性把它们都给出去 */
  onPressOverlap?: (list: ScheduleEvent[]) => void;
  onSwipeWeek?: (delta: 1 | -1) => void;
  /** 多选模式：点日程 = 选中/取消，不打开详情 */
  selectMode?: boolean;
  selectedIds?: Set<string>;
  onToggleSelect?: (members: ScheduleEvent[]) => void;
}

export function colorOf(e: ScheduleEvent) {
  if (e.kind === 'class') {
    const palette = eventColors.course;
    let h = 0;
    for (let i = 0; i < e.title.length; i++) h = (h * 31 + e.title.charCodeAt(i)) >>> 0;
    return palette[h % palette.length];
  }
  switch (e.kind) {
    case 'exam':
      return eventColors.exam;
    case 'deadline':
      return eventColors.deadline;
    case 'arrangement':
      return eventColors.meeting;
    case 'planned':
      return eventColors.planned;
    default:
      return eventColors.other;
  }
}

function useCrossFade(key: string) {
  const [cur, setCur] = useState(key);
  const [prev, setPrev] = useState<string | null>(null);
  const inOp = useRef(new Animated.Value(1)).current;
  const outOp = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (key === cur) return;
    // 连着变两次时，把还没淡完的旧层直接丢掉，避免叠出中间态
    setPrev(cur);
    setCur(key);
    inOp.setValue(0);
    outOp.setValue(1);
    Animated.parallel([
      Animated.timing(inOp, {
        toValue: 1,
        duration: 380,
        easing: Easing.bezier(0.12, 0.9, 0.2, 1),
        useNativeDriver: true,
      }),
      Animated.timing(outOp, {
        toValue: 0,
        duration: 260,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
    ]).start(({ finished }) => {
      if (finished) setPrev(null);
    });
  }, [key, cur, inOp, outOp]);

  return { cur, prev, inOp, outOp };
}

function FadeDate({ value, style }: { value: string; style?: object }) {
  const { cur, prev, inOp, outOp } = useCrossFade(value);
  return (
    <View style={styles.fadeBox}>
      <Animated.Text style={[style, { opacity: inOp }]} numberOfLines={1}>
        {cur}
      </Animated.Text>
      {prev !== null ? (
        <Animated.Text
          style={[style, styles.fadeLayer, styles.fadeCenter, { opacity: outOp }]}
          numberOfLines={1}
        >
          {prev}
        </Animated.Text>
      ) : null}
    </View>
  );
}

function WeekLabel({
  label,
  isCurrent,
  style,
}: {
  label: string;
  isCurrent: boolean;
  style?: object;
}) {
  const key = `${label}${isCurrent ? '*' : ''}`;
  const { cur, prev, inOp, outOp } = useCrossFade(key);
  const text = cur.replace(/\*$/, '');
  const thisWeek = cur.endsWith('*');
  const prevText = prev ? prev.replace(/\*$/, '') : null;
  const prevThisWeek = prev ? prev.endsWith('*') : false;

  return (
    <View style={styles.fadeBox}>
      <Animated.Text style={[style, { opacity: inOp }]} numberOfLines={1}>
        {text}
        {thisWeek ? <Text style={styles.thisWeek}>（本周）</Text> : null}
      </Animated.Text>
      {prevText !== null ? (
        <Animated.Text style={[style, styles.fadeLayer, { opacity: outOp }]} numberOfLines={1}>
          {prevText}
          {prevThisWeek ? <Text style={styles.thisWeek}>（本周）</Text> : null}
        </Animated.Text>
      ) : null}
    </View>
  );
}

/** 三页网格。memo 固定住：换周时只有表头在变，这三页不该跟着重画 */
/**
 * 单页（一周）。
 *
 * 拆出来并 memo：换周时三页都要重画，但**多选切换只有中间那页需要重画**。
 * 不拆的话 selectedIds 一变三页整棵子树都重建，真机上能感到一顿。
 */
const WeekPageView = memo(function WeekPageView({
  wk,
  dayLayouts,
  rowH,
  hourCount,
  gridH,
  pressRef,
  overlapRef,
  selectMode,
  selectedIds,
  onToggle,
  interactive,
}: {
  wk: WeekPage;
  dayLayouts: Map<string, DayLayout>;
  rowH: number;
  hourCount: number;
  gridH: number;
  pressRef: React.MutableRefObject<((e: ScheduleEvent) => void) | undefined>;
  overlapRef: React.MutableRefObject<((list: ScheduleEvent[]) => void) | undefined>;
  selectMode: boolean;
  selectedIds: Set<string>;
  onToggle: (members: ScheduleEvent[]) => void;
  interactive: boolean;
}) {
  return (
    <View style={{ height: gridH }} pointerEvents={interactive ? 'auto' : 'none'}>
    <View
      key={wk.dates[0]}
      style={{ height: gridH }}
      pointerEvents={interactive ? 'auto' : 'none'}
    >
      {/* 横线整宽画一次，不再每列每格都画：168 个格子 → 24 条线 */}
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        {Array.from({ length: hourCount }, (_, h) => (
          <View key={h} style={[styles.hLine, { height: rowH }]} />
        ))}
      </View>

      <View style={styles.gridRow}>
        {wk.dates.map((d, idx) => {
          const layout = dayLayouts.get(d) ?? EMPTY_LAYOUT;
          return (
            <View key={d} style={[styles.dayCol, idx > 0 && styles.dayColBorder]}>
              {/* 日程：按时间段切好的矩形；重叠段不填色，只画虚线框 */}
              {layout.bars.map((b) => {
                const c = colorOf(b.e);
                const selected = selectMode && selectedIds.has(b.e.id);
                const showTitle = b.showTitle && b.height >= 8;
                const showPlace = showTitle && b.height >= 18 && !!b.e.location;
                return (
                  <Pressable
                    key={b.key}
                    onPress={() => {
                      if (selectMode) onToggle([b.e]);
                      else pressRef.current?.(b.e);
                    }}
                    style={({ pressed }) => [
                      styles.block,
                      {
                        top: b.top,
                        height: b.height,
                        borderColor: c.fg,
                        // 左右两侧压到 45%，底边更淡（18%）：上边保持实色作为起点
                        borderLeftColor: alpha(c.fg, 0.45),
                        borderRightColor: alpha(c.fg, 0.45),
                        borderBottomColor: alpha(c.fg, 0.18),
                        backgroundColor: selected ? 'rgba(79,70,229,0.14)' : 'transparent',
                        opacity: pressed ? 0.7 : 1,
                      },
                      selected && styles.blockSelected,
                    ]}
                  >
                  </Pressable>
                );
              })}

              {/* 文字单独一层：越靠下的日程文字越靠上，避免被下一块的底边压住 */}
              {layout.bars.map((b, i) => {
                if (!b.showTitle || b.height < 8) return null;
                const c = colorOf(b.e);
                const showPlace = b.height >= 18 && !!b.e.location;
                return (
                  <View
                    key={`label-${b.key}`}
                    pointerEvents="none"
                    style={[
                      styles.barLabel,
                      { top: b.top + 1, zIndex: 10 + i },
                    ]}
                  >
                    <View style={styles.labelMask}>
                      <Text
                        style={[styles.blockTitle, { color: c.fg }]}
                        numberOfLines={1}
                        ellipsizeMode="tail"
                      >
                        {b.e.title}
                      </Text>
                      {showPlace ? (
                        <Text
                          style={[styles.blockMeta, { color: c.fg }]}
                          numberOfLines={1}
                          ellipsizeMode="tail"
                        >
                          {b.e.location}
                        </Text>
                      ) : null}
                    </View>
                  </View>
                );
              })}

              {layout.zones.map((z) => (
                <Pressable
                  key={z.key}
                  onPress={() => {
                    if (selectMode) onToggle(z.members);
                    else overlapRef.current?.(z.members);
                  }}
                  style={({ pressed }) => [
                    styles.zone,
                    {
                      top: z.top,
                      height: z.height,
                      backgroundColor: z.identical ? '#EDEDF4' : 'transparent',
                      opacity: pressed ? 0.7 : 1,
                    },
                  ]}
                >
                  {z.identical ? (
                    <View style={styles.blockInner}>
                      <Text style={styles.zoneTitle} numberOfLines={1}>
                        重叠 {z.members.length}
                      </Text>
                    </View>
                  ) : null}
                </Pressable>
              ))}

              {/* 只有截止时间的日程：右下角一个小空心圆点，不占时间块也不压标题 */}
              {layout.deadlines.length > 0 ? (
                <Pressable
                  onPress={() => {
                    if (layout.deadlines.length === 1) pressRef.current?.(layout.deadlines[0]);
                    else overlapRef.current?.(layout.deadlines);
                  }}
                  style={({ pressed }) => [styles.deadlineDot, pressed && { opacity: 0.6 }]}
                  hitSlop={10}
                >
                  <View
                    style={[
                      styles.deadlineRing,
                      { borderColor: colorOf(layout.deadlines[0]).fg },
                    ]}
                  >
                    {layout.deadlines.length > 1 ? (
                      <Text style={[styles.deadlineCount, { color: colorOf(layout.deadlines[0]).fg }]}>
                        {layout.deadlines.length}
                      </Text>
                    ) : null}
                  </View>
                </Pressable>
              ) : null}
            </View>
          );
        })}
      </View>
    </View>

    </View>
  );
});

const WeekPages = memo(function WeekPages({
  weeks,
  events,
  rowH,
  hourCount,
  startHour,
  gridH,
  pressRef,
  overlapRef,
  selectMode,
  selectedIds,
  onToggle,
}: {
  weeks: WeekPage[];
  events: Record<string, ScheduleEvent[]>;
  rowH: number;
  hourCount: number;
  startHour: number;
  gridH: number;
  pressRef: React.MutableRefObject<((e: ScheduleEvent) => void) | undefined>;
  overlapRef: React.MutableRefObject<((list: ScheduleEvent[]) => void) | undefined>;
  selectMode: boolean;
  selectedIds: Set<string>;
  onToggle: (members: ScheduleEvent[]) => void;
}) {
  const toMin = (t?: string) => {
    if (!t) return null;
    const [h, m] = normalizeTime(t).split(':').map(Number);
    return Number.isNaN(h) || Number.isNaN(m) ? null : h * 60 + m;
  };

  /**
   * 一天的排版：按「时间段」切矩形，而不是整场日程画一整块。
   *
   * 1. 相邻不算重叠：A 在 9:45 结束、B 在 9:45 开始，用严格小于判定，算首尾相接。
   * 2. 有交集的日程聚成一簇，取簇内全部起止点排序，相邻两点之间就是最小片段。
   * 3. 片段只被 1 场覆盖 → 画成它的色块（文字放在该事件的第一段）；
   *    被 ≥2 场覆盖 → 画成透明虚线框，重叠区不再有任何填充，
   *    下面那段自然露出的是别的日程的分段色块。
   * 4. 整个簇下面铺一层纯白底，只挡时间格线。
   */
  const layoutDay = (list: ScheduleEvent[]) => {
    const base = startHour * 60;
    const totalH = rowH * hourCount;

    const geom = (st: number, en: number) => {
      const top = ((st - base) / 60) * rowH + 1;
      if (top > totalH) return null;
      const clamped = Math.max(0, Math.min(totalH - 8, top));
      const h = Math.max(5, Math.min(((en - st) / 60) * rowH - 1, totalH - clamped));
      return { top: clamped, height: h };
    };

    type Bar = {
      kind: 'bar';
      key: string;
      e: ScheduleEvent;
      top: number;
      height: number;
      showTitle: boolean;
    };
    type Zone = {
      kind: 'zone';
      key: string;
      members: ScheduleEvent[];
      top: number;
      height: number;
      identical: boolean;
    };

    const bars: Bar[] = [];
    const zones: Zone[] = [];
    /** 只有截止、没有具体时间的日程：用圆点标注，不占时间块 */
    const deadlines: ScheduleEvent[] = [];
    const titled = new Set<string>();

    const spans: Array<{ e: ScheduleEvent; st: number; en: number }> = [];
    for (const e of list) {
      const st = toMin(e.startTime);
      if (st === null) {
        // 没有具体时间（截止这类）：不占时间块，只留一个圆点标记，
        // 免得整条底板盖住当天的日程标题
        deadlines.push(e);
        continue;
      }
      const en = toMin(e.endTime) ?? st + 60;
      if (en > st) spans.push({ e, st, en });
    }

    spans.sort((a, b) => a.st - b.st || b.en - a.en);

    /**
     * 聚簇：只用「起止完全相同」来分组。
     *
     * 部分重叠已经不做特殊显示了——空心描边本来就能看出交叠，
     * 再切分只会把格子切碎。每个日程各自成簇，走下面只有一条的分支。
     * （旧的「时段切分」实现留在文件末尾的注释里备用。）
     */
    const clusters: Array<{ items: typeof spans; st: number; en: number; key: string }> = [];
    for (const sp of spans) {
      const key = `${sp.st}-${sp.en}`;
      const same = clusters.find((c) => c.key === key);
      if (same) same.items.push(sp);
      else clusters.push({ items: [sp], st: sp.st, en: sp.en, key });
    }

    for (const c of clusters) {
      if (c.items.length === 1) {
        const it = c.items[0];
        const g = geom(it.st, it.en);
        if (!g) continue;
        bars.push({
          kind: 'bar',
          key: `${it.e.id}-0`,
          e: it.e,
          ...g,
          showTitle: !titled.has(it.e.id),
        });
        titled.add(it.e.id);
        continue;
      }

      // 起止完全相同：直接画一整块「重叠 N」，不再切片
      const pts = Array.from(new Set(c.items.flatMap((i) => [i.st, i.en]))).sort((a, b) => a - b);
      type Piece = { st: number; en: number; key: string; members: ScheduleEvent[] };
      const pieces: Piece[] = [];
      let last: Piece | null = null;

      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        const members = c.items.filter((it) => it.st <= a && it.en >= b).map((it) => it.e);
        if (members.length === 0) continue;
        const key = members
          .map((m) => m.id)
          .sort()
          .join('|');
        if (last && last.key === key && last.en === a) last.en = b;
        else {
          last = { st: a, en: b, key, members };
          pieces.push(last);
        }
      }

      for (const p of pieces) {
        const g = geom(p.st, p.en);
        if (!g) continue;
        if (p.members.length === 1) {
          const e = p.members[0];
          const first = !titled.has(e.id);
          if (first) titled.add(e.id);
          bars.push({ kind: 'bar', key: `${e.id}-${p.st}`, e, ...g, showTitle: first });
        } else {
          const firstS = toMin(p.members[0].startTime) ?? 0;
          const firstE = toMin(p.members[0].endTime) ?? firstS + 60;
          const identical = p.members.every((m) => {
            const st = toMin(m.startTime) ?? 0;
            const en = toMin(m.endTime) ?? st + 60;
            return st === firstS && en === firstE;
          });
          zones.push({
            kind: 'zone',
            key: `zone-${p.st}-${p.key}`,
            members: p.members,
            ...g,
            identical,
          });
        }
      }
    }

    return { bars, zones, deadlines, totalH };
  };

  /** 每天的分段只跟数据、行高有关；选中态变化时不必重算 */
  const dayLayouts = useMemo(() => {
    const map = new Map<string, DayLayout>();
    for (const wk of weeks) {
      for (const d of wk.dates) map.set(d, layoutDay(events[d] ?? []));
    }
    return map;
  }, [weeks, events, rowH, hourCount, startHour]);

  return (
    <>
      {weeks.map((wk, pageIndex) => (
        <WeekPageView
          key={wk.dates[0]}
          wk={wk}
          dayLayouts={dayLayouts}
          rowH={rowH}
          hourCount={hourCount}
          gridH={gridH}
          pressRef={pressRef}
          overlapRef={overlapRef}
          selectMode={pageIndex === 1 ? selectMode : false}
          selectedIds={pageIndex === 1 ? selectedIds : EMPTY_IDS}
          onToggle={pageIndex === 1 ? onToggle : noop}
          interactive={pageIndex === 1}
        />
      ))}
    </>
  );
});

export default function WeekGrid({
  weeks,
  events,
  isThisWeek,
  onPressEvent,
  onPressOverlap,
  onSwipeWeek,
  selectMode = false,
  selectedIds,
  onToggleSelect,
}: Props) {
  const { width } = useWindowDimensions();
  const isNarrow = width < 480;

  const [gridH, setGridH] = useState(0);
  const today = dayjs().format('YYYY-MM-DD');
  const current = weeks[1];

  /** 扁平场景（横屏）只画 06:00–24:00；午夜前后真有事再回退 24 行 */
  const hasEarlyEvent = useMemo(
    () =>
      weeks.some((w) =>
        w.dates.some((d) =>
          (events[d] ?? []).some((e) => !!e.startTime && Number(e.startTime.slice(0, 2)) < 6),
        ),
      ),
    [weeks, events],
  );
  const compact = gridH > 0 && gridH / 24 < 16 && !hasEarlyEvent;
  const startHour = compact ? 6 : 0;
  const hourCount = compact ? 18 : 24;
  const rowH = gridH > 0 ? gridH / hourCount : 0;

  /**
   * 周数只有一个来源：当前周。
   * 不做预览、不做回退——滑到位、数据换了，表头跟着换，交叉淡入盖住跳变。
   */
  const shownDates = current.dates;
  const weekText = current.label ? `第${current.label}周` : '';
  const shownIsThisWeek = isThisWeek;

  const gridHRef = useRef(0);
  /**
   * 换周入场位移。
   *
   * 之前是「拖到相邻页 → 归零 → 换数据」，归零和换数据不在同一帧，
   * 必然闪出一帧旧内容。现在反过来：先换数据，再让新内容从
   * 甩动方向滑进来（位移 28pt + 淡入），全程只有一份内容，没有错位可言。
   */
  /**
   * 真实跟手的三页位移。
   *
   * 松手后动画滑到相邻整页 → 回调里换数据 → useLayoutEffect 在新内容
   * 提交前把位移归零。归零和内容切换落在同一次渲染里，
   * 所以不会出现「归零了但内容还没换」的那一帧。
   */
  const offset = useRef(new Animated.Value(0)).current;
  const pendingReset = useRef(false);
  const pressRef = useRef(onPressEvent);
  pressRef.current = onPressEvent;
  const overlapRef = useRef(onPressOverlap);
  overlapRef.current = onPressOverlap;

  const onGridLayout = (e: LayoutChangeEvent) => {
    const h = e.nativeEvent.layout.height;
    gridHRef.current = h;
    setGridH(h);
  };



  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) =>
          Math.abs(g.dy) > 8 && Math.abs(g.dy) > Math.abs(g.dx) * 1.2,
        onPanResponderMove: (_, g) => {
          // 1:1 跟手，最多拖出一屏
          const H = gridHRef.current || 0;
          offset.setValue(Math.max(-H, Math.min(H, g.dy)));
        },
        onPanResponderRelease: (_, g) => {
          const H = gridHRef.current || 0;
          const far = Math.abs(g.dy) > H * 0.22;
          if (Math.abs(g.vy) > FLICK_VY || far) {
            const dir: 1 | -1 = g.vy !== 0 ? (g.vy < 0 ? 1 : -1) : g.dy < 0 ? 1 : -1;
            const speed = Math.min(1, Math.abs(g.vy) / 1.6);
            Animated.timing(offset, {
              toValue: -dir * H,
              duration: Math.round(300 - 90 * speed),
              easing: SWIPE_EASE,
              useNativeDriver: false,
            }).start(() => {
              pendingReset.current = true;
              onSwipeWeek?.(dir);
            });
            return;
          }
          Animated.timing(offset, {
            toValue: 0,
            duration: 240,
            easing: SWIPE_EASE,
            useNativeDriver: false,
          }).start();
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  useLayoutEffect(() => {
    if (!pendingReset.current) return;
    pendingReset.current = false;
    offset.setValue(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weeks]);

  const headH = isNarrow ? 30 : layout.headerHeight;

  return (
    <View style={[styles.root, isNarrow && styles.rootNarrow]} {...pan.panHandlers}>
      {isNarrow ? (
        <View style={styles.topLabelWrap}>
          <WeekLabel label={weekText} isCurrent={shownIsThisWeek} style={styles.topLabel} />
        </View>
      ) : (
        <View style={styles.sidebar}>
          <WeekLabel label={weekText} isCurrent={shownIsThisWeek} style={styles.sidebarText} />
        </View>
      )}

      <View style={styles.main}>
        <View style={[styles.headRow, { height: headH }]}>
          <View style={{ width: TIME_W }} />
          {shownDates.map((d) => {
            const isToday = d === today;
            const day = dayjs(d);
            const weekday = ['日', '一', '二', '三', '四', '五', '六'][day.day()];
            return (
              <View key={d} style={[styles.headCell, isToday && styles.headCellToday]}>
                <Text style={[styles.headWeekday, isToday && styles.headWeekdayToday]}>
                  {weekday}
                </Text>
                <FadeDate
                  value={shortDate(d)}
                  style={[styles.headDate, isToday ? styles.headDateToday : null]}
                />
              </View>
            );
          })}
        </View>

        <View style={styles.gridBody} onLayout={onGridLayout}>
          {gridH > 0 ? (
            <>
              <View style={styles.timeRail} pointerEvents="none">
                {Array.from({ length: hourCount }, (_, i) => {
                  const h = startHour + i;
                  return (
                    <View key={h} style={{ height: rowH }}>
                      {HOUR_LABELS.includes(h) ? (
                        <Text style={styles.timeText}>{String(h).padStart(2, '0')}</Text>
                      ) : null}
                    </View>
                  );
                })}
              </View>

              <View style={styles.gridClip}>
                <Animated.View
                  shouldRasterizeIOS
                  renderToHardwareTextureAndroid
                  style={[
                    styles.pages,
                    { height: gridH * 3, top: -gridH, transform: [{ translateY: offset }] },
                  ]}
                >
                  <WeekPages
                    weeks={weeks}
                    events={events}
                    rowH={rowH}
                    hourCount={hourCount}
                    startHour={startHour}
                    gridH={gridH}
                    pressRef={pressRef}
                    overlapRef={overlapRef}
                    selectMode={selectMode}
                    selectedIds={selectedIds ?? EMPTY_IDS}
                    onToggle={onToggleSelect ?? noop}
                  />
                </Animated.View>
              </View>
            </>
          ) : null}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, flexDirection: 'row', paddingRight: 10 },
  rootNarrow: { flexDirection: 'column', paddingRight: 8, paddingTop: 2 },

  sidebar: { width: SIDEBAR_W, alignItems: 'center', justifyContent: 'center', paddingBottom: 30 },
  sidebarText: {
    fontSize: 9.5,
    lineHeight: 13,
    color: colors.onSurface3,
    fontWeight: '500',
    textAlign: 'center',
    transform: [{ rotate: '-90deg' }],
    width: 64,
  },

  topLabelWrap: { alignItems: 'center', marginBottom: 0, marginTop: -4 },
  topLabel: {
    fontSize: 11,
    lineHeight: 14,
    color: colors.onSurface3,
    fontWeight: '600',
    textAlign: 'center',
  },
  thisWeek: { color: colors.primary, fontWeight: '600' },

  fadeBox: { position: 'relative', alignItems: 'center', justifyContent: 'center' },
  fadeLayer: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, textAlign: 'center' },
  fadeCenter: { textAlign: 'center' },

  main: { flex: 1 },

  headRow: { flexDirection: 'row', alignItems: 'flex-end', paddingBottom: 2 },
  headCell: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 2,
    borderRadius: 8,
  },
  headCellToday: { backgroundColor: '#EEF0FF' },
  headWeekday: { fontSize: 9, color: colors.onSurface3 },
  headWeekdayToday: { color: colors.primary },
  headDate: { fontSize: 10, fontWeight: '600', color: '#3A3A45' },
  headDateToday: { color: colors.primary },

  gridBody: { flex: 1, flexDirection: 'row', overflow: 'hidden' },
  timeRail: { width: TIME_W },
  gridClip: { flex: 1, overflow: 'hidden' },
  pages: { position: 'absolute', left: 0, right: 0 },
  gridRow: { flex: 1, flexDirection: 'row' },

  timeText: { fontSize: 7, color: '#C2C2CC', textAlign: 'right', paddingRight: 3, marginTop: -3 },

  dayCol: { flex: 1, position: 'relative' },
  dayColBorder: { borderLeftWidth: 1, borderLeftColor: colors.grid },
  hLine: { borderTopWidth: 1, borderTopColor: colors.grid },

  /**
   * 日程块：只描边不填充，直角。
   * 空心之后重叠区不再被任何一层盖住，边框交叉就能看出谁压着谁。
   */
  block: {
    position: 'absolute',
    left: 1,
    right: 1,
    borderRadius: 0,
    overflow: 'hidden',
    zIndex: 2,
    borderWidth: 1.25,
  },
  /** 多选态：加粗边框，和普通空心块区分 */
  blockSelected: { borderWidth: 2 },
  /** 文字层：绝对定位在日程块之上，不受块的 overflow 裁切 */
  barLabel: { position: 'absolute', left: 2, right: 2 },
  /** 文字遮罩：用底色盖住文字背后的格线与边框，只让文字露出来 */
  labelMask: {
    alignSelf: 'flex-start',
    backgroundColor: colors.surface2,
    marginTop: 1,
    marginLeft: 1,
    paddingHorizontal: 2,
    paddingBottom: 0.5,
    borderRadius: 1,
  },
  /** 重叠区：透明 + 虚线，底边更细，避免和上下的日程边界混在一起 */
  zone: {
    position: 'absolute',
    left: 1,
    right: 1,
    zIndex: 3,
    borderRadius: 0,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#8E8E9C',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  zoneTitle: { fontSize: 7.5, fontWeight: '600', color: '#4B4B57', lineHeight: 10 },
  /** 截止标记：右下角的小圆点，点击区靠 hitSlop 撑到 10pt */
  deadlineDot: {
    position: 'absolute',
    right: 2,
    bottom: 2,
    zIndex: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deadlineRing: {
    width: 13,
    height: 13,
    borderRadius: 13,
    borderWidth: 1.4,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.9)',
  },
  deadlineCount: { fontSize: 7, fontWeight: '700', lineHeight: 8 },
  blockInner: { paddingHorizontal: 3, paddingTop: 2, paddingBottom: 1 },
  blockTitle: { fontSize: 7.5, fontWeight: '600', lineHeight: 10 },
  blockMeta: { fontSize: 7, opacity: 0.75, lineHeight: 9 },
});
