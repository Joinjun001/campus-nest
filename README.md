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

1. **HY-ON에서 받기.** 강의자료실과 주차별 학습 모듈에서 PDF를 찾아 처음 한 번만 받습니다. LMS에는 읽기 요청만 보냅니다.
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
| "교착 상태 나오는 데 찾아줘" | `search_learning_resources` | 받아 둔 자료에서 단어를 찾아 자료·쪽·주변 문장을 알려 줍니다. |
| "이 과목 자료 미리 다 받아 둬" | `sync_course_learning_resources` | 아직 받지 않은 PDF를 한 번에 최대 20개 받습니다. |

**과목·과제·공지 (Canvas API)**

`list_courses`, `get_today_tasks`, `get_upcoming_tasks`, `get_announcements`, `get_assignment_context`, `get_course_modules`, `get_course_module_items`

모든 기능은 읽기 전용입니다. 과제 제출, 진도 변경, 성적 조회처럼 LMS 데이터를 바꾸거나 민감한 정보를 다루는 기능은 의도적으로 넣지 않았습니다.

## 시작하기

**준비물**

- Node.js 22 이상
- poppler: PDF에서 글자를 꺼내고 페이지를 그리는 도구입니다. macOS는 `brew install poppler`, Anaconda를 쓰면 `conda install -c conda-forge poppler`로 설치합니다.
  - 설치 확인: `pdfinfo -v`
- Google Chrome: 강의자료실에 들어갈 때 씁니다. 없으면 `npx playwright install chromium`을 한 번 실행합니다.
- Canvas 개인 액세스 토큰: HY-ON → 계정 → 설정 → 새 액세스 토큰

**설치**

```bash
git clone https://github.com/Joinjun001/campus-nest.git
cd campus-nest
npm ci
npm run build
```

**Claude Desktop에 연결**

`claude_desktop_config.json`에 아래처럼 추가합니다. 이 파일에 토큰이 들어가므로 본인만 읽을 수 있게 두세요.

```json
{
  "mcpServers": {
    "campus-nest": {
      "command": "node",
      "args": ["/절대경로/campus-nest/dist/src/stdio.js"],
      "env": {
        "CANVAS_BASE_URL": "https://learning.hanyang.ac.kr",
        "CANVAS_ACCESS_TOKEN": "<개인 액세스 토큰>"
      }
    }
  }
}
```

Claude Desktop은 터미널의 PATH를 물려받지 않습니다. `node`나 poppler를 brew·conda·nvm으로 설치했다면 `command`에 `which node` 결과를 그대로 넣고, `env`에 poppler가 있는 폴더를 PATH로 넣어 주세요. 예: `"PATH": "/opt/anaconda3/bin:/opt/homebrew/bin:/usr/bin:/bin"`

토큰은 채팅, 이슈, 커밋에 절대 넣지 마세요. 나중에는 `.mcpb` 패키지로 설치하고 토큰을 OS 키체인에 저장하는 방식으로 바꿀 예정입니다.

선택 환경 변수와 개발용 실행 방법은 [구현 및 실행 가이드](./docs/IMPLEMENTATION.md#로컬-모드-개발-중)에 있습니다.

## 지키는 원칙

- **읽기만 합니다.** Canvas에는 GET 요청만 보내고, 강의자료실 로그인 과정 외의 다른 요청은 브라우저에서 막습니다.
- **확인된 것만 만듭니다.** 문서에 있다는 이유가 아니라, 실제 HY-ON에서 감사로 확인된 데이터만 도구로 만듭니다.
- **내 컴퓨터에만 저장합니다.** 강의자료와 텍스트는 사용자 데이터 폴더에 본인만 읽을 수 있는 권한으로 저장합니다.
- **실제 데이터는 기록에 남기지 않습니다.** 감사 보고서에는 과목명·제목·ID·URL·본문 없이 개수와 필드 이름만 남기고, 테스트에는 직접 만든 가짜 PDF만 씁니다.

자세한 내용은 [보안 설계](./docs/SECURITY.md)를 참고하세요.

## 진행 상황

- [x] 로컬 stdio MCP 서버, 과목별 로컬 저장 구조
- [x] 쪽별 텍스트 추출, 그림 위주 쪽 구분, 검색, 페이지 이미지
- [x] HY-ON 강의자료 목록 조회와 PDF 받기 실제 확인
- [x] 실제 HY-ON 자료로 받기·쪽별 추출·페이지 이미지 확인 (3과목)
- [x] 자료가 바뀌었는지 판단하는 캐시 갱신 기준 (강의자료실)
- [x] 모듈 목록 조회 속도 개선 (두 번째 조회부터)
- [x] Claude Desktop에 연결해 실제로 공부해 보기
- [ ] `.mcpb` 패키징과 키체인 토큰 저장

## 문서

- [구현 및 실행 가이드](./docs/IMPLEMENTATION.md)
- [로컬 저장 구조](./docs/STORAGE.md)
- [보안 설계](./docs/SECURITY.md)
- [시스템 아키텍처](./docs/ARCHITECTURE.md)

## 출발점

이 프로젝트는 홈서버와 ChatGPT 플러그인으로 만든 [CollegeHelper](https://github.com/Joinjun001/CollegeHelper)에서 갈라져 나왔습니다. CollegeHelper는 그대로 유지하고, 이 저장소는 홈서버 없이 각자의 컴퓨터에서 쓰는 학생용 Claude MCP를 목표로 합니다.
