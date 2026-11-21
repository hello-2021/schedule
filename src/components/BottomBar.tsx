import { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  FadeIn,
  FadeOut,
  LinearTransition,
  ZoomIn,
  ZoomOut,
} from 'react-native-reanimated';

import { colors, radius, typography } from '../theme/tokens';
import SettingsIcon from './SettingsIcon';

/**
 * 底栏：分格工具栏（细线极简）。
 *
 * 状态只有两个：
 * - 常态：设置 · 选择 ·〔回到本周〕· ＋
 * - 多选：设置 · 选择(选中态) · 删除 ·〔回到本周〕· 完成
 *
 * 「回到本周」只在翻到别的周时插进来；最后一个格子是「槽位」——
 * 常态放加号，多选时换成完成（加号消失）。
 *
 * 增删格子用 Reanimated 的 layout 动画，格子宽度变化会自动补间，
 * 所以整条底栏在状态之间是「滑开 / 收拢」的，而不是瞬间换一版。
 */

interface Props {
  selecting: boolean;
  selectedCount: number;
  canBackToNow: boolean;
  onSettings: () => void;
  onSelect: () => void;
  onDelete: () => void;
  /** 打开搜索页 */
  onSearch: () => void;
  /** 周 / 列表 切换 */
  view: 'week' | 'list';
  onToggleView: () => void;
  /** 多选时全选当前这一页的日程 */
  onSelectAll: () => void;
  allSelected: boolean;
  onBackToNow: () => void;
  onDone: () => void;
  onAdd: () => void;
  /** 底栏总高（含安全区） */
  height: number;
  /** 底部安全区高度：内容只占安全区之上那 64pt */
  safeBottom: number;
  leftInset: number;
  rightInset: number;
  /** 录音中：其它格子禁用（语音条盖在上面） */
  voiceActive: boolean;
  /** 录音时盖在底栏上的整条语音 UI */
  voiceOverlay?: React.ReactNode;
  /** 加号槽位的内容由外部提供：它要挂「点按＝添加、按住＝说话」的手势 */
  addSlot?: React.ReactNode;
}

function Cell({
  label,
  active,
  danger,
  disabled,
  onPress,
  children,
}: {
  label: string;
  active?: boolean;
  danger?: boolean;
  disabled?: boolean;
  onPress: () => void;
  children?: React.ReactNode;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.cell,
        pressed && !disabled && styles.cellPressed,
        disabled && styles.cellDisabled,
      ]}
      hitSlop={4}
    >
      <View style={styles.cellIcon}>{children}</View>
      <Text
        style={[
          styles.cellLabel,
          active && styles.cellLabelActive,
          danger && styles.cellLabelDanger,
        ]}
        numberOfLines={1}
      >
        {label}
      </Text>
    </Pressable>
  );
}

function BottomBar({
  selecting,
  selectedCount,
  canBackToNow,
  onSettings,
  onSelect,
  onDelete,
  onSearch,
  view,
  onToggleView,
  onSelectAll,
  allSelected,
  onBackToNow,
  onDone,
  onAdd,
  height,
  safeBottom,
  leftInset,
  rightInset,
  voiceActive,
  voiceOverlay,
  addSlot,
}: Props) {
  const layout = LinearTransition.duration(220);
  const showBackToNow = canBackToNow && !selecting;

  return (
    <View
      style={[
        styles.bar,
        { height, paddingLeft: leftInset, paddingRight: rightInset, paddingBottom: safeBottom },
      ]}
    >
      {selecting ? (
        <View pointerEvents="none" style={styles.countHint}>
          <Text style={styles.countHintText}>已选 {selectedCount} 项</Text>
        </View>
      ) : null}

      <View style={styles.row}>
        <Animated.View layout={layout} style={[styles.slot, styles.slotDivider]}>
          <Cell label="设置" onPress={voiceActive ? noop : onSettings}>
            <SettingsIcon size={17} />
          </Cell>
        </Animated.View>

        <Animated.View layout={layout} style={[styles.slot, styles.slotDivider]}>
          <Cell label="搜索" onPress={voiceActive ? noop : onSearch}>
            <View style={styles.searchRing} />
          </Cell>
        </Animated.View>

        <Animated.View layout={layout} style={[styles.slot, styles.slotDivider]}>
          <Cell
            label={view === 'week' ? '列表' : '周'}
            onPress={voiceActive ? noop : onToggleView}
          >
            <Text style={styles.viewGlyph}>{view === 'week' ? '☰' : '▤'}</Text>
          </Cell>
        </Animated.View>

        {!selecting ? (
          <Animated.View
            layout={layout}
            entering={FadeIn.duration(160)}
            exiting={FadeOut.duration(120)}
            style={[styles.slot, styles.slotDivider]}
          >
            <Cell label="选择" onPress={voiceActive ? noop : onSelect}>
              <View style={styles.bracket} />
            </Cell>
          </Animated.View>
        ) : null}

        {selecting ? (
          <Animated.View
            layout={layout}
            entering={FadeIn.duration(160)}
            exiting={FadeOut.duration(120)}
            style={[styles.slot, styles.slotDivider]}
          >
            <Cell label={allSelected ? '取消全选' : '全选'} active={allSelected} onPress={onSelectAll}>
              <View style={[styles.checkAll, allSelected && styles.checkAllOn]} />
            </Cell>
          </Animated.View>
        ) : null}

        {selecting ? (
          <Animated.View
            layout={layout}
            entering={FadeIn.duration(160)}
            exiting={FadeOut.duration(120)}
            style={styles.slot}
          >
            <Cell
              label={selectedCount > 0 ? `删除 ${selectedCount}` : '删除'}
              danger
              disabled={selectedCount === 0}
              onPress={onDelete}
            >
              <View style={styles.cross}>
                <View style={[styles.crossLine, styles.crossA]} />
                <View style={[styles.crossLine, styles.crossB]} />
              </View>
            </Cell>
          </Animated.View>
        ) : null}

        {showBackToNow ? (
          <Animated.View
            layout={layout}
            entering={FadeIn.duration(180)}
            exiting={FadeOut.duration(120)}
            style={styles.slot}
          >
            <Cell label="本周" onPress={voiceActive ? noop : onBackToNow}>
              <View style={styles.target}>
                <View style={styles.targetRing} />
                <View style={styles.targetDot} />
              </View>
            </Cell>
          </Animated.View>
        ) : null}

        {/* 槽位：常态是加号，多选时换成完成 */}
        <Animated.View layout={layout} style={styles.slot}>
          {selecting ? (
            <Animated.View
              key="done"
              entering={ZoomIn.duration(180)}
              exiting={ZoomOut.duration(120)}
              style={styles.slotFill}
            >
              <Cell label="完成" active onPress={onDone}>
                <Text style={styles.checkGlyph}>✓</Text>
              </Cell>
            </Animated.View>
          ) : (
            <Animated.View
              key="add"
              entering={ZoomIn.duration(180)}
              exiting={ZoomOut.duration(120)}
              style={[styles.slotFill, voiceActive && styles.slotMuted]}
            >
              {addSlot ?? (
                <Pressable
                  onPress={onAdd}
                  style={({ pressed }) => [styles.addCell, pressed && styles.cellPressed]}
                  hitSlop={6}
                >
                  <View style={styles.addRing}>
                    <Text style={styles.addGlyph}>＋</Text>
                  </View>
                </Pressable>
              )}
            </Animated.View>
          )}
        </Animated.View>
      </View>

      {voiceActive && voiceOverlay ? (
        <View pointerEvents="none" style={[styles.overlay, { bottom: safeBottom }]}>
          {voiceOverlay}
        </View>
      ) : null}
    </View>
  );
}

