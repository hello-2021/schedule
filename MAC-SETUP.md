# 在 MacBook 上跑起来

这份是给第一次在 Mac 上跑这个项目的人看的。按顺序做，大约 40 分钟（大部分时间在等 Xcode 下载）。

---

## 0. 需要什么

| 项 | 说明 |
|---|---|
| macOS | 14 以上 |
| Xcode | App Store 搜 Xcode，约 10GB |
| Node.js | 20 以上，`brew install node` |
| iPhone | 用数据线连 Mac |
| Apple ID | 免费账号够测试用（签名 7 天有效） |

---

## 1. 装 Xcode

App Store 装完后，**第一次打开要同意协议并安装组件**，这一步别跳过。

然后命令行确认：

```bash
xcode-select -p
# 应该输出 /Applications/Xcode.app/Contents/Developer
```

如果提示未安装：

```bash
sudo xcode-select -s /Applications/Xcode.app/Contents/Developer
sudo xcodebuild -license accept
```

---

## 2. 装 Node 和依赖

```bash
brew install node
node -v   # 应该 ≥ 20
```

解压项目到任意目录，然后：

```bash
cd schedule
npm install
```

---

## 3. 连手机、跑起来

1. iPhone 用数据线连 Mac
2. 手机上会弹「要信任此电脑吗」→ **信任**，然后输入锁屏密码
3. 终端里跑：

```bash
npx expo run:ios --device
```

这条命令会依次做：
- `expo prebuild` 生成 `ios/` 原生工程
- 装 CocoaPods 依赖（第一次会很慢）
- 用 Xcode 编译
- 把 App 装到你手机上

---

## 4. 签名（第一次会卡在这）

编译时会问你 **Team**。用免费 Apple ID 的步骤：

1. Xcode 打开 `ios/schedule.xcworkspace`
2. 左侧点项目 → TARGETS 选 `schedule` → **Signing & Capabilities**
3. Team 下拉选 `Add an Account...`，登录你的 Apple ID
4. Bundle Identifier 如果报红，改成一个你自己的（比如 `top.你的名字.schedule`）

免费账号的限制：**7 天后 App 会打不开，要重新 `npx expo run:ios --device` 装一次**。

---

## 5. 手机上要开的两个开关

**信任开发者**（第一次安装后）：

设置 → 通用 → VPN与设备管理 → 找到你的 Apple ID → 信任

**麦克风权限**：

第一次按住说话时系统会弹窗，点允许。

---

## 6. 填 API key

进 App → 左下角齿轮 → 填 DeepSeek 的 key → **保存** → **测试连接**。

看到「连接正常，可以用了」就能用语音、截图、一句话生成。

---

## 常见问题

**「No bundle identifier found」**
→ `app.json` 里 `ios.bundleIdentifier` 已设为 `top.xthw.schedule`，如果你没有这个域名，改成一个随便的、倒置的域名格式即可，比如 `com.你的名字.schedule`。

**「CocoaPods 安装失败」**
→ 大概率是网络。试 `cd ios && pod repo update`，或者配代理。

**「App 闪退」**
→ 手机上看：设置 → 隐私与安全性 → 分析与改进 → 分析数据，找 `schedule-*.ips`，把内容贴出来。

**录完音没反应**
→ 先在设置里点「测试连接」确认 key 通；再听录音是否真的有声音（iOS 模拟器没有麦克风，必须用真机）。

---

## 和 Web 的区别

- **语音**：iOS 录 WAV 直传，Web 要转码，都能用
- **Android**：录音暂时不可用（`MediaRecorder` 不支持 WAV/Ogg），见 `src/lib/voice.ts` 顶部注释
- **数据**：iOS 和 Web 各自独立存储，不同步
