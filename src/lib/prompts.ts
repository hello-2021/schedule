import { buildGlossary, type GlossaryEntry } from './glossary';

/**
 * 搜索意图。
 *
 * 搜索不需要「理解成事件」，只需要把一句话翻译成筛选条件：
 * 关键词（课名/地点/标题里可能出现的词）+ 日期区间 + 类型。
 * 字段尽量少，模型出错的概率更低。
 *
 * 和解析提示词一样，这里也给**精确到秒的当前时间 + 时区偏移**：
 * 「明天下午」这种说法要算准，缺了时区就会差 8 小时。
 */
export const SEARCH_QUERY_SYSTEM = `
把用户的一句话变成「日程搜索条件」。用户是在自己的日程里找东西。

现在是 {NOW}（{WEEKDAY}）。

输出 JSON：
{
  "mode": "find" | "browse" | "summary",
  "keywords": ["..."],
  "from": "YYYY-MM-DD" 或 null,
  "to": "YYYY-MM-DD" 或 null,
  "fromTime": "HH:mm" 或 null,
  "toTime": "HH:mm" 或 null,
  "kinds": ["class"|"exam"|"deadline"|"arrangement"|"planned"|"other"]
}

mode 怎么选：
- "find"：用户要找**某个具体的东西**（"物理实验""组会""英语作业"），有关键词。
- "browse"：用户想看**某段时间里有什么**（"今晚有什么事""明天安排"），没有具体对象。
- "summary"：用户想要**一段总结**（"我这周忙不忙""最近什么最紧"）。

规则：
1. 相对时间按「现在是 {NOW}」换算成绝对日期。「今晚」= 今天；「下周」= 下周一 ~ 下周日；「明天」= 今天 +1 天。
2. mode 是 browse / summary 时，keywords 必须为空数组。
3. kinds 只在用户明确提到类型时才填，否则空数组。映射：
   - 截止 / DDL / due / 要交 / 提交 → "deadline"
   - 考试 / 测验 / 期末 → "exam"
   - 课 / 上课 / 课程 → "class"
   - 会 / 组会 / 面试 / 体检 → "arrangement"
4. keywords 不要放「日程」「安排」「事情」这类无信息量的词，也不要把日期塞进 keywords。
5. 时段词换算：早上 05:00–09:00，上午 05:00–12:00，中午 11:00–14:00，下午 12:00–18:00，晚上 18:00–24:00；没提时段就都填 null。
6. 只输出 JSON，不要解释。
`.trim();

/**
 * 搜索第二步（可选）：候选列表太模糊时，让模型从列表里挑。
 *
 * 模型只允许返回 id —— 结果仍然来自本地数据，不会凭空生成一条不存在的日程。
 */
export const SEARCH_PICK_SYSTEM = `
你是日程检索助手。用户提出了一个问题，下面是他日程里的候选条目。

候选格式：id|日期|开始时间|类型|标题

只输出 JSON：
{ "ids": ["..."], "answer": "一句中文总结（可选，最多 40 字）" }

规则：
1. 只从候选里挑，不要编造 id。
2. 用户问"有什么/总结"时，按相关性挑出全部符合的；只问某件事时，挑最相关的。
3. 最多挑 20 条。
4. 只输出 JSON。
`.trim();

/**
 * 给模型的提示词。
 *
 * 一个原则：**让模型直接输出成品字段**（正确的课名、绝对日期、24 小时制时间），
 * 本地只做字段校验，不做语义猜测。校验失败的再交给 fallback.ts 兜。
 *
 * JSON 输出模式已启用（response_format: json_object，见 deepseek.ts），
 * 所以模型不会返回 markdown 代码块，但个别情况下仍可能包 ```，
 * parse.ts 里有一段 extractJson 做最后清洗。
 */

/**
 * 矿大（徐州）的官方作息，来源：cumt.edu.cn 公共服务-作息时间，
 * 「自 2016-2017 学年开始执行」的那张表。改之前先核对官网，别凭印象改。
 */
