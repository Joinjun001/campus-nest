#!/usr/bin/env bash
# Claude Desktop 설치 파일(.mcpb)을 만든다.
# 사용법: npm run pack:mcpb [-- <os> <cpu>]   기본값은 darwin arm64 (Apple Silicon Mac)
set -euo pipefail

target_os="${1:-darwin}"
target_cpu="${2:-arm64}"
root="$(cd "$(dirname "$0")/.." && pwd)"
stage="${root}/build/mcpb-${target_os}-${target_cpu}"
version="$(node -p "require('${root}/mcpb/manifest.json').version")"
out="${root}/build/campus-nest-${version}-${target_os}-${target_cpu}.mcpb"

cd "${root}"
npm run build

rm -rf "${stage}"
mkdir -p "${stage}/dist" "${stage}/public"
cp mcpb/manifest.json mcpb/icon.png package.json package-lock.json "${stage}/"
cp -R mcpb/screenshots "${stage}/screenshots"
cp -R dist/src "${stage}/dist/src"
cp public/page-image-widget.js "${stage}/public/"
# 소스맵과 타입 선언은 실행에 필요 없다.
find "${stage}/dist" \( -name "*.map" -o -name "*.d.ts" \) -delete

# 실행용 패키지만, 대상 OS·CPU용 네이티브 모듈(@napi-rs/canvas)로 설치한다.
(cd "${stage}" && npm ci --omit=dev --ignore-scripts --no-audit --no-fund --os="${target_os}" --cpu="${target_cpu}")

# 대상 플랫폼용 캔버스 모듈이 실제로 들어갔는지 확인한다.
if ! ls "${stage}/node_modules/@napi-rs/" | grep -q "canvas-${target_os}-${target_cpu}"; then
  echo "대상 플랫폼용 @napi-rs/canvas 모듈이 없습니다: ${target_os}-${target_cpu}" >&2
  exit 1
fi

npx mcpb validate "${stage}/manifest.json"
rm -f "${out}"
npx mcpb pack "${stage}" "${out}"
echo "만든 파일: ${out}"
