# Campus Nest 설치 (Windows)
#   irm https://raw.githubusercontent.com/Joinjun001/campus-nest/main/install.ps1 | iex
#
# 하는 일: 최신 설치 파일(.mcpb)을 GitHub Releases에서 받아 Claude Desktop 설치 창을 연다.
# 토큰은 이 스크립트가 다루지 않는다. 설치 창에서 직접 입력하면 OS 자격 증명 저장소에 저장된다.
$ErrorActionPreference = 'Stop'

$repo = 'Joinjun001/campus-nest'
$arch = $env:PROCESSOR_ARCHITECTURE
if ($env:PROCESSOR_ARCHITEW6432) { $arch = $env:PROCESSOR_ARCHITEW6432 }
if ($arch -ne 'AMD64') {
  Write-Host "지원하지 않는 CPU입니다: $arch. 지금은 x64 Windows용 설치 파일만 있습니다." -ForegroundColor Red
  return
}

$asset = 'campus-nest-win32-x64.mcpb'
$url = "https://github.com/$repo/releases/latest/download/$asset"
$dest = Join-Path $env:TEMP $asset

Write-Host "Campus Nest 설치 파일을 받는 중: $asset"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
Invoke-WebRequest -Uri $url -OutFile $dest -UseBasicParsing

try {
  Start-Process -FilePath $dest
  Write-Host 'Claude Desktop 설치 창이 열립니다. Install을 누르고 Canvas 액세스 토큰을 입력하세요.'
} catch {
  Write-Host '설치 창이 열리지 않으면: Claude Desktop → 설정 → 확장 프로그램(Extensions) 화면에 아래 파일을 끌어다 놓으세요.'
  Write-Host "  $dest"
}
Write-Host "토큰 발급 방법: https://github.com/$repo/blob/main/docs/TOKEN.md"
