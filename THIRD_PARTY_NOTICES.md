# 제3자 고지

## LiteParse

`src/materials/figures.ts`의 그림 영역 찾기(도형 덩어리 묶기, 구분선·배경 제외, 글자 덮임 비율 검사)와 기준값은 LlamaIndex의 LiteParse `src/figure_cluster.rs`에서 방식을 옮겨 와 TypeScript로 다시 작성했습니다. 바꾼 부분은 [docs/STORAGE.md](./docs/STORAGE.md#그림-쪽-판정)에 적어 두었습니다.

- 프로젝트: https://github.com/run-llama/liteparse
- 라이선스: Apache License 2.0 (https://www.apache.org/licenses/LICENSE-2.0)
- Copyright LlamaIndex (run-llama)

## 설치 파일에 함께 들어가는 패키지

설치 파일(`.mcpb`)에 들어가는 npm 패키지(pdf.js, Playwright, MCP SDK 등)는 MIT·Apache-2.0·ISC 라이선스이며, 각 라이선스 원문은 설치 파일 안의 `node_modules`에 그대로 들어 있습니다.
