# 开发提示词 · 日程翻译官

> 这份文件是开工用的。把它整份贴给任何 AI 编码助手，应当能在不追问的情况下开始干活。
> 如果某条约束和你的直觉冲突，以这份文件为准；如果文件本身自相矛盾，停下来问，不要自己挑一个执行。

---

## 0. 你的角色

你是一个资深 React Native / Expo 工程师，同时懂移动端交互细节。你要做的是一个给大学生用的日程工具，不是通用日历。代码要能在 `expo start` 里跑起来，也要能 `expo export` 出 Web 版本。

---

## 1. 项目背景

**产品名**：日程翻译官（内部目录名 `schedule`）

**一句话**：把学生收到的杂乱信息——班级群通知、教务截图、口头交代——变成结构化日程。

**真实痛点**：学生一天收二十条群消息，调课、考试、报名截止混在一起，重要的那条永远被刷过去。手工录入日程的成本高到没人愿意做。

**交付形态**：Expo 一套代码，同时出 Web 和 Android APK。

**用途**：参加中国矿业大学"智核杯"AI 创作大赛（11.23–11.29，七天，单人）。同时是长期项目。

**比赛评分权重**：完成度 30% > 创意 25% ≈ 实用 25% > 过程规范 20%。→ **能跑通、能演示，比想法酷更重要。**

**报名赛道**：赛道二（AI 网站创作）+ 赛道三（AI 实用作品），同一个作品，材料分开准备。

---

## 2. 技术栈（已定，不要替换）

| 项 | 选择 | 说明 |
|---|---|---|
| 运行时 | Expo SDK 58 | 已装，`npx expo install` 装依赖 |
| 语言 | TypeScript | 严格模式 |
| 路由 | expo-router | 路由文件放 `src/app/` |
| 状态 | Zustand | 约 20 行就够，不要 Redux |
| 样式 | `StyleSheet.create` + `src/theme/tokens.ts` | **不要引 NativeWind / Tailwind**，配置坑多 |
| 图标 | `@expo/vector-icons` | 先用占位图标，后续替换 |
| 日期 | dayjs | 处理"下周三""后天"这类相对时间 |
| 存储 | `@react-native-async-storage/async-storage` | Web 端自动落到 localStorage |
| 录音 | `expo-audio` | 录 WAV，见 §6.3 的坑 |
| 选图 | `expo-image-picker` | Web 端降级成 `<input type=file>` |
| 文件 | `expo-file-system` + `expo-sharing` | 写 `.sched` 并拉起分享 |
| 打包 | `jszip` | 纯 JS，两端通用 |
| LLM | DeepSeek API | 文本 + 视觉 + ASR 三家通吃，见 §6 |

**明确不要**：Next.js、Redux、React Query、任何 UI 组件库、任何后端服务。

---

## 3. 目录结构

```
schedule/
├── src/
│   ├── app/                    # expo-router 路由
│   │   ├── _layout.tsx
│   │   ├── index.tsx           # 主页：周视图
│   │   └── settings.tsx        # 设置：开学日期、别名表
│   ├── components/
│   │   ├── WeekGrid.tsx        # 周视图网格
│   │   ├── AddFab.tsx          # 右下主按钮 + 长按/单击手势
│   │   ├── VoiceBar.tsx        # 按住说话的扩展条
│   │   ├── AddCard.tsx         # 手动添加悬浮卡片
│   │   ├── ChatPanel.tsx       # 卡片内的文本对话
│   │   ├── ResultSheet.tsx     # AI 结果底部 sheet
│   │   └── EventCard.tsx       # 单条事件卡片
│   ├── lib/
│   │   ├── ai.ts               # DeepSeek 封装（文本/视觉/ASR）
│   │   ├── parse.ts            # LLM 输出 → ParsedEvent
│   │   ├── normalize.ts        # "下周三" → 绝对日期
│   │   ├── alias.ts            # "数1" → "高等数学（1）"
│   │   ├── ics.ts              # ICS 解析 + 生成
│   │   ├── archive.ts          # .sched 打包/解包
│   │   ├── conflict.ts         # 时间重叠 + 通勤时间
│   │   └── storage.ts          # AsyncStorage 读写 + schema 版本
│   ├── store/
│   │   ├── events.ts           # Zustand：事件、pending 队列
│   │   └── settings.ts         # 开学日期、别名表、API key
│   ├── theme/
│   │   └── tokens.ts           # 颜色、圆角、间距、字体、动效曲线
│   └── types.ts
├── docs/
│   ├── prompt-dev.md           # 本文件
│   ├── prompt-contest.md       # 比赛用
│   ├── experience.md           # 协作经验
│   └── prompt-log.md           # 比赛要交的 Prompt 日志，边做边记
└── app.json
```

