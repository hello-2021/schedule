import dayjs from 'dayjs';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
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

import { minutesBetween, positionOf, shortDate } from '../lib/date';
import { colors, eventColors, layout, radius } from '../theme/tokens';
import type { ScheduleEvent } from '../types';

const HOURS = 24;
const SIDEBAR_W = layout.sidebarWidth;
const TIME_W = 18;

/** 拖动超过这个距离才触发换周 */
const COMMIT_DY = 56;

/** 头尾平缓、中间快 */
const EASE_SOFT = Easing.bezier(0.65, 0, 0.35, 1);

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
 *
 * 之前是「置 0 再淡入」，看起来还是像突然换了张字。
 * 这里两层的 key 都保留，旧的一层绝对定位盖在上面，播完再卸载。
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
        <Animated.Text
          style={[style, styles.fadeLayer, { opacity: outOp }]}
          numberOfLines={1}
        >
          {prevText}
          {prevThisWeek ? <Text style={styles.thisWeek}>（本周）</Text> : null}
        </Animated.Text>
      ) : null}
    </View>
  );
}

export default function WeekGrid({ weeks, events, isThisWeek, onPressEvent, onSwipeWeek }: Props) {
  const { width } = useWindowDimensions();
  /** 窄屏：周数放到顶部一行，网格占满宽度 */
  const isNarrow = width < 480;

  const [gridH, setGridH] = useState(0);
  const rowH = gridH > 0 ? gridH / HOURS : 0;
  const today = dayjs().format('YYYY-MM-DD');
  const current = weeks[1];

  const gridHRef = useRef(0);
  const offset = useRef(new Animated.Value(0)).current;
  /** 换完数据要把位移归零，但必须和新数据同一次提交，否则会闪一帧旧内容 */
  const pendingReset = useRef(false);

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

  const settle = (dir: 1 | -1) => {
    const H = gridHRef.current || 0;
    Animated.timing(offset, {
      toValue: -dir * H,
      duration: 220,
      easing: EASE_SOFT,
      // 不用 native driver：换周时「数据切换」和「位移归零」必须落在同一批提交里，
      // native 驱动的值在 JS 线程外更新，setValue 和 React 提交会差一帧，
      // 那一帧露出来的就是隔壁周的日程（你看到的「闪一下」）
      useNativeDriver: false,
    }).start(() => {
      pendingReset.current = true;
      onSwipeWeek?.(dir);
      // 兜底：万一 weeks 引用没变（比如同一周反复滑），也要归位
      requestAnimationFrame(() => {
        if (pendingReset.current) {
          pendingReset.current = false;
          offset.setValue(0);
        }
      });
    });
  };

  const cancel = () => {
    Animated.timing(offset, {
      toValue: 0,
      duration: 240,
      easing: EASE_SOFT,
      useNativeDriver: false,
    }).start();
  };

  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) =>
          Math.abs(g.dy) > 8 && Math.abs(g.dy) > Math.abs(g.dx) * 1.2,
        onPanResponderMove: (_, g) => {
          offset.setValue(g.dy * 0.92);
        },
        onPanResponderRelease: (_, g) => {
          if (g.dy < -COMMIT_DY) settle(1);
          else if (g.dy > COMMIT_DY) settle(-1);
          else cancel();
        },
        onPanResponderTerminate: cancel,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const blockGeom = (e: ScheduleEvent) => {
    if (rowH <= 0) return null;
    if (!e.startTime) {
      return { top: (HOURS - 1) * rowH + 1, height: Math.max(6, rowH * 0.85) };
    }
    const pos = positionOf(e.startTime);
    if (!pos) return null;
    const top = pos.row * rowH + pos.offset * rowH + 1;
    const mins = e.endTime ? minutesBetween(e.startTime, e.endTime) : 60;
    const height = Math.max(6, (mins / 60) * rowH - 1);
    return { top, height };
  };

  const headH = isNarrow ? 34 : layout.headerHeight;
  const label = current.label ? `第${current.label}周` : '';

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
          {current.dates.map((d) => {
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
              {/* 时间标尺是固定的：它在每一次翻页里都不变，跟着页面滑就是多余的抖动 */}
              <View style={styles.timeRail} pointerEvents="none">
                {Array.from({ length: HOURS }, (_, h) => (
                  <View key={h} style={{ height: rowH }}>
                    {h % 3 === 0 && h !== 0 ? (
                      <Text style={styles.timeText}>{String(h).padStart(2, '0')}</Text>
                    ) : null}
                  </View>
                ))}
              </View>

              <View style={styles.gridClip}>
                <Animated.View
                  style={[styles.pages, { height: gridH * 3, top: -gridH, transform: [{ translateY: offset }] }]}
                >
                  {weeks.map((wk, pageIndex) => (
                    <View key={wk.dates[0]} style={{ height: gridH }} pointerEvents={pageIndex === 1 ? 'auto' : 'none'}>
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
                                // 今天那一列不再整列铺白底，靠上方表头高亮就够了
                                isToday && styles.dayColToday,
                              ]}
                            >
                              {Array.from({ length: HOURS }, (_, h) => (
                                <View key={h} style={[styles.cell, { height: rowH }]} />
                              ))}

                              {/* TODO(下一版)：把已过去的时段压暗 / 当前时段高亮，
                                  替代原来那条红线。见 docs/changes-2026-11-19.md */}

                              {list.map((e) => {
                                const geom = blockGeom(e);
                                if (!geom) return null;
                                const c = colorOf(e);
                                /** 矮块只放标题；够高了才加地点 */
                                const twoLines = geom.height >= 26 && rowH >= 14;
                                const showTitle = geom.height >= 14 && rowH >= 9;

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

  /** 交叉淡入淡出用的容器：当前层撑开高度，旧层浮在上面 */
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

  gridBody: { flex: 1, flexDirection: 'row' },
  /** 固定的时间刻度 */
  timeRail: { width: TIME_W },
  gridClip: { flex: 1, overflow: 'hidden' },
  pages: { position: 'absolute', left: 0, right: 0 },
  gridRow: { flex: 1, flexDirection: 'row' },

  timeText: { fontSize: 7, color: '#C2C2CC', textAlign: 'right', paddingRight: 3, marginTop: -3 },

  dayCol: { flex: 1, position: 'relative' },
  dayColFirst: { borderLeftWidth: 1, borderLeftColor: colors.grid },
  /** 留空：今天不再整列铺色，避免和表头高亮重复 */
  dayColToday: {},
  cell: { borderTopWidth: 1, borderTopColor: colors.grid },

  block: {
    position: 'absolute',
    left: 1,
    right: 1,
    borderRadius: radius.sm,
    overflow: 'hidden',
    zIndex: 2,
  },
  /** 标题不要贴着块顶边，往下压一点 */
  blockInner: { paddingHorizontal: 3, paddingTop: 3, paddingBottom: 1 },
  blockTitle: { fontSize: 7.5, fontWeight: '600', lineHeight: 10 },
  blockMeta: { fontSize: 7, opacity: 0.75, lineHeight: 9, marginTop: 1 },
});
