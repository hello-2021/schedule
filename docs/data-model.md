# 数据模型

这份文档定义"一个学生的日程里到底有哪些东西"，以及它们怎么存、怎么互相引用。
代码里对应 `src/types.ts`，两边必须一致。

---

## 一、先分清两件事：意图和时间

学生嘴里说的"日程"，其实是两样不同的东西：

| | 意图（Intent） | 事件（Event） |
|---|---|---|
| 是什么 | 我想做的事 | 日历上真实占据一段时间的东西 |
| 例子 | 「12 月 15 日前做完 v1」「每天背单词」「写完实验报告」 | 「周三 15:00–16:00 组会」「第 12 周周二 8:00 高数」 |
| 有没有确定时间 | 不一定 | 一定有 |
| 谁来定时间 | 排程算法 / 用户 | 已经定了 |

**为什么要分开**：

- 目标需要被"排"进空档，排的结果是一串事件。如果目标和事件混在一张表里，删目标就得找出它生成的所有事件，改时间又会把目标本身改乱。
- 用户手动挪动一个时间块，只应该改事件，不应该动目标。
- 排程算法只处理"意图 → 空档 → 事件"，边界干净。

三层结构：

```
Intent（目标 / 任务 / 常态化）
   │  排程
   ▼
ScheduleEvent（日历上真实的时间块）
   │  渲染
   ▼
周视图网格
```

---

## 二、实体总览

| 实体 | 类型 | 有截止 | 有固定时间 | 会被排程 | 生命周期 |
|---|---|---|---|---|---|
| `ScheduleEvent` | 事件 | 可选 | 有 | — | 到日期后留在历史里 |
| `Goal` | 意图 | 有 | 无 | 是 | 完成或删除 |
| `Task` | 意图 | 可选 | 无 | 是 | 完成或删除 |
| `Routine` | 意图 | **无** | 无（按频率生成） | 是 | 持续到用户手动删除 |

---

## 三、Event：日历上的一段时间

```ts
type EventKind =
  | 'class'        // 课程（来自 ICS 导入）
  | 'exam'         // 考试
  | 'deadline'     // 截止（只有时刻，没有时长）
  | 'arrangement'  // 安排：组会、班会、面试、体检、约人
  | 'planned'      // 由目标 / 任务 / 常态化排出来的时间块
  | 'other'        // 兜底

type EventSource = 'manual' | 'voice' | 'image' | 'chat' | 'course-import' | 'auto-plan'
```

字段：

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `id` | string | 是 | 生成用 `newId()` |
| `title` | string | 是 | 「高等数学（1）· 期末考试」 |
| `kind` | EventKind | 是 | 决定颜色和图标 |
| `date` | string | 是 | `YYYY-MM-DD` |
| `startTime` | string | 否 | `HH:mm`。deadline 只需这个 |
| `endTime` | string | 否 | 与 startTime 成对 |
| `location` | string | 否 | 用于通勤提醒 |
| `source` | EventSource | 是 | 过程追溯 |
| `sourceText` | string | 是 | 原文片段，界面做对照、评审做证据 |
| `confidence` | number | 是 | 0–1，AI 产出才有意义，手动填 1 |
| `status` | `pending｜confirmed｜ignored` | 是 | AI 产出先 pending |
| `createdAt` | string | 是 | ISO |
| `goalId` | string | 否 | 由目标排程生成时指向目标 |
| `taskId` | string | 否 | 指向任务 |
| `routineId` | string | 否 | 由常态化生成 |
| `locked` | boolean | 否 | 用户手动挪过，重排时不动它 |

**`locked` 是重要的**：用户把某个时间块拖到别处之后，下一次自动排程不能把它挪回去，否则用户会觉得东西自己在跑。

---

## 四、Goal：有终点、要投入时间

```ts
interface Goal {
  kind: 'goal'
  id: string
  title: string              // 「12 月前做完日程 App v1」
  note?: string
  deadline: string           // YYYY-MM-DD，必填
  priority: 1 | 2 | 3        // 1 最高
  budget: {
    totalMinutes?: number    // 总共要投入多少分钟
    perDayMinutes?: number   // 每天最多排多少，比如 120
    perWeekMinutes?: number  // 每周最多排多少
    perSessionMinutes?: number // 单次最长，避免一口气排 4 小时
  }
  preference: {
    preferredWindows?: TimeWindow[]  // 希望排在什么时候
    avoidWindows?: TimeWindow[]      // 不要排在什么时候
    minGapMinutes?: number           // 两次之间至少隔多久
  }
  progress: {
    plannedMinutes: number
    doneMinutes: number
  }
  milestones?: Milestone[]
  archived?: boolean
}
```

**`TimeWindow`** 是"偏好的时间段"，不是硬约束：

```ts
interface TimeWindow {
  weekday?: number[]  // 0=周日 … 6=周六；不填=每天
  start: string       // 'HH:mm'
  end: string
}
// 例：{ weekday: [1,3,5], start: '19:00', end: '22:00' } 表示周一三五晚上
```

**`Milestone`** 是目标里的检查点：

```ts
{ id, title: '完成登录页', due?: '2026-12-01', done: false }
```

**目标的排程逻辑**（不在本文件实现，只定契约）：

