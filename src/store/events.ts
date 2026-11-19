import { create } from 'zustand';
import { defaultAIConfig, loadState, saveState, defaultSettings } from '../lib/storage';
import type {
  AIConfig,
  Capability,
  Goal,
  Profile,
  Routine,
  ScheduleEvent,
  Settings,
  Task,
} from '../types';

export const newId = (): string =>
  Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

interface AppState {
  hydrated: boolean;
  events: ScheduleEvent[];
  goals: Goal[];
  tasks: Task[];
  routines: Routine[];
  profile: Profile | null;
  aiConfig: AIConfig;
  settings: Settings;

  hydrate: () => Promise<void>;

  /* ---- 事件 ---- */
  /** 返回新建的 id，方便调用方立刻确认或修改 */
  addCandidates: (items: Omit<ScheduleEvent, 'id' | 'createdAt' | 'status'>[]) => string[];
  confirm: (id: string) => void;
  confirmAllPending: () => void;
  ignore: (id: string) => void;
  updateEvent: (id: string, patch: Partial<ScheduleEvent>) => void;
  removeEvent: (id: string) => void;
  /** 整批替换（.sched 导入用） */
  replaceEvents: (items: ScheduleEvent[]) => void;

  /* ---- 意图 ---- */
  addGoal: (g: Omit<Goal, 'id' | 'createdAt'>) => string;
  addTask: (t: Omit<Task, 'id' | 'createdAt'>) => string;
  addRoutine: (r: Omit<Routine, 'id' | 'createdAt'>) => string;
  updateGoal: (id: string, patch: Partial<Goal>) => void;
  updateTask: (id: string, patch: Partial<Task>) => void;
  updateRoutine: (id: string, patch: Partial<Routine>) => void;
  removeIntent: (id: string) => void;

  /* ---- 画像与 AI 配置 ---- */
  setProfile: (p: Profile | null) => void;
  patchProfile: (patch: Partial<Profile>) => void;
  setAIConfig: (patch: Partial<AIConfig>) => void;
  clearAI: () => void;

  patchSettings: (patch: Partial<Settings>) => void;
}

/**
 * 由配置推导能力开关。
 * 没有 key 也能用的：手动建日程、导入课表。其余全部依赖 AI。
 */
export const deriveCapability = (cfg: AIConfig): Capability => {
  const key = cfg.mode === 'service' || (cfg.mode === 'byok' && !!cfg.apiKey?.trim());
  return {
    key,
    manualCreate: true,
    importICS: true,
    voiceInput: key,
    imageParse: key,
    chatParse: key,
    autoPlan: key,
    personalized: key,
  };
};

const persist = (get: () => AppState) => {
  const { events, goals, tasks, routines, profile, aiConfig, settings } = get();
  void saveState({ version: 3, events, goals, tasks, routines, profile, aiConfig, settings });
};

export const useAppStore = create<AppState>((set, get) => ({
  hydrated: false,
  events: [],
  goals: [],
  tasks: [],
  routines: [],
  profile: null,
  aiConfig: defaultAIConfig(),
  settings: defaultSettings(),

  hydrate: async () => {
    const s = await loadState();
    set({
      events: s.events,
      goals: s.goals,
      tasks: s.tasks,
      routines: s.routines,
      profile: s.profile,
      aiConfig: s.aiConfig,
      settings: s.settings,
      hydrated: true,
    });
  },

  addCandidates: (items) => {
    const now = new Date().toISOString();
    const created: ScheduleEvent[] = items.map((it) => ({
      ...it,
      id: newId(),
      createdAt: now,
      status: 'pending',
    }));
    set({ events: [...get().events, ...created] });
    persist(get);
    return created.map((c) => c.id);
  },

  confirm: (id) => {
    set({ events: get().events.map((e) => (e.id === id ? { ...e, status: 'confirmed' } : e)) });
    persist(get);
  },

  confirmAllPending: () => {
    set({
      events: get().events.map((e) =>
        e.status === 'pending' ? { ...e, status: 'confirmed' } : e,
      ),
    });
    persist(get);
  },

  ignore: (id) => {
    set({ events: get().events.map((e) => (e.id === id ? { ...e, status: 'ignored' } : e)) });
    persist(get);
  },

  updateEvent: (id, patch) => {
    set({
      events: get().events.map((e) =>
        e.id === id ? { ...e, ...patch, locked: patch.locked ?? e.locked } : e,
      ),
    });
    persist(get);
  },

  removeEvent: (id) => {
    set({ events: get().events.filter((e) => e.id !== id) });
    persist(get);
  },

  replaceEvents: (items) => {
    set({ events: items });
    persist(get);
  },

  addGoal: (g) => {
    const id = newId();
    const goal: Goal = { ...g, id, createdAt: new Date().toISOString() };
    set({ goals: [...get().goals, goal] });
    persist(get);
    return id;
  },

  addTask: (t) => {
    const id = newId();
    const task: Task = { ...t, id, createdAt: new Date().toISOString() };
    set({ tasks: [...get().tasks, task] });
    persist(get);
    return id;
  },

  addRoutine: (r) => {
    const id = newId();
    const routine: Routine = { ...r, id, createdAt: new Date().toISOString() };
    set({ routines: [...get().routines, routine] });
    persist(get);
    return id;
  },

  updateGoal: (id, patch) => {
    set({ goals: get().goals.map((g) => (g.id === id ? { ...g, ...patch } : g)) });
    persist(get);
  },

  updateTask: (id, patch) => {
    set({ tasks: get().tasks.map((t) => (t.id === id ? { ...t, ...patch } : t)) });
    persist(get);
  },

  updateRoutine: (id, patch) => {
    set({ routines: get().routines.map((r) => (r.id === id ? { ...r, ...patch } : r)) });
    persist(get);
  },

  removeIntent: (id) => {
    const { events, goals, tasks, routines } = get();
    set({
      goals: goals.filter((g) => g.id !== id),
      tasks: tasks.filter((t) => t.id !== id),
      routines: routines.filter((r) => r.id !== id),
      events: events.filter(
        (e) => !(e.goalId === id || e.taskId === id || e.routineId === id) || e.locked,
      ),
    });
    persist(get);
  },

  setProfile: (p) => {
    set({ profile: p });
    persist(get);
  },

  patchProfile: (patch) => {
    const cur = get().profile;
    const next: Profile = {
      ...(cur ?? { updatedAt: new Date().toISOString(), generatedBy: 'user' as const }),
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    set({ profile: next });
    persist(get);
  },

  setAIConfig: (patch) => {
    set({ aiConfig: { ...get().aiConfig, ...patch } });
    persist(get);
  },

  clearAI: () => {
    set({ aiConfig: { ...defaultAIConfig(), mode: 'none', apiKey: undefined } });
    persist(get);
  },

  patchSettings: (patch) => {
    set({ settings: { ...get().settings, ...patch } });
    persist(get);
  },
}));

/* ============================ 选择器 ============================ */

export const selectByDate = (events: ScheduleEvent[]) => {
  const map: Record<string, ScheduleEvent[]> = {};
  for (const e of events) {
    if (e.status !== 'confirmed') continue;
    (map[e.date] ??= []).push(e);
  }
  return map;
};

export const selectPending = (events: ScheduleEvent[]) =>
  events.filter((e) => e.status === 'pending');

export const selectGoalEvents = (events: ScheduleEvent[], goalId: string) =>
  events.filter((e) => e.goalId === goalId);
