#!/usr/bin/env bash
# Claude Desktop 설치 파일(.mcpb)을 OS·CPU별로 만든다.
# 사용법: npm run pack:mcpb                      → 배포 대상 전부
#         npm run pack:mcpb -- darwin-arm64       → 지정한 대상만
# 결과: build/campus-nest-<버전>-<대상>.mcpb 와, Releases의 "최신 파일" 주소용 고정 이름 build/release/campus-nest-<대상>.mcpb,
#       공부 스킬 build/release/campus-nest-study-skill.zip
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
default_targets=(darwin-arm64 darwin-x64 win32-x64 linux-x64)
targets=("$@")
if [ ${#targets[@]} -eq 0 ]; then targets=("${default_targets[@]}"); fi
version="$(node -p "require('${root}/mcpb/manifest.json').version")"

cd "${root}"
npm run build
mkdir -p build/release

for target in "${targets[@]}"; do
  target_os="${target%-*}"
  target_cpu="${target##*-}"
  stage="${root}/build/mcpb-${target}"
  out="${root}/build/campus-nest-${version}-${target}.mcpb"
  echo "== ${target} =="

  rm -rf "${stage}"
  mkdir -p "${stage}/dist" "${stage}/public"
  cp mcpb/icon.png package.json package-lock.json LICENSE THIRD_PARTY_NOTICES.md "${stage}/"
  cp -R dist/src "${stage}/dist/src"
  cp public/page-image-widget.js "${stage}/public/"
  find "${stage}/dist" \( -name "*.map" -o -name "*.d.ts" \) -delete
  # 대상 OS만 설치할 수 있게 manifest의 platforms를 바꾼다.
  node -e "
    const fs = require('fs');
    const m = JSON.parse(fs.readFileSync('mcpb/manifest.json', 'utf8'));
    m.compatibility.platforms = ['${target_os}'];
    fs.writeFileSync('${stage}/manifest.json', JSON.stringify(m, null, 2) + '\n');
  "

  # 실행용 패키지만, 대상 OS·CPU용 네이티브 모듈(@napi-rs/canvas)로 설치한다.
  (cd "${stage}" && npm ci --omit=dev --ignore-scripts --no-audit --no-fund --os="${target_os}" --cpu="${target_cpu}" >/dev/null)
  if ! ls "${stage}/node_modules/@napi-rs/" | grep -q "^canvas-${target_os}-${target_cpu}"; then
    echo "대상 플랫폼용 @napi-rs/canvas 모듈이 없습니다: ${target}" >&2
    exit 1
  fi

  npx mcpb validate "${stage}/manifest.json" >/dev/null
  rm -f "${out}"
  npx mcpb pack "${stage}" "${out}" >/dev/null
  cp "${out}" "build/release/campus-nest-${target}.mcpb"
  echo "만든 파일: ${out} ($(du -h "${out}" | cut -f1))"
done

# 공부 스킬(선택 설치)을 zip으로 만든다. .mcpb에는 스킬을 넣을 수 없어 Releases에 따로 올린다.
# Claude는 zip 맨 위에 스킬 폴더(이름이 SKILL.md의 name과 같은)가 있어야 인식한다.
skill_zip="${root}/build/release/campus-nest-study-skill.zip"
rm -f "${skill_zip}"
(cd "${root}/skills" && zip -qr "${skill_zip}" campus-nest-study -x "*.DS_Store")
echo "만든 파일: ${skill_zip}"
