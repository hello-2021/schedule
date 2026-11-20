import { DateTimePicker } from '@expo/ui/community/datetime-picker';
import dayjs from 'dayjs';
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { colors, radius, typography } from '../theme/tokens';

/**
 * 日期 / 时间输入：原生选择器 + 就地展开。
 *
 * 之前用 JS 搭滚轮（ScrollView + snap），一是和卡片的滚动手势打架，
 * 二是把原来的紧凑布局撑坏了。现在换成系统的选择器（iOS 是 UIDatePicker，
 * 这个包底层就是原生控件），点一下字段，它在卡片里就地展开，
 * 不弹 Modal、不离开当前卡片；再点一下收起。
 *
 * 为什么不常驻展开：原生 spinner 有 180pt 上下高，三个字段都摊开会把卡片顶穿。
 */

export type FieldMode = 'date' | 'time';

interface ButtonProps {
  label: string;
  value: string;
  width?: number;
  active?: boolean;
  onPress: () => void;
}

export function DateTimeButton({ label, value, width, active, onPress }: ButtonProps) {
  return (
    <View style={[styles.field, width ? { width } : { flex: 1 }]}>
      <Text style={styles.label}>{label}</Text>
      <Pressable
        onPress={onPress}
        style={({ pressed }) => [styles.box, active && styles.boxActive, pressed && { opacity: 0.7 }]}
      >
        <Text style={styles.value}>{value}</Text>
      </Pressable>
    </View>
  );
}

interface PickerProps {
  mode: FieldMode;
  value: string;
  onChange: (v: string) => void;
}

/** '2026-11-20' / '09:30' ↔ Date，都用本地时区，不做 UTC 换算 */
function toDate(mode: FieldMode, v: string): Date {
  if (mode === 'time') {
    const m = /^(\d{1,2}):(\d{2})$/.exec(v.trim());
    const d = dayjs().hour(m ? Number(m[1]) : 9).minute(m ? Number(m[2]) : 0).second(0);
    return d.toDate();
  }
  const d = dayjs(v.trim(), 'YYYY-MM-DD');
  return d.isValid() ? d.toDate() : dayjs().toDate();
}

export function InlineScroller({ mode, value, onChange }: PickerProps) {
  // Web 上没有原生选择器可用，退化成文本框（只影响浏览器预览，不影响真机）
  if (Platform.OS === 'web') {
    return (
      <View style={[styles.pickerWrap, styles.webFallback]}>
        <TextInput
          value={value}
          onChangeText={onChange}
          placeholder={mode === 'time' ? '09:30' : '2026-11-20'}
          placeholderTextColor="#BEBECB"
          style={styles.webInput}
        />
      </View>
    );
  }

  return (
    <View style={styles.pickerWrap}>
      <DateTimePicker
        value={toDate(mode, value)}
        mode={mode}
        // iOS: spinner = 滚轮；Android: inline 让它留在视图里而不是弹对话框
        display="spinner"
        presentation="inline"
        locale="zh_CN"
        is24Hour
        accentColor={colors.primary}
        themeVariant="light"
        style={styles.picker}
        onValueChange={(_, date) => {
          if (!date) return;
          const d = dayjs(date);
          onChange(mode === 'time' ? d.format('HH:mm') : d.format('YYYY-MM-DD'));
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: 4 },
  label: { ...typography.caption, fontSize: 10, color: colors.onSurface2 },
  box: {
    height: 30,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.outline,
    backgroundColor: colors.surface2,
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  boxActive: { borderColor: colors.primary },
  value: { ...typography.body, fontSize: 13, color: colors.onSurface },
  pickerWrap: {
    marginTop: 6,
    borderRadius: radius.md,
    backgroundColor: '#F7F7FC',
    overflow: 'hidden',
    ...Platform.select({
      ios: { height: 180 },
      default: { height: 60 },
    }),
  },
  picker: { flex: 1 },
  webFallback: { height: 52, justifyContent: 'center', paddingHorizontal: 10 },
  webInput: { ...typography.body, fontSize: 15, color: colors.onSurface },
});
