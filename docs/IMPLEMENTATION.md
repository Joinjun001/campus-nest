# Campus Nest 개발 가이드

이 문서는 Campus Nest를 소스에서 실행하고, 검증하고, 설치 파일로 배포하는 방법을 정리합니다. 사용자용 설치 방법은 [README](../README.md), 구조는 [아키텍처](./ARCHITECTURE.md), 저장 형식은 [STORAGE.md](./STORAGE.md)를 참고하세요.

## 기술 스택

| 영역 | 기술 |
|---|---|
| Runtime | Node.js 22.13 이상 (Claude Desktop 내장 Node로 실행) |
| Language | TypeScript 6 |
| Protocol | Model Context Protocol (stdio), MCP Apps 뷰어 |
| Validation | Zod |
| 강의자료실 접근 | Playwright(`playwright-core`) + Chrome / Edge / Chromium |
| PDF 처리 | pdf.js(`pdfjs-dist`) + `@napi-rs/canvas`. 예비로 poppler |
| Test | Vitest, ESLint, TypeScript |
| 배포 | MCP Bundle(`.mcpb`), GitHub Releases, `install.sh` / `install.ps1` |

## MCP 도구

모든 도구는 읽기 전용입니다(`readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`).

**과목·과제·공지 (Canvas API)**

| 도구 | 입력 | 반환 |
|---|---|---|
| `list_courses` | 없음 | 수강 과목과 링크 |
| `get_today_tasks` | 날짜, 제출 상태 | 해당 날짜 마감 과제와 제출 상태 |
| `get_upcoming_tasks` | 시작일, 기간(최대 31일), 제출 상태 | 기간 안의 과제 |
| `get_announcements` | 최근 일수 | 최근 공지 |
| `get_course_modules` | 과목 ID | 모듈과 공개 상태 |
| `get_course_module_items` | 과목 ID, 모듈 ID | 모듈 안의 항목 |
| `get_assignment_context` | 과목 ID, 과제 ID | 과제 설명, 마감일, 제출 조건 |

**강의자료**

| 도구 | 입력 | 반환 |
|---|---|---|
| `list_course_learning_resources` | 과목 ID, refresh | PDF 목록, 받기 상태, 쪽수, 그림 위주 쪽수. 목록은 30분간 재사용 |
| `get_learning_resource_pages` | 과목 ID, 자료 식별자, 시작·끝 쪽 | 쪽 번호가 붙은 텍스트(최대 10쪽, 20,000자), 이어 읽을 쪽, 안내 note |
| `get_learning_resource_page_image` | 과목 ID, 자료 식별자, 쪽, DPI(96·144·192) | 원본 쪽 PNG와 뷰어 카드 |
| `search_learning_resources` | 검색어, 과목 ID 목록 | 받아 둔 자료에서 찾은 자료·쪽·주변 문장 |
| `sync_course_learning_resources` | 과목 ID | 받지 않은 PDF를 한꺼번에 받은 결과(한 번에 최대 5개, 남은 개수 `remaining`) |

**그 밖**

- `load_page_image_for_viewer`: 페이지 뷰어 전용입니다(`visibility: ["app"]`). Claude 모델에게는 보이지 않습니다.
- 프롬프트 `study_material`: Claude Desktop의 + 메뉴에 "강의자료로 공부하기"로 나옵니다. 과목·자료·볼 부분을 넣으면 그림 규칙과 함께 정리를 시작합니다.

자료 식별자(`resourceLocator`)는 `course-resource:<id>`(강의자료실)와 `module-item:<id>`(모듈)로 나뉩니다.

## 소스에서 실행하기

```bash
npm ci
./scripts/configure-env.sh
```

`configure-env.sh`는 Canvas 주소와 토큰을 숨김 입력으로 받아 권한 `600`의 `.env`를 만듭니다. 실제 토큰을 채팅, 이슈, 커밋, 테스트, 감사 보고서에 넣지 마세요.

```dotenv
CANVAS_BASE_URL=https://learning.hanyang.ac.kr
CANVAS_ACCESS_TOKEN=<로컬에만 저장>
```

```bash
npm run dev
```

Claude Desktop에 소스 버전을 연결하려면 `npm run build` 후 `claude_desktop_config.json`의 `mcpServers`에 추가합니다.