---

## 4. 数据模型

```ts
type EventKind = 'course' | 'exam' | 'deadline' | 'meeting' | 'other'
type EventSource = 'manual' | 'voice' | 'image' | 'chat' | 'course-import'
type EventStatus = 'pending' | 'confirmed' | 'ignored'

interface ScheduleEvent {
  id: string                  // nanoid
  title: string               // "高等数学（1）· 期末考试"
  kind: EventKind
  date: string                // 'YYYY-MM-DD'
  startTime?: string          // 'HH:mm'
  endTime?: string
  location?: string
  source: EventSource
  sourceText: string          // 原文片段，用于"可追溯"
  confidence: number          // 0-1
  status: EventStatus
  createdAt: string           // ISO
}

interface Course {
  name: string                // "高等数学（1）"
  aliases: string[]           // ["数1", "高数", "高数一"]
}

interface Settings {
  semesterStart: string       // 开学第一周的周一，'YYYY-MM-DD'
  courses: Course[]
  apiKey: string              // DeepSeek key，用户自填
  buildings: Building[]       // 楼栋 + 步行分钟数，用于通勤提醒
}

interface Building {
  name: string
  aliases: string[]
  walk: Record<string, number> // 到其他楼栋的分钟数
}
```

**关键设计**：

1. **课程和日程是同一个模型**。从 ICS 导入的课表不是"另一套结构"，而是 `source: 'course-import'` 的普通事件。
2. **不建"教学周"状态机**。ICS 导入时直接摊成绝对日期。"第 N 周"只作为顶部显示文字，由 `settings.semesterStart` 反推。
3. **`sourceText` 必填**。它同时是界面上的原文对照、和比赛要的"人工可核对"证据。
4. **`status: 'pending'` 是 AI 产出的默认状态**。用户确认后才变 `confirmed`。pending 不进日历网格，只在结果 sheet 里出现。

---

## 5. 存储与存档

### 5.1 本地存储

`storage.ts` 统一封装，key 前缀 `schedule:`，结构：

```ts
{ version: 1, events: ScheduleEvent[], settings: Settings }
```

读的时候先看 `version`，不匹配走迁移函数。**不要**把整个 state 直接序列化进 AsyncStorage——事件多了会卡，只存数组和设置。

### 5.2 `.sched` 存档

**不用裸 JSON**。用 zip 容器，扩展名 `.sched`：

```
2026-11-20-备份.sched        ← zip
├── manifest.json            ← { format:'schedule-archive', version:1, app:'1.0.0', exportedAt }
├── settings.json
├── events.json
└── attachments/             ← 可选：截图原图、ICS 原件
```

导入时校验 `format` 和 `version`，不对就提示"不是本应用的存档"。跨版本要能兼容旧版。

---

## 6. AI 接口

全部走 DeepSeek，一个 key 通吃。key 存在 `settings.apiKey`，由用户在设置页填。**不要把它写进代码或环境变量默认值。**

### 6.1 文本解析

```
POST https://api.deepseek.com/chat/completions
Authorization: Bearer <key>

{
  "model": "deepseek-flash",
  "response_format": { "type": "json_object" },
  "messages": [
    { "role": "system", "content": SYSTEM_PROMPT },
    { "role": "user", "content": "<用户文本>" }
  ]
}
```

`SYSTEM_PROMPT` 要点：

- 从文本中抽取所有"有时间、有截止、要去做"的事
- 输出 `{ events: [{ title, kind, date, startTime, endTime, location, confidence, sourceText }] }`
- 没有日期的事件不要输出
- `date` 用 `YYYY-MM-DD`；相对时间（下周三、后天）原样保留在 `rawDate` 字段，由本地 `normalize.ts` 换算
- 不确定的字段留空，不要编造
- `confidence` 0-1，模糊的时间表达给低分

### 6.2 视觉识别

同一个接口，`content` 改成数组：

