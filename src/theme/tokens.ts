import { Platform } from 'react-native';

/**
 * 设计变量。
 * 所有颜色、圆角、间距、字号、动效曲线都从这里取，组件里不写魔法值。
 */

export const colors = {
  primary: '#4F46E5',
  primaryDim: '#4338CA',
  primaryContainer: '#E0E7FF',
  onPrimaryContainer: '#3730A3',

  surface: '#FFFFFF',
  surface2: '#F6F6FB',
  surface3: '#EEEEF6',

  onSurface: '#1B1B1F',
  onSurface2: '#5A5A66',
  onSurface3: '#9A9AA7',

  outline: '#E4E4EE',
  outlineSoft: '#F2F2F8',
  /** 网格线，比 outline 再淡一点但可见 */
  grid: '#E7E7F1',

  danger: '#EF4444',
  dangerSoft: '#FEE2E2',
  dangerInk: '#7F1D1D',

  scrim: 'rgba(18,18,30,0.34)',
} as const;

/**
 * 事件色块。
 * 格子很小，颜色太淡会看不见，所以饱和度比常规「浅色卡片」高一点。
 */
export const eventColors = {
  course: [
    { bg: '#DBEAFE', fg: '#1E3A8A' },
    { bg: '#DCFCE7', fg: '#166534' },
    { bg: '#EDE9FE', fg: '#5B21B6' },
    { bg: '#FEF3C7', fg: '#92400E' },
  ],
  exam: { bg: '#FECACA', fg: '#991B1B' },
  deadline: { bg: '#FDE68A', fg: '#92400E' },
  meeting: { bg: '#BAE6FD', fg: '#075985' },
  planned: { bg: '#E0E7FF', fg: '#312E81' },
  other: { bg: '#E5E7EB', fg: '#374151' },
} as const;

export const radius = {
  sm: 6,
  md: 13,
  lg: 19,
  card: 24,
  sheet: 28,
  pill: 99,
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 26,
} as const;

export const typography = {
  title: { fontSize: 25, fontWeight: '600' as const, letterSpacing: -0.4 },
  cardTitle: { fontSize: 16.5, fontWeight: '600' as const, letterSpacing: -0.2 },
  body: { fontSize: 14, fontWeight: '400' as const, letterSpacing: 0 },
  label: { fontSize: 12, fontWeight: '400' as const, letterSpacing: 0 },
  caption: { fontSize: 11.5, fontWeight: '400' as const, letterSpacing: 0 },
  meta: { fontSize: 10, fontWeight: '400' as const, letterSpacing: 0 },
} as const;

/**
 * 动效。
 * 展开用 ease-out（起步快、尾巴长），收起比展开快约 100ms，形成"回声感"。
 */
export const motion = {
  easeOut: [0.22, 1, 0.36, 1] as const,
  easeInOut: [0.4, 0, 0.2, 1] as const,

  durOpen: 340,
  durClose: 240,
  durCardRise: 300,
  durSheet: 380,
  durGlow: 420,
  durFade: 200,
  durHold: 250,
  durTap: 120,
} as const;

/**
 * 交互状态。
 * 所有可点的东西都走这套，不要各自写死。
 */
export const interaction = {
  /** 按下时缩到 0.96，配合 120ms */
  pressScale: 0.96,
  /** 按下时的不透明度 */
  pressOpacity: 0.78,
  /** 悬停叠加色（Web） */
  hoverOverlay: 'rgba(79,70,229,0.08)',
  /** 禁用 */
  disabledOpacity: 0.35,
  /** 键盘聚焦描边 */
  focusRing: '#4F46E5',
} as const;

/** 手势与布局的固定值 */
export const layout = {
  fabSize: 46,
  fabRight: 14,
  fabBottom: 14,
  cardSide: 18,
  cardBottom: 96,
  voiceWidth: 350,
  voiceHeight: 56,
  cancelDy: -64,
  /** 每月/周视图左侧那条显示周数的窄栏 */
  sidebarWidth: 30,
  headerHeight: 44,
} as const;

/** Web 上 TextInput 自带黑色 focus 描边，去掉 */
export const webInputReset =
  Platform.OS === 'web' ? ({ outlineStyle: 'none' } as unknown as object) : {};
