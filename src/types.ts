/**
 * 数据模型。
 * 设计说明见 docs/data-model.md，两边必须保持一致。
 *
 * 三层：Intent（想做的事）→ ScheduleEvent（日历上的时间块）→ 视图
 */

/* ============================ 事件 ============================ */

/** 事件类型：课程、考试、截止、安排、排出来的时间块、其它 */
export type EventKind =
  | 'class'       // 课程（来自 ICS 导入）
  | 'exam'        // 考试
  | 'deadline'    // 截止，只有时刻没有时长
  | 'arrangement' // 安排：组会、班会、面试、体检
  | 'planned'     // 由目标 / 任务 / 常态化排出来的时间块
  | 'other';      // 兜底

/** 事件来源，用于过程追溯和界面上的小标记 */
export type EventSource =
  | 'manual'      // 手动填写
  | 'voice'       // 长按说话
  | 'image'       // 截图识别
  | 'chat'        // 文本对话
  | 'course-import' // ICS 导入
  | 'auto-plan';  // 自动排程

/**
 * pending：AI 产出、尚未被用户确认
 * confirmed：已确认，进日历
 * ignored：用户明确不要
 */
export type EventStatus = 'pending' | 'confirmed' | 'ignored';

export interface ScheduleEvent {
  id: string;
  /** 标题，如「高等数学（1）· 期末考试」 */
  title: string;
  kind: EventKind;
  /** 'YYYY-MM-DD' */
  date: string;
  /** 'HH:mm'，可空。deadline 只需要这个 */
  startTime?: string;
  /** 'HH:mm'，与 startTime 成对 */
  endTime?: string;
  /** 地点，用于通勤提醒 */
  location?: string;
  source: EventSource;
  /** 原文片段：界面做对照，评审做证据。必填 */
  sourceText: string;
  /** 0–1，AI 产出才有意义，手动填 1 */
  confidence: number;
  status: EventStatus;
  /** ISO 时间戳 */
  createdAt: string;
  /** 由目标排程生成时指向目标 */
  goalId?: string;
  /** 指向任务 */
  taskId?: string;
  /** 由常态化生成时指向它 */
  routineId?: string;
  /** 用户手动挪过，自动排程不得覆盖 */
  locked?: boolean;
}

/* ============================ 意图 · 公共 ============================ */

export type IntentKind = 'goal' | 'task' | 'routine';

/** 偏好的时间段，不是硬约束 */
export interface TimeWindow {
  /** 0=周日 … 6=周六；不填表示每天 */
  weekday?: number[];
  /** 'HH:mm' */
  start: string;
  /** 'HH:mm' */
  end: string;
}

/** 目标里的检查点 */
export interface Milestone {
  id: string;
  title: string;
  /** 'YYYY-MM-DD' */
  due?: string;
  done: boolean;
}

export interface IntentBase {
  id: string;
  kind: IntentKind;
  title: string;
  note?: string;
  /** ISO */
  createdAt: string;
  archived?: boolean;
}

/* ============================ 目标 ============================ */

/** 目标的投入预算 */
export interface GoalBudget {
  /** 总共要投入多少分钟 */
  totalMinutes?: number;
  /** 每天上限，比如 120 */
  perDayMinutes?: number;
  /** 每周上限 */
  perWeekMinutes?: number;
  /** 单次最长，默认 90，避免一口气排 4 小时 */
  perSessionMinutes?: number;
}

/** 目标的时间偏好 */
export interface GoalPreference {
  /** 希望排在什么时候 */
  preferredWindows?: TimeWindow[];
  /** 不要排在什么时候 */
  avoidWindows?: TimeWindow[];
  /** 两次之间至少隔多久 */
  minGapMinutes?: number;
}

export interface GoalProgress {
  plannedMinutes: number;
  doneMinutes: number;
}

/** 有终点、要投入时间的目标 */
export interface Goal extends IntentBase {
  kind: 'goal';
  /** 'YYYY-MM-DD'，必填 */
  deadline: string;
  /** 1 最高 */
  priority: 1 | 2 | 3;
  budget: GoalBudget;
  preference: GoalPreference;
  progress: GoalProgress;
  milestones?: Milestone[];
}

/* ============================ 任务 ============================ */

/** 能被单独安排的一件小事 */
export interface Task extends IntentBase {
  kind: 'task';
  /** 属于哪个目标，可空 */
  goalId?: string;
  /** 'YYYY-MM-DD'，可空 */
  due?: string;
  /** 预估耗时，排程用 */
  estimatedMinutes?: number;
  /** 已排到哪个事件 */
  scheduledEventId?: string;
  done: boolean;
}

/* ============================ 常态化安排 ============================ */

/** 重复规则。不做 RRULE 那套复杂规则，只支持这四种 */
export type Recurrence =
  | { type: 'daily'; times?: string[] }                       // 每天
  | { type: 'weekly'; weekdays: number[]; times?: string[] }  // 每周几
  | { type: 'interval'; everyDays: number; times?: string[] } // 每 N 天
  | { type: 'monthly'; days: number[]; times?: string[] };    // 每月几号

