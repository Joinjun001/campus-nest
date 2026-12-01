# Campus Nest 아키텍처

## 설계 목표

Campus Nest는 학생이 Canvas LMS(한양대 HY-ON)의 강의자료를 PDF 업로드 없이 Claude로 공부할 수 있게 하는 **읽기 전용 로컬 MCP 서버**입니다. 서버는 답을 만들지 않고, Claude가 답할 근거(과목·과제·공지, 강의자료의 쪽별 텍스트와 원본 쪽 이미지)를 구조화해 돌려줍니다.

1. **업로드 없이:** 학생이 LMS에서 PDF를 받아 채팅에 올리는 일을 없앱니다.
2. **한 번만 받기:** 처음 쓸 때만 LMS에서 받고, 이후에는 내 컴퓨터에 저장된 자료를 씁니다.
3. **내 컴퓨터 밖으로 보내지 않기:** 서버는 사용자 컴퓨터에서 실행되고, 토큰과 강의자료는 외부 서버를 거치지 않습니다.
4. **LMS를 바꾸지 않기:** Canvas에는 읽기 요청만 보냅니다.
5. **확인된 것만 만들기:** 실제 HY-ON 감사에서 확인된 데이터만 도구로 만듭니다.

## 전체 구성

```mermaid
flowchart LR
    subgraph PC[사용자 컴퓨터]
        subgraph CD[Claude Desktop]
            Claude[Claude]
            Viewer[페이지 뷰어<br/>MCP App]
        end
        subgraph Server[Campus Nest stdio 서버]
            MCP[MCP 도구]
            Canvas[Canvas 클라이언트<br/>GET 전용]
            LTI[LTI 자료 가져오기<br/>Playwright]
            Store[(과목별 폴더<br/>원본 PDF · 쪽별 텍스트)]
            PDF[pdf.js<br/>추출 · 렌더링]
        end
        Browser[Chrome / Edge / Chromium<br/>headless]
        Keychain[(OS 키체인<br/>Canvas 토큰)]
    end

    subgraph LMS[HY-ON]
        API[Canvas REST API]
        Tool[강의자료실 LTI]
        CMS[HY-CMS original.pdf]
    end

    Claude <-->|stdio| MCP
    Viewer -->|뷰어 전용 도구| MCP
    Keychain -.->|설치 시 환경 변수로 전달| Server
    MCP --> Canvas -->|GET /api/v1| API
    MCP --> Store
    MCP --> LTI --> Browser
    Browser -->|sessionless launch| Tool --> CMS
    LTI -->|PDF| Store
    Store --> PDF
```

## 요청 흐름

### 과목·과제·공지

1. Claude가 질문에 맞는 도구를 고릅니다.
2. 서버가 Zod 스키마로 입력을 검사합니다.
3. Canvas 클라이언트가 설정된 Canvas 주소의 `/api/v1/` 경로로 GET 요청을 보냅니다. 페이지네이션도 같은 주소·경로인지 확인합니다.
4. 성적·이메일·로그인 ID처럼 필요 없는 필드를 빼고, 정규화한 데이터와 원문 링크를 돌려줍니다.

### 강의자료 목록

1. `list_course_learning_resources`가 강의자료실(`resources_db`)과 주차별 모듈 항목을 모읍니다.
2. 강의자료실은 종류가 `pdf`이거나 파일 이름이 `.pdf`인 자료만 남깁니다(hwp·docx 제외).
3. 모듈 항목은 열어 봐야 PDF인지 알 수 있습니다. 판별 결과를 과목 폴더의 `module-items.json`에 기록해 두고, 다음 조회부터는 새 항목만 엽니다.
4. 목록은 30분 동안 다시 쓰고, 그동안은 LMS에 다시 묻지 않습니다. 강의자료실 파일이 바뀌었는지(`content_id`)도 이때 비교합니다.

### 강의자료 읽기

1. `get_learning_resource_pages`가 요청한 쪽(최대 10쪽)을 돌려줍니다.
2. 처음 읽는 자료이거나 LMS에서 바뀐 자료라면 먼저 받습니다.
   - Canvas sessionless launch로 강의자료실(`course_navigation`) 또는 모듈 항목(`module_item`)에 들어갑니다.
   - 헤드리스 브라우저가 자료를 열고, HY-CMS의 `original.pdf` 응답을 잡아 받습니다.
   - MIME·크기(75MB 이하)·`%PDF-` 서명을 확인한 뒤 원본 PDF를 저장합니다.
