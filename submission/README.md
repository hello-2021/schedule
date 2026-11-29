# 提交清单（赛道 3）

> 状态：**待补「赛道 3 细则」**。策划案 docx 还没有放进项目目录，我读不到（macOS 隐私限制）。
> 你把文件复制到 `docs/` 后，我会按赛道 3 的「作品要求 / 提交物 / 评分维度」逐条对齐。

## 一、当前已准备的材料

| 文件 | 内容 | 状态 |
|---|---|---|
| `01-作品说明.md` | 作品定位、解决的问题、核心功能、AI 用法、创新点 | 初稿完成 |
| `02-提示词工程.md` | 6 类提示词原文 + 设计原则 + 迭代记录 | 完成 |
| `03-技术说明.md` | 技术栈、架构、AI 调用链路、数据模型 | 初稿完成 |
| `04-演示脚本.md` | 3–5 分钟录屏分镜与旁白 | 完成 |
| `05-验证记录.md` | 真机/模拟器验证、修复的关键问题 | 完成 |
| `assets/` | 截图、安装包（需你手动复制，见下） | 待放 |

## 二、需要你手动放进去的二进制材料

我无法复制二进制文件，这两样请你放到 `submission/assets/`：

```bash
cp ~/wordDir/Projects/schedule/builds/schedule-preview.apk \
   ~/wordDir/Projects/schedule/submission/assets/

cp -R ~/wordDir/Projects/schedule/docs/screenshots \
   ~/wordDir/Projects/schedule/submission/assets/screenshots
```

## 三、还可能需要的材料（等细则确认）

- [ ] 报名表 / 参赛者信息（姓名、学校、联系方式）
- [ ] 演示视频（mp4，时长按细则）
- [ ] 作品链接或安装包
- [ ] 原创声明 / 授权书（如要求签字）
- [ ] 技术方案 PPT（若要求答辩）

## 四、录视频可以直接用

真机已装好最新构建（Release + 已接 OTA），可以按 `04-演示脚本.md` 录制。

签名是免费个人团队，有效期 7 天；录制如果跨天，我可以重装一次。
