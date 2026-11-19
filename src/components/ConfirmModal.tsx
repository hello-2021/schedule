import { useEffect, useRef } from 'react';
import { Animated, Easing, Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, motion, radius, spacing } from '../theme/tokens';

interface Props {
  visible: boolean;
  title: string;
  message?: string;
  /** 确认按钮文字，默认「确定」 */
  confirmText?: string;
  /** 取消按钮文字，默认「取消」；传 null 表示只有一个按钮 */
  cancelText?: string | null;
  /** 危险操作：确认按钮变红 */
  danger?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

/**
 * 自己实现的确认框。
 *
 * 为什么不用 RN 的 Alert：
 * - Alert.alert 在 React Native Web 上基本没有实现（只有 console.warn），
 *   点了「删除」什么都不会发生，用户以为删了其实没删；
 * - 自绘的才能控制颜色、圆角、动画，和整体风格一致。
 */
export default function ConfirmModal({
  visible,
  title,
  message,
  confirmText = '确定',
  cancelText = '取消',
  danger = false,
  onCancel,
  onConfirm,
}: Props) {
  const scale = useRef(new Animated.Value(0)).current;
  const scrim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (visible) {
      Animated.parallel([
        Animated.timing(scrim, {
          toValue: 1,
          duration: motion.durExit,
          easing: Easing.bezier(...motion.exit),
          useNativeDriver: Platform.OS !== 'web',
        }),
        Animated.timing(scale, {
          toValue: 1,
          duration: motion.durEnter,
          easing: Easing.bezier(...motion.enter),
          useNativeDriver: Platform.OS !== 'web',
        }),
      ]).start();
    } else {
      scale.setValue(0);
      scrim.setValue(0);
    }
  }, [visible, scale, scrim]);

  if (!visible) return null;

  return (
    <Modal transparent visible={visible} animationType="none" onRequestClose={onCancel}>
      <Animated.View style={[styles.fill, { opacity: scrim }]}>
        <Pressable style={styles.scrim} onPress={onCancel} />
        <Animated.View
          style={[
            styles.panel,
            {
              opacity: scale,
              transform: [
                {
                  scale: scale.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }),
                },
              ],
            },
          ]}
        >
          <Text style={styles.title}>{title}</Text>
          {message ? <Text style={styles.message}>{message}</Text> : null}

          <View style={styles.row}>
            {cancelText ? (
              <Pressable
                onPress={onCancel}
                style={({ pressed }) => [styles.ghost, pressed && { opacity: 0.65 }]}
              >
                <Text style={styles.ghostText}>{cancelText}</Text>
              </Pressable>
            ) : null}
            <Pressable
              onPress={onConfirm}
              style={({ pressed }) => [
                styles.primary,
                danger && styles.danger,
                pressed && { opacity: 0.85 },
              ]}
            >
              <Text style={[styles.primaryText, danger && styles.dangerText]}>{confirmText}</Text>
            </Pressable>
          </View>
        </Animated.View>
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  scrim: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.scrim,
  },
  panel: {
    width: '86%',
    maxWidth: 320,
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    padding: spacing.xl,
    gap: spacing.sm,
  },
  title: { fontSize: 16, fontWeight: '600', color: colors.onSurface },
  message: { fontSize: 13, color: colors.onSurface2, lineHeight: 19 },
  row: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
  ghost: {
    flex: 1,
    height: 42,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.outline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ghostText: { fontSize: 14, color: colors.onSurface2 },
  primary: {
    flex: 1,
    height: 42,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryText: { color: '#fff', fontSize: 14, fontWeight: '600' },
  danger: { backgroundColor: '#DC2626' },
  dangerText: { color: '#fff' },
});
