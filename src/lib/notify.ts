import dayjs from 'dayjs';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import type { ScheduleEvent } from '../types';

/**
 * 日程提醒（本地通知）。
 *
 * 为什么用本地通知而不是推送：数据全在本机，没有服务器，也不需要账号。
 * 本地通知在 iOS 上就是系统的“提醒事项”那一套，不依赖网络。
 *
 * 策略：
 * - 只给「已确认 + 有开始时间 + 还没过去」的日程排提醒；
 * - 每次数据变化都整体重排（先全取消再排），这样删除/改时间不会留下幽灵提醒；
 * - 同一时刻所有通知都走一个通道，不要按事件建通道（iOS 有上限）。
 */

const DEFAULT_LEAD_MIN = 10;
const CHANNEL_ID = 'schedule-reminders';

/** 前台也要弹出来：默认前台是静默的，用户会觉得"没提醒" */
export function configureNotificationHandler() {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
}

/** Android 8+ 必须先建通道，否则通知不显示 */
async function ensureChannel() {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
    name: '日程提醒',
    importance: Notifications.AndroidImportance.DEFAULT,
    sound: null,
  });
}

export async function ensurePermission(): Promise<boolean> {
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  if (!current.canAskAgain) return false;
  const asked = await Notifications.requestPermissionsAsync();
  return asked.granted;
}

/**
 * 重排全部提醒。
 * 返回真正排上的条数，方便设置页给个反馈。
 */
export async function syncReminders(
  events: ScheduleEvent[],
  enabled: boolean,
  beforeMin: number = DEFAULT_LEAD_MIN,
): Promise<number> {
  await Notifications.cancelAllScheduledNotificationsAsync();
  if (!enabled) return 0;

  // 只检查、不再主动申请：申请会弹系统弹窗，如果每次数据变动都调一次，
  // 用户会看到弹窗反复出现（看起来像"屏幕在闪"）。权限由设置页的开关去要。
  const perm = await Notifications.getPermissionsAsync();
  if (!perm.granted) return 0;
  await ensureChannel();

  const now = dayjs();
  let count = 0;

  for (const e of events) {
    if (e.status !== 'confirmed') continue;
    if (!e.startTime) continue;

    const start = dayjs(`${e.date} ${e.startTime}`, 'YYYY-MM-DD HH:mm');
    if (!start.isValid()) continue;

    const when = start.subtract(beforeMin, 'minute');
    if (when.isBefore(now)) continue;

    await Notifications.scheduleNotificationAsync({
      content: {
        title: e.title,
        body: `${e.startTime}${e.location ? ` · ${e.location}` : ''}`,
        data: { eventId: e.id },
        sound: false,
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: when.toDate(),
        channelId: CHANNEL_ID,
      },
    });
    count += 1;
  }

  return count;
}
