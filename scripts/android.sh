#!/bin/bash
# 安卓模拟器快捷入口
#
# 用法：
#   ./scripts/android.sh start     启动模拟器（Pixel 7 / Android 14）
#   ./scripts/android.sh stop      关闭模拟器
#   ./scripts/android.sh install   把 builds/schedule-preview.apk 装进去并启动
#   ./scripts/android.sh shot      截图到 /tmp/android-shot.png
#
# 环境说明：这台机器没有装 Android Studio，
# JDK 与 SDK 都是解压式安装（无需管理员权限）。

set -e

export JAVA_HOME="$HOME/.dsh/toolchain/jdk17/jdk-17.0.21.1+2/Contents/Home"
export ANDROID_HOME="$HOME/Library/Android/sdk"
export PATH="$JAVA_HOME/bin:$ANDROID_HOME/emulator:$ANDROID_HOME/platform-tools:$PATH"

AVD="schedule"
APK="$(cd "$(dirname "$0")/.." && pwd)/builds/schedule-preview.apk"

wait_boot() {
  adb wait-for-device
  for _ in $(seq 1 90); do
    [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ] && return 0
    sleep 2
  done
  echo "启动超时" >&2
  return 1
}

case "${1:-start}" in
  start)
    if adb devices | grep -q emulator; then echo "已在运行"; exit 0; fi
    nohup emulator -avd "$AVD" -no-audio -gpu host > /tmp/android-emulator.log 2>&1 &
    wait_boot && echo "模拟器已启动（窗口标题：Android Emulator - $AVD:5554）"
    ;;
  stop)
    adb emu kill || true
    ;;
  install)
    [ -f "$APK" ] || { echo "找不到 $APK" >&2; exit 1; }
    adb install -r "$APK"
    adb shell am start -n top.xthw.schedule/.MainActivity >/dev/null
    echo "已安装并启动"
    ;;
  shot)
    adb exec-out screencap -p > /tmp/android-shot.png
    echo "/tmp/android-shot.png"
    ;;
  *)
    echo "用法: $0 {start|stop|install|shot}" >&2
    exit 1
    ;;
esac
