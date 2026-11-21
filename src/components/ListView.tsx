import dayjs from 'dayjs';
import { memo, useRef, useState } from 'react';
import { Animated, Easing, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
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
}

const WEEKDAY = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];

function byStart(a: ScheduleEvent, b: ScheduleEvent) {
  return (a.startTime ?? '99:99').localeCompare(b.startTime ?? '99:99');
}

/** 展开的详情卡片：高度自己量，展开时从 0 补到量到的高度 */
function DetailCard({
  event,
  open,
  onEdit,
  onDelete,
}: {
  event: ScheduleEvent;
  open: boolean;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const [contentH, setContentH] = useState(0);
  const anim = useRef(new Animated.Value(0)).current;

  // 目标高度：内容量到多少就开到多少；第一次还没量到就保持 0
  const target = open ? contentH : 0;

  return (
    <Animated.View
      style={{ height: contentH === 0 ? undefined : anim, overflow: 'hidden' }}
      pointerEvents={open ? 'auto' : 'none'}
    >
      <View
        onLayout={(e) => {
          const h = e.nativeEvent.layout.height;
          if (h === contentH) return;
          setContentH(h);
          if (open) {
            Animated.timing(anim, {
              toValue: h,
              duration: 300,
              easing: Easing.bezier(0.32, 0.72, 0.24, 1),
              useNativeDriver: false,
            }).start();
          } else {
            anim.setValue(0);
          }
        }}
      >
        <Animated.View
          style={[
            styles.detail,
            {
              opacity: anim.interpolate({
                inputRange: [0, Math.max(1, contentH)],
                outputRange: [0, 1],
                extrapolate: 'clamp',
              }),
            },
          ]}
        >
          <Text style={styles.detailTitle}>{event.title}</Text>
          <Text style={styles.detailMeta}>
            {event.startTime ?? '--:--'}
            {event.endTime ? ` – ${event.endTime}` : ''}
            {event.location ? ` · ${event.location}` : ''}
          </Text>
          {event.sourceText ? (
            <Text style={styles.detailSource} numberOfLines={3}>
              原话：{event.sourceText}
            </Text>
          ) : null}
          <View style={styles.acts}>
            <Pressable
              onPress={onEdit}
              style={({ pressed }) => [styles.act, styles.actPrimary, pressed && { opacity: 0.85 }]}
            >
              <Text style={[styles.actText, styles.actTextPrimary]}>编辑</Text>
            </Pressable>
            <Pressable
              onPress={onDelete}
              style={({ pressed }) => [styles.act, pressed && { opacity: 0.7 }]}
            >
              <Text style={[styles.actText, styles.actTextDanger]}>删除</Text>
            </Pressable>
            <Pressable
              onPress={() => {}}
              style={({ pressed }) => [styles.act, pressed && { opacity: 0.7 }]}
            >
              <Text style={styles.actText}>查看原话</Text>
            </Pressable>
          </View>
        </Animated.View>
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
}: Props) {
  const insets = useSafeAreaInsets();
  const [openId, setOpenId] = useState<string | null>(null);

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

                  <DetailCard
                    event={e}
                    open={open}
                    onEdit={() => onPressEdit(e)}
                    onDelete={() => onPressDelete(e)}
                  />
                </View>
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
