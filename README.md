<p align="center">
  <img src="./docs/images/hero.png" alt="Campus Nest — 흩어진 강의자료, 업로드 없이 바로 Claude로 공부" width="100%" />
</p>

<p align="center">
  <strong>흩어진 강의자료, 업로드 없이 바로 Claude로 공부</strong><br />
  과목과 자료만 말하면 Claude가 LMS에서 직접 가져오고, 한 번 받은 자료는 내 컴퓨터에 모아 두고 다시 씁니다.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/status-개발_중-F2A93B" alt="개발 중" />
  <img src="https://img.shields.io/badge/Node.js-22+-339933?logo=nodedotjs&logoColor=white" alt="Node.js 22+" />
  <img src="https://img.shields.io/badge/TypeScript-6-3178C6?logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/MCP-stdio-0B5FFF" alt="MCP stdio" />
  <img src="https://img.shields.io/badge/Canvas-읽기_전용-E72429" alt="Canvas 읽기 전용" />
</p>

> **개발 중입니다.** HY-ON(한양대 Canvas)에서 강의자료 목록 조회, PDF 받기, 쪽별 추출, 페이지 이미지까지 실제로 확인했습니다. Claude Desktop에 연결해 실제 강의자료를 불러와 공부하는 것까지 확인했습니다.

## 왜 만들었나요?

강의자료로 공부하려면 LMS에 들어가 PDF를 내려받고, 채팅에 올리고, 새 채팅을 열면 또 올려야 했습니다. 게다가 교수님마다 자료를 올리는 곳이 달라서(강의자료실, 주차별 학습 모듈) 찾는 것부터 일이었습니다.

Campus Nest는 **LMS에서 자료를 찾고 받는 일을 Claude에게 맡깁니다.** 받은 자료는 내 컴퓨터에 원본과 쪽별 텍스트로 남기 때문에, 다음 채팅에서는 LMS에 다시 가지 않고 바로 꺼내 씁니다.

```text
운영체제 강의자료 목록 보여줘.
lec05 3~5쪽 내용을 설명해줘.
그 그림 있는 쪽 원본으로 보여줘.
"교착 상태"가 나오는 자료 찾아줘.
이번 주에 내야 할 과제 있어?
```

## 어떻게 동작하나요?

![처음 한 번만 받고, 그다음부터는 내 컴퓨터에서](./docs/images/how-it-works.png)

1. **HY-ON에서 받기.** 강의자료실과 주차별 학습 모듈에서 PDF를 찾아 처음 한 번만 받습니다. LMS에는 읽기 요청만 보내고, 동영상 강의는 열거나 재생하지 않습니다. 다만 주차별 모듈 자료는 PDF인지 확인하려고 한 번 열기 때문에, HY-ON에 열람 기록이 남을 수 있습니다.
2. **내 컴퓨터에 저장.** 과목마다 폴더 하나에 원본 PDF, 쪽별 텍스트, 받은 시각 같은 정보를 저장합니다. 자세한 구조는 [STORAGE.md](./docs/STORAGE.md)에 있습니다.
3. **Claude에서 공부.** 필요한 쪽만 텍스트로 읽고, 그림이 중요한 쪽은 원본 페이지 이미지를 옆에 띄웁니다. 받아 둔 자료 전체에서 검색도 할 수 있습니다.

서버는 사용자 컴퓨터에서 stdio MCP로 실행됩니다. 홈서버나 클라우드 저장소가 필요 없고, 강의자료는 내 컴퓨터 밖으로 나가지 않습니다.

## 할 수 있는 일

**강의자료**

