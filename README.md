# my-settings
클로드 기본 지시사항

## Mods

### agent-board — 에이전트 작업 현황 대시보드

Claude Code 오른쪽 패널에 에이전트별 이름·역할·현재 작업·상태(대기/작업 중/완료/오류)·마지막 활동 시각을 표시합니다.

- 이 세션의 서브에이전트: `$.agent.list()` (변화 즉시 + 5초마다)
- 이 세션이 만든 클라우드 세션: `claude-code-remote` 서버의 `list_sessions` (30초마다)
- 값이 없으면 '데이터 없음', 읽기 실패 시 '오류: …' 표시. 시각은 UTC.
- 클라우드 세션의 역할은 `role:<역할>` 태그로 지정합니다.
- `/agent-board`: 패널 열기와 즉시 새로 읽기

#### 설치

터미널 세션의 프롬프트에서:

```
/plugin install agent-board --marketplace Cubi3399/my-settings
```

셸에서:

```bash
claude plugin install agent-board --marketplace Cubi3399/my-settings
```

데스크톱 앱에서는 프롬프트 옆 + → Plugins → Add marketplace에 `Cubi3399/my-settings`를 넣고 Add plugin을 누릅니다.

비공개 저장소이므로 이 저장소를 읽을 수 있고 github.com용 git 자격 증명(SSH 키, 또는 `gh auth login` 후 `gh auth setup-git`)이 있는 컴퓨터에서만 설치됩니다.

### token-weather-alert — 컨텍스트 사용량 띠와 80% 경고

Claude Code DevRel의 Token Weather 예제(Apache-2.0) 개선판입니다. 입력창 위에 컨텍스트 사용률·토큰 수·최근 턴 차트를 표시하고, 사용량이 80% 이상이면 경고 줄과 토스트를 띄웁니다. 메인 대화의 턴이 끝날 때마다 갱신됩니다.

```
/plugin install token-weather-alert --marketplace Cubi3399/my-settings
```

원본 `token-weather`가 켜져 있으면 띠가 두 줄 나오므로 원본을 끄세요.

```bash
claude plugin disable token-weather@claude-code-playground-mods --scope user
```
