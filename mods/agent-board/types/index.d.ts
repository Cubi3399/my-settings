export type BoardStatus = '대기' | '작업 중' | '완료' | '오류'

/** 한 에이전트의 한 줄. 값이 없으면 null이고, 화면에는 '데이터 없음'으로 나간다. */
export type BoardRow = {
  id: string
  name: string | null
  role: string | null
  task: string | null
  status: BoardStatus | null
  /** 원본 상태 문자열(대응표에 없는 값을 그대로 보여 주기 위해) */
  rawStatus: string | null
  /** 마지막 활동 시각, epoch ms */
  lastActivity: number | null
}

/** 한 데이터 출처를 읽은 결과. 'none'은 아직 한 번도 읽지 못함. */
export type SourceSnapshot = {
  state: 'none' | 'ok' | 'error'
  rows: BoardRow[]
  error: string | null
  fetchedAt: number | null
}

declare module 'claude-code' {
  interface PluginState {
    'agent-board': {
      local: Shaped<SourceSnapshot>
      remote: Shaped<SourceSnapshot>
      activity: Shaped<Record<string, number>>
    }
  }
}