- Claude Desktop은 터미널의 PATH를 물려받지 않으므로 `command`에는 `which node` 결과를 넣습니다.
- 설치 파일로 설치한 Campus Nest와 동시에 켜 두면 도구가 두 벌 보입니다. 한쪽만 켜 두세요.

```json
"campus-nest": {
  "command": "<which node 결과>",
  "args": ["/절대경로/campus-nest/dist/src/stdio.js"],
  "env": {
    "CANVAS_BASE_URL": "https://learning.hanyang.ac.kr",
    "CANVAS_ACCESS_TOKEN": "<개인 액세스 토큰>"
  }
}
```

### 환경 변수

| 이름 | 기본값 | 설명 |
|---|---|---|
| `CANVAS_BASE_URL` | (필수) | Canvas 주소. `/api/v1`은 붙이지 않음 |
| `CANVAS_ACCESS_TOKEN` | (필수) | 개인 액세스 토큰 |
| `CANVAS_REQUEST_TIMEOUT_MS` | `15000` | Canvas 요청 시간 제한 |
| `AUDIT_MAX_PAGES` | `10` | 목록을 가져올 때 따라갈 최대 페이지 수 |
| `CAMPUS_NEST_DATA_DIR` | OS 앱 데이터 폴더 | 강의자료 저장 위치 |
| `CAMPUS_NEST_BROWSER` | `auto` | `auto`(Chrome → Edge → 설치된 Chromium → Playwright Chromium), `chrome`, `msedge`, `chromium` |
| `CAMPUS_NEST_BROWSER_IDLE_MS` | `300000` | 마지막 사용 후 브라우저를 닫을 때까지의 시간(최소 10초) |
| `CAMPUS_NEST_PDF_ENGINE` | `pdfjs` | `pdfjs` 또는 `poppler`(설치된 poppler 사용) |

소스로 실행하는데 Chrome·Edge·Chromium이 모두 없으면 `npx playwright-core install chromium`을 한 번 실행하세요.

## 검증

```bash
npm run check
```

`check`는 뷰어 빌드, 타입 검사, ESLint, 전체 테스트를 차례로 실행합니다. 테스트에서 특히 주의할 것은 두 가지입니다.

- `test/pdfjs-electron.test.ts`: Claude Desktop의 Electron utility 프로세스 환경을 흉내 내고, pdf.js 추출·렌더링이 되는지 확인합니다. 이 테스트가 깨지면 설치 버전에서 PDF 처리가 전부 실패합니다.
- `test/fixtures/slides-3p.pdf`: 직접 만든 합성 PDF입니다. 실제 강의자료는 테스트에 쓰지 않습니다.

## 실제 HY-ON 감사

기능을 추가하거나 기준을 정할 때는 실제 응답으로 먼저 확인합니다. 보고서는 `reports/`에 생기고 Git에는 올라가지 않습니다. 과목명·제목·ID·URL·본문은 남기지 않습니다.

| 명령 | 확인하는 것 |
|---|---|
| `npm run audit` | Canvas API 엔드포인트별 지원 여부, 필드 이름, 항목 수 |
| `npm run audit:local` | 강의자료 목록 → PDF 받기 → 쪽별 추출 → 1쪽 렌더링. 필드 이름, 자료 종류 분포, 헤더 유무, 쪽 종류·글자 수 분포, 단계별 시간. poppler가 있으면 pdf.js 결과와 비교 |
| `npm run audit:modules` | 받아 둔 판별 결과(pdf / 아님)와 모듈 항목 API를 맞대어, URL 모양·완료 조건별 개수를 셉니다. 동영상처럼 열지 않고 거를 수 있는 신호를 찾는 용도. 브라우저를 띄우지 않습니다 |

`audit:local`은 활성 과목 중 `AUDIT_MAX_COURSES`개(기본 3)를 보고, 과목마다 자료를 하나씩만 받습니다. 받은 PDF는 임시 폴더에서 처리한 뒤 지웁니다.

## 설치 파일 만들기와 릴리스

```bash
npm run pack:mcpb                  # 배포 대상 전부
npm run pack:mcpb -- darwin-arm64  # 하나만
```