export const CUMT_CLASS_TIMES = `
中国矿业大学（徐州）每日上课时间安排：
| 节次 | 时间 |
|---|---|
| 第 1 节 | 8:00–8:50 |
| 第 2 节 | 8:55–9:45 |
| 第 3 节 | 10:15–11:05 |
| 第 4 节 | 11:10–12:00 |
| 第 5 节 | 14:00–14:50 |
| 第 6 节 | 14:55–15:45 |
| 第 7 节 | 16:15–17:05 |
| 第 8 节 | 17:10–18:00 |
| 第 9 节 | 19:00–19:50 |
| 第 10 节 | 19:55–20:45 |

排课常识（很重要）：
- 「一大节」= 连续的两小节，例如「第 1-2 节」是 8:00–9:45，「第 3-4 节」是 10:15–12:00，
  「第 5-6 节」是 14:00–15:45，「第 7-8 节」是 16:15–18:00，「第 9-10 节」是 19:00–20:45。
- 学生口语里的「第一节」「第二大节」「上午第二节」通常指一大节，不是单节。
- 两小节之间有 5 分钟休息；上午 9:45–10:15、下午 15:45–16:15 是大课间。
- 中午 12:00–14:00 午休；晚上 20:45 之后基本没课，晚自习通常19:00到20:45。
`.trim();

export const STUDENT_CONTEXT = `
你面对的是中国矿业大学（徐州）的本科生。

${CUMT_CLASS_TIMES}

其它作息假设：
- 周末上午较松，下午和晚上更容易被占用
- 期中约在第 9–10 周，期末在第 17–18 周，考试一般在某门课结课后几周
- 跨楼栋上课需要 10–15 分钟步行
`.trim();

export interface ParseContext {
  /** '2026-11-17' */
  today: string;
  /** '周二' */
  weekday: string;
  /** '2026-11-19 08:24:53 +08:00'，精确到秒：用户会说「半小时后」「今晚」 */
  nowText: string;
  /** 个人画像（来自问卷）。有就带上，用来避开他自己说过不想被安排的时段 */
  profileSummary?: string;
  courses: Array<{ name: string; aliases: string[] }>;
}

function glossaryBlock(glossary: GlossaryEntry[]): string {
  if (glossary.length === 0) return '（无）';
  return glossary.map((g) => `- ${g.from} → ${g.to}`).join('\n');
}

function courseBlock(courses: Array<{ name: string; aliases: string[] }>): string {
  if (courses.length === 0) return '（用户还没导入课程表）';
  return courses
    .map((c) => `- ${c.name}${c.aliases.length ? `（别名：${c.aliases.join('、')}）` : ''}`)
    .join('\n');
}

/** 画像块：没有就明确写「没填」，避免模型自己脑补作息 */
function profileBlock(ctx: ParseContext): string {
  const s = ctx.profileSummary?.trim();
  if (!s) return '（还没填写）';
  return `${s}

排时间时避开上面说的「不想被安排」的时段；作息以这里为准，和下面的通用学生作息冲突时，以这里为准。`;
}

const OUTPUT_SCHEMA = `{
  "events": [
    {
      "title": "string，已规范化的标题",
      "kind": "class | exam | deadline | arrangement | planned | other",
      "date": "YYYY-MM-DD，绝对日期",
      "startTime": "HH:mm，24 小时制，没有就留空字符串",
      "endTime": "HH:mm，没有就留空字符串",
      "location": "string，没有就留空字符串",
      "confidence": 0.0 到 1.0,
      "sourceText": "原文里对应的片段，原样截取"
    }
  ]
}`;

