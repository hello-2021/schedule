import dayjs from 'dayjs';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  GestureResponderEvent,
  LayoutChangeEvent,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';

import { minutesBetween, shortDate } from '../lib/date';
import { colors, eventColors, layout, motion, radius } from '../theme/tokens';
import type { ScheduleEvent } from '../types';

const SIDEBAR_W = layout.sidebarWidth;
const TIME_W = 18;

/** 拖动超过这个距离才触发换周 */
const COMMIT_DY = 56;
/** 放大状态下，越过边缘多少像素才换周 */
const EDGE_COMMIT = 84;
/** 越界时的阻尼：拖 3px 只走 1px */
const EDGE_RESIST = 3;

/** 换周：两端更慢、最高速更低（用统一的 move 曲线） */
const EASE_WEEK = Easing.bezier(...motion.move);
/** 回弹 */
const EASE_BACK = Easing.bezier(0.32, 0.72, 0.3, 1);

const ZOOM_MIN = 1;
const ZOOM_MAX = 2.4;

export interface WeekPage {
  dates: string[];
  label: number | null;
}

interface Props {
  /**
   * 上一周 / 当前周 / 下一周，三屏常驻。
   * 三屏都提前画好，滑动时露出来的是已经存在的表，不会出现「滑完才画线」的闪。
   */
  weeks: WeekPage[];
  events: Record<string, ScheduleEvent[]>;
  /** 当前这周就是本周：周数后面挂「（本周）」 */
  isThisWeek: boolean;
  onPressEvent?: (e: ScheduleEvent) => void;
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
 * 内容换掉时做真正的交叉淡入淡出：新内容淡入、旧内容同时淡出。
 * 旧的一层绝对定位盖在上面，播完再卸载。
 */
function useCrossFade(key: string) {
  const [cur, setCur] = useState(key);
  const [prev, setPrev] = useState<string | null>(null);
  const inOp = useRef(new Animated.Value(1)).current;
  const outOp = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (key === cur) return;
    setPrev(cur);
    setCur(key);
    inOp.setValue(0);
    outOp.setValue(1);
    Animated.parallel([
      Animated.timing(inOp, {
        toValue: 1,
        duration: 320,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(outOp, {
        toValue: 0,
        duration: 240,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
    ]).start(({ finished }) => {
      if (finished) setPrev(null);
    });
  }, [key, cur, inOp, outOp]);

  return { cur, prev, inOp, outOp };
}

/** 表头日期：日期变了就交叉淡入淡出 */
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

/** 周数标签：内容（第几周 + 是否本周）变了就交叉淡入淡出 */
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

function twoFingerDistance(evt: GestureResponderEvent): number {
  const t = evt.nativeEvent.touches;
  if (!t || t.length < 2) return 0;
  const dx = t[0].pageX - t[1].pageX;
  const dy = t[0].pageY - t[1].pageY;
  return Math.sqrt(dx * dx + dy * dy);
}

export default function WeekGrid({ weeks, events, isThisWeek, onPressEvent, onSwipeWeek }: Props) {
  const { width, height } = useWindowDimensions();
  /** 窄屏：周数放到顶部一行，网格占满宽度 */
  const isNarrow = width < 480;

  const [gridH, setGridH] = useState(0);
  const today = dayjs().format('YYYY-MM-DD');
  const current = weeks[1];

  /**
   * 横屏等扁平场景：24 行均分后每行不到 16pt，字根本放不下。
   * 这时只画 06:00–24:00（18 行），午夜前后真的有事再回退成 24 行。
   */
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
  const baseRowH = gridH > 0 ? gridH / hourCount : 0;

  /**
   * 换周过程中表头显示的是「目标周」。
   * 否则会这样：表格已经滑到下一周了，表头还写着上周的日期，等数据提交才跳一下。
   */
  const [preview, setPreview] = useState(0);

  const gridHRef = useRef(0);
  const baseRowHRef = useRef(0);
  baseRowHRef.current = baseRowH;

  /** 缩放倍率：双指上下捏合改变每小时的高度 */
  const [zoom, setZoom] = useState(1);
  const zoomRef = useRef(1);
  zoomRef.current = zoom;

  const rowH = baseRowH * zoom;
  const contentH = rowH * hourCount;
  const maxScroll = Math.max(0, contentH - gridH);
  const canScroll = maxScroll > 1;

  const offset = useRef(new Animated.Value(0)).current;
  const scrollY = useRef(new Animated.Value(0)).current;
  const scrollRef = useRef(0);
  const pendingReset = useRef(false);

  /** 捏合起点 */
  const pinch = useRef({ dist: 0, zoom: 1, active: false });
  /** 越界量（放大态下拖动超过上下边缘的部分） */
  const edge = useRef(0);

  useLayoutEffect(() => {
    if (pendingReset.current) {
      pendingReset.current = false;
      offset.setValue(0);
    }
    // 数据已经换过来了，表头的预览状态可以清掉（内容不变，不会跳）
    setPreview(0);
  }, [weeks, offset]);

  /** 缩放后把滚动位置夹回合法区间 */
  useEffect(() => {
    const next = Math.min(scrollRef.current, Math.max(0, maxScroll));
    if (next !== scrollRef.current) {
      scrollRef.current = next;
      scrollY.setValue(next);
    }
  }, [maxScroll, scrollY]);

  const onGridLayout = (e: LayoutChangeEvent) => {
    const h = e.nativeEvent.layout.height;
    gridHRef.current = h;
    setGridH(h);
  };

  const settle = (dir: 1 | -1) => {
    const H = gridHRef.current || 0;
    setPreview(dir);
    Animated.timing(offset, {
      toValue: -dir * H,
      duration: 340,
      easing: EASE_WEEK,
      // 不用 native driver：换周时「数据切换」和「位移归零」必须落在同一批提交里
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
    setPreview(0);
    Animated.timing(offset, {
      toValue: 0,
      duration: 260,
      easing: EASE_BACK,
      useNativeDriver: false,
    }).start();
  };

  const glideScroll = (to: number) => {
    const clamped = Math.max(0, Math.min(maxScroll, to));
    scrollRef.current = clamped;
    Animated.timing(scrollY, {
      toValue: clamped,
      duration: 280,
      easing: EASE_BACK,
      useNativeDriver: false,
    }).start();
  };

  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (evt, g) => {
          if (evt.nativeEvent.touches?.length >= 2) return true;
          return Math.abs(g.dy) > 8 && Math.abs(g.dy) > Math.abs(g.dx) * 1.2;
        },
        onPanResponderGrant: (evt) => {
          edge.current = 0;
          const d = twoFingerDistance(evt);
          if (d > 0) {
            pinch.current = { dist: d, zoom: zoomRef.current, active: true };
          }
        },
        onPanResponderMove: (evt, g) => {
          // 双指：缩放时间轴
          const d = twoFingerDistance(evt);
          if (d > 0) {
            if (!pinch.current.active) {
              pinch.current = { dist: d, zoom: zoomRef.current, active: true };
              return;
            }
            const ratio = d / pinch.current.dist;
            const next = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, pinch.current.zoom * ratio));
            setZoom(next);
            return;
          }
          pinch.current.active = false;

          if (canScroll) {
            // 单指：先滚时间轴，滚到头再拉出下一周
            let next = scrollRef.current - g.dy;
            if (next < 0) {
              const over = -next;
              edge.current = -over; // 负数 = 拉上一周
              scrollY.setValue(Math.max(-40, -over / EDGE_RESIST));
              scrollRef.current = 0;
              return;
            }
            if (next > maxScroll) {
              const over = next - maxScroll;
              edge.current = over;
              scrollY.setValue(maxScroll + Math.min(40, over / EDGE_RESIST));
              scrollRef.current = maxScroll;
              return;
            }
            edge.current = 0;
            scrollRef.current = next;
            scrollY.setValue(next);
            return;
          }

          // 没放大：整页跟着手指走，露出上下相邻周
          edge.current = 0;
          offset.setValue(g.dy * 0.75);
        },
        onPanResponderRelease: (_, g) => {
          pinch.current.active = false;

          if (canScroll) {
            if (edge.current > EDGE_COMMIT) {
              glideScroll(maxScroll);
              scrollRef.current = 0;
              scrollY.setValue(0);
              settle(1);
              return;
            }
            if (edge.current < -EDGE_COMMIT) {
              glideScroll(0);
              settle(-1);
              return;
            }
            glideScroll(Math.max(0, Math.min(maxScroll, scrollRef.current)));
            return;
          }

          if (g.dy < -COMMIT_DY) settle(1);
          else if (g.dy > COMMIT_DY) settle(-1);
          else cancelWeek();
        },
        onPanResponderTerminate: () => {
          pinch.current.active = false;
          cancelWeek();
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canScroll, maxScroll],
  );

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

    // 超出可视窗口的事件裁到边上，至少留一点可见
    const top = Math.max(0, Math.min(totalH - 8, rawTop));
    const height = Math.max(6, Math.min(rawHeight, totalH - top));
    return { top, height };
  };

  const headH = isNarrow ? 34 : layout.headerHeight;
  const shown = weeks[1 + preview] ?? current;
  const label = shown.label ? `第${shown.label}周` : '';
  const scrollNeg = Animated.multiply(scrollY, -1);

  return (
    <View style={[styles.root, isNarrow && styles.rootNarrow]} {...pan.panHandlers}>
      {isNarrow ? (
        <View style={styles.topLabelWrap}>
          <WeekLabel label={label} isCurrent={isThisWeek} style={styles.topLabel} />
        </View>
      ) : (
        <View style={styles.sidebar}>
          <WeekLabel label={label} isCurrent={isThisWeek} style={styles.sidebarText} />
        </View>
      )}

      <View style={styles.main}>
        <View style={[styles.headRow, { height: headH }]}>
          <View style={{ width: TIME_W }} />
          {shown.dates.map((d) => {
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
              {/* 时间标尺只跟随纵向滚动，不跟随换周 */}
              <Animated.View
                style={[styles.timeRail, { transform: [{ translateY: scrollNeg }] }]}
                pointerEvents="none"
              >
                {Array.from({ length: hourCount }, (_, i) => {
                  const h = startHour + i;
                  return (
                    <View key={h} style={{ height: rowH }}>
                      {h % 3 === 0 && h !== startHour ? (
                        <Text style={styles.timeText}>{String(h).padStart(2, '0')}</Text>
                      ) : null}
                    </View>
                  );
                })}
              </Animated.View>

              <View style={styles.gridClip}>
                <Animated.View
                  style={[
                    styles.pages,
                    {
                      height: gridH * 3,
                      top: -gridH,
                      transform: [{ translateY: Animated.add(offset, scrollNeg) }],
                    },
                  ]}
                >
                  {weeks.map((wk, pageIndex) => (
                    <View
                      key={wk.dates[0]}
                      style={{ height: gridH }}
                      pointerEvents={pageIndex === 1 ? 'auto' : 'none'}
                    >
                      <View style={styles.gridRow}>
                        {wk.dates.map((d, idx) => {
                          const list = events[d] ?? [];
                          const isToday = d === today;
                          return (
                            <View
                              key={d}
                              style={[
                                styles.dayCol,
                                idx === 0 && styles.dayColFirst,
                                isToday && styles.dayColToday,
                              ]}
                            >
                              {Array.from({ length: hourCount }, (_, h) => (
                                <View key={h} style={[styles.cell, { height: rowH }]} />
                              ))}

                              {list.map((e) => {
                                const geom = blockGeom(e);
                                if (!geom) return null;
                                const c = colorOf(e);
                                const twoLines = geom.height >= 26 && rowH >= 14;
                                const showTitle = geom.height >= 13 && rowH >= 9;

                                return (
                                  <Pressable
                                    key={e.id}
                                    onPress={() => onPressEvent?.(e)}
                                    style={({ pressed }) => [
                                      styles.block,
                                      {
                                        top: geom.top,
                                        height: geom.height,
                                        backgroundColor: c.bg,
                                        opacity: pressed ? 0.7 : 1,
                                      },
                                    ]}
                                  >
                                    {showTitle ? (
                                      <View style={styles.blockInner}>
                                        <Text
                                          style={[styles.blockTitle, { color: c.fg }]}
                                          numberOfLines={1}
                                        >
                                          {e.title}
                                        </Text>
                                        {twoLines && e.location ? (
                                          <Text
                                            style={[styles.blockMeta, { color: c.fg }]}
                                            numberOfLines={1}
                                          >
                                            {e.location}
                                          </Text>
                                        ) : null}
                                      </View>
                                    ) : null}
                                  </Pressable>
                                );
                              })}
                            </View>
                          );
                        })}
                      </View>
                    </View>
                  ))}
                </Animated.View>

                {/* 上下边缘的柔化遮挡：越靠边越遮，中间清楚 */}
                {canScroll ? (
                  <>
                    <View style={styles.maskTop} pointerEvents="none">
                      {[0.16, 0.3, 0.46, 0.62, 0.8].map((o, i) => (
                        <View key={i} style={{ flex: 1, backgroundColor: `rgba(246,246,251,${o})` }} />
                      ))}
                    </View>
                    <View style={styles.maskBottom} pointerEvents="none">
                      {[0.8, 0.62, 0.46, 0.3, 0.16].map((o, i) => (
                        <View key={i} style={{ flex: 1, backgroundColor: `rgba(246,246,251,${o})` }} />
                      ))}
                    </View>
                  </>
                ) : null}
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

  topLabelWrap: { alignItems: 'center', marginBottom: 2 },
  topLabel: {
    fontSize: 11,
    lineHeight: 16,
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
  dayColFirst: { borderLeftWidth: 1, borderLeftColor: colors.grid },
  dayColToday: {},
  cell: { borderTopWidth: 1, borderTopColor: colors.grid },

  maskTop: { position: 'absolute', left: 0, right: 0, top: 0, height: 34, flexDirection: 'column' },
  maskBottom: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 34,
    flexDirection: 'column',
  },

  block: {
    position: 'absolute',
    left: 1,
    right: 1,
    borderRadius: radius.sm,
    overflow: 'hidden',
    zIndex: 2,
  },
  blockInner: { paddingHorizontal: 3, paddingTop: 3, paddingBottom: 1 },
  blockTitle: { fontSize: 7.5, fontWeight: '600', lineHeight: 10 },
  blockMeta: { fontSize: 7, opacity: 0.75, lineHeight: 9, marginTop: 1 },
});
