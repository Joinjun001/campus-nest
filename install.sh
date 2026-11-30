#!/bin/sh
# Campus Nest 설치 (macOS, Linux)
#   curl -fsSL https://raw.githubusercontent.com/Joinjun001/campus-nest/main/install.sh | sh
#
# 하는 일: 내 OS·CPU에 맞는 최신 설치 파일(.mcpb)을 GitHub Releases에서 받아 Claude Desktop 설치 창을 연다.
# 토큰은 이 스크립트가 다루지 않는다. 설치 창에서 직접 입력하면 OS 키체인에 저장된다.
set -eu

REPO="Joinjun001/campus-nest"

case "$(uname -s)" in
  Darwin) os="darwin" ;;
  Linux) os="linux" ;;
  *) echo "지원하지 않는 OS입니다: $(uname -s). Windows는 install.ps1을 쓰세요." >&2; exit 1 ;;
esac

case "$(uname -m)" in
  arm64 | aarch64) cpu="arm64" ;;
  x86_64 | amd64) cpu="x64" ;;
  *) echo "지원하지 않는 CPU입니다: $(uname -m)" >&2; exit 1 ;;
esac

# Apple Silicon Mac의 Rosetta 터미널은 x86_64로 보이므로 실제 CPU를 다시 확인한다.
if [ "$os" = "darwin" ] && [ "$cpu" = "x64" ] && [ "$(sysctl -n sysctl.proc_translated 2>/dev/null || echo 0)" = "1" ]; then
  cpu="arm64"
fi

if [ "$os" = "linux" ] && [ "$cpu" = "arm64" ]; then
  echo "Linux arm64용 설치 파일은 아직 없습니다. GitHub 이슈로 알려 주세요: https://github.com/${REPO}/issues" >&2
  exit 1
fi

asset="campus-nest-${os}-${cpu}.mcpb"
url="https://github.com/${REPO}/releases/latest/download/${asset}"
dest="${TMPDIR:-/tmp}/${asset}"

echo "Campus Nest 설치 파일을 받는 중: ${asset}"
curl -fL --progress-bar -o "$dest" "$url"

if [ "$os" = "darwin" ]; then
  open "$dest"
  echo "Claude Desktop 설치 창이 열립니다. Install을 누르고 Canvas 액세스 토큰을 입력하세요."
else
  if command -v xdg-open >/dev/null 2>&1 && xdg-open "$dest" >/dev/null 2>&1; then
    echo "설치 창이 열리면 Install을 누르고 Canvas 액세스 토큰을 입력하세요."
  fi
  echo "설치 창이 열리지 않으면: Claude Desktop → 설정 → 확장 프로그램(Extensions) 화면에 아래 파일을 끌어다 놓으세요."
  echo "  ${dest}"
fi
echo "토큰 발급 방법: https://github.com/${REPO}/blob/main/docs/TOKEN.md"
