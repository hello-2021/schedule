# 屏幕适配与平台差异

这份文档解决两件事：**iOS 上控件为什么会被圆角切、被手势撞**，以及**同一个界面搬到 Android 要注意什么**。改布局前先读一遍，别凭感觉加 `padding`。

---

## 一、这台测试机

| 项 | 值 |
|---|---|
| 机型 | iPhone 14（`iPhone14,7`，6.1 英寸） |
| 逻辑分辨率 | 390 × 844 pt |
| 安全区 | 上 47 / 下 34 / 左右 0 |
| 屏幕圆角半径 | 约 47–55 pt |
| 系统 | iOS 18.4，开发者模式已开，个人团队签名（7 天有效） |

上面这些数字不是估的：`useSafeAreaInsets()` 在真机回落出来的就是 `{"top":47,"right":0,"bottom":34,"left":0}`。

---

## 二、圆角与安全区：真正的坑在哪

**`SafeAreaView` 的 padding 对绝对定位的子元素不生效。**

这是 Yoga 的行为：`position: 'absolute'` 的元素按父容器的**边框盒**定位，父容器上的 `padding` 不会把绝对定位子元素往里推。所以之前的写法

```tsx
<SafeAreaView edges={['top', 'bottom']}>
  <View style={{ position: 'absolute', right: 12, bottom: 12 }} />  {/* 加号 */}
  <View style={{ position: 'absolute', left: 8, bottom: 8 }} />      {/* 齿轮 */}
</SafeAreaView>
```

在真机上等价于「距离屏幕物理边缘 12pt / 8pt」——正好落在屏幕圆角弧线和底部上滑手势区里：

- 左下角齿轮：`left:8, bottom:8`，距圆角中心很近，视觉上像被切掉一块
- 右下角加号：`right:12, bottom:12`，落在 Home 指示条那一圈，按住时容易被系统上滑手势抢走

**现在的做法**：根节点用普通 `View`，绝对定位控件自己算坐标，把 insets 加进去：

```tsx
const insets = useSafeAreaInsets();
const bottomInset = insets.bottom + 20;   // 20 = 离开手势区，又不至于浮太高
const sideInset = 20;                     // 横向也往里收，避开圆角
```

- 加号 / 语音条：`right: insets.right + 20`，`bottom: insets.bottom + 20`
- 齿轮：`left: insets.left + 20`，`bottom: insets.bottom + 20`
- 顶部提示条：`top: insets.top + 46 + 6`（46 是周表头高度，提示条压在表头下方，不遮日期）

`+20` 的依据：iOS 底部上滑手势的响应区大约从屏幕底边往上 24pt 起算，再叠上 34pt 的 Home 指示条，`insets.bottom + 20` 在安全侧又不至于浮得太高（26 的实际手感偏高了 6pt）。

### 沿用这条规律的组件

| 组件 | 处理 |
|---|---|
| `src/app/index.tsx` | 根节点改 `View`，加号/齿轮/提示条/语音条按 insets 定位 |
| `src/components/VoiceBar.tsx` | 位置由父组件传入，和加号共用一套坐标 |
| `src/components/AddCard.tsx` | 外层套 `KeyboardAvoidingView`（`justifyContent: flex-end`），底部 `marginBottom: insets.bottom + 10` |
| `src/components/ResultSheet.tsx` | 底部按钮区 `paddingBottom: insets.bottom + 16` |
| `src/components/EventDetail.tsx` | 删除按钮区 `paddingBottom: insets.bottom + 12` |
| `src/app/settings.tsx` / `profile-setup.tsx` | 底部按钮区 `paddingBottom: insets.bottom + spacing.lg` |

新增带底部按钮的页面，照最后一行抄。

---

## 三、常见机型尺寸（写布局时的心算表）

### iPhone

| 机型 | 逻辑尺寸 | 安全区（上/下） | 备注 |
|---|---|---|---|
| SE 2/3 代 | 375 × 667 | 20 / 0 | 无刘海、无指示条，最紧的边界 |
| 13 mini / 12 mini | 375 × 812 | 50 / 34 | 小屏 + 刘海 |
| **14（测试机）** | **390 × 844** | **47 / 34** | 基准机型 |
| 14 Pro / 15 / 15 Pro | 393 × 852 | 59 / 34 | 灵动岛更高 |
| 14 Plus / 15 Plus | 428 × 926 | 47 / 34 | |
| 14 Pro Max / 15 Pro Max | 430 × 932 | 59 / 34 | 最宽 |

### Android