```json
[
  { "type": "text", "text": "识别这张图里的日程安排，按 JSON 输出" },
  { "type": "image_url", "image_url": { "url": "data:image/jpeg;base64,..." } }
]
```

- 支持 JPEG / PNG / GIF / WebP
- 单图 ≤32MiB，缩放后每图 ≤1024 token
- 截图里常见的是表格（考试安排），要求模型按行输出，保留表头语义

### 6.3 语音识别

```
POST https://api.deepseek.com/v1/tools/asr
Content-Type: multipart/form-data
file: <音频>

→ { "text": "转写结果", "duration_ms": 3200 }
```

**硬限制**：只吃 **16-bit PCM WAV** 或 **Ogg Opus**，≤8MiB，≤120 秒，不支持流式。

**这是第一个会踩的坑**：

- Web 端 `MediaRecorder` 默认产出 `webm/opus`，直接传可能被拒，需要在客户端用 `AudioContext` 解成 PCM 再包 WAV
- App 端 `expo-audio` 默认录 `m4a`，**必须**配置成 WAV（`RecordingOptions` 里指定），否则传不上去
- 两端最好统一走"录 → 转 16kHz 单声道 WAV → 上传"这一条路

---

## 7. 交互规格

### 7.1 主页

- 周视图网格：左列时间（08–19 整点标记），7 列对应周一到周日，每行 44px
- 顶部：`第 N 周` + 日期范围，右侧三个切换 chip（周 / 日 / 列表）
- 右下角主按钮：60×60，圆角 19，主色填充

### 7.2 手势

| 动作 | 行为 |
|---|---|
| 按住 ≥250ms | 进入语音态：按钮扩展成 350×64 的条，外围光晕扩散，波形 + 计时显示 |
| 按住后上滑 >64px | 语音条变红，提示"松开取消" |
| 松手（未取消） | 停止录音 → 上传 ASR → 解析 → 弹出结果 sheet |
| 轻点 <250ms | 光晕立即收回 → 弹出悬浮卡片 |

**所有手势用 pointer events 统一处理**，不要分别监听 mouse/touch。

### 7.3 悬浮卡片（手动添加）

- 位置：`left/right: 18px`，`bottom: 96px`，圆角 24
- 内容：标题、日期时间、地点、类型四行，每行 32px 图标 + 标签 + 值
- 底部两个辅助按钮：`图片识别`、`对话生成`，高 40，圆角 12
- 最底部：保存按钮，高 44，圆角 13

### 7.4 对话视图（卡片内切换）

- 点"对话生成"后，卡片**高度平滑变化**切到对话视图，不是关闭重开
- 结构：返回按钮 + 标题 + 消息区（高 212）+ 输入框 + 发送按钮
- 用户输入一句话，AI 回一条拆解结果，带"填入卡片"按钮
- 点"填入卡片"→ 回填表单字段 → 切回表单视图

### 7.5 结果 sheet

- 从底部升起，占屏 58%，圆角 28
- 抓手 + 标题"识别到 N 条" + 副标题说明来源
- 每条：色点（按 kind）+ 标题 + 置信度 + 时间地点 + 原文引用
- 底部："全部加入日程"

---

## 8. 视觉规格

### 8.1 颜色

```ts
export const colors = {
  primary: '#4F46E5',
  primaryDim: '#4338CA',
  primaryContainer: '#E0E7FF',
  surface: '#FFFFFF',
  surface2: '#F6F6FB',
  surface3: '#EEEEF6',
  onSurface: '#1B1B1F',
  onSurface2: '#5A5A66',
  onSurface3: '#9A9AA7',
  outline: '#E4E4EE',
  danger: '#EF4444',
  // 事件色，按 kind
  courseA: { bg: '#E0E7FF', fg: '#312E81' },
  courseB: { bg: '#DCFCE7', fg: '#14532D' },
  courseC: { bg: '#F3E8FF', fg: '#4C1D95' },
  deadline: { bg: '#FEF3C7', fg: '#78350F' },
  exam:     { bg: '#FEE2E2', fg: '#7F1D1D' },
}
```

### 8.2 尺寸

- 卡片圆角 24，sheet 圆角 28，按钮圆角 13，格子色块圆角 9
- 卡片内边距 16/18，字段行高 10 上下
- 阴影：卡片 `0 20px 52px rgba(20,20,40,.22)`，sheet `0 -12px 40px rgba(20,20,40,.18)`

