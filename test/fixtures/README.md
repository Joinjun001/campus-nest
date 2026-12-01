# 테스트 픽스처

`slides-3p.pdf`는 강의 슬라이드를 흉내 낸 3쪽짜리 PDF입니다. 실제 LMS 자료는 들어 있지 않습니다.

| 쪽 | 내용 | 기대하는 kind |
|---|---|---|
| 1 | 한글·영문 본문 | `text` |
| 2 | 다이어그램 + 짧은 라벨 (`Sale`, `1..*`, `SalesLineItem`) | `visual` |
| 3 | 회색 사각형만 있음 (스캔본처럼 텍스트 없음) | `empty` |

다시 만들 때는 같은 폴더의 `slides-3p.html`을 Chrome으로 인쇄합니다.

```bash
google-chrome --headless --no-sandbox --no-pdf-header-footer \
  --print-to-pdf=test/fixtures/slides-3p.pdf test/fixtures/slides-3p.html
```

`slides-template-7p.pdf`는 템플릿(머리글 막대·로고 이미지·바닥줄)이 모든 쪽에 있는 7쪽 슬라이드입니다. 그림 쪽 판정(`figure`) 테스트에 씁니다. 실제 LMS 자료는 들어 있지 않습니다.

| 쪽 | 내용 | 기대하는 figure |
|---|---|---|
| 1 | 제목 | false |
| 2 | 글머리표 본문 | false |
| 3 | 클래스 다이어그램(라벨이 많아 kind는 `text`) | true |
| 4 | 글머리표 + 테두리 있는 코드 블록 | false |
| 5 | 사진 이미지 | true |
| 6 | 상자 2개와 선 1개짜리 작은 다이어그램 | true |
| 7 | 글머리표 본문 | false |

```bash
google-chrome --headless --no-sandbox --no-pdf-header-footer \
  --print-to-pdf=test/fixtures/slides-template-7p.pdf test/fixtures/slides-template-7p.html
```

`handout-2up-10p.pdf`는 A4 한 쪽에 슬라이드 2장을 모아 찍은 강의 노트 흉내(10쪽, 슬라이드 20장)입니다. 슬라이드 테두리와 머리글이 모든 쪽에 있습니다. 그림 쪽 판정에서 글을 감싸는 상자를 다이어그램과 구분하는지 확인하는 데 씁니다. 실제 LMS 자료는 들어 있지 않습니다.

| 쪽 | 슬라이드 내용 | 기대하는 figure |
|---|---|---|
| 1 | 제목 / 글머리표 | false |
| 2 | 글머리표 / 표 | true (표) |
| 3 | 강조 상자 / 밑줄 제목 + 글머리표 | false |
| 4 | 클래스 다이어그램 / 글머리표 | true |
| 5 | 시퀀스 다이어그램(점선 생명선) / 글머리표 | true |
| 6 | 밑줄 제목 + 글머리표 / 글머리표 | false |
| 7 | 유스케이스 다이어그램 / 상태 다이어그램 | true |
| 8 | 코드 블록 / 강조 상자 | false |
| 9 | 사진(그라데이션) / 글머리표 | true |
| 10 | 글머리표 / 상자 2개 + 선 1개 작은 다이어그램 | true |

```bash
google-chrome --headless --no-sandbox --no-pdf-header-footer \
  --print-to-pdf=test/fixtures/handout-2up-10p.pdf test/fixtures/handout-2up-10p.html
```
