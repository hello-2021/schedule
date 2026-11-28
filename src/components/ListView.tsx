import dayjs from 'dayjs';
import { memo, useEffect, useRef, useState, type ReactElement } from 'react';
import { weekNumber, weekOfYear } from '../lib/date';
import {
  Animated,
  Easing,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colorOf } from './WeekGrid';
import { colors, typography } from '../theme/tokens';
import type { ScheduleEvent } from '../types';

/**
 * 列表视图（方向 A：时间轴）。
 *
 * 和周视图是同一份数据、同一周，所以切换只是"同一批日程换了个摆放方式"。
 *
 * 行结构：
 *   08:00   高等数学
 *   09:45   博5-B106
 *
 * 点一行 → 详情在这一行下面就地展开（缩进卡片，不是弹层）：
 * 展开/收起只用一条高度动画 + 透明度，不动位置，因此不会整页跳。
 */

interface Props {
  dates: string[];
  events: Record<string, ScheduleEvent[]>;
  onPressEdit: (e: ScheduleEvent) => void;
  onPressDelete: (e: ScheduleEvent) => void;
  onPressDeadlines: (list: ScheduleEvent[]) => void;
  bottomInset: number;
  topInset: number;
  /** 切入列表时要滚到的那一天（今天 / 那一周的周一） */
  focusDate?: string | null;
  /** 视口顶部那一天变了：用来在切回周视图时定位到对应周 */
  onTopDateChange?: (date: string) => void;
  /** 开学第一周周一，用于算第 N 周 */
  semesterStart: string;
}

const WEEKDAY = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];

/** 起止完全相同的归一组：列表里当成一条"重叠"展示，展开后依次列出 */
function groupBySameTime(list: ScheduleEvent[]): ScheduleEvent[][] {
  const map = new Map<string, ScheduleEvent[]>();
  for (const e of list) {
    const key = `${e.startTime}-${e.endTime ?? ''}`;
    const arr = map.get(key);
    if (arr) arr.push(e);
    else map.set(key, [e]);
  }
  return [...map.values()];
}

function byStart(a: ScheduleEvent, b: ScheduleEvent) {
  return (a.startTime ?? '99:99').localeCompare(b.startTime ?? '99:99');
}

/**
 * 展开的详情卡片。
 *
 * 这里**只做透明度**，不做高度补间：
 * 之前用「量出的内容高度」驱动父容器 height，父容器一变高会让子视图重新布局，
 * onLayout 又报一个新高度，来回震荡 —— 真机上表现为整屏不停地闪。
 * 现在展开/收起直接挂载卸载，高度变化交给列表自身，稳定优先。
 */
function DetailCard({
  members,
  open,
  onEdit,
  onDelete,
}: {
  members: ScheduleEvent[];
  open: boolean;
  onEdit: (e: ScheduleEvent) => void;
  onDelete: (e: ScheduleEvent) => void;
}) {
  const anim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(anim, {
      toValue: open ? 1 : 0,
      duration: open ? 160 : 100,
      easing: Easing.bezier(0.32, 0.72, 0.24, 1),
      useNativeDriver: Platform.OS !== 'web',
    }).start();
  }, [open, anim]);

  if (!open) return null;

  return (
    <Animated.View
      style={{
        opacity: anim,
        transform: [
          { translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [-4, 0] }) },
        ],
      }}
    >
      <View style={styles.detail}>
        {members.map((event, i) => (
          <View key={event.id} style={i > 0 ? styles.detailMemberGap : undefined}>
            <Text style={styles.detailTitle}>{event.title}</Text>
            <Text style={styles.detailMeta}>
              {event.startTime ?? '--:--'}
              {event.endTime ? ` – ${event.endTime}` : ''}
              {event.location ? ` · ${event.location}` : ''}
            </Text>
            {members.length === 1 && event.sourceText ? (
              <Text style={styles.detailSource} numberOfLines={3}>
                原话：{event.sourceText}
              </Text>
            ) : null}
            {/* 每条成员都带自己的编辑/删除：重叠或截止合并后也能逐条操作 */}
            <View style={styles.acts}>
              <Pressable
                onPress={() => onEdit(event)}
                style={({ pressed }) => [
                  styles.act,
                  styles.actPrimary,
                  pressed && { opacity: 0.85 },
                ]}
              >
                <Text style={[styles.actText, styles.actTextPrimary]}>编辑</Text>
              </Pressable>
              <Pressable
                onPress={() => onDelete(event)}
                style={({ pressed }) => [styles.act, pressed && { opacity: 0.7 }]}
              >
                <Text style={[styles.actText, styles.actTextDanger]}>删除</Text>
              </Pressable>
            </View>
          </View>
        ))}
      </View>
    </Animated.View>
  );
}

