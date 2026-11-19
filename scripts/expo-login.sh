#!/bin/bash
# 登录 Expo 账号（之后可以用 --tunnel 走公网，绕开校园网隔离）
#
# 为什么需要这个脚本：这台机器的 node/npm/npx 不在系统 PATH 里，
# 它们是从应用内置运行时拼出来的，放在 ~/.dsh/toolchain/node/bin。
# 直接敲 npx expo login 会报「command not found: npx」。
set -euo pipefail

export PATH="$HOME/.dsh/toolchain/node/bin:$PATH"

if ! command -v npx >/dev/null 2>&1; then
  echo "没找到 npx：检查 $HOME/.dsh/toolchain/node/bin 是否还在"
  exit 1
fi

cd "$(dirname "$0")/.."
echo "当前 node：$(node -v)　npm：$(npm -v)"
echo
exec npx expo login