### 8.3 字体

- 大标题 25/600，卡片标题 16.5/600，正文 14，辅助 11.5–12，格子内 9.5–10

---

## 9. 动效规格

### 9.1 曲线与时长

```ts
export const motion = {
  easeOut: 'cubic-bezier(.22,1,.36,1)',     // 展开
  easeInOut: 'cubic-bezier(.4,0,.2,1)',     // 收起
  durOpen: 340,
  durClose: 240,
  durCardRise: 300,
  durSheet: 380,
  durGlow: 420,
  durFade: 200,
}
```

### 9.2 三条铁律

1. **元素不要"重新出现"。** 视图切换只改 `opacity`，不加位移。位移会让用户以为内容重新加载了。
2. **卡片底部锚定。** 高度变化时顶边移动，底边钉死。用 `bottom` 定位 + 高度过渡实现。
3. **状态机只做一个。** 见 §10。

### 9.3 实现方式（RN 版）

- 高度过渡：`Animated.Value` 驱动 `height`，或 `LayoutAnimation`（Android 需要开启 experimental）
- 透明度交叉：两个视图绝对定位叠放，各自的 `Animated.Value` 独立
- 光晕：`Animated.View` + `borderRadius` + `opacity`，不要用阴影动画（性能差）

---

## 10. 状态机

```
closed ──open──> form ──toChat──> chat
   ^              |  <──toForm──  |
   └────close─────┴───────────────┘

旁支：sheet（结果）、recording（录音）、pressed（按下未满 250ms）
```

**一个主状态机，元素表现靠 CSS/样式声明式绑定，不要每个元素配一个状态机。** 4 个状态 × 10 个元素会状态爆炸，同步一错就出鬼影。

状态切换时只做两件事：

1. 算出目标高度，写进卡片容器
2. 切换两个视图的 opacity

---

## 11. 功能优先级

| 级别 | 内容 | 说明 |
|---|---|---|
| P0 | 周视图 + 手动添加卡片 + 本地存储 | 没有这个不算有产品 |
| P0 | 文本对话添加（DeepSeek 文本接口） | 核心卖点 |
| P1 | 语音添加（ASR）+ 结果 sheet | 演示效果最强 |
| P1 | 图片识别（视觉接口） | 接考试安排的唯一通道 |
| P2 | ICS 导入（矿小助课表） | 精确但依赖外部导出 |
| P2 | `.sched` 存档 | 比赛演示的"数据可迁移"证明 |
| P3 | 冲突检测 + 通勤提醒 | 加分项，做不完可砍 |
| P3 | 日视图 / 列表视图 | 有周视图就够了 |

**砍功能的顺序**：先砍 P3，再砍 P2，P0 不许砍。

---

## 12. 验收标准

每一条都要能二值判断：

- [ ] `npx expo start` 能起，首页是周视图，能显示至少 5 条事件
- [ ] 轻点 FAB <250ms，卡片从底部升起，位置在 `bottom: 96px`
- [ ] 按住 FAB ≥250ms，按钮扩展成语音条，光晕出现，计时在走
- [ ] 语音条上滑 64px 变红，松手不弹结果
- [ ] 卡片点"对话生成"，卡片高度平滑过渡到对话视图，**文字没有上下位移**
- [ ] 对话输入一句话，AI 返回结构化结果，点"填入卡片"能回填
- [ ] 结果 sheet 从底部升起，占 58%，能关闭
- [ ] 关掉 App 重开，数据还在
- [ ] 导出 `.sched` 能下载/分享，导入能还原
- [ ] Web 版 `npx expo export --platform web` 产物能本地打开

---

## 13. 禁止事项

- 不要引 UI 组件库（shadcn、NativeBase、Tamagui 都不行）
- 不要做账号、登录、云同步
- 不要把 API key 写进代码或提交进 git
- 不要给每个元素写独立状态机
- 不要在视图切换里加位移动画
- 不要为了"以后可能用到"提前抽象
- 不要把事件存成一个大 JSON blob 每次全量写

---

## 14. 边做边记

比赛要交 Prompt 日志，格式四列：

| 使用工具 | 我的 Prompt | AI 返回结果 | 我做的人工改动 |
|---|---|---|---|

**从第一天就开始记**，写到 `docs/prompt-log.md`。等最后补一定补不出来。
