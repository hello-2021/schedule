#!/bin/bash
# 把 App 编成 dev build 并装到已连线的 iPhone 上。
#
# 为什么需要这个脚本：这台 Mac 上 node / cocoapods 都不在系统 PATH 里
# （node 来自应用内置运行时，pod 由 Homebrew 的 portable ruby 提供），
# 且 xcode-select 指向 CommandLineTools，必须用 DEVELOPER_DIR 指到 Xcode。
#
# 用法：
#   ./scripts/ios-dev.sh              # 编译 + 安装 + 启动
#   ./scripts/ios-dev.sh --metro      # 只起 Metro
set -euo pipefail

DEVICE="${IPHONE_UDID:-}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

export PATH="$HOME/.dsh/toolchain/ruby/bin:/opt/homebrew/Library/Homebrew/vendor/portable-ruby/4.0.9/bin:$HOME/.dsh/toolchain/node/bin:$PATH"
export GEM_HOME="$HOME/.dsh/toolchain/ruby" GEM_PATH="$HOME/.dsh/toolchain/ruby"
export DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer

if [ -z "$DEVICE" ]; then
  DEVICE="$(xcrun devicectl list devices 2>/dev/null | awk 'NR>2 && /available/ {print $3; exit}')"
fi
[ -n "$DEVICE" ] || { echo "没找到已连接的 iPhone（先插线、解锁、信任这台电脑）"; exit 1; }

cd "$ROOT"

if [ "${1:-}" = "--metro" ]; then
  exec npx expo start --lan --port 8081
fi

echo "==> device $DEVICE"
echo "==> xcodebuild"
xcodebuild -workspace ios/app.xcworkspace -scheme app -configuration Debug \
  -destination "id=$DEVICE" -allowProvisioningUpdates \
  -derivedDataPath "$ROOT/ios/build" build 2>&1 | tail -3

APP="$ROOT/ios/build/Build/Products/Debug-iphoneos/app.app"
echo "==> install"
xcrun devicectl device install app --device "$DEVICE" "$APP" 2>&1 | grep -E "App installed|bundleID" || true
echo "==> launch"
xcrun devicectl device process launch --terminate-existing --device "$DEVICE" top.xthw.schedule

cat <<'TIP'

Metro 需要单独跑着（另一个终端）：
  ./scripts/ios-dev.sh --metro

注意：Debug 包把开发机 IP 写进了 app 里的 ip.txt，
换网络（比如从手机热点切回校园网）后要重新执行本脚本装一次。
TIP
