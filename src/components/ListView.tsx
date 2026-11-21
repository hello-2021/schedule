import dayjs from 'dayjs';
import { memo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colorOf } from './WeekGrid';
import { colors, typography } from '../theme/tokens';
import type { ScheduleEvent } from '../types';

/**
 * 列表视图（方向 A：时间轴）。
 *
 * 和周视图是同一份数据、同一周，所以切换时只是"同一批日程换了个摆放方式"。
 *
 * 行结构：
 *   08:00   高等数学
 *   09:45   博5-B106
 *
 * 结束时间只在存在时显示（截止类没有结束时间，就不占第二行）。
 * 没有具体时间的「截止」不进日程行，统一在当天末尾用一行小字提示。
 */

interface Props {
  /** 当前这一周的 7 天，YYYY-MM-DD */
  dates: string[];
  /** 按日期分组的事件 */
  events: Record<string, ScheduleEvent[]>;
  onPressEvent: (e: ScheduleEvent) => void;
  onPressDeadlines: (list: ScheduleEvent[]) => void;
  /** 底栏高度，用来留出滚动余量 */
  bottomInset: number;
  topInset: number;
}

const WEEKDAY = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];

function byStart(a: ScheduleEvent, b: ScheduleEvent) {
  return (a.startTime ?? '99:99').localeCompare(b.startTime ?? '99:99');
}

const ListView = memo(function ListView({
  dates,
  events,
  onPressEvent,
  onPressDeadlines,
  bottomInset,
  topInset,
}: Props) {
  const insets = useSafeAreaInsets();

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={{
        paddingTop: topInset,
        paddingBottom: bottomInset + insets.bottom + 24,
      }}
      showsVerticalScrollIndicator={false}
    >
      {dates.map((date) => {
        const raw = events[date] ?? [];
        const timed = raw.filter((e) => !!e.startTime).sort(byStart);
        const deadlines = raw.filter((e) => !e.startTime);

        return (
          <View key={date} style={styles.day}>
            <View style={styles.dayHead}>
              <Text style={styles.dayTitle}>{WEEKDAY[dayjs(date).day()]}</Text>
              <Text style={styles.dayDate}>{dayjs(date).format('MM/DD')}</Text>
              {date === dayjs().format('YYYY-MM-DD') ? (
                <Text style={styles.todayTag}>今天</Text>
              ) : null}
            </View>

            {timed.length === 0 && deadlines.length === 0 ? (
              <Text style={styles.emptyDay}>没有安排</Text>
            ) : null}

            {timed.map((e) => {
              const c = colorOf(e);
              return (
                <Pressable
                  key={e.id}
                  onPress={() => onPressEvent(e)}
                  style={({ pressed }) => [styles.row, pressed && { opacity: 0.6 }]}
                >
                  <View style={styles.timeCol}>
                    <Text style={styles.time}>{e.startTime}</Text>
                    {e.endTime ? <Text style={styles.timeEnd}>{e.endTime}</Text> : null}
                  </View>
                  <View style={styles.body}>
                    <View style={styles.titleRow}>
                      <View style={[styles.dot, { borderColor: c.fg }]} />
                      <Text style={styles.title} numberOfLines={1}>
                        {e.title}
                      </Text>
                    </View>
                    {e.location ? (
                      <Text style={styles.meta} numberOfLines={1}>
                        {e.location}
                      </Text>
                    ) : null}
                  </View>
                </Pressable>
              );
            })}

            {deadlines.length > 0 ? (
              <Pressable
                onPress={() => onPressDeadlines(deadlines)}
                style={({ pressed }) => [styles.deadlineRow, pressed && { opacity: 0.6 }]}
              >
                <View style={styles.timeCol}>
                  <Text style={styles.timeEnd}>截止</Text>
                </View>
                <View style={styles.body}>
                  <View style={styles.titleRow}>
                    <View style={[styles.dot, { borderColor: colorOf(deadlines[0]).fg }]} />
                    <Text style={styles.deadlineText} numberOfLines={1}>
                      {deadlines.length === 1
                        ? deadlines[0].title
                        : `${deadlines.length} 条截止事项`}
                    </Text>
                  </View>
                </View>
              </Pressable>
            ) : null}
          </View>
        );
      })}
    </ScrollView>
  );
});

export default ListView;

const styles = StyleSheet.create({
  root: { flex: 1 },
  day: { paddingTop: 14 },
  dayHead: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
    paddingHorizontal: 16,
    paddingBottom: 6,
  },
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
  body: {
    flex: 1,
    paddingBottom: 7,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.outline,
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 7, height: 7, borderRadius: 7, borderWidth: 1.6 },
  title: { ...typography.body, fontSize: 14, color: colors.onSurface, flex: 1 },
  meta: { ...typography.caption, fontSize: 11, color: colors.onSurface2, marginTop: 1, marginLeft: 13 },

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
