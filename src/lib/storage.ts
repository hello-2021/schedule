import AsyncStorage from '@react-native-async-storage/async-storage';
import type { AIConfig, PersistedState, Profile, ScheduleEvent, Settings } from '../types';

const KEY = 'schedule:state';
const VERSION = 3 as const;

export const defaultSettings = (): Settings => ({
  semesterStart: '',
  courses: [],
  buildings: [],
  notify: { enabled: false, beforeMin: 10 },
});

export const defaultAIConfig = (): AIConfig => ({
  mode: 'none',
  provider: 'deepseek',
  asrMode: 'auto',
});

export const emptyState = (): PersistedState => ({
  version: VERSION,
  events: [],
  goals: [],
  tasks: [],
  routines: [],
  profile: null,
  aiConfig: defaultAIConfig(),
  settings: defaultSettings(),
});

/**
 * 读取。任何异常一律返回空状态，不让坏数据把首页打挂。
 *
 * v1 → v2：加了 goals/tasks/routines
 * v2 → v3：settings.apiKey 搬到 aiConfig；加了 profile
 * v3 → v3：settings 里的 apiKey 字段已废弃，读到就丢
 */
export async function loadState(): Promise<PersistedState> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (!raw) return emptyState();
    return migrate(JSON.parse(raw));
  } catch {
    return emptyState();
  }
}

function migrate(input: unknown): PersistedState {
  const base = emptyState();
  if (!input || typeof input !== 'object') return base;

  const s = input as Partial<PersistedState> & {
    version?: number;
    settings?: Partial<Settings> & { apiKey?: string };
  };

  // v2 把 key 存在 settings 里，v3 搬到 aiConfig
  const legacyKey = s.settings?.apiKey;
  const aiConfig: AIConfig = {
    ...base.aiConfig,
    ...(s.aiConfig ?? {}),
  };
  if (!aiConfig.apiKey && legacyKey) {
    aiConfig.mode = 'byok';
    aiConfig.apiKey = legacyKey;
  }

  const settings: Settings = {
    ...base.settings,
    semesterStart: s.settings?.semesterStart ?? '',
    courses: s.settings?.courses ?? [],
    buildings: s.settings?.buildings ?? [],
    notify: s.settings?.notify ?? { enabled: false, beforeMin: 10 },
  };

  return {
    version: VERSION,
    events: Array.isArray(s.events)
      ? s.events.filter(isEvent).map((e) => ({ ...e, status: e.status ?? 'confirmed' }))
      : [],
    goals: Array.isArray(s.goals) ? s.goals : [],
    tasks: Array.isArray(s.tasks) ? s.tasks : [],
    routines: Array.isArray(s.routines) ? s.routines : [],
    profile: isProfile(s.profile) ? s.profile : null,
    aiConfig,
    settings,
  };
}

function isEvent(v: unknown): v is ScheduleEvent {
  if (!v || typeof v !== 'object') return false;
  const e = v as Partial<ScheduleEvent>;
  return typeof e.id === 'string' && typeof e.title === 'string' && typeof e.date === 'string';
}

function isProfile(v: unknown): v is Profile {
  if (!v || typeof v !== 'object') return false;
  return typeof (v as Profile).updatedAt === 'string';
}

export async function saveState(state: PersistedState): Promise<void> {
  await AsyncStorage.setItem(KEY, JSON.stringify(state));
}

export async function clearState(): Promise<void> {
  await AsyncStorage.removeItem(KEY);
}