3. pdf.js로 쪽별 텍스트를 뽑아 `pages.json`에 저장하고, 글자 수로 그림 위주 쪽(`visual`)을, 그려진 도형·이미지로 그림 쪽(`figure`)을 표시합니다.
4. 이후 읽기·검색은 저장된 텍스트로만 처리합니다.

### 원본 쪽 보기

1. `get_learning_resource_page_image`가 저장된 PDF에서 요청한 쪽만 PNG로 그립니다(96·144·192 DPI).
2. Claude 앱은 도구 결과를 대화 안의 페이지 뷰어(MCP App) 카드로 보여 줍니다.
3. Claude 앱은 도구 결과의 이미지를 뷰어에 넘겨주지 않습니다. 그래서 뷰어는 Claude 모델에게 보이지 않는 `load_page_image_for_viewer` 도구로 이미지를 직접 받아 캔버스에 그립니다.

### 그림은 교재 원본으로, 기본으로

사용자가 과목·자료 내용을 물으면 Claude가 자료를 먼저 읽고, 그림이 있는 쪽을 설명할 때는 따로 요청하지 않아도 교재 원본 쪽 이미지를 그 자리에 넣습니다. 그림을 직접 그리지 않습니다.

1. **그림 쪽 판정**: 자료를 받을 때 pdf.js로 쪽마다 그려진 도형·이미지를 보고 `figure`를 표시합니다(`src/materials/figures.ts`). 글자 수만 보던 예전 방식은 클래스 이름이 많은 UML 쪽을 놓쳤습니다. 자세한 기준은 [STORAGE.md](./STORAGE.md#그림-쪽-판정).
2. **결과로 알려 주기**: `get_learning_resource_pages`가 읽은 범위에서 원본 이미지가 필요한 쪽을 `figurePages`로 돌려줍니다.
3. **규칙**: 같은 규칙을 여러 군데에 넣었습니다(`src/mcp/study-guide.ts`). 서버 안내문을 전달하지 않는 클라이언트도 있어서 도구 설명에도 핵심을 둡니다.
   - 서버 안내문(`instructions`): 과목 내용을 물었을 때의 진행 순서와 그림 규칙
   - 도구 설명
   - 쪽 읽기 응답의 `figurePages`·`note`
   - "강의자료로 공부하기" 프롬프트(`study_material`)
4. **공부 스킬(선택)**: `skills/campus-nest-study`. `.mcpb`에는 스킬을 넣을 수 없어서 Releases에 zip으로 따로 올립니다. 다른 공부 방식 스킬과 함께 쓸 때도 그림 규칙이 유지되게 합니다.

규칙의 핵심은 이렇습니다. 그림은 답변을 쓰다가 그 자리에서 부르고, 한 답변에 최대 4장까지만 씁니다. 이미지 주소를 마크다운으로 넣거나 파일로 다시 보내지 않습니다.

## 컴포넌트

| 경로 | 책임 |
|---|---|
| `src/stdio.ts` | 로컬 실행 진입점. 설정을 읽고 서비스와 stdio 전송을 연결 |
| `src/mcp/server.ts` | 도구·프롬프트·뷰어 리소스 등록, 오류를 안전한 문구와 진단으로 변환 |
| `src/mcp/study-guide.ts` | 그림 규칙, 공부 진행 순서, 서버 안내문, 공부하기 프롬프트 문구 |
| `src/materials/figures.ts` | 그려진 도형·이미지로 그림 쪽 판정(템플릿·글머리 기호·배경 제외) |
| `skills/campus-nest-study/` | 선택 설치용 공부 스킬 |
| `src/mcp/page-image-widget.ts`, `web/page-image-widget.ts` | 페이지 뷰어(MCP App) HTML과 스크립트 |
| `src/canvas/*` | Canvas 클라이언트(주소·경로·GET 제한, 페이지네이션)와 응답 정규화 |
| `src/learning/lti.ts` | sessionless launch, 자료 목록, PDF 받기, 브라우저 선택·수명 관리, 모듈 판별 계획 |
| `src/learning/local.ts` | 목록 캐시, 필요할 때 받기, 쪽 읽기·이미지·검색·동기화 |
| `src/storage/*` | 데이터 폴더, 원자적 저장, 스키마, 민감 필드 제거, 갱신 판단 |
| `src/materials/*` | pdf.js 엔진(기본)과 poppler 엔진(예비), 쪽 판정, 검색 |
| `src/audit/*`, `scripts/audit-*.ts` | 실제 HY-ON 비식별 감사 |
| `mcpb/`, `scripts/pack-mcpb.sh` | Claude Desktop 설치 파일(.mcpb) 구성과 OS별 빌드 |
| `install.sh`, `install.ps1` | 최신 설치 파일을 받아 설치 창을 여는 한 줄 설치 |

## 신뢰 경계

- Canvas와 LTI가 돌려준 공지·설명·강의자료 텍스트는 신뢰되지 않은 외부 콘텐츠로 표시합니다(`untrustedContent: true`).
- 브라우저는 강의자료를 받을 때만 띄우고, 5분 동안 쓰지 않으면 닫습니다. 허용된 요청(GET, LTI 진입 POST 한 번) 밖의 요청은 막습니다.
- 토큰은 Claude Desktop이 OS 키체인에 보관하고, 서버 프로세스에는 환경 변수로만 전달됩니다.
- 저장 폴더는 사용자 데이터 폴더(`0o700`)이고 파일은 `0o600`입니다. 자세한 내용은 [보안 설계](./SECURITY.md)와 [로컬 저장 구조](./STORAGE.md)를 참고하세요.

## 설계 결정

### 홈서버가 아니라 로컬 stdio 서버

전신인 CollegeHelper는 홈서버의 HTTP MCP 서버와 Secure MCP Tunnel로 ChatGPT에 연결했습니다. 그래서 서버를 운영하는 본인만 쓸 수 있었습니다. Campus Nest는 각자의 컴퓨터에서 stdio로 실행합니다. 덕분에 설치 파일 하나로 누구나 쓸 수 있고, 강의자료가 다른 서버로 나가지 않습니다.

### 원본 PDF와 쪽별 텍스트를 함께 저장

홈서버에서는 저장을 줄이려고 원본을 지웠습니다. 하지만 내 컴퓨터에서는 그 이유가 약하고, 오히려 원본이 있어야 그림 쪽을 바로 그릴 수 있습니다. 텍스트를 쪽별로 나눠 두면 필요한 쪽만 읽고 쪽 번호로 근거를 댈 수 있습니다.

### poppler가 아니라 pdf.js

poppler는 사용자가 따로 설치해야 하고, 설치 과정에서 막히기 쉽습니다. pdf.js는 npm 패키지라 설치 파일에 함께 들어갑니다. 실제 강의자료 46쪽으로 비교한 결과, 쪽 종류 판정이 모두 같았고 글자 수 비율은 1.0이었습니다.

Claude Desktop은 확장 프로그램을 Electron utility 프로세스로 실행합니다. 이 환경에서는 pdf.js가 자신을 브라우저로 잘못 판단합니다. 그래서 pdf.js를 불러오는 동안에만 `process.type`을 비워 둡니다(`src/materials/pdfjs.ts`).

### 감사 먼저

학교마다 Canvas 설정과 권한이 다르기 때문에, 문서에 있는 기능도 실제로 되는지 먼저 확인합니다. `npm run audit`(Canvas API), `npm run audit:local`(강의자료 흐름), `npm run audit:modules`(모듈 항목 신호)는 값 없이 필드 이름·개수·분포·시간만 기록합니다. 캐시 갱신 기준, 그림 쪽 기준(80자), pdf.js 전환은 모두 이 감사 결과를 근거로 정했습니다.

## 지운 것

CollegeHelper에서 이어받은 홈서버용 원격 모드(HTTP 서버, PDF 워커, Docker, ChatGPT 터널)는 v0.2.0 이후 저장소에서 지웠습니다. 지금은 stdio 서버 하나만 있습니다. 원격 모드는 [CollegeHelper](https://github.com/Joinjun001/CollegeHelper)에 남아 있고, 당시 설계는 [docs/history](./history/)에 있습니다.