| 물어보면 | 쓰는 도구 | 하는 일 |
|---|---|---|
| "이 과목 자료 목록 보여줘" | `list_course_learning_resources` | 강의자료실·모듈의 PDF 목록과 받기 상태를 보여 줍니다. 30분 안에 본 목록은 다시 쓰고, 원하면 새로 가져옵니다. |
| "lec05 3~5쪽 설명해줘" | `get_learning_resource_pages` | 쪽 번호가 붙은 텍스트를 한 번에 최대 10쪽 가져옵니다. 처음이면 그때 PDF를 받습니다. |
| "12쪽 원본 보여줘" | `get_learning_resource_page_image` | 저장된 PDF에서 그 쪽만 이미지로 그려 보여 줍니다. |
| 설명 중 그림이 필요할 때 | `get_learning_resource_page_image` | 그림을 새로 그리지 않고, 교재에서 그 그림이 있는 쪽을 찾아 원본 그대로 설명 옆에 보여 줍니다. |
| "교착 상태 나오는 데 찾아줘" | `search_learning_resources` | 받아 둔 자료에서 단어를 찾아 자료·쪽·주변 문장을 알려 줍니다. |
| "이 과목 자료 미리 다 받아 둬" | `sync_course_learning_resources` | 아직 받지 않은 PDF를 한 번에 최대 5개씩 받고, 남은 개수를 알려 줍니다. |

**과목·과제·공지 (Canvas API)**

`list_courses`, `get_today_tasks`, `get_upcoming_tasks`, `get_announcements`, `get_assignment_context`, `get_course_modules`, `get_course_module_items`

Claude Desktop의 + 메뉴에서 **강의자료로 공부하기** 바로가기를 고르면, 과목과 자료 이름만 넣어 바로 정리를 시작할 수 있습니다. 이때도 그림은 교재 원본 쪽으로 보여 줍니다.

모든 기능은 읽기 전용입니다. 과제 제출, 진도 변경, 성적 조회처럼 LMS 데이터를 바꾸거나 민감한 정보를 다루는 기능은 의도적으로 넣지 않았습니다.

## 시작하기

**macOS, Windows, Linux의 Claude Desktop**에서 쓸 수 있습니다. 강의자료실 PDF 받기는 한양대학교 HY-ON에 맞춰져 있고, 과목·과제·공지 도구는 다른 학교 Canvas에서도 동작합니다.

**준비물**

- Claude Desktop
- 브라우저: Google Chrome을 씁니다. 없으면 Windows는 Microsoft Edge, Linux는 설치된 Chromium을 대신 씁니다.
- Canvas 개인 액세스 토큰: HY-ON → 계정 → 설정 → **새 액세스 토큰**에서 만듭니다. 그림으로 보는 [토큰 발급 방법](./docs/TOKEN.md)

**설치 (명령어 한 줄)**

macOS · Linux (터미널):

```bash
curl -fsSL https://raw.githubusercontent.com/Joinjun001/campus-nest/main/install.sh | sh
```

Windows (PowerShell):

```powershell
irm https://raw.githubusercontent.com/Joinjun001/campus-nest/main/install.ps1 | iex
```

