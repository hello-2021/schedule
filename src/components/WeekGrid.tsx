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
 * 松手那一刻就带着手指的速度冲出去，然后一路减速，最后一段缓缓贴住。
 * 用 ease-out 而不是 ease-in-out：后者开头先「停」一下，那段没动静就是延迟感。
 */
const EASE_SETTLE = Easing.out(Easing.cubic);
const EASE_BACK = Easing.out(Easing.quad);

/** |vy| 超过它就算「甩」，短促一划也翻页 */
const FLICK_VY = 0.45;
/** 慢拖但拉得够远，也认 */
const COMMIT_DY = 44;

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
        duration: 360,
        easing: Easing.out(Easing.cubic),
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

/** 三页网格。用 memo 固定住：换周时只有表头在变，这三页不该跟着重画 */
const WeekPages = memo(function WeekPages({
  weeks,
  events,
  rowH,
  hourCount,
  startHour,
  gridH,
  pressRef,
}: {
  weeks: WeekPage[];
  events: Record<string, ScheduleEvent[]>;
  rowH: number;
  hourCount: number;
  startHour: number;
  gridH: number;
  pressRef: React.MutableRefObject<((e: ScheduleEvent) => void) | undefined>;
}) {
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
              return (
                <View key={d} style={[styles.dayCol, idx > 0 && styles.dayColBorder]}>
                  {list.map((e) => {
                    const geom = blockGeom(e);
                    if (!geom) return null;
                    const c = colorOf(e);
                    const twoLines = geom.height >= 26 && rowH >= 14;
                    const showTitle = geom.height >= 13 && rowH >= 9;

                    return (
                      <Pressable
                        key={e.id}
                        onPress={() => pressRef.current?.(e)}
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
    </>
  );
});

export default function WeekGrid({ weeks, events, isThisWeek, onPressEvent, onSwipeWeek }: Props) {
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
   * 换周时表头先切到目标周。
   * 存的是**内容快照**（日期 + 周数 + 是否本周），不是 weeks 的索引：
   * 存索引的话，数据提交那一帧 weeks 已经平移，索引会指向再下一周，
   * 表头就会「第47周 → 第48周 → 第47周」跳两次。
   */
  const [preview, setPreview] = useState<{
    dates: string[];
    label: string;
    isCurrent: boolean;
  } | null>(null);

  const shownDates = preview?.dates ?? current.dates;
  const label = preview?.label ?? (current.label ? `第${current.label}周` : '');
  const shownIsThisWeek = preview ? preview.isCurrent : isThisWeek;

  const gridHRef = useRef(0);
  const offset = useRef(new Animated.Value(0)).current;
  const pendingReset = useRef(false);
  /** 事件点击回调走 ref：WeekPages 是 memo 的，不能因为父组件重渲染就重建 */
  const pressRef = useRef(onPressEvent);
  pressRef.current = onPressEvent;

  useLayoutEffect(() => {
    if (pendingReset.current) {
      pendingReset.current = false;
      offset.setValue(0);
    }
    setPreview(null);
  }, [weeks, offset]);

  const onGridLayout = (e: LayoutChangeEvent) => {
    const h = e.nativeEvent.layout.height;
    gridHRef.current = h;
    setGridH(h);
  };

  const settle = (dir: 1 | -1, vy: number) => {
    const H = gridHRef.current || 0;
    const target = weeks[1 + dir] ?? current;
    setPreview({
      dates: target.dates,
      label: target.label ? `第${target.label}周` : '',
      isCurrent: false,
    });
    // 甩得越快，走完剩下这段越快；但最短留 220ms，避免像瞬移
    const speed = Math.min(1, Math.abs(vy) / 1.6);
    Animated.timing(offset, {
      toValue: -dir * H,
      duration: Math.round(360 - 140 * speed),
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
    setPreview(null);
    Animated.timing(offset, {
      toValue: 0,
      duration: 240,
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
          // 1:1 跟手，但最多拖出一屏，别把第三页拖进视野
          const H = gridHRef.current || 0;
          offset.setValue(Math.max(-H, Math.min(H, g.dy)));
        },
        onPanResponderRelease: (_, g) => {
          // 先看速度：短促一甩就算没拖远也翻页；拖得远但停住了就不翻
          if (Math.abs(g.vy) > FLICK_VY) {
            settle(g.vy < 0 ? 1 : -1, g.vy);
            return;
          }
          if (Math.abs(g.dy) > COMMIT_DY) {
            settle(g.dy < 0 ? 1 : -1, g.vy);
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
          <WeekLabel label={label} isCurrent={shownIsThisWeek} style={styles.topLabel} />
        </View>
      ) : (
        <View style={styles.sidebar}>
          <WeekLabel label={label} isCurrent={shownIsThisWeek} style={styles.sidebarText} />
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
                      {h % 3 === 0 && h !== startHour ? (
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
  blockInner: { paddingHorizontal: 3, paddingTop: 3, paddingBottom: 1 },
  blockTitle: { fontSize: 7.5, fontWeight: '600', lineHeight: 10 },
  blockMeta: { fontSize: 7, opacity: 0.75, lineHeight: 9, marginTop: 1 },
});
