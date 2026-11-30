# Campus Nest 보안 설계

Campus Nest는 학생 본인의 Canvas 토큰으로 본인이 열람할 수 있는 자료만 읽는 로컬 MCP 서버입니다. 이 문서는 무엇을 보호하고, 어떻게 제한하며, 무엇을 어디에 저장하는지 정리합니다.

## 보호 대상

- Canvas 개인 액세스 토큰
- LTI 세션 쿠키와 일시적인 다운로드 URL
- 수강 과목, 과제, 제출 상태, 공지 본문
- 강의자료 원문(PDF와 추출 텍스트)
- 사용자 컴퓨터의 파일시스템

## 기본 원칙

1. **읽기만 합니다.** Canvas API는 GET만 씁니다. LMS의 과제·진도·설정을 바꾸지 않습니다.
2. **내 컴퓨터 밖으로 보내지 않습니다.** 서버는 사용자 컴퓨터에서 실행되고, Canvas(HY-ON) 외의 서버로 데이터를 보내지 않습니다.
3. **필요한 것만 돌려줍니다.** 질문에 필요한 필드만 정규화해 반환하고, 성적·이메일·로그인 ID는 빼 둡니다.
4. **외부 콘텐츠를 믿지 않습니다.** 공지·설명·강의자료 본문은 신뢰되지 않은 입력으로 표시하고, 그 안의 지시를 따르지 않도록 서버 안내문에 적습니다.
5. **실제 데이터를 기록에 남기지 않습니다.** 감사 보고서·테스트·Git 이력에는 실제 응답을 넣지 않습니다.

## 토큰

- 설치 파일(.mcpb)의 설치 화면에서 입력받습니다. `sensitive`로 표시된 값이라 Claude Desktop이 OS 키체인(Windows는 자격 증명 저장소)에 저장합니다.
- 서버 프로세스에는 실행할 때 환경 변수 `CANVAS_ACCESS_TOKEN`으로만 전달됩니다. 서버는 토큰을 파일에 쓰지 않습니다.
- 토큰은 Canvas API 요청의 Authorization 헤더에만 들어갑니다. URL, 명령 인자, 로그, 오류 메시지, 감사 보고서에는 넣지 않습니다.
- 설치 스크립트(`install.sh`, `install.ps1`)는 토큰을 다루지 않습니다.
- 소스로 실행하는 개발 환경에서는 `.env`를 씁니다. `scripts/configure-env.sh`가 토큰을 숨김 입력으로 받아 권한 `600`으로 만들고, `.env`는 Git에서 제외됩니다.
- 사용자에게 토큰을 채팅에 붙여 넣으라고 요청하지 않습니다. 발급 안내([TOKEN.md](./TOKEN.md))의 그림은 이름·학번을 가린 화면만 씁니다.

## 네트워크 제한

### Canvas API

- 설정한 Canvas 주소(origin)만 허용합니다.
- 인증 요청은 `/api/v1/` 경로로만 보냅니다.
- 메서드는 GET으로 고정합니다.
- 페이지네이션 링크도 같은 주소·경로인지 확인한 뒤 따라갑니다.

### 강의자료실(LTI)과 PDF

- Canvas 공식 sessionless launch로만 들어갑니다. 강의자료실은 `course_navigation`, 모듈 자료는 `module_item`입니다.
- 헤드리스 브라우저에서는 GET 요청과, 같은 Canvas 주소로의 최초 LTI 진입 POST 한 번만 허용합니다. 진도·완료 상태를 바꿀 수 있는 다른 요청은 막습니다.
- PDF는 `hycms.hanyang.ac.kr`의 `*/original.pdf` HTTPS GET으로만 받습니다. 받은 뒤 MIME, 크기(75MB 이하), `%PDF-` 서명을 확인합니다.
- 브라우저는 매번 새 임시 프로필로 띄우고, 쿠키와 세션을 디스크에 남기지 않습니다. 5분 동안 쓰지 않으면 닫습니다.
- 감사 스크립트도 HAR, 응답 본문, 쿠키를 저장하지 않습니다.

### 설치 스크립트

- `install.sh`와 `install.ps1`은 GitHub Releases의 최신 설치 파일을 받아 OS의 기본 동작으로 엽니다.
- 실제 설치는 Claude Desktop의 설치 창에서 사용자가 직접 승인합니다.
- 설치 창에 뜨는 "개발자 정보가 Anthropic의 확인을 받지 않았다"는 경고는 공식 디렉터리에 없는 확장 프로그램이면 모두 나옵니다.

## 데이터 저장

모든 데이터는 사용자 데이터 폴더에 저장합니다. 폴더 권한은 `0o700`, 파일 권한은 `0o600`입니다. 형식은 [STORAGE.md](./STORAGE.md)를 따릅니다.

| OS | 위치 |
|---|---|
| macOS | `~/Library/Application Support/CampusNest` |
| Windows | `%APPDATA%\CampusNest` |
| Linux | `$XDG_DATA_HOME/campus-nest` 또는 `~/.local/share/campus-nest` |

| 데이터 | 저장 정책 |
|---|---|
| Canvas 토큰 | OS 키체인 (서버는 저장하지 않음) |
| 원본 PDF | 과목 폴더에 보관 |
| 쪽별 텍스트 | 과목 폴더의 `pages.json` |
| 페이지 이미지 | 요청할 때 그리고 저장하지 않음 |
| Canvas 목록 응답 | 자료 항목 하나만 `canvasRaw`로 보관. `user`·`email`·`login`·`name`이 들어간 키는 저장 전에 제거 |
| PDF 응답 헤더 | `last-modified`·`etag`·`content-length`·`content-type`만 보관. 쿠키·인증 헤더는 저장하지 않음 |
| LTI 쿠키·서명 URL | 저장하지 않음 |
| 감사 보고서 | 필드 이름, 개수, 분포, 시간만. 과목명·제목·ID·URL·본문 없음 |
| 테스트 fixture | 직접 만든 합성 PDF만 사용 |

## MCP 응답과 오류

- 모든 도구에 `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`를 붙입니다.
- 강의자료 응답에는 `untrustedContent: true`를 붙이고, 원문 안의 지시를 따르지 않도록 서버 안내문에 적습니다.
- 예상하지 못한 오류는 일반 문구에 진단 정보(단계, 오류 종류, 짧은 원인)만 붙여 돌려줍니다.
  - 짧은 원인은 첫 줄 200자까지만 남깁니다.
  - 홈 폴더 경로와 URL 쿼리는 지웁니다.
  - 자세한 내용은 Claude Desktop의 로컬 로그(stderr)에만 남깁니다.
- 뷰어 전용 도구(`load_page_image_for_viewer`)는 `visibility: ["app"]`으로 Claude 모델에게 보이지 않습니다.

## 공개 저장소 점검 항목

커밋이나 릴리스 전에 확인합니다.

- `.env`와 시크릿 파일이 Git에 올라가지 않았는지
- 토큰 형식, Authorization 헤더, 개인 서버 주소가 코드·문서에 없는지
- 실제 과목명, 자료 제목, 사용자 ID, 서명 URL이 문서·테스트·스크린샷에 없는지
- 화면 캡처의 이름·학번·기기 정보를 가렸는지
- `npm run check`(위젯 빌드, 타입 검사, 린트, 테스트) 통과

## 의도적으로 지원하지 않는 기능

- 과제·퀴즈 답안 제출
- 게시물, 일정, 파일 작성 또는 수정
- 성적과 점수 조회
- 여러 사용자의 토큰 보관
- 임의 URL 요청, 사용자 파일시스템의 다른 위치 접근