输入：目标 + 已有事件 + 可用时间窗 + 预算
输出：一串 `ScheduleEvent`（`kind: 'planned'`，带 `goalId`）

规则：

1. 从今天到 deadline，每天找出空档
2. 空档要扣掉已有事件、通勤时间、吃饭睡觉（见 §8 作息常识）
3. 每天安排量不超过 `perDayMinutes`，每周不超过 `perWeekMinutes`
4. 单次不超过 `perSessionMinutes`，否则拆成两段并留 `minGapMinutes`
5. 优先落在 `preferredWindows`，避开 `avoidWindows`
6. 越接近 deadline，密度越高（不能平均分，前面松后面紧会崩）
7. `locked` 的事件不许动

---

## 五、Task：能被单独安排的一件小事

```ts
interface Task {
  kind: 'task'
  id: string
  title: string               // 「写实验报告第三节」
  note?: string
  goalId?: string             // 属于某个目标
  due?: string                // 可选截止
  estimatedMinutes?: number   // 预估耗时，排程用
  scheduledEventId?: string   // 已经排到哪个事件
  done: boolean
  archived?: boolean
}
```

任务和目标的关系是"可拆可不拆"：用户可以直接建一堆任务不挂目标，也可以让 AI 从目标里拆。

**拆任务的 prompt 契约**：给 AI 一个目标和截止时间，返回 3–7 个 `{ title, estimatedMinutes }`，每个不超过 90 分钟。

---

## 六、Routine：没有截止，持续到删除

```ts
interface Routine {
  kind: 'routine'
  id: string
  title: string              // 「背单词」「夜跑」
  note?: string
  recurrence: Recurrence
  durationMinutes: number
  preferredWindows?: TimeWindow[]
  archived?: boolean
}

type Recurrence =
  | { type: 'daily';     times?: string[] }                          // 每天，可指定几个时刻
  | { type: 'weekly';    weekdays: number[]; times?: string[] }      // 每周几
  | { type: 'interval';  everyDays: number; times?: string[] }       // 每 N 天
  | { type: 'monthly';   days: number[]; times?: string[] }          // 每月几号
```

**关键区别**：`Routine` 没有 `deadline`，也没有"完成"这个概念，只有"删除"或"归档"。它的实例是被**生成**出来的：

- 用户建了「每天背 30 分钟单词」
- App 在打开周视图时，按 `recurrence` 把未来 N 周的实例摊成 `ScheduleEvent`（`kind: 'planned'`，`routineId` 指向它）
- 用户删掉 Routine，对应的未发生实例一起消失

**不要在数据库里预生成所有实例**。只生成"当前视图范围 + 未来两周"，滚动生成。

---

## 七、类型对照表（方便写代码时查）

| 用户说的话 | 建成什么 | kind |
|---|---|---|
| 「周三下午三点开组会」 | Event | `arrangement` |
| 「11 月 29 号考高数」 | Event | `exam` |
| 「大作业 21 号截止」 | Event | `deadline` |
| 「我在教务系统导出的课表」 | Event（批量） | `class` |
| 「12 月前把 App 做完」 | Goal | — |
| 「这周要写完实验报告第三节」 | Task | — |
| 「每天背 30 分钟单词」 | Routine | — |
| 「帮我排一下这个目标的复习时间」 | 一批 Event | `planned` |

一句话判据：

- **有明确开始和结束** → Event
- **有截止、但不知道什么时候做** → Goal 或 Task
- **没有截止、要一直做下去** → Routine

---

## 八、学生作息常识（system prompt 素材）

这段是给 AI 的上下文，让排程和建议符合真实校园生活。存在 `src/lib/prompts.ts`：

```
你面对的是中国矿业大学（徐州）的本科生，作息大致如下：

- 上午课程通常从 8:00 开始，连续两节为一组，中间休息 5 分钟
- 中午 12:00–14:00 是午饭和午休，不要安排需要专注的任务
- 下午课程 14:00 开始，到 17:50 左右结束
- 晚上 19:00–21:30 通常是晚自习时间，学习效率较高
- 23:30 之后不要安排任何任务
- 周末上午较松，下午和晚上更可能被安排
- 期中约在第 9–10 周，期末在第 17–18 周，这两段时间密度显著上升
- 考试前一晚不要排任务，留给复习
- 两节课之间如果跨楼栋，需要 10–15 分钟步行时间

排程时：
- 单次专注不超过 90 分钟
- 两个任务之间至少留 10 分钟
- 同一天不要安排超过 3 个不同类型的任务
- 接近截止日期时可以加密，但单日总量不超过用户设定的上限
```

---

## 九、持久化结构

```ts
interface PersistedState {
  version: 2
  events: ScheduleEvent[]
  goals: Goal[]
  tasks: Task[]
  routines: Routine[]
  settings: Settings
}
```

`version` 从 1 升到 2（加了 goals/tasks/routines）。迁移函数：读到 v1 时，把 `events` 原样搬过来，其余给空数组。

---

## 十、不做的事

- 不做多人共享日程（没有账号）
- 不做重复事件的复杂规则（RRULE 那套东西），只支持上面四种 `Recurrence`
- 不做任务的依赖关系（A 做完才能做 B），学生场景用不上
- 不做时间追踪（开始/暂停/计时），那是另一个产品