내 컴퓨터에 맞는 최신 설치 파일을 받아 Claude Desktop 설치 창을 엽니다. **Install**을 누르고 **Canvas 액세스 토큰**을 입력하면 끝입니다. 토큰 만드는 법은 [아래](#canvas-토큰-만들기)에 그림으로 있습니다. Canvas 주소는 HY-ON이 기본값이라 그대로 두면 됩니다. 업데이트할 때도 같은 명령어를 다시 실행하세요.

**직접 내려받아 설치하기**

아래 표에서 내 컴퓨터에 맞는 파일 이름을 누르면 최신 버전이 바로 내려받아집니다. 받은 파일을 더블클릭하거나, Claude Desktop → 설정 → 확장 프로그램(Extensions) 화면에 끌어다 놓습니다. 지난 버전은 [Releases](https://github.com/Joinjun001/campus-nest/releases)에 있습니다.

| 컴퓨터 | 파일 |
|---|---|
| Mac (Apple Silicon, M1 이후) | [`campus-nest-darwin-arm64.mcpb`](https://github.com/Joinjun001/campus-nest/releases/latest/download/campus-nest-darwin-arm64.mcpb) |
| Mac (Intel) | [`campus-nest-darwin-x64.mcpb`](https://github.com/Joinjun001/campus-nest/releases/latest/download/campus-nest-darwin-x64.mcpb) |
| Windows (x64) | [`campus-nest-win32-x64.mcpb`](https://github.com/Joinjun001/campus-nest/releases/latest/download/campus-nest-win32-x64.mcpb) |
| Linux (x64) | [`campus-nest-linux-x64.mcpb`](https://github.com/Joinjun001/campus-nest/releases/latest/download/campus-nest-linux-x64.mcpb) |

Linux에서 받은 파일이 "어떤 앱으로 열지" 묻는 창이 뜨면 **Claude**를 고르세요. 이때 "기본 앱으로 사용" 체크는 해제하세요(모든 zip 파일이 Claude로 열립니다). Arch Linux는 공식 Claude Desktop이 없어 AUR 패키지로 설치한 Claude Desktop에서 확인했습니다.

**공부 스킬 추가하기 (선택)**

Campus Nest만 설치해도 강의자료를 읽고 그림 쪽은 원본 이미지를 넣어 설명합니다. 다른 공부 방식 스킬과 함께 쓸 때도 이 방식을 확실히 지키게 하려면 공부 스킬을 추가하세요.

1. [`campus-nest-study-skill.zip`](https://github.com/Joinjun001/campus-nest/releases/latest/download/campus-nest-study-skill.zip)을 내려받습니다(압축은 풀지 않습니다).
2. Claude에서 **Customize → Skills → + → Create skill → Upload a skill**을 차례로 누르고 받은 zip을 올립니다.
3. 스킬 목록에서 `campus-nest-study`가 켜져 있는지 확인합니다. 스킬을 쓰려면 설정의 Capabilities에서 코드 실행·파일 만들기 기능이 켜져 있어야 합니다.

### Canvas 토큰 만들기

설치 창에서 **Canvas 액세스 토큰**을 넣어야 합니다. 처음 한 번만 만들면 됩니다. (HY-ON 화면 기준, [따로 보기](./docs/TOKEN.md))

**1.** HY-ON 왼쪽 메뉴에서 **① 계정 → ② 설정**

<img src="./docs/images/token-step1.png" alt="계정 메뉴에서 설정 누르기" width="640">

**2.** 설정 화면 아래쪽 **③ + 새 액세스 토큰**

<img src="./docs/images/token-step2.png" alt="새 액세스 토큰 버튼" width="640">

**3.** **④ 목적**에 `campus-nest` 입력 → **⑤ 토큰 생성**

<img src="./docs/images/token-step3.png" alt="토큰 생성 창" width="640">

**4.** 나온 긴 문자열을 바로 복사해 설치 창의 "Canvas 액세스 토큰" 칸에 붙여 넣으세요. 창을 닫으면 다시 볼 수 없습니다.

설치하면 새 대화에서 "내 과목 목록 보여줘"라고 물어보세요.

- 설치 창의 "개발자 정보가 확인되지 않았다"는 경고는 Anthropic 공식 목록에 없는 확장 프로그램이면 모두 나오는 기본 경고입니다.
- 토큰은 OS 키체인(자격 증명 저장소)에 저장되고 Canvas 조회에만 쓰입니다. 채팅, 이슈, 커밋에는 토큰을 절대 넣지 마세요.
- 받은 강의자료 저장 위치: macOS `~/Library/Application Support/CampusNest`, Windows `%APPDATA%\CampusNest`, Linux `~/.local/share/campus-nest`

<details>
<summary>소스에서 직접 실행하기 (개발용)</summary>

Node.js 22.13 이상이 필요합니다.

```bash
git clone https://github.com/Joinjun001/campus-nest.git
cd campus-nest
npm ci
npm run build
```

`claude_desktop_config.json`의 `mcpServers`에 추가합니다. Claude Desktop은 터미널의 PATH를 물려받지 않으므로 `command`에는 `which node` 결과를 넣습니다. 설치 파일로 설치한 Campus Nest와 동시에 켜 두면 도구가 두 번 보이니 한쪽만 쓰세요.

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

설치 파일은 `npm run pack:mcpb`로 만듭니다. OS별 파일이 `build/`에, Releases에 올릴 고정 이름 파일이 `build/release/`에 생깁니다. 선택 환경 변수와 개발용 실행 방법은 [개발 가이드](./docs/IMPLEMENTATION.md#소스에서-실행하기)에 있습니다.

</details>

## 지키는 원칙

- **읽기만 합니다.** Canvas에는 GET 요청만 보내고, 강의자료실 로그인 과정 외의 다른 요청은 브라우저에서 막습니다.
- **확인된 것만 만듭니다.** 문서에 있다는 이유가 아니라, 실제 HY-ON에서 감사로 확인된 데이터만 도구로 만듭니다.
- **내 컴퓨터에만 저장합니다.** 강의자료와 텍스트는 사용자 데이터 폴더에 본인만 읽을 수 있는 권한으로 저장합니다.
- **실제 데이터는 기록에 남기지 않습니다.** 감사 보고서에는 과목명·제목·ID·URL·본문 없이 개수와 필드 이름만 남기고, 테스트에는 직접 만든 가짜 PDF만 씁니다.

자세한 내용은 [보안 설계](./docs/SECURITY.md)를 참고하세요.

## 진행 상황

- [x] 로컬 stdio MCP 서버, 과목별 로컬 저장 구조
- [x] 쪽별 텍스트 추출, 그림 위주 쪽 구분, 검색, 페이지 이미지
- [x] 도형·이미지로 그림 쪽 판정, 그림 쪽은 기본으로 원본 이미지를 넣어 설명
- [ ] 실제 강의자료로 그림 쪽 판정 기준 확인
- [x] HY-ON 강의자료 목록 조회와 PDF 받기 실제 확인
- [x] 실제 HY-ON 자료로 받기·쪽별 추출·페이지 이미지 확인 (3과목)
- [x] 자료가 바뀌었는지 판단하는 캐시 갱신 기준 (강의자료실)
- [x] 모듈 목록 조회 속도 개선 (두 번째 조회부터)
- [x] Claude Desktop에 연결해 실제로 공부해 보기
- [x] `.mcpb` 설치 파일, 토큰 키체인 저장
- [x] macOS(Apple Silicon·Intel), Windows, Linux 설치 파일과 한 줄 설치 명령
- [x] Windows, Arch Linux(AUR Claude Desktop) 실기기 설치 확인
- [ ] Intel Mac 실기기 설치 테스트
- [ ] 다른 학생 컴퓨터에서 설치 테스트

## 문서

- [개발 가이드](./docs/IMPLEMENTATION.md): 소스 실행, 검증, 감사, 설치 파일 만들기와 릴리스
- [토큰 발급 방법](./docs/TOKEN.md)
- [로컬 저장 구조](./docs/STORAGE.md)
- [보안 설계](./docs/SECURITY.md)
- [아키텍처](./docs/ARCHITECTURE.md)
- [보관 문서 (CollegeHelper 시절)](./docs/history/)

## 출발점

이 프로젝트는 홈서버와 ChatGPT 플러그인으로 만든 [CollegeHelper](https://github.com/Joinjun001/CollegeHelper)에서 갈라져 나왔습니다. CollegeHelper는 그대로 유지하고, 이 저장소는 홈서버 없이 각자의 컴퓨터에서 쓰는 학생용 Claude MCP를 목표로 합니다.

Canvas 연동 MCP는 [vishalsachdev/canvas-mcp](https://github.com/vishalsachdev/canvas-mcp)(MIT)를 참고했습니다. 기능은 풍부하지만 설치와 설정이 개발자에게 맞춰져 있어, 코딩에 익숙하지 않은 학생이 쓰기에는 어렵다고 느꼈습니다. 또 강의자료 PDF를 가져와 교재 원본 쪽을 설명이 필요한 자리에 보여 주는 기능은 없었습니다. Campus Nest는 이 두 가지, **설치 파일 하나로 끝나는 쉬운 설치**와 **강의자료 PDF를 그대로 활용한 공부**에 집중했습니다.

## 라이선스

[MIT](./LICENSE) © 2026 Injun Jo ([Joinjun001](https://github.com/Joinjun001))

자유롭게 쓰고, 고치고, 다른 학교용으로 바꿔 배포해도 됩니다. 저작권·라이선스 문구만 남겨 주세요. 설치 파일에 함께 들어가는 의존성은 MIT·Apache-2.0·ISC 라이선스이며, 각 라이선스 원문은 설치 파일 안의 `node_modules`에 그대로 들어 있습니다. 그림 쪽 판정은 LlamaIndex LiteParse(Apache-2.0)의 방식을 옮겨 왔습니다. 자세한 내용은 [제3자 고지](./THIRD_PARTY_NOTICES.md)를 보세요.