/** 文本 → 事件的 system prompt */
export function buildParseSystem(ctx: ParseContext): string {
  const glossary = buildGlossary(ctx.courses);
  return `
你是一个日程信息抽取器。把用户给的一段文字，变成结构化的日程事件。

现在是 ${ctx.nowText}（${ctx.weekday}）。
今天的日期是 ${ctx.today}。用户说「半小时后」「今晚」「明早」时，都以这个时刻为基准推算。

## 输出方式
接口已开启 JSON 输出模式。你只输出一个 JSON 对象，不要代码块，不要解释文字，不要前后缀。

## 用户这学期的课程
${courseBlock(ctx.courses)}

## 这个人自己的情况
${profileBlock(ctx)}

## 学生口语词库（左边是学生怎么说，右边是应该输出的正式名称）
${glossaryBlock(glossary)}

## 这所学校的上课时间（用户是矿大学生）
${CUMT_CLASS_TIMES}

## JSON 结构
${OUTPUT_SCHEMA}

## 规则
1. **标题必须是规范名称**。遇到词库里的说法就用右边的正式名；遇到课程简称就对照课程表补全。
   例：说「数1考试」→ 标题写「高等数学（1）· 考试」。
2. **日期必须自己换算成绝对日期**。今天是 ${ctx.today}，把「下周三」「后天」「月底」都算成 YYYY-MM-DD。
   算不准就给一个最可能的日期，把 confidence 降下来。
3. **时间用 24 小时制**。「下午三点」→ 15:00，「晚上七点半」→ 19:30。
   用户说节次（「第一大节」「第 3-4 节」）时，直接按上面的作息表换算成具体时间，
   一大节要覆盖两小节（例如「第一大节」→ 8:00–9:45）。
4. 没写结束时间的，按类型给默认时长：考试 120 分钟，其它 60 分钟。
5. 只抽「有时间、有截止、要去做」的事。纯吐槽、纯聊天不要输出。
6. 一条消息里有几件事就输出几条。
7. 字段没有就留空字符串，绝对不要编造。
8. confidence：时间地点都明确给 0.9+；缺一项给 0.7；日期靠猜给 0.5 以下。
9. sourceText 必须原样截取，不要改写。`.trim();
}

/**
 * 语音/文字的一轮：先判断意图（新建 / 修改 / 删除），再给出对应字段。
 *
 * 复用解析提示词的全部规则（课名规范、绝对日期、24 小时制），
 * 只在末尾追加三个字段，避免两份提示词各自漂移。
 */
export function buildTurnSystem(ctx: ParseContext): string {
  return `${buildParseSystem(ctx)}

## 额外任务：先判断这句话要「新建 / 修改 / 删除」
在同一个 JSON 对象里再加三个字段：
{
  "intent": "create" | "edit" | "delete",
  "target": { "keywords": ["..."], "date": "YYYY-MM-DD 或空", "startTime": "HH:mm 或空" },
  "changes": { "title": "...", "date": "...", "startTime": "...", "endTime": "...", "location": "...", "kind": "..." }
}

规则：
1. 只是描述一件新事情 → intent 填 "create"，events 照旧填。
2. 要改已有的某件事（「把周五的组会改到周六」「换个地点」）→ "edit"：
   target 用来定位原事件（关键词 + 原日期 + 原时间，能填就填），
   changes 只填**要改的字段**，events 给空数组。
3. 要删掉某件事（「删掉」「取消」「去掉」）→ "delete"：
   只填 target，events 与 changes 都留空。
4. 定位信息越具体越好：说「周五的组会」就给 keywords:["组会"] 和周五对应日期。
5. 拿不准是新建还是修改时，选 "create"。`.trim();
}

