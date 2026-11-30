# Agent instructions

- 한국어로 소통할 때는 항상 존댓말을 사용합니다.
- 작업 전에 `README.md`, `docs/ARCHITECTURE.md`, `docs/SECURITY.md`를 읽습니다. 저장 구조를 바꾸면 `docs/STORAGE.md`도 함께 고칩니다. CollegeHelper 시절 문서는 `docs/history/`에 보관용으로만 있습니다.
- Canvas 기능은 공식 문서와 비식별 API 감사 결과를 근거로 구현합니다.
- 사용자에게 토큰을 채팅에 입력하도록 요청하지 않으며 `.env` 실제 값을 읽거나 출력하지 않습니다.
- Canvas 요청은 `GET`만 허용합니다. 강의자료실 진입에 필요한 LTI POST 한 번 외의 비-GET 요청은 막습니다.
- 감사(`npm run audit`, `npm run audit:local`)에서 확인되지 않은 데이터를 MCP 도구로 구현하지 않습니다.
- 실제 사용자 응답을 테스트 fixture, 스냅샷, 로그 또는 Git 이력에 저장하지 않습니다.
- 변경 후 타입 검사, 린트, 테스트와 민감정보 누출 검사를 수행합니다.
- 실패한 검증과 남은 제한 사항을 완료 보고에 명확하게 적습니다.
