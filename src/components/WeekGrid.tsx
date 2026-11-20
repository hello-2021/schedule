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

import { minutesBetween, shortDate } from '../lib/date';
import { colors, eventColors, layout, radius } from '../theme/tokens';
import type { ScheduleEvent } from '../types';

const SIDEBAR_W = layout.sidebarWidth;
const TIME_W = 18;

/**
 * 松手后带着手指的速度冲出去，然后长尾减速——后段慢的时间要比普通 ease-out 更长，
 * 所以用一条「前段很快逼近终点、后段长时间贴过去」的曲线。
 */
const EASE_SETTLE = Easing.bezier(0.12, 0.9, 0.2, 1);
const EASE_BACK = Easing.out(Easing.quad);

/** |vy| 超过它才算「想翻页」，慢拖和停住都不翻 */
const FLICK_VY = 0.3;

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

/**
 * 把完全重叠的日程归成一组：开始和结束都一样的，视作同一格。
 * 只要有一条对不上时间的，就各画各的。
 */
function groupOverlaps(list: ScheduleEvent[]): ScheduleEvent[][] {
  const groups: ScheduleEvent[][] = [];
  const byKey = new Map<string, ScheduleEvent[]>();

  for (const e of list) {
    if (!e.startTime) {
      groups.push([e]);
      continue;
    }
    const key = `${e.startTime}-${e.endTime ?? ''}`;
    const bucket = byKey.get(key);
    if (bucket) bucket.push(e);
    else {
      const next = [e];
      byKey.set(key, next);
      groups.push(next);
    }
  }
  return groups;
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
const WeekPages = memo(function WeekPages({
  weeks,
  events,
  rowH,
  hourCount,
  startHour,
  gridH,
  pressRef,
  overlapRef,
}: {
  weeks: WeekPage[];
  events: Record<string, ScheduleEvent[]>;
  rowH: number;
  hourCount: number;
  startHour: number;
  gridH: number;
  pressRef: React.MutableRefObject<((e: ScheduleEvent) => void) | undefined>;
  overlapRef: React.MutableRefObject<((list: ScheduleEvent[]) => void) | undefined>;
}) {
  const toMin = (t?: string) => {
    if (!t) return null;
    const [h, m] = t.split(':').map(Number);
    return Number.isNaN(h) || Number.isNaN(m) ? null : h * 60 + m;
  };

  /**
   * 算出一天里「被两条以上日程覆盖」的时间段。
   *
   * 判定用严格小于：A 在 9:45 结束、B 在 9:45 开始，算首尾相接，不算重叠。
   * 端点排序后逐段数覆盖数，覆盖 ≥2 的相邻段并起来就是重叠区。
   */
  const overlapLayout = (list: ScheduleEvent[]) => {
    const spans = list
      .map((e) => {
        const st = toMin(e.startTime);
        if (st === null) return null;
        const en = toMin(e.endTime) ?? st + 60;
        return en > st ? { e, st, en } : null;
      })
      .filter(Boolean) as Array<{ e: ScheduleEvent; st: number; en: number }>;

    const pts = Array.from(new Set(spans.flatMap((s) => [s.st, s.en]))).sort((a, b) => a - b);
    const zones: Array<{ key: string; members: ScheduleEvent[]; st: number; en: number }> = [];
    /** 有重叠的整段时间：用来铺一层纯白底，只盖住时间格线，不盖日程 */
    const bases: Array<{ st: number; en: number }> = [];

    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const members = spans.filter((s) => s.st <= a && s.en >= b).map((s) => s.e);
      if (members.length < 2) continue;

      const key = members
        .map((m) => m.id)
        .sort()
        .join('|');
      const last = zones[zones.length - 1];
      if (last && last.key === key && last.en === a) last.en = b;
      else zones.push({ key: `${a}-${key}`, members, st: a, en: b });
    }
    // 聚簇：相交的日程并成一段连续区间
    const sorted = [...spans].sort((a, b) => a.st - b.st);
    let cur: { st: number; en: number; n: number } | null = null;
    for (const sp of sorted) {
      if (!cur || sp.st >= cur.en) {
        if (cur && cur.n >= 2) bases.push({ st: cur.st, en: cur.en });
        cur = { st: sp.st, en: sp.en, n: 1 };
      } else {
        cur.n += 1;
        cur.en = Math.max(cur.en, sp.en);
      }
    }
    if (cur && cur.n >= 2) bases.push({ st: cur.st, en: cur.en });

    return { zones, bases };
  };

  const blockGeom = (e: ScheduleEvent) => {
    if (rowH <= 0) return null;
    const totalH = rowH * hourCount;
    if (!e.startTime) {
      return { top: totalH - rowH + 1, height: Math.max(6, rowH * 0.85) };
    }
    const [hh, mm] = e.startTime.split(':').map(Number);
    if (Number.isNaN(hh) || Number.isNaN(mm)) return null;
    const rawTop = (hh - startHour + mm / 60) * rowH + 1;
    const mins = e.endTime ? minutesBetween(e.startTime, e.endTime) : 60;
    const rawHeight = (mins / 60) * rowH - 1;
    const top = Math.max(0, Math.min(totalH - 8, rawTop));
    const height = Math.max(6, Math.min(rawHeight, totalH - top));
    return { top, height };
  };

  return (
    <>
      {weeks.map((wk, pageIndex) => (
        <View
          key={wk.dates[0]}
          style={{ height: gridH }}
          pointerEvents={pageIndex === 1 ? 'auto' : 'none'}
        >
          {/* 横线整宽画一次，不再每列每格都画：168 个格子 → 24 条线 */}
          <View style={StyleSheet.absoluteFill} pointerEvents="none">
            {Array.from({ length: hourCount }, (_, h) => (
              <View key={h} style={[styles.hLine, { height: rowH }]} />
            ))}
          </View>

          <View style={styles.gridRow}>
            {wk.dates.map((d, idx) => {
              const list = events[d] ?? [];
              const groups = groupOverlaps(list);
              const { zones, bases } = overlapLayout(list);
              return (
                <View key={d} style={[styles.dayCol, idx > 0 && styles.dayColBorder]}>
                  {/* 纯白底：只盖住这段的重叠区里的时间格线，日程块画在它上面 */}
                  {bases.map((b) => {
                    const geom = blockGeom({
                      ...(list[0] as ScheduleEvent),
                      startTime: `${String(Math.floor(b.st / 60)).padStart(2, '0')}:${String(b.st % 60).padStart(2, '0')}`,
                      endTime: `${String(Math.floor(b.en / 60)).padStart(2, '0')}:${String(b.en % 60).padStart(2, '0')}`,
                    });
                    if (!geom) return null;
                    return (
                      <View
                        key={`base-${b.st}-${b.en}`}
                        pointerEvents="none"
                        style={[styles.zoneBase, { top: geom.top, height: geom.height }]}
                      />
                    );
                  })}

                  {groups.map((group) => {
                    const e = group[0];
                    const geom = blockGeom(e);
                    if (!geom) {
                      if (__DEV__) {
                        console.log(
                          `[grid] 丢弃 ${e.title} | ${e.date} ${e.startTime ?? '-'}~${e.endTime ?? '-'}`,
                        );
                      }
                      return null;
                    }
                    if (__DEV__ && geom.height < 10) {
                      console.log(
                        `[grid] 过矮 ${e.title} | ${e.date} ${e.startTime ?? '-'}~${e.endTime ?? '-'} h=${geom.height.toFixed(1)} rowH=${rowH.toFixed(1)}`,
                      );
                    }
                    const overlap = group.length > 1;
                    const c = overlap ? { bg: '#EDEDF4', fg: '#4B4B57' } : colorOf(e);

                    /**
                     * 窄列也要能看到东西：
                     * - 标题从 8pt 高就开始放，横向放不下靠省略号
                     * - 地点在 18pt 以上就加一行，不再要求「很宽的块」
                     */
                    const showTitle = geom.height >= 8;
                    const showPlace = geom.height >= 18 && !!e.location;

                    return (
                      <Pressable
                        key={overlap ? `${d}-${e.startTime}-group` : e.id}
                        onPress={() =>
                          overlap ? overlapRef.current?.(group) : pressRef.current?.(e)
                        }
                        style={({ pressed }) => [
                          styles.block,
                          {
                            top: geom.top,
                            height: geom.height,
                            backgroundColor: c.bg,
                            opacity: pressed ? 0.7 : 1,
                          },
                          overlap && styles.blockOverlap,
                        ]}
                      >
                        {showTitle ? (
                          <View style={styles.blockInner}>
                            <Text
                              style={[styles.blockTitle, { color: c.fg }]}
                              numberOfLines={1}
                              ellipsizeMode="tail"
                            >
                              {overlap ? `重叠 ${group.length}` : e.title}
                            </Text>
                            {showPlace ? (
                              <Text
                                style={[styles.blockMeta, { color: c.fg }]}
                                numberOfLines={1}
                                ellipsizeMode="tail"
                              >
                                {e.location}
                              </Text>
                            ) : null}
                          </View>
                        ) : null}
                      </Pressable>
                    );
                  })}

                  {/* 重叠区：只画虚线框、不填充，底下的色块能透上来；点开列出这一段的所有日程 */}
                  {zones.map((z) => {
                    const geom = blockGeom({
                      ...(z.members[0] as ScheduleEvent),
                      startTime: `${String(Math.floor(z.st / 60)).padStart(2, '0')}:${String(z.st % 60).padStart(2, '0')}`,
                      endTime: `${String(Math.floor(z.en / 60)).padStart(2, '0')}:${String(z.en % 60).padStart(2, '0')}`,
                    });
                    if (!geom) return null;
                    return (
                      <Pressable
                        key={`zone-${z.key}`}
                        onPress={() => overlapRef.current?.(z.members)}
                        style={({ pressed }) => [
                          styles.zone,
                          { top: geom.top, height: geom.height, opacity: pressed ? 0.7 : 1 },
                        ]}
                      />
                    );
                  })}
                </View>
              );
            })}
          </View>
        </View>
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
  const offset = useRef(new Animated.Value(0)).current;
  const pendingReset = useRef(false);
  const pressRef = useRef(onPressEvent);
  pressRef.current = onPressEvent;
  const overlapRef = useRef(onPressOverlap);
  overlapRef.current = onPressOverlap;

  useLayoutEffect(() => {
    if (pendingReset.current) {
      pendingReset.current = false;
      offset.setValue(0);
    }
  }, [weeks, offset]);

  const onGridLayout = (e: LayoutChangeEvent) => {
    const h = e.nativeEvent.layout.height;
    gridHRef.current = h;
    setGridH(h);
  };

  const settle = (dir: 1 | -1, vy: number) => {
    const H = gridHRef.current || 0;
    const speed = Math.min(1, Math.abs(vy) / 1.6);
    Animated.timing(offset, {
      toValue: -dir * H,
      duration: Math.round(400 - 160 * speed),
      easing: EASE_SETTLE,
      // JS 驱动：数据切换和归零要落在同一批提交里，否则会闪一帧隔壁周
      useNativeDriver: false,
    }).start(() => {
      pendingReset.current = true;
      onSwipeWeek?.(dir);
      requestAnimationFrame(() => {
        if (pendingReset.current) {
          pendingReset.current = false;
          offset.setValue(0);
        }
      });
    });
  };

  const cancelWeek = () => {
    Animated.timing(offset, {
      toValue: 0,
      duration: 320,
      easing: EASE_BACK,
      useNativeDriver: false,
    }).start();
  };

  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) =>
          Math.abs(g.dy) > 8 && Math.abs(g.dy) > Math.abs(g.dx) * 1.2,
        onPanResponderMove: (_, g) => {
          // 1:1 跟手，但最多拖出一屏
          const H = gridHRef.current || 0;
          offset.setValue(Math.max(-H, Math.min(H, g.dy)));
        },
        onPanResponderRelease: (_, g) => {
          // 只看速度：停住 / 划得慢 → 平滑滑回；短促一甩 → 按方向翻页
          if (Math.abs(g.vy) > FLICK_VY) {
            settle(g.vy < 0 ? 1 : -1, g.vy);
            return;
          }
          cancelWeek();
        },
        onPanResponderTerminate: cancelWeek,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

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

  block: {
    position: 'absolute',
    left: 1,
    right: 1,
    borderRadius: radius.sm,
    overflow: 'hidden',
    zIndex: 2,
  },
  /** 重叠格：加一条虚线边框，让人一眼看出这不是单条日程 */
  blockOverlap: { borderWidth: 1, borderStyle: 'dashed', borderColor: '#B9B9C8' },
  /** 重叠簇的纯白底：只遮时间格线，日程块盖在它上面 */
  zoneBase: {
    position: 'absolute',
    left: 0,
    right: 0,
    zIndex: 1,
    backgroundColor: '#FFFFFF',
  },
  /** 重叠区：透明 + 虚线，底边更细，避免和上下的日程边界混在一起 */
  zone: {
    position: 'absolute',
    left: 1,
    right: 1,
    zIndex: 3,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#8E8E9C',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  blockInner: { paddingHorizontal: 3, paddingTop: 2, paddingBottom: 1 },
  blockTitle: { fontSize: 7.5, fontWeight: '600', lineHeight: 10 },
  blockMeta: { fontSize: 7, opacity: 0.75, lineHeight: 9 },
});
