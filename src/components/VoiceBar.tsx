import { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Platform,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';

import { colors, radius } from '../theme/tokens';

interface Props {
  visible: boolean;
  /** 已录制秒数 */
  seconds: number;
  /** 手指上滑超过阈值，松手即取消 */
  cancelling?: boolean;
  /** 正在上传识别 */
  transcribing?: boolean;
  /** 实时音量 0–1，由 useVoice 里的采样器写入 */
  level: Animated.Value;
  /** 当前平台有没有真实电平；没有（Web）就退化成匀速呼吸 */
  hasMetering?: boolean;
  /** 与主按钮同一套定位参数，保证「从按钮里长出来」 */
  right?: number;
  bottom?: number;
  /** 铺满父容器（塞进底栏时用这个） */
  inline?: boolean;
}

const BARS = 19;
const BAR_H = 22;

/**
 * 按住说话时的横条。
 *
 * 动效只用 transform + opacity，全部走 native driver：
 * 之前是靠补间 width，每帧都要重新排版，按住时掉帧很明显。
 *
 * 波形是真实电平：useVoice 每 60ms 读一次 metering，写进 Animated.Value，
 * 这里每根柱子按中间高、两边低的包络去缩放它。
 */
export default function VoiceBar({
  visible,
  seconds,
  cancelling,
  transcribing,
  level,
  hasMetering = true,
  right = 0,
  bottom = 0,
  inline = false,
}: Props) {
  const { width } = useWindowDimensions();
  const expand = useRef(new Animated.Value(0)).current;
  const idle = useRef(new Animated.Value(0)).current;
  /**
   * 每根柱子一个独立抖动的 Value。
   * 光靠「中间高两边低」的固定包络，看起来是一个光滑的椭圆；
   * 给每根柱子叠一个不同周期的 0.55–1.45 抖动，才有音浪的凹凸感。
   */
  const jitters = useRef(
    Array.from({ length: BARS }, () => new Animated.Value(1)),
  ).current;
  /** 识别中：一道半透明白光从左扫到右 */
  const sweep = useRef(new Animated.Value(0)).current;
  /** 识别中：状态点呼吸 */
  const breathe = useRef(new Animated.Value(0)).current;
  const [mounted, setMounted] = useState(visible);

  useEffect(() => {
    if (visible) {
      setMounted(true);
      Animated.timing(expand, {
        toValue: 1,
        duration: 240,
        easing: Easing.bezier(0.22, 1, 0.36, 1),
        useNativeDriver: true,
      }).start();
      return;
    }
    Animated.timing(expand, {
      toValue: 0,
      duration: 160,
      easing: Easing.bezier(0.4, 0, 1, 1),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) setMounted(false);
    });
  }, [visible, expand]);

  useEffect(() => {
    if (!visible || hasMetering) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(idle, {
          toValue: 1,
          duration: 640,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(idle, {
          toValue: 0.28,
          duration: 640,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => {
      loop.stop();
      idle.setValue(0);
    };
  }, [visible, hasMetering, idle]);

  /** 录音中：每根柱子的抖动循环，周期错开，避免整齐划一 */
  useEffect(() => {
    if (!visible || !hasMetering || transcribing) return;
    const loops = jitters.map((v, i) => {
      const dur = 260 + ((i * 53) % 220);
      const seq = Animated.loop(
        Animated.sequence([
          Animated.timing(v, {
            toValue: 1.35 + ((i * 7) % 20) / 100,
            duration: dur,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver: true,
          }),
          Animated.timing(v, {
            toValue: 0.62 - ((i * 11) % 12) / 100,
            duration: dur + 90,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver: true,
          }),
        ]),
      );
      seq.start();
      return seq;
    });
    return () => {
      loops.forEach((l) => l.stop());
      jitters.forEach((v) => v.setValue(1));
    };
  }, [visible, hasMetering, transcribing, jitters]);

  /** 等 ASR / 解析的时候给点反馈：一道扫光 + 呼吸点，避免看起来卡死 */
  useEffect(() => {
    if (!visible || !transcribing) {
      sweep.setValue(0);
      breathe.setValue(0);
      return;
    }

    const sweepLoop = Animated.loop(
      Animated.timing(sweep, {
        toValue: 1,
        duration: 1400,
        easing: Easing.inOut(Easing.quad),
        useNativeDriver: true,
      }),
    );
    const breatheLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(breathe, {
          toValue: 1,
          duration: 700,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(breathe, {
          toValue: 0,
          duration: 700,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
      ]),
    );
    sweepLoop.start();
    breatheLoop.start();
    return () => {
      sweepLoop.stop();
      breatheLoop.stop();
      sweep.setValue(0);
      breathe.setValue(0);
    };
  }, [visible, transcribing, sweep, breathe]);

  if (!mounted) return null;

  const barWidth = Math.min(width - right * 2, 360);
  const drive = hasMetering ? level : idle;
  const accent = cancelling ? colors.danger : colors.primary;

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.bar,
        inline && styles.barInline,
        cancelling && styles.barDanger,
        {
          right: inline ? 0 : right,
          bottom: inline ? 0 : bottom,
          left: inline ? 0 : undefined,
          top: inline ? 0 : undefined,
          height: inline ? undefined : 52,
          width: inline ? undefined : barWidth,
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: colors.outline,
          backgroundColor: colors.surface,
          opacity: expand,
          transform: [
            { translateY: expand.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) },
            { scale: expand.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) },
          ],
          transformOrigin: 'right bottom',
        },
      ]}
    >
      {transcribing ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.sweep,
            {
              transform: [
                {
                  translateX: sweep.interpolate({
                    inputRange: [0, 1],
                    outputRange: [-90, inline ? width : barWidth],
                  }),
                },
              ],
            },
          ]}
        />
      ) : null}

      <View style={styles.inner}>
        <Animated.View
          style={[
            styles.dot,
            cancelling && styles.dotDanger,
            transcribing && styles.dotIdle,
            {
              opacity: transcribing
                ? breathe.interpolate({ inputRange: [0, 1], outputRange: [1, 0.35] })
                : 1,
            },
          ]}
        />
        <View style={styles.wave}>
          {Array.from({ length: BARS }, (_, i) => {
            // 基础包络：中间略高，但不是平滑的椭圆——权重按位置做 ±18% 的错落
            const hump = 0.42 + 0.58 * Math.sin((Math.PI * (i + 0.5)) / BARS);
            const weight = hump * (0.82 + ((i * 37) % 36) / 100);
            const base = drive.interpolate({
              inputRange: [0, 1],
              outputRange: [0.1, weight],
            });
            return (
              <Animated.View
                key={i}
                style={[
                  styles.barItem,
                  cancelling && styles.barItemDanger,
                  { transform: [{ scaleY: Animated.multiply(base, jitters[i]) }] },
                ]}
              />
            );
          })}
        </View>
        <Text style={[styles.time, cancelling && styles.textDanger]}>{transcribing ? '识别中' : `${seconds.toFixed(1)}"`}</Text>
      </View>

      <Text style={styles.hint} pointerEvents="none">
        {cancelling ? '松开取消' : '松开发送 · 上滑取消'}
      </Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  /** 极简横条：白底 + 一条细线，不圆角、不投影 */
  bar: {
    position: 'absolute',
    height: 52,
    justifyContent: 'center',
    overflow: 'hidden',
  },
  /** inline：铺满底栏那一格，红框正好压在按钮格边界上 */
  barInline: { top: 0, bottom: 0, height: undefined },
  /**
   * 取消态：不新增元素、不换底色，只给「原来这条」加红描边和外发光。
   * 白底保留 → 文字仍是深色，可读性最好；红边 + 光晕给足危险信号。
   */
  barDanger: {
    borderWidth: 2,
    borderColor: colors.danger,
    ...Platform.select({
      ios: {
        shadowColor: colors.danger,
        shadowOpacity: 0.45,
        shadowRadius: 14,
        shadowOffset: { width: 0, height: 0 },
      },
      android: { elevation: 6 },
      default: { boxShadow: '0 0 16px rgba(220,38,38,0.45)' } as object,
    }),
  },
  inner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
  },
  dot: { width: 7, height: 7, borderRadius: 7, backgroundColor: colors.danger },
  /** 扫光：一条竖直的白色柔光，靠 translateX 从左扫到右 */
  sweep: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 90,
    backgroundColor: 'rgba(79,70,229,0.07)',
  },
  dotIdle: { backgroundColor: '#FDE68A' },
  wave: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 3, height: BAR_H },
  dotDanger: { backgroundColor: colors.danger },
  barItemDanger: { backgroundColor: colors.danger },
  textDanger: { color: colors.danger, fontWeight: '600' },
  barItem: {
    width: 3,
    height: BAR_H,
    borderRadius: 3,
    backgroundColor: colors.primary,
  },
  time: {
    fontSize: 11.5,
    color: colors.onSurface2,
    fontVariant: ['tabular-nums'],
    width: 46,
    textAlign: 'right',
  },
  hint: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 2,
    fontSize: 8.5,
    color: colors.onSurface2,
    textAlign: 'center',
  },
});
