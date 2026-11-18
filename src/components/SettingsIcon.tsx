import { StyleSheet, View } from 'react-native';

import { colors } from '../theme/tokens';

/**
 * 设置图标：两条带滑块的横线。
 *
 * 不用 ⚙ 这个字符：它在不同字体里形状、粗细、基线全不一样，
 * 和旁边画出来的图标不是一个体系。这里用 View 画，粗细和颜色可控，
 * 也避开了「引入图标库要多一个原生依赖」的问题。
 */
export default function SettingsIcon({
  size = 20,
  color = colors.onSurface2,
}: {
  size?: number;
  color?: string;
}) {
  const lineH = Math.max(1.5, size * 0.09);
  const knob = size * 0.3;
  /** 两个滑块一左一右，读起来像「调节」而不是「开关」 */
  const knobLeft = [0.24, 0.58];

  return (
    <View style={{ width: size, height: size, justifyContent: 'center', gap: size * 0.26 }}>
      {[0, 1].map((i) => (
        <View
          key={i}
          style={{
            height: lineH,
            borderRadius: lineH,
            backgroundColor: color,
            opacity: 0.55,
          }}
        >
          <View
            style={{
              position: 'absolute',
              left: size * knobLeft[i],
              top: (lineH - knob) / 2,
              width: knob,
              height: knob,
              borderRadius: knob,
              backgroundColor: color,
            }}
          />
        </View>
      ))}
    </View>
  );
}

export const settingsIconStyles = StyleSheet.create({});
