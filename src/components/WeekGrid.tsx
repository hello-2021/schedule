import dayjs from 'dayjs';
import { useEffect, useMemo, useRef, useState } from 'react';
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

import { minutesBetween, positionOf, shortDate, weekOfYear } from '../lib/date';
import { colors, eventColors, layout, radius } from '../theme/tokens';
import type { ScheduleEvent } from '../types';

const HOURS = 24;
const SIDEBAR_W = layout.sidebarWidth;
const TIME_W = 18;

/** 拖动超过这个距离才触发换周 */
const COMMIT_DY = 56;

/** 头尾平缓、中间快 */
const EASE_SOFT = Easing.bezier(0.65, 0, 0.35, 1);

interface Props {
  week: string[];
  events: Record<string, ScheduleEvent[]>;
  weekLabel: number | null;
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
 * 内容换掉时淡入，而不是「先闪一下再变」。
 *
 * 关键在于换字和值置零发生在同一次提交里：新字第一帧就是 opacity 0，
 * 所以看不到文字内容跳变，只看到它渐显。
 */
function FadeText({
  value,
  style,
  numberOfLines = 1,
}: {
  value: string;
  style?: object;
  numberOfLines?: number;
}) {
  const opacity = useRef(new Animated.Value(1)).current;
  const first = useRef(true);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    opacity.setValue(0);
    Animated.timing(opacity, {
      toValue: 1,
      duration: 260,
      easing: Easing.bezier(0.22, 1, 0.36, 1),
      useNativeDriver: true,
    }).start();
  }, [value, opacity]);

  return (
    <Animated.Text style={[style, { opacity }]} numberOfLines={numberOfLines}>
      {value}
    </Animated.Text>
  );
}

export default function WeekGrid({ week, events, weekLabel, onPressEvent, onSwipeWeek }: Props) {
  const { width } = useWindowDimensions();
  /** 窄屏：周数放到顶部一行，网格占满宽度 */
  const isNarrow = width < 480;

  const [gridH, setGridH] = useState(0);
  const rowH = gridH > 0 ? gridH / HOURS : 0;
  const today = dayjs().format('YYYY-MM-DD');
  const nowH = dayjs().hour() + dayjs().minute() / 60;

  const label = weekLabel ? `第${weekLabel}周` : `第${weekOfYear(dayjs(week[0]))}周`;

  const gridHRef = useRef(0);
  const translateY = useRef(new Animated.Value(0)).current;

  const onGridLayout = (e: LayoutChangeEvent) => {
    const h = e.nativeEvent.layout.height;
    gridHRef.current = h;
    setGridH(h);
  };

  const settle = (dir: 1 | -1) => {
    const H = gridHRef.current || 0;
    Animated.timing(translateY, {
      toValue: -dir * H,
      duration: 210,
      easing: EASE_SOFT,
      useNativeDriver: true,
    }).start(() => {
      // 换数据和归位放在同一个回调里：新一周在屏幕外先落位，再滑进来，
      // 中间不会出现「新数据停在旧位置」的那一帧。
      onSwipeWeek?.(dir);
      translateY.setValue(dir * H);
      Animated.timing(translateY, {
        toValue: 0,
        duration: 240,
        easing: EASE_SOFT,
        useNativeDriver: true,
      }).start();
    });
  };

  const cancel = () => {
    Animated.timing(translateY, {
      toValue: 0,
      duration: 220,
      easing: EASE_SOFT,
      useNativeDriver: true,
    }).start();
  };

  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) =>
          Math.abs(g.dy) > 8 && Math.abs(g.dy) > Math.abs(g.dx) * 1.2,
        onPanResponderMove: (_, g) => {
          translateY.setValue(g.dy * 0.92);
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

  return (
    <View style={[styles.root, isNarrow && styles.rootNarrow]} {...pan.panHandlers}>
      {isNarrow ? (
        <View style={styles.topLabelWrap}>
          <FadeText value={label} style={styles.topLabel} />
        </View>
      ) : (
        <View style={styles.sidebar}>
          <FadeText value={label} style={styles.sidebarText} />
        </View>
      )}

      <View style={styles.main}>
        <View style={[styles.headRow, { height: headH }]}>
          <View style={{ width: TIME_W }} />
          {week.map((d) => {
            const isToday = d === today;
            const day = dayjs(d);
            const weekday = ['日', '一', '二', '三', '四', '五', '六'][day.day()];
            return (
              <View key={d} style={[styles.headCell, isToday && styles.headCellToday]}>
                <Text style={[styles.headWeekday, isToday && styles.headWeekdayToday]}>
                  {weekday}
                </Text>
                <FadeText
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
                <Animated.View style={[styles.gridSlide, { transform: [{ translateY }] }]}>
                  <View style={styles.gridRow}>
                    {week.map((d, idx) => {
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

                          {isToday ? (
                            <View
                              style={[styles.nowLine, { top: nowH * rowH }]}
                              pointerEvents="none"
                            />
                          ) : null}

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
    width: 44,
  },

  topLabelWrap: { alignItems: 'center', marginBottom: 2 },
  topLabel: {
    fontSize: 11,
    lineHeight: 16,
    color: colors.onSurface3,
    fontWeight: '600',
    textAlign: 'center',
  },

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
  gridSlide: { flex: 1 },
  gridRow: { flex: 1, flexDirection: 'row' },

  timeText: { fontSize: 7, color: '#C2C2CC', textAlign: 'right', paddingRight: 3, marginTop: -3 },

  dayCol: { flex: 1, position: 'relative' },
  dayColFirst: { borderLeftWidth: 1, borderLeftColor: colors.grid },
  /** 留空：今天不再整列铺色，避免和表头高亮重复 */
  dayColToday: {},
  cell: { borderTopWidth: 1, borderTopColor: colors.grid },

  nowLine: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 1.5,
    backgroundColor: '#EF4444',
    opacity: 0.85,
    zIndex: 3,
  },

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
