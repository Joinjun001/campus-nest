# 로컬 저장 구조 (v1)

Campus Nest가 강의자료를 사용자 컴퓨터에 저장하는 규칙입니다. 전신인 CollegeHelper는 홈서버에서 원본 PDF를 지우고 텍스트만 남겼지만, Campus Nest는 원본과 쪽별 텍스트를 함께 보관합니다. 그 이유는 [아키텍처](./ARCHITECTURE.md#설계-결정)를 참고하세요.

## 결정 사항

| 항목 | 결정 |
|---|---|
| 원본 PDF | 전부 로컬에 보관 (페이지 이미지는 로컬 PDF에서 바로 렌더링) |
| PDF 처리 | pdf.js. poppler 없이 동작하고 설치 파일에 함께 들어감. poppler는 비교·예비용 |
| 텍스트 단위 | 페이지별 저장 |
| 검색 | 포함. v1은 DB 없이 페이지 텍스트를 메모리에서 부분 문자열 검색 |
| 캐시 갱신 | 강의자료실은 목록의 `content_id`로 자동 확인, 모듈은 ETag 기록만 (아래 "캐시 갱신") |
| 스캔본 | OCR 없음. 텍스트가 없는 페이지는 `kind: "empty"`로 표시하고 이미지로 보게 함 |
| 브라우저 | 처음 받을 때만 실행, 일정 시간(기본 5분) 안 쓰면 종료 |
| 폴더 구분 | 과목 단위까지만. 출처(강의자료실/모듈)는 폴더가 아니라 필드로 구분 |
| Canvas 응답 | 우리가 정한 필드(도구가 읽음) + 원본 보관(`canvasRaw`, 참고용) 두 층 |

## 데이터 폴더 위치

플러그인 설치 폴더(`${CLAUDE_PLUGIN_ROOT}`)는 업데이트 때 바뀌므로 쓰지 않습니다. 아래 순서로 첫 번째로 정해진 곳을 씁니다.

1. 환경 변수 `CAMPUS_NEST_DATA_DIR`
2. `${CLAUDE_PLUGIN_DATA}` (Claude Code 플러그인으로 실행될 때)
3. OS 앱 데이터 폴더
   - macOS: `~/Library/Application Support/CampusNest`
   - Linux: `$XDG_DATA_HOME/campus-nest` 또는 `~/.local/share/campus-nest`
   - Windows: `%APPDATA%\CampusNest`

폴더 권한은 `0o700`, 파일은 `0o600`. 토큰은 이 폴더에 절대 저장하지 않습니다(OS 키체인).

## 폴더 구조

```text
<DATA_DIR>/
└─ course-<courseId>/
   ├─ course.json
   ├─ materials.json
   ├─ module-items.json                 모듈 항목이 PDF인지 판별한 결과
   ├─ course-resource-<resourceId>/      강의자료실 자료
   │  ├─ source.pdf
   │  ├─ pages.json
   │  └─ meta.json
   └─ module-item-<moduleItemId>/        주차별 모듈 자료
      ├─ source.pdf
      ├─ pages.json
      └─ meta.json
```

- 폴더 이름은 제목이 아니라 ID로 짓습니다. 제목은 중복·변경·특수문자 문제가 있습니다.
- 자료 폴더 이름은 `resourceLocator`의 `:`를 `-`로 바꾼 값입니다. (`course-resource:678` → `course-resource-678`)
- 자료를 찾는 일은 폴더 탐색이 아니라 `materials.json`이 담당합니다.

## 공통 규칙

- 모든 JSON 파일에 `schemaVersion`을 둡니다. 형식이 바뀌면 숫자를 올리고, 읽을 때 버전이 다르면 다시 만듭니다.
- 쓰기는 임시 파일에 쓴 뒤 `rename`으로 교체합니다. 중간에 꺼져도 반쯤 쓰인 파일이 남지 않습니다.
- 시각은 ISO 8601, 시간대 포함 (`2026-11-29T13:59:00+09:00`).
- 텍스트는 저장 전에 유니코드 NFC로 정규화합니다. (한글 자모 분리 방지, 검색 일관성)

## course.json

사람이 읽을 과목 정보입니다.

```jsonc
{
  "schemaVersion": 1,
  "courseId": "12345",
  "name": "객체지향개발론",
  "courseCode": "…",
  "term": "2026-2",
  "canvasBaseUrl": "https://…",
  "updatedAt": "2026-11-29T13:59:00+09:00"
}
```

## materials.json

과목의 자료 전체 목록입니다. 도구가 가장 먼저 읽는 파일이고, Claude가 "이 과목에 무엇이 있고, 무엇을 열어야 하는지" 판단하는 근거입니다. 그래서 판단에 필요한 것만 짧게 담습니다. 본문 텍스트는 넣지 않습니다.

```jsonc
{
  "schemaVersion": 1,
  "courseId": "12345",
  "listedAt": "2026-11-29T13:59:00+09:00",   // LMS에서 목록을 마지막으로 받은 시각
  "materials": [
    {
      "resourceLocator": "course-resource:678",
      "folder": "course-resource-678",
      "location": "course_resource",          // "course_resource" | "module_item"
      "title": "note05",
      "fileName": "note05.pdf",
      "moduleName": null,                      // 모듈 자료면 "10주차" 같은 값
      "position": 5,
      "modulePosition": null,
      "published": true,
      "status": "cached",                      // 아래 상태 표
      "pageCount": 42,                         // 받기 전이면 null
      "visualPageCount": 9,                    // kind가 visual 또는 empty인 페이지 수
      "figurePageCount": 14,                   // figure가 true인 페이지 수. 판정 전이면 null 또는 없음
      "downloadedAt": "2026-11-29T13:59:00+09:00"
    }
  ]
}
```

| status | 뜻 |
|---|---|
| `not_downloaded` | 목록에만 있고 아직 받지 않음 |
| `cached` | 받아서 `source.pdf`, `pages.json`이 있음 |
| `stale` | 갱신 확인 결과 LMS 쪽이 바뀐 것으로 판단됨 (기존 캐시는 그대로 사용 가능) |
| `error` | 받기 실패. 마지막 오류 사유는 `meta.json`에 기록 |
| `missing` | 예전엔 있었지만 최근 목록에서 사라짐 (교수님이 내린 자료). 캐시는 지우지 않음 |

## module-items.json

모듈 항목은 브라우저로 열어 봐야 PDF인지 알 수 있고, PDF가 아닌 항목은 확인에 10초 넘게 걸립니다. 실제 HY-ON 감사에서 모듈 10~15개짜리 과목의 목록 조회가 80~100초 걸렸습니다. 그래서 판별 결과를 저장해 두고 다음 목록 조회부터는 다시 열지 않습니다.

```jsonc
{
  "schemaVersion": 1,
  "courseId": "12345",
  "items": {
    "901": { "kind": "pdf", "checkedAt": "2026-11-30T09:00:00+09:00" },
    "902": { "kind": "not_pdf", "checkedAt": "2026-11-30T09:00:00+09:00" }
  }
}
```

- `pdf`로 확인된 항목은 다시 열지 않습니다. 나중에 PDF가 아니게 바뀌면 받기 단계에서 실패로 기록됩니다.
- `not_pdf` 항목은 7일 동안 건너뜁니다. 목록을 `refresh`로 새로 가져오면 기간과 상관없이 다시 엽니다.
- 열다가 오류가 난 항목은 일시적인 문제일 수 있으므로 기록하지 않고 다음 조회 때 다시 엽니다.
- 모듈에서 사라진 항목의 기록은 다음 목록 조회 때 지웁니다.

## pages.json

페이지별 텍스트입니다. 도구는 페이지 범위나 검색 결과 단위로 여기서 꺼내 줍니다.

```jsonc
{
  "schemaVersion": 1,
  "resourceLocator": "course-resource:678",
  "pageCount": 42,
  "extractor": { "tool": "pdfjs", "layout": false },
  "pages": [
    { "page": 1, "chars": 812, "kind": "text",   "figure": false, "text": "…" },
    { "page": 2, "chars": 37,  "kind": "visual", "figure": true,  "text": "Sale  SalesLineItem  1  1..*" },
    { "page": 3, "chars": 0,   "kind": "empty",  "figure": false, "text": "" },
    { "page": 4, "chars": 306, "kind": "text",   "figure": true,  "text": "Design Class Diagram  Register  ProductCatalog …" }
  ]
}
```

- 텍스트는 pdf.js(`pdfjs-dist`)로 쪽마다 뽑습니다. 줄 끝 표시를 줄바꿈으로 바꿉니다. npm 패키지라 설치 파일에 함께 들어가서 사용자가 따로 설치할 것이 없습니다.
- 2026-11-30 HY-ON 감사에서 실제 자료 4개(46쪽)를 poppler와 비교했습니다. 쪽 종류 판정은 46쪽 모두 같았고, 글자 수 비율은 1.0, 쪽별 텍스트 유사도는 자료별 0.947~0.991이었습니다(0.9 미만인 쪽 없음). 추출·렌더링 속도도 비슷했습니다. 처음 한 번은 pdf.js를 불러오느라 약 1.8초 더 걸립니다.
- `CAMPUS_NEST_PDF_ENGINE=poppler`면 설치된 poppler(`pdftotext`)를 대신 씁니다. 이때 `extractor.tool`은 `pdftotext`가 됩니다. 감사(`npm run audit:local`)는 poppler가 있으면 두 결과를 비교합니다.
- `chars`는 공백을 뺀 글자 수입니다.
- `kind` 판정 (기준값은 실제 자료를 보고 조정):

| kind | 조건 | 도구 동작 |
|---|---|---|
| `text` | `chars >= 80` | 텍스트로 충분 |
| `visual` | `0 < chars < 80` | 그림 위주일 가능성 → 텍스트와 함께 "이미지로 보기 권장" 표시 |
| `empty` | `chars == 0` | 스캔본이거나 그림만 있음 → 이미지로만 볼 수 있음 |

- `figure`: 다이어그램·도표·사진 같은 그림이 있는 쪽인지. 기준은 아래 "그림 쪽 판정". 이 필드가 생기기 전에 받은 자료는 처음 읽을 때 받아 둔 PDF로 채웁니다(LMS에 다시 가지 않음).
- 쪽 읽기 도구는 `figure`가 true이거나 `kind`가 `text`가 아닌 쪽을 `figurePages`로 알려 주고, 그 쪽을 설명할 때 원본 이미지를 기본으로 보여 주게 합니다.

## meta.json

자료 하나에 대한 상세 정보입니다. ① 우리가 정한 필드는 도구 코드가 읽고, ② `canvasRaw`는 참고·감사용으로만 보관합니다. 코드가 `canvasRaw`에 의존하면 안 됩니다.

```jsonc
{
  "schemaVersion": 1,

  // ① 우리가 정한 필드
  "resourceLocator": "course-resource:678",
  "courseId": "12345",
  "location": "course_resource",
  "resourceId": "678",
  "moduleId": null,
  "moduleItemId": null,
  "title": "note05",
  "fileName": "note05.pdf",
  "pageCount": 42,
  "pdfBytes": 3812345,
  "sha256": "…",
  "downloadedAt": "2026-11-29T13:59:00+09:00",
  "lastCheckedAt": "2026-11-29T13:59:00+09:00",
  "lastError": null,                      // { "at": "…", "reason": "…" }
  "freshness": {
    "method": null,                       // 감사 후 결정: "listing_field" | "http_headers" | "ttl"
    "value": null                         // 비교에 쓸 값 (수정 시각, ETag 등)
  },

  // ② 원본 보관 (참고용)
  "canvasRaw": {
    "listing": { },                       // resources_db 또는 모듈 아이템 응답 중 이 자료 항목 하나
    "pdfHeaders": { }                     // last-modified, etag, content-length, content-type만
  }
}
```

`canvasRaw` 저장 규칙:

- 이 자료 항목 하나만 저장합니다. 과목 전체 응답이나 사용자 정보 응답은 넣지 않습니다.
- 저장 전에 키 이름에 `user`, `email`, `login`, `name`이 들어간 필드는 제거합니다. 단, `file_name`과 `title`은 남깁니다.
- 응답 헤더는 위 네 개만 남기고, 쿠키·인증 관련 헤더는 저장하지 않습니다.

## 페이지 이미지

- `source.pdf`에서 pdf.js와 `@napi-rs/canvas`로 요청한 페이지만 그립니다. 브라우저가 필요 없습니다. 흰 바탕을 깔고 그립니다.
- 기본 144 DPI. Claude는 긴 변이 약 1568px을 넘는 이미지를 줄여서 보므로, Claude용으로는 144 DPI면 충분합니다. 192 DPI는 사람이 뷰어로 확대해서 볼 때만 씁니다.
- v1은 디스크에 PNG를 저장하지 않고 요청 때마다 렌더링합니다. 느리다고 판단되면 그때 `images/` 캐시를 추가합니다.

## 검색 (v1)

- 요청한 과목들의 `pages.json`을 읽어 페이지 텍스트에서 부분 문자열을 찾습니다. 대소문자 무시, NFC 정규화 후 비교.
- 결과: `[{ resourceLocator, title, page, kind, snippet }]`. 스니펫은 일치 위치 앞뒤 약 80자.
- 부분 문자열 검색이라 "aggregation은"처럼 조사가 붙어도 찾습니다.
- 한 학기 텍스트는 수 MB 수준이라 DB 없이도 충분히 빠릅니다. 느려지거나 관련도 순 정렬이 필요해지면 SQLite FTS5(trigram)로 옮깁니다.

## 캐시 갱신

2026-11-30 HY-ON 감사(`npm run audit:local`, 3과목, 값은 기록하지 않고 필드 이름·헤더 유무만 확인)로 정했습니다.

감사 결과:

- `resources_db`(강의자료실) 항목에 수정 시각·크기·해시 필드가 없습니다. 파일을 가리키는 `commons_content.content_id`는 있습니다.
- 모듈 항목(Canvas API)에도 수정 시각 필드가 없고, 파일을 가리키는 값도 없습니다.
- PDF 응답에는 `Last-Modified`, `ETag`, `Content-Length`가 모두 있었습니다. 다만 이 헤더를 보려면 자료마다 브라우저로 열어야 합니다(자료당 4~11초).

정한 기준 (`src/storage/freshness.ts`):

| 출처 | 기록하는 값 (`meta.freshness`) | 언제 비교하나 |
|---|---|---|
| 강의자료실 | `listing_field` / `commons_content.content_id` | 목록을 볼 때마다. 값이 바뀌면 `stale` |
| 모듈 | `http_headers` / `ETag` (없으면 `Last-Modified`) | 자동 비교하지 않음. 기록만 함 |

- 강의자료실 파일을 새로 올리면 `content_id`가 바뀐다고 가정합니다. 실제로 교체된 사례로는 아직 확인하지 못했습니다.
- `stale` 자료는 다음에 읽을 때 다시 받습니다. 다시 받지 못하면 예전 자료를 그대로 보여 주고, 그 사실을 응답 `note`에 적습니다.
- 모듈 자료를 목록 볼 때마다 열어 보면 과목당 수십 초가 더 걸립니다. 그래서 지금은 자동으로 확인하지 않습니다. 필요해지면 아래 "향후 개선 옵션"의 방법을 검토합니다.

강의자료실에는 PDF 말고 hwp·docx 같은 파일도 있습니다(감사한 과목 하나에서 5개 중 3개). 종류(`commons_content.content_type`)가 `pdf`이거나 파일 이름이 `.pdf`인 자료만 목록에 넣습니다.

## 그림 위주 페이지 판정

`visual` 기준값은 80자로 유지합니다. 감사에서 받은 4개 자료(46쪽)의 쪽별 글자 수 분포는 다음과 같았습니다.

| 0자 | 1~39자 | 40~79자 | 80~199자 | 200자 이상 |
|---:|---:|---:|---:|---:|
| 0 | 9 | 6 | 12 | 19 |

- 80자 미만 15쪽은 모두 모듈 강의 슬라이드에서 나왔습니다. 제목과 몇 단어만 있는 그림·도표 슬라이드로 보입니다.
- 강의자료실 문서형 PDF는 모든 쪽이 80자 이상이라 `visual`로 잘못 분류되지 않았습니다.
- 잘못 `visual`로 분류돼도 "이미지로 확인하세요"라는 안내가 붙을 뿐이라 손해가 적습니다. 그래서 더 낮추지 않습니다.

## 그림 쪽 판정

글자 수만으로는 다이어그램 쪽을 놓칩니다. 2026-12-01 실제 강의 노트 한 개(39쪽, 한 쪽에 슬라이드 2장)는 클래스·협력 다이어그램이 많은데도 상자 안 이름이 텍스트로 뽑혀 39쪽 모두 `text`였습니다. 반대로 "그려진 도형이 3개 이상이면 그림"으로 바꾸자 39쪽 중 35쪽이 그림 쪽이 됐습니다. 제목 밑줄, 강조 상자, 코드 블록 테두리도 도형이기 때문입니다.

그래서 선 다이어그램은 LlamaIndex의 오픈소스 PDF 파서 [LiteParse](https://github.com/run-llama/liteparse)가 그림 영역을 찾는 방식(`src/figure_cluster.rs`, Apache-2.0)을 옮겨 왔고, 사진·스캔은 따로 봅니다(`src/materials/figures.ts`, 방식 이름 `cluster+ink-v3`). 엔진 설정과 상관없이 pdf.js로 봅니다.

**1. 선 다이어그램: 도형 덩어리 (LiteParse 방식)**

1. pdf.js 연산 목록에서 채우거나 선을 그은 경로와 이미지, 글자 위치를 같은 쪽 좌표로 모읍니다.
2. 뺄 것을 먼저 뺍니다.
   - 쪽의 가로·세로 95% 이상인 배경, 가로·세로 모두 4pt 미만인 작은 도형
   - 두께 2pt 이하이고 쪽 너비 30% 이상인 가로선(구분선, 제목 밑줄)
   - (Campus Nest 추가) 4쪽 이상인 자료에서 절반 이상의 쪽에 같은 자리로 나오는 도형: 머리글, 바닥줄, 2장 모아 찍기의 슬라이드 테두리
3. 가로·세로 간격이 모두 10pt 이하인 도형끼리 한 덩어리로 묶습니다.
4. 덩어리가 아래를 모두 만족하면 그림입니다.
   - 일정 크기 이상: LiteParse는 30pt·1500pt², 여기서는 20pt·1000pt²
   - 가늘고 길지 않음: 긴 변/짧은 변 15 이하
   - 도형 2개 이상이거나 면적 5000pt² 이상
   - 글자가 덮은 비율 55% 이하: 글 줄마다 글자 상자를 합친 넓이를 더해 덩어리 넓이로 나눕니다.

**LiteParse와 다르게 바꾼 것** (테스트 자료로 확인한 이유)

| 바꾼 점 | 이유 |
|---|---|
| 최소 크기를 2/3로 줄임 | LiteParse는 논문 기준. 2장 모아 찍기는 슬라이드가 절반 크기라 작은 다이어그램(높이 30pt)이 빠졌음 |
| 같은 자리에 겹친 도형(변 차이 1.5pt 이내)은 하나로 셈 | 강조 상자는 채우기와 테두리가 따로 그려져 "도형 2개"가 됨 |
| 도형 하나짜리 덩어리 안에 글자가 있으면 글 상자 | 55% 규칙은 글이 빽빽한 상자만 거름. 코드 블록·강조 상자는 줄이 짧고 여백이 있어 약 22%만 덮였음 |
| 긴 가로선이라도 다른 도형에 2pt 이내로 맞닿으면 남김 | 상자 두 개를 잇는 긴 연결선이 구분선으로 빠져 다이어그램이 상자 두 개로 쪼개졌음 |
| 반복 템플릿 제거 | 2장 모아 찍기는 모든 쪽에 슬라이드 테두리가 있음 |

**2. 사진·스캔·그라데이션**

- 템플릿이 아닌 이미지가 쪽 넓이의 2% 이상이면 그림 쪽입니다.
- 이미지가 아닌 그라데이션 등은 잉크 면적으로 봅니다. 쪽을 50DPI로 그리고 글자 위치를 지운 뒤, 밝기 200 미만인 픽셀을 약 2mm(4px) 칸 단위로 셉니다. 여러 쪽에 반복되는 칸을 빼고 남은 잉크가 쪽의 5% 이상이면 그림 쪽입니다. 잉크 면적만으로는 테두리 상자(2.2%)와 얇은 선 다이어그램(1.4%)이 구분되지 않아 사진·스캔용으로만 씁니다.

**기타**

- 표는 칸을 나누는 선이 여러 개인 덩어리라 그림 쪽으로 잡힙니다. 텍스트로 뽑으면 칸 구조가 사라지므로 원본 쪽을 보여 주는 편이 낫습니다.
- 기준은 테스트 자료 3개로 확인했습니다: `slides-template-7p.pdf`(템플릿 슬라이드), `handout-2up-10p.pdf`(2장 모아 찍은 강의 노트: 강조 상자·코드 블록·표·UML·사진), `slides-3p.pdf`. 실제 강의자료는 `npm run check:figures -- --detail <PDF>`로 쪽마다 근거 숫자(그림 덩어리 수, 글 상자로 뺀 덩어리 수, 큰 이미지 수, 잉크 %)만 보고 조정합니다.
- 판정 방식이 바뀌면(`pages.json`의 `figureMethod`가 다르면) 받아 둔 자료도 처음 읽을 때 다시 판정합니다. LMS에는 다시 가지 않습니다.
- 판정은 자료당 한 번(받을 때 또는 처음 읽을 때) 하며, 10쪽에 약 0.5초 걸립니다.
- 잘못 그림 쪽으로 잡혀도 설명 중에 원본 쪽이 한 장 더 보일 뿐이라 손해가 적습니다.
- 2026-12-01 실제 강의 노트 한 개(39쪽, 한 쪽에 슬라이드 2장)를 쪽마다 눈으로 보고 확인: 39쪽 중 38쪽 일치, 잘못 그림으로 잡은 쪽 0, 놓친 쪽 1(높이가 낮고 가로로 긴 "상자 두 개 + 화살표" 그림. 가늘고 긴 덩어리 규칙에 걸림). 이 자료는 확인에만 쓰고 기준값은 바꾸지 않았습니다(한 자료에 맞추면 과적합). 놓친 쪽은 안내문의 보완 규칙(요청하거나 글만으로 설명하기 어려우면 figurePages 밖의 쪽도 보여 줌)으로 처리합니다.

## 향후 개선 옵션

v1에서는 넣지 않고, 필요해지면 검토할 항목입니다. 모두 저장 구조를 바꾸지 않고 추가할 수 있습니다.

| 옵션 | 내용 | 검토 시점 |
|---|---|---|
| 뷰어 이전/다음 버튼 | MCP App 뷰어 안에서 도구를 직접 호출해 페이지를 넘김. 지금은 학습을 프롬프트 단위로 진행하므로 매 호출 한 페이지로 충분 | 대화 없이 연속으로 넘겨 보고 싶어질 때 |
| PDF 열기 도구 | `source.pdf`를 OS 기본 PDF 뷰어로 열기. 필기·전체 훑어보기용 | 원문 전체를 자주 넘겨 보게 될 때 |
| OCR | 이미지 속 글자·스캔본을 텍스트로 추출. 학습 중에는 Claude가 페이지 이미지를 직접 읽으므로 불필요하고, 필요한 건 검색에 걸리게 할 때뿐 | 스캔본이나 그림 속 글자가 많은 과목이 생길 때 |
| 페이지 이미지 디스크 캐시 | 렌더링한 PNG를 `images/`에 저장 | 요청마다 렌더링하는 속도가 느리게 느껴질 때 |
| SQLite FTS5 검색 | 부분 문자열 검색을 trigram 색인으로 교체, 관련도 순 정렬 | 검색이 느려지거나 결과가 너무 많아질 때 |
| 판정 기준 조정 | `visual` 기준값(80자), `figure`의 덩어리 기준(크기, 글자 덮임 55%)·잉크 비율(5%) 재조정 | 그림 쪽인데 `figurePages`에 안 들어가거나, 글 쪽인데 들어가는 경우가 자주 보일 때 |
| 모듈 자료 갱신 확인 | 자료를 열 때 받은 지 N일이 지났으면 다시 받아 ETag 비교, 또는 "다시 받기" 도구 추가 | 교수님이 모듈 자료를 고쳐 올리는 일이 실제로 생길 때 |
| hwp·docx 지원 | PDF로 변환하거나 텍스트만 추출 | PDF가 아닌 강의자료로 공부해야 할 때 |