const ListView = memo(function ListView({
  dates,
  events,
  onPressEdit,
  onPressDelete,
  onPressDeadlines,
  bottomInset,
  topInset,
  semesterStart,
  focusDate,
  onTopDateChange,
}: Props) {
  const insets = useSafeAreaInsets();
  const [openId, setOpenId] = useState<string | null>(null);
  /**
   * 定位完成前不显示列表。
   *
   * ScrollView 第一次渲染总是从顶部开始，offset 要等布局完成才知道；
   * 如果直接显示，用户会先看到顶部、再"跳"到今天 —— 就是切换时的那个闪/跳。
   * 所以先透明，等滚到位再显出来。
   */
  const [ready, setReady] = useState(false);
  /**
   * 渲染窗口：全年只挂载 focusDate 起的一段，两端按需自动扩窗。
   * 往前补时用内容高度差回填滚动位置，用户看不到跳变，也不需要按钮。
   */
  const [win, setWin] = useState({ start: 0, end: 0 });
  const contentH = useRef(0);
  const lastOffset = useRef(0);
  const pendingPrep = useRef<{ prevH: number; prevY: number } | null>(null);
  const didFocus = useRef(false);

  /**
   * 定位：等目标那一天的 onLayout 到了再滚。
   *
   * 用定时器猜时机是不行的 —— 布局慢一点就滚了个空，然后兜底把列表显示出来，
   * 看上去就是"落在最上方 + 闪一下"。这里改成布局事件驱动，滚完再显示。
   */
  const tryFocus = (date: string, y: number) => {
    if (didFocus.current) return;
    // 内容还没铺开时 scrollTo 会被忽略（Android 上尤其明显），等下一次内容尺寸变化再试
    if (contentH.current > 0 && contentH.current < y + 8) return;
    const top = Math.max(0, y - topInset);
    scrollRef.current?.scrollTo?.({ y: top, animated: false });
    lastTop.current = date;
    didFocus.current = true;
    // 滚完再放一帧，确保内容已经在新位置，避免"先显示旧位置"
    requestAnimationFrame(() => setReady(true));
  };

  // RN 0.88 的 ScrollView ref 类型是函数组件包装，这里只用 scrollTo，收窄成一个最小接口
  const scrollRef = useRef<{ scrollTo?: (o: { y: number; animated?: boolean }) => void } | null>(null);
  /** 就绪后自己淡入；父层不再叠一层淡入，避免双重动画 */
  const reveal = useRef(new Animated.Value(0)).current;
  /** 每一天标题在内容里的 y 偏移：用 onLayout 收，切换时据此滚动 */
  const offsets = useRef<Record<string, number>>({});
  const lastTop = useRef<string | null>(null);

  /**
   * 每天的元素缓存。
   *
   * 展开某一天时整个 ListView 都会重渲染（openId 在父层），
   * 一年 365 天全部重建 JSX 就是「卡一下、动画还慢半拍」的来源。
   * 没变化的那天直接复用同一个元素对象，React 会跳过那棵子树。
   */
  const dayCache = useRef(
    new Map<
      string,
      { list: ScheduleEvent[] | undefined; openId: string | null; el: ReactElement }
    >(),
  );

  useEffect(() => {
    if (!focusDate) {
      setReady(true);
      return;
    }
    // 兜底：万一那一年的布局事件都没等到，1 秒后也要显示，不能一直空白
    const guard = setTimeout(() => setReady(true), 1000);
    return () => clearTimeout(guard);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusDate]);

  useEffect(() => {
    const idx = Math.max(0, focusDate ? dates.indexOf(focusDate) : 0);
    // 上方留 30 天缓冲：进来就是今天在顶部，但往上滑也有内容，不会立刻撞到边界
    const start = Math.max(0, idx - 30);
    setWin({ start, end: Math.min(dates.length, idx + 120) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusDate, dates.length]);

  useEffect(() => {
    if (!ready) return;
    Animated.timing(reveal, {
      toValue: 1,
      duration: 160,
      easing: Easing.out(Easing.quad),
      useNativeDriver: Platform.OS !== 'web',
    }).start();
  }, [ready, reveal]);

  const handleScroll = (y: number) => {
    // 定位动画期间不要把中间状态写回上层，否则切回周视图会落到错误的周
    if (!ready) return;
    lastOffset.current = y;
    // 接近顶部：往前补 60 天
    // 注意：y 很小时也要判断「是不是刚进来」，否则会在顶部立刻触发一次瞬移
    if (win.start > 0 && y < 200 && y > 0 && !pendingPrep.current) {
      pendingPrep.current = { prevH: contentH.current, prevY: y };
      setWin((w) => ({ start: Math.max(0, w.start - 60), end: w.end }));
    }
    // 接近底部：往后补 60 天
    if (win.end < dates.length && y > (offsets.current[dates[win.end - 1]] ?? 0) - 1200) {
      setWin((w) => ({ ...w, end: Math.min(dates.length, w.end + 60) }));
    }
    let top: string | null = null;
    for (const date of dates) {
      const o = offsets.current[date];
      if (o === undefined) continue;
      if (o <= y + 8) top = date;
      else break;
    }
    if (top && top !== lastTop.current) {
      lastTop.current = top;
      onTopDateChange?.(top);
    }
  };

  return (
    <Animated.View style={{ flex: 1, opacity: reveal }}>
    <ScrollView
      ref={scrollRef as never}
      style={styles.root}
      contentContainerStyle={{
        paddingTop: topInset,
        paddingBottom: bottomInset + insets.bottom + 24,
      }}
      showsVerticalScrollIndicator={false}
      scrollEventThrottle={32}
      onScroll={(e) => handleScroll(e.nativeEvent.contentOffset.y)}
      onContentSizeChange={(_w, h) => {
        const pending = pendingPrep.current;
        contentH.current = h;
        // Android 上子视图 onLayout 可能早于 ScrollView 可滚，这里补一次定位
        if (!didFocus.current && focusDate) {
          const y = offsets.current[focusDate];
          if (y !== undefined) tryFocus(focusDate, y);
        }
        // 内容已经铺开但仍未定位：再补一次（尺寸变化后会重新尝试）
        if (!didFocus.current && focusDate && contentH.current > 0) {
          const y = offsets.current[focusDate];
          if (y !== undefined) tryFocus(focusDate, y);
        }
        if (!pending) return;
        pendingPrep.current = null;
        // 往前插入会把内容整体下移，按高度差补回滚动位置
        const delta = h - pending.prevH;
        if (delta > 0) {
          scrollRef.current?.scrollTo?.({ y: pending.prevY + delta, animated: false });
        }
      }}
    >
      {dates.slice(win.start, win.end).map((date) => {
        const raw = events[date] ?? [];
        // 每周的第一天（周一）或当前渲染窗口的第一天，插一个大标题
        const showWeek = dayjs(date).day() === 1 || date === dates[win.start];
        const weekMon = dayjs(date).subtract((dayjs(date).day() + 6) % 7, 'day');
        const weekLabel = `第 ${weekNumber(semesterStart, date) ?? weekOfYear(dayjs(date))} 周`;
        const weekRange = `${weekMon.format('MM/DD')} – ${weekMon.add(6, 'day').format('MM/DD')}`;
        const timed = raw.filter((e) => !!e.startTime).sort(byStart);
        const deadlines = raw.filter((e) => !e.startTime);
        const deadlineKey = `deadline-${date}`;
        const openDeadline = openId === deadlineKey;
        const dayOpen = openDeadline
          ? deadlineKey
          : openId && raw.some((x) => x.id === openId)
            ? openId
            : null;
        const cached = dayCache.current.get(date);
        if (cached && cached.list === raw && cached.openId === dayOpen) return cached.el;

        const el = (
          <View
            key={date}
            style={styles.day}
            onLayout={(e) => {
              const y = e.nativeEvent.layout.y;
              offsets.current[date] = y;
              if (focusDate === date) tryFocus(date, y);
            }}
          >
            {showWeek ? (
              <View style={styles.weekHead}>
                <Text style={styles.weekTitle}>{weekLabel}</Text>
                <Text style={styles.weekRange}>{weekRange}</Text>
              </View>
            ) : null}

            {(() => {
              const isToday = date === dayjs().format('YYYY-MM-DD');
              return (
                <View style={[styles.dayHead, isToday && styles.dayHeadToday]}>
                  <Text style={[styles.dayTitle, isToday && styles.dayTitleToday]}>
                    {WEEKDAY[dayjs(date).day()]}
                  </Text>
                  <Text style={[styles.dayDate, isToday && styles.dayDateToday]}>
                    {dayjs(date).format('MM/DD')}
                  </Text>
                  {isToday ? <Text style={styles.todayTag}>今天</Text> : null}
                </View>
              );
            })()}

            {timed.length === 0 && deadlines.length === 0 ? (
              <Text style={styles.emptyDay}>没有安排</Text>
            ) : null}

            {groupBySameTime(timed).map((group) => {
              const e = group[0];
              const c = colorOf(e);
              const open = openId === e.id;
              return (
                <View key={e.id}>
                  <Pressable
                    onPress={() => setOpenId(open ? null : e.id)}
                    style={({ pressed }) => [styles.row, pressed && { opacity: 0.6 }]}
                  >
                    <View style={styles.timeCol}>
                      <Text style={styles.time}>{e.startTime}</Text>
                      {e.endTime ? <Text style={styles.timeEnd}>{e.endTime}</Text> : null}
                    </View>
                    <View style={[styles.body, !open && styles.bodyLine]}>
                      <View style={styles.titleRow}>
                        <View
                          style={[
                            styles.dot,
                            { borderColor: c.fg, backgroundColor: open ? c.fg : 'transparent' },
                          ]}
                        />
                        <Text style={styles.title} numberOfLines={1}>
                          {group.length > 1 ? `${e.title} 等 ${group.length} 条` : e.title}
                        </Text>
                      </View>
                      {e.location ? (
                        <Text style={styles.meta} numberOfLines={1}>
                          {e.location}
                        </Text>
                      ) : null}
                    </View>
                  </Pressable>

                  <DetailCard
                    members={group}
                    open={open}
                    onEdit={onPressEdit}
                    onDelete={onPressDelete}
                  />
                </View>
              );
            })}

            {deadlines.length > 0 ? (
              <View>
                <Pressable
                  onPress={() => setOpenId(openDeadline ? null : deadlineKey)}
                  style={({ pressed }) => [styles.deadlineRow, pressed && { opacity: 0.6 }]}
                >
                  <View style={styles.timeCol}>
                    <Text style={styles.timeEnd}>截止</Text>
                  </View>
                  <View style={[styles.body, !openDeadline && styles.bodyLine]}>
                    <View style={styles.titleRow}>
                      <View
                        style={[
                          styles.dot,
                          {
                            borderColor: colorOf(deadlines[0]).fg,
                            backgroundColor: openDeadline ? colorOf(deadlines[0]).fg : 'transparent',
                          },
                        ]}
                      />
                      <Text style={styles.deadlineText} numberOfLines={1}>
                        {deadlines.length === 1
                          ? deadlines[0].title
                          : `${deadlines.length} 条截止事项`}
                      </Text>
                    </View>
                  </View>
                </Pressable>

                {/* 截止也走行内展开，不再弹层：逐条列出，点单条时才给操作 */}
                <DetailCard
                  members={deadlines}
                  open={openDeadline}
                  onEdit={onPressEdit}
                  onDelete={onPressDelete}
                />
              </View>
            ) : null}
          </View>
        );
        dayCache.current.set(date, { list: raw, openId: dayOpen, el });
        return el;
      })}
    </ScrollView>
    </Animated.View>
  );
});

export default ListView;

const styles = StyleSheet.create({
  root: { flex: 1 },
  day: { paddingTop: 14 },
  weekHead: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 4,
  },
  weekTitle: { fontSize: 21, fontWeight: '700', color: colors.onSurface, letterSpacing: -0.3 },
  weekRange: { fontSize: 10.5, color: colors.onSurface2, fontVariant: ['tabular-nums'] },
  dayHead: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
    paddingHorizontal: 16,
    paddingBottom: 6,
  },
  /** 今天：左侧一条 3pt 主色竖线，日期变主色（方案 A，最克制） */
  dayHeadToday: {
    borderLeftWidth: 3,
    borderLeftColor: colors.primary,
    marginLeft: 13,
    paddingLeft: 13,
  },
  dayTitleToday: { color: colors.primary },
  dayDateToday: { color: colors.primary },
  dayTitle: { fontSize: 19, fontWeight: '700', color: colors.onSurface, letterSpacing: -0.2 },
  dayDate: { fontSize: 11, color: colors.onSurface2, fontVariant: ['tabular-nums'] },
  todayTag: {
    fontSize: 9,
    color: colors.primary,
    backgroundColor: colors.primaryContainer,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 6,
    overflow: 'hidden',
  },
  emptyDay: {
    ...typography.caption,
    fontSize: 11,
    color: '#b9b9c6',
    paddingHorizontal: 16,
    paddingBottom: 6,
  },

  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 7,
  },
  timeCol: { width: 40, alignItems: 'flex-end' },
  time: { fontSize: 12, color: colors.onSurface, fontVariant: ['tabular-nums'] },
  timeEnd: { fontSize: 9.5, color: colors.onSurface2, fontVariant: ['tabular-nums'] },
  body: { flex: 1, paddingBottom: 7 },
  bodyLine: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.outline },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 7, height: 7, borderRadius: 7, borderWidth: 1.6 },
  title: { ...typography.body, fontSize: 14, color: colors.onSurface, flex: 1 },
  meta: { ...typography.caption, fontSize: 11, color: colors.onSurface2, marginTop: 1, marginLeft: 13 },

  /* 展开卡片：缩进到标题位置，浅灰底 */
  detail: {
    marginLeft: 66,
    marginRight: 16,
    marginBottom: 10,
    borderRadius: 10,
    backgroundColor: '#F7F7FC',
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  detailMemberGap: {
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.outline,
  },
  detailTitle: { fontSize: 13, fontWeight: '600', color: colors.onSurface },
  detailMeta: { ...typography.caption, fontSize: 11.5, color: colors.onSurface2, marginTop: 2 },
  detailSource: { ...typography.caption, fontSize: 11, color: '#8a8a99', marginTop: 6, lineHeight: 16 },
  acts: { flexDirection: 'row', gap: 8, marginTop: 10 },
  act: {
    paddingHorizontal: 12,
    height: 30,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.outline,
  },
  actPrimary: { backgroundColor: colors.primary, borderColor: 'transparent' },
  actText: { fontSize: 11.5, color: colors.onSurface2 },
  actTextPrimary: { color: '#fff', fontWeight: '600' },
  actTextDanger: { color: colors.danger },

  deadlineRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 5,
    paddingBottom: 9,
  },
  deadlineText: { ...typography.caption, fontSize: 11, color: colors.onSurface2, flex: 1 },
});