| 档位 | dp 尺寸 | 常见来源 |
|---|---|---|
| 小屏 | 360 × 640 ~ 360 × 740 | 老机型、部分千元机 |
| 主流 | 360 × 780 ~ 360 × 800 | 大量国产中端机 |
| 主流偏大 | 393 × 873 / 412 × 915 | Pixel 7/8、旗舰 |
| 平板 | 600+ | 折叠屏展开 |

Android 的安全区不是固定的：状态栏 24–36dp，手势导航条 16–24dp，三键导航 48dp。**必须用 `useSafeAreaInsets()` 取，不能写死。**

`src/components/WeekGrid.tsx` 里的 `isNarrow = width < 480` 就是按这张表定的：360–430 全部走窄屏布局（周数在顶部一行、网格占满宽度）。

---

## 四、Android 待办（比赛要上，现在先记账）

### 1. 录音格式（阻塞级）

`src/lib/voice.ts` 现状：

- iOS：`lpcm` 录出 16-bit PCM WAV，直接喂 DeepSeek ASR，**可用**
- Web：MediaRecorder 录 webm/opus → `audio.ts` 里解码重采样成 16k WAV，**可用**
- Android：MediaRecorder 只出 3gp / m4a / aac / amr / webm，**没有 WAV 也没有 Ogg**，`stop()` 返回的 m4a 会被 ASR 接口拒掉

三条路，按性价比排：

1. **在 App 内用 JS 转码**：把 m4a 读成 ArrayBuffer → 解码 → 重采样 → 封 WAV。需要原生解码器，`expo-audio` 没有暴露解码接口，实际要引入 `react-native-webview` 跑 AudioContext（可行但重）
2. **直接试 m4a 上传**：先验证 DeepSeek 的 `/v1/tools/asr` 到底收不收 `audio/mp4`。收就零成本
3. **服务端转码**：违背「BYOK 直连」的设计，最后再考虑

比赛前必须先跑一次第 2 条，能用就省一整块工作。

### 2. 返回手势与物理返回键

Android 的返回键会触发导航器 pop。`useSafeBack()` 已经处理了「栈里没有上一页」的情况，但全屏的 `Modal`（AddCard / PromptModal / ConfirmModal）需要 `onRequestClose` 才能被返回键关掉——这个已经传了。

### 3. 键盘行为

iOS 用 `KeyboardAvoidingView behavior="padding"`；Android 上更可靠的是让系统自己 `adjustResize`（Expo 默认 `softwareKeyboardLayoutMode: "resize"`）。当前代码在 Android 分支传的是 `undefined`，即走系统 resize。改 `app.json` 的 `android.softwareKeyboardLayoutMode` 前先想清楚，别两边都动。

### 4. 权限

`app.json` 已声明 `RECORD_AUDIO`、`READ_MEDIA_IMAGES`。Android 13+ 选图走 Photo Picker，`expo-image-picker` 已经处理，不用自己申请存储权限。

### 5. 视觉差异

| 项 | iOS | Android |
|---|---|---|
| 阴影 | `shadowColor/Opacity/Radius/Offset` | 只有 `elevation`，不吃颜色 |
| 模糊 | `expo-glass-effect` | 不支持，要有降级 |
| 字体 | SF Pro | Roboto / 厂商字体，字宽不一致，**别依赖固定宽度排版** |

当前所有阴影都写成了 `Platform.select` 三段式（ios / android / default），新组件照抄。

### 6. 手势冲突

`WeekGrid` 的上下滑动换周用 `PanResponder`，`onMoveShouldSetPanResponder` 已经要求 `|dy| > |dx| * 1.2`，不会和应用内的横向手势打架。Android 上要注意**不要和系统的边缘返回手势重叠**：左右留 20dp 以上的不可拖拽区，现在控件都在 18pt 往里，够用。

---

## 五、怎么验证

1. 真机装 dev build：`./scripts/ios-dev.sh`（Metro 另开一个终端 `./scripts/ios-dev.sh --metro`）
2. 看 insets 是否符合预期：临时在 `src/app/index.tsx` 里打一行
   `if (__DEV__) console.log('[layout] insets', JSON.stringify(insets));`
   真机日志应为 `{"top":47,"right":0,"bottom":34,"left":0}`（iPhone 14）
3. 圆角检查：把手机横过来再竖回来，看左下齿轮、右下加号是否仍完整可见
4. 手势检查：从屏幕最底部上滑，不应触发加号的长按录音
5. Android：等有真机时，按上面「待办」逐条过