/**
 * 常态化安排：没有截止，也没有「完成」，只有删除或归档。
 * 实例不预生成，打开周视图时按 recurrence 摊开当前范围 + 未来两周。
 */
export interface Routine extends IntentBase {
  kind: 'routine';
  recurrence: Recurrence;
  /** 每次持续多少分钟 */
  durationMinutes: number;
  preferredWindows?: TimeWindow[];
}

export type Intent = Goal | Task | Routine;

/* ============================ 个人画像 ============================ */

/**
 * 用户的个人情况，给 AI 看，用来给更贴合的建议。
 * 通过设置页的问答生成，用户可以逐项修改。
 */
export interface Profile {
  /** 基本信息 */
  nickname?: string;
  major?: string;
  grade?: string;
  college?: string;

  /** 作息 */
  wakeTime?: string;   // 'HH:mm'
  sleepTime?: string;
  napStart?: string;
  napEnd?: string;

  /** 学习习惯 */
  focusMinutes?: number;
  /** 效率最高的时段 */
  bestTimeOfDay?: Array<'morning' | 'afternoon' | 'evening' | 'night'>;
  weekendStyle?: 'study' | 'rest' | 'mixed';

  /** 生活 */
  partTimeJob?: boolean;
  clubs?: string[];
  /** 到教学楼的步行分钟数 */
  commuteMinutes?: number;

  /** 目标与禁忌 */
  currentGoals?: string[];
  /** 不希望被安排的事 */
  avoidances?: string[];

  /** AI 生成的一段画像总结，直接拼进 system prompt */
  summary?: string;

  /** ISO */
  updatedAt: string;
  generatedBy: 'ai' | 'user';
}

/* ============================ AI 配置 ============================ */

/**
 * none    没配 key，只能手动建日程 + 导入课表
 * byok    用户自己的 key，全部功能
 * service 服务商统一提供（预留，尚未实现）
 */
export type AIMode = 'none' | 'byok' | 'service';

export interface AIConfig {
  mode: AIMode;
  /** 'deepseek' | 'local' | 'custom' */
  provider: string;
  apiKey?: string;
  /** 服务商模式下的代理地址 */
  endpoint?: string;
  /** 语音识别走云端还是本地；auto 表示优先本地、失败回落云端 */
  asrMode: 'cloud' | 'local' | 'auto';
}

/**
 * 由配置推导出来的能力开关。
 * UI 只认这个，不直接判断 mode —— 加新的 provider 时这里改一处就够。
 */
export interface Capability {
  key: boolean;
  manualCreate: boolean;
  importICS: boolean;
  voiceInput: boolean;
  imageParse: boolean;
  chatParse: boolean;
  autoPlan: boolean;
  personalized: boolean;
}

/* ============================ 设置 ============================ */

export interface Course {
  /** '高等数学（1）' */
  name: string;
  /** ['数1', '高数', '高数一'] */
  aliases: string[];
}

export interface Building {
  name: string;
  aliases: string[];
  /** 到相邻楼栋的步行分钟数：{ '文科楼': 12 } */
  walk: Record<string, number>;
}

export interface Settings {
  /** 开学第一周周一，'YYYY-MM-DD'，用于显示「第 N 周」 */
  semesterStart: string;
  courses: Course[];
  buildings: Building[];
  /** 日程提醒：本地通知，不需要账号和网络 */
  notify?: {
    enabled: boolean;
    /** 提前多少分钟提醒 */
    beforeMin: number;
  };
}

/* ============================ 持久化 ============================ */

export interface PersistedState {
  version: 3;
  events: ScheduleEvent[];
  goals: Goal[];
  tasks: Task[];
  routines: Routine[];
  profile: Profile | null;
  aiConfig: AIConfig;
  settings: Settings;
}

/* ============================ LLM 原始输出 ============================ */

/** LLM 抽出来的原始事件，日期可能是相对表达，交给 normalize 处理 */
export interface RawEvent {
  title: string;
  kind?: EventKind;
  /** 'YYYY-MM-DD' */
  date?: string;
  /** 相对时间原文，如「下周三」，由 normalize 换算 */
  rawDate?: string;
  startTime?: string;
  endTime?: string;
  location?: string;
  confidence?: number;
  sourceText?: string;
}

export interface RawParseResult {
  events: RawEvent[];
}

/** 画像问答的单个问题 */
export interface ProfileQuestion {
  id: string;
  question: string;
  hint?: string;
  /** 有选项就渲染成选项，没有就文本框 */
  options?: string[];
  /** 是否多选 */
  multi?: boolean;
}

/* ============================ 排程 ============================ */

/** 一段可用的空档 */
export interface FreeSlot {
  date: string;
  start: string;
  end: string;
  minutes: number;
}

export interface PlanRequest {
  goalId: string;
  /** 排程区间 */
  from: string;
  to: string;
  maxPerDay?: number;
  maxPerWeek?: number;
  minSession?: number;
  maxSession?: number;
}

/** 排程结果里的一个时间块 */
export interface PlannedBlock {
  date: string;
  start: string;
  end: string;
  taskId?: string;
  goalId: string;
}
