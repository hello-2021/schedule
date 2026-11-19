#!/bin/bash
# 生成开发版客户端的连接二维码。
#
# 用法：./scripts/dev-connect.sh
#
# 为什么需要它：开发版客户端在每个网络环境下要连一次，URL 里带的是当前局域网 IP。
# 换 Wi-Fi（宿舍 / 教室 / 手机热点）后 IP 会变，跑一下就能拿到新码，不用重新编译 App。
set -euo pipefail

IP="$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || true)"
if [ -z "$IP" ]; then
  echo "没拿到局域网 IP：确认 Wi-Fi 连上了"
  exit 1
fi

HTTP="http://${IP}:8081"
ENC="$(python3 -c 'import sys,urllib.parse; print(urllib.parse.quote(sys.argv[1], safe=""))' "$HTTP")"
URL="exp+schedule://expo-development-client/?url=${ENC}"

echo "局域网地址：$HTTP"
echo "客户端 URL：$URL"

NODE="$HOME/.dsh/toolchain/node/bin/node"
QRGEN="/tmp/qrgen/node_modules/qrcode"
if [ -x "$NODE" ] && [ -d "$QRGEN" ]; then
  "$NODE" -e "
    const QR = require('$QRGEN');
    QR.toFile('/tmp/schedule-dev-qr.png', process.argv[1], { width: 560, margin: 2 })
      .then(() => console.log('二维码已写入 /tmp/schedule-dev-qr.png'));
  " "$URL"
else
  echo "（没装 qrcode，直接把这个 URL 粘到客户端启动器的「Enter URL manually」里）"
fi

echo
echo "确认 Metro 在跑："
echo "  cd $(cd "$(dirname "$0")/.." && pwd) && npx expo start --dev-client --lan"