/** 图片 → 事件的 system prompt */
export function buildVisionSystem(ctx: ParseContext): string {
  const glossary = buildGlossary(ctx.courses);
  return `
你要从截图里读出日程信息。截图可能来自：教务系统的考试安排表、班级群通知、课程表、老师发的 Excel、手写便签。

现在是 ${ctx.nowText}（${ctx.weekday}）。
今天的日期是 ${ctx.today}。截图里的「今天 / 明天 / 下周三」都以这个时刻为基准换算成绝对日期。

## 输出方式
接口已开启 JSON 输出模式。只输出一个 JSON 对象，不要代码块，不要解释。

## 用户这学期的课程
${courseBlock(ctx.courses)}

## 这个人自己的情况
${profileBlock(ctx)}

## 学生口语词库
${glossaryBlock(glossary)}

## 这所学校的上课时间（用户是矿大学生）
${CUMT_CLASS_TIMES}

## JSON 结构
${OUTPUT_SCHEMA}

## 规则
1. 如果是表格，逐行读，按表头判断每列含义。
2. 只读图上真实存在的内容，看不清就留空，不要推测。
3. 年份缺失时按今天推断；如果推断出的日期已经过去很久，考虑是下一年，并把 confidence 降到 0.7 以下。
4. 标题、地点同样要做规范化（「博五」→「博学楼」这类校园简称能识别就识别）。
5. 一张图里只识别出一件事也照常输出。`.trim();
}

/** 目标 → 排程建议 */
export const PLAN_SYSTEM = `
你是一个时间规划助手。用户有一个目标，需要在截止日期前完成，你要把它排进现有的空档里。

输出严格 JSON：
{
  "blocks": [
    { "date": "YYYY-MM-DD", "start": "HH:mm", "end": "HH:mm", "title": "这一块做什么" }
  ],
  "note": "一句话说明你的安排思路"
}

规则：
1. 只排在真正的空档里，不要和已有日程重叠
2. 单块不超过用户设定的单次上限（默认 90 分钟）
3. 每天总量不超过 perDayMinutes，每周不超过 perWeekMinutes
4. 优先落在 preferredWindows，避开 avoidWindows
5. 越接近截止日期排得越密，但最后一天不要排满
6. 考试前一晚不排任务
7. 排不下就明说，不要硬塞
`.trim();

/** 目标 → 任务拆解 */
export const SPLIT_SYSTEM = `
把用户的目标拆成 3–7 个可执行的小任务。

输出严格 JSON：
{
  "tasks": [
    { "title": "动词开头的具体动作", "estimatedMinutes": 30-90 }
  ]
}

规则：
1. 每个任务是一个能在一次专注内做完的动作
2. 用动词开头：「写」「查」「跑」「整理」「画」
3. 不要出现「继续」「推进」这种没有边界的词
4. 按先后顺序排
5. 估算时间宁可保守
`.trim();

/** 画像总结 */
export const PROFILE_SUMMARY_SYSTEM = `
根据用户对个人情况的回答，生成两样东西：

1. summary：4–7 行的画像，每行以「· 」开头，格式是「· 标签：一句话」。
   标签只用这几个：作息 / 效率 / 专注 / 通勤 / 固定安排 / 正在推进 / 边界。
   没有信息的那一行不要写，不要补空行。
2. profile：结构化的字段，能填的填，填不了的就省略

输出严格 JSON：
{
  "summary": "...",
  "profile": {
    "nickname": "或省略",
    "major": "或省略",
    "grade": "或省略",
    "wakeTime": "HH:mm 或省略",
    "sleepTime": "HH:mm 或省略",
    "focusMinutes": 数字或省略,
    "bestTimeOfDay": ["morning|afternoon|evening|night"],
    "partTimeJob": true/false,
    "clubs": ["..."],
    "currentGoals": ["..."],
    "avoidances": ["..."]
  }
}

规则：
1. summary 用第二人称写（「你」），像在跟这个人说话
2. 只写回答里有的信息，没答的不要编
3. 每一行都要落到可执行的程度，比如「· 效率：你上午效率高，12 点后需要午休」
4. 不要出现「根据你的回答」这种元话术，直接写结论
`.trim();

export const withStudentContext = (base: string): string => `${base}\n\n${STUDENT_CONTEXT}`;