- 대상은 `darwin-arm64`, `darwin-x64`, `win32-x64`, `linux-x64`입니다.
- 대상마다 실행용 패키지만, 그 OS·CPU용 `@napi-rs/canvas`로 설치해 묶습니다.
- manifest의 `compatibility.platforms`는 대상 OS로 바꿉니다.
- 결과는 두 곳에 생깁니다.
  - `build/campus-nest-<버전>-<대상>.mcpb`: 버전이 붙은 파일
  - `build/release/campus-nest-<대상>.mcpb`: Releases에 올릴 고정 이름 파일. 설치 스크립트가 `releases/latest/download/<이 이름>`으로 찾습니다.

**릴리스 순서**

1. `mcpb/manifest.json`, `package.json`, `src/mcp/server.ts`(서버 버전)의 버전을 올립니다.
2. `npm run check` → `npm run pack:mcpb`
3. GitHub → Releases → Draft a new release. 태그는 `v<버전>`입니다.
4. `build/release/`의 파일 4개를 **이름 그대로** "Attach binaries" 칸에 올립니다. Pre-release로 올리면 안 됩니다.
5. Publish 후 `install.sh`로 설치가 되는지 확인합니다.

Claude Desktop 상세 화면은 설명(`long_description`) 안의 이미지를 보여 주지 않습니다. 외부 URL, data URI, 패키지 내부 경로 모두 확인했습니다. 토큰 안내는 링크로 연결합니다.

## CollegeHelper에서 정리한 것

홈서버용 원격 모드(HTTP MCP 서버, PDF 워커 컨테이너, Docker 구성, ChatGPT 터널 연결)와 그 시절 브라우저 감사 스크립트는 v0.2.0 이후 지웠습니다. 강의자료 흐름은 `npm run audit:local`이 처음부터 끝까지 확인합니다. 원격 모드가 필요하면 [CollegeHelper](https://github.com/Joinjun001/CollegeHelper) 저장소를 보세요. 당시 설계는 [docs/history](./history/)에 보관되어 있습니다.

## 제한 사항

- 강의자료실 PDF 받기는 한양대 HY-ON(강의자료실 LTI, HY-CMS)에 맞춰져 있습니다. 다른 학교에서는 과목·과제·공지 도구만 동작하고, 강의자료 도구는 바로 "아직 HY-ON만 지원"이라고 답합니다.
- 모듈 항목은 열어 봐야 PDF인지 알 수 있어 첫 목록 조회가 느립니다. 동영상 항목은 제목(`video`·`vod`·`동영상`, 동영상 확장자)으로 걸러 열지 않습니다. 이 단서가 없는 동영상은 열어 보되 재생은 막습니다.
- 모듈 자료를 열거나 받을 때 HY-ON이 열람·출석으로 기록할 수 있습니다(주소에 `lecture_attendance`). 기록되는지는 아직 확인하지 못했습니다.
- 강의자료는 PDF만 지원합니다. hwp·docx는 목록에서 빠집니다.
- 모듈 자료는 바뀌었는지 자동으로 확인하지 않습니다. ETag만 기록합니다.
- 페이지 이미지는 쪽 전체를 보여 줍니다. 그림만 잘라 내지는 않습니다.
- Windows, Intel Mac에서는 실기기 설치를 아직 확인하지 못했습니다.
- 학교가 LTI 구성이나 화면 구조를 바꾸면 강의자료실 처리 부분을 다시 확인해야 합니다.

## 로드맵

- [x] Canvas API 비식별 감사, 과목·과제·공지·모듈 조회
- [x] 강의자료 원본 PDF·쪽별 텍스트 캐시, 쪽 단위 읽기, 검색, 과목 동기화
- [x] 실제 HY-ON 검증, 캐시 갱신 기준, 모듈 판별 저장
- [x] poppler → pdf.js 전환
- [x] 그림은 교재 원본 쪽으로 보여 주기
- [x] `.mcpb` 설치 파일(macOS·Windows·Linux), 한 줄 설치, 키체인 토큰 저장
- [ ] Windows·Intel Mac·다른 학생 컴퓨터 설치 테스트
- [ ] 라이선스, 개인정보처리방침
- [ ] Claude 디렉터리 등록 검토(플러그인 번들)
- [ ] 다른 학교 Canvas의 기본 파일(Files API) 강의자료 지원
- [ ] PDF 외 형식, 그림만 잘라 보여 주기
