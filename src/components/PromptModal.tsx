import { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { colors, motion, radius, spacing } from '../theme/tokens';

interface Props {
  visible: boolean;
  title: string;
  placeholder?: string;
  /** 提交中：按钮变灰、文字变「解析中」 */
  busy?: boolean;
  onCancel: () => void;
  onSubmit: (text: string) => void;
}

/** 一个通用的"说一句话"输入面板，给对话解析用 */
export default function PromptModal({
  visible,
  title,
  placeholder,
  busy,
  onCancel,
  onSubmit,
}: Props) {
  const [text, setText] = useState('');
  /** 系统 Modal 的 fade 是线性的，这里自己控制缓动和位移 */
  const enter = useRef(new Animated.Value(0)).current;
  /** 退场播完再卸载 Modal */
  const [mounted, setMounted] = useState(visible);

  useEffect(() => {
    if (visible) {
      setMounted(true);
      setText('');
      enter.setValue(0);
      Animated.timing(enter, {
        toValue: 1,
        duration: motion.durEnter,
        easing: Easing.bezier(...motion.enter),
        useNativeDriver: true,
      }).start();
      return;
    }
    Animated.timing(enter, {
      toValue: 0,
      duration: motion.durExit,
      easing: Easing.bezier(...motion.exit),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) setMounted(false);
    });
  }, [visible, enter]);

  if (!mounted) return null;

  const ok = text.trim().length > 0 && !busy;

  return (
    <Modal transparent visible={mounted} animationType="none" onRequestClose={onCancel}>
      <KeyboardAvoidingView
        style={styles.fill}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Animated.View style={[styles.scrim, { opacity: enter }]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={busy ? undefined : onCancel} />
        </Animated.View>
        <Animated.View
          style={[
            styles.panel,
            {
              opacity: enter,
              transform: [
                { translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [18, 0] }) },
                { scale: enter.interpolate({ inputRange: [0, 1], outputRange: [0.97, 1] }) },
              ],
            },
          ]}
        >
          <Text style={styles.title}>{title}</Text>
          <TextInput
            style={styles.input}
            value={text}
            onChangeText={setText}
            placeholder={placeholder ?? '比如：下周三下午三点开组会，在博五 302'}
            placeholderTextColor="#BEBECB"
            multiline
            autoFocus
            editable={!busy}
          />
          <View style={styles.row}>
            <Pressable
              onPress={onCancel}
              disabled={busy}
              style={({ pressed }) => [styles.ghost, pressed && { opacity: 0.6 }]}
            >
              <Text style={styles.ghostText}>取消</Text>
            </Pressable>
            <Pressable
              onPress={() => ok && onSubmit(text.trim())}
              disabled={!ok}
              style={({ pressed }) => [
                styles.primary,
                !ok && styles.disabled,
                pressed && ok && styles.pressed,
              ]}
            >
              <Text style={styles.primaryText}>{busy ? '解析中…' : '解析'}</Text>
            </Pressable>
          </View>
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, justifyContent: 'center' },
  scrim: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.scrim,
  },
  panel: {
    marginHorizontal: 28,
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    padding: spacing.lg,
    gap: spacing.md,
  },
  title: { fontSize: 16, fontWeight: '600', color: colors.onSurface },
  input: {
    minHeight: 96,
    borderRadius: radius.md,
    backgroundColor: colors.surface2,
    padding: spacing.md,
    fontSize: 14,
    color: colors.onSurface,
    textAlignVertical: 'top',
  },
  row: { flexDirection: 'row', gap: spacing.sm },
  ghost: {
    height: 44,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.outline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ghostText: { fontSize: 14, color: colors.onSurface2 },
  primary: {
    flex: 1,
    height: 44,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { backgroundColor: colors.primaryDim },
  disabled: { opacity: 0.45 },
  primaryText: { color: '#fff', fontSize: 14, fontWeight: '600' },
});