const noop = () => {};

export default memo(BottomBar);

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.outline,
    justifyContent: 'center',
  },
  row: { flexDirection: 'row', alignItems: 'stretch', height: '100%' },
  slot: { flex: 1, minWidth: 0 },
  countHint: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: -22,
    alignItems: 'center',
  },
  countHintText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.onSurface2,
    backgroundColor: colors.surface2,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.pill,
    overflow: 'hidden',
  },
  slotMuted: { opacity: 0 },
  /** 语音条覆盖层：铺满底栏，但不吃手势——手势要留给下面那个按住的加号 */
  overlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    alignItems: 'stretch',
    justifyContent: 'center',
  },
  slotDivider: { borderRightWidth: StyleSheet.hairlineWidth, borderRightColor: colors.outline },
  slotFill: { flex: 1 },

  cell: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingVertical: 4,
  },
  cellPressed: { opacity: 0.55 },
  cellDisabled: { opacity: 0.35 },
  cellIcon: { height: 20, alignItems: 'center', justifyContent: 'center' },
  cellLabel: { ...typography.caption, fontSize: 10, lineHeight: 13, color: colors.onSurface2 },
  cellLabelActive: { color: colors.primary, fontWeight: '600' },
  cellLabelDanger: { color: colors.danger },

  /* 搜索：一个空心圆环，和「选择」的方框区分开 */
  viewGlyph: { fontSize: 12, lineHeight: 14, color: colors.onSurface2 },
  searchRing: {
    width: 12,
    height: 12,
    borderRadius: 12,
    borderWidth: 1.4,
    borderColor: colors.onSurface2,
  },
  /* 选择：一个空方框，选中时填成主色方块 */
  bracket: {
    width: 13,
    height: 13,
    borderRadius: 3,
    borderWidth: 1.2,
    borderColor: colors.onSurface2,
  },
  bracketActive: { borderColor: colors.primary, backgroundColor: colors.primary },
  /* 全选：两圈叠起来的方框，选中后填主色 */
  checkAll: {
    width: 14,
    height: 14,
    borderRadius: 3,
    borderWidth: 1.2,
    borderColor: colors.onSurface2,
    borderStyle: 'dashed',
  },
  checkAllOn: { borderStyle: 'solid', borderColor: colors.primary, backgroundColor: colors.primaryContainer },

  /* 删除：一条细十字，和整体线语言一致 */
  cross: { width: 12, height: 12, alignItems: 'center', justifyContent: 'center' },
  crossLine: {
    position: 'absolute',
    width: 12,
    height: 1.2,
    borderRadius: 1,
    backgroundColor: colors.danger,
  },
  crossA: { transform: [{ rotate: '45deg' }] },
  crossB: { transform: [{ rotate: '-45deg' }] },

  target: { width: 13, height: 13, alignItems: 'center', justifyContent: 'center' },
  targetRing: {
    position: 'absolute',
    width: 13,
    height: 13,
    borderRadius: 13,
    borderWidth: 1.3,
    borderColor: colors.onSurface2,
  },
  targetDot: { width: 5, height: 5, borderRadius: 5, backgroundColor: colors.onSurface2 },
  checkGlyph: { fontSize: 13, lineHeight: 15, color: colors.primary, fontWeight: '700' },

  /* 加号：只有一圈细描边，不填充 */
  addCell: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  addRing: {
    width: 30,
    height: 30,
    borderRadius: radius.pill,
    borderWidth: 1.2,
    borderColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addGlyph: { fontSize: 16, lineHeight: 18, color: colors.primary, fontWeight: '400' },
});
