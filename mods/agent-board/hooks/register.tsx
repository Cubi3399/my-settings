import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { BoardRow, BoardStatus, SourceSnapshot } from '../types'
import {
  EMPTY,
  clip,
  formatTime,
  localRows,
  parseRemote,
  sameRows,
} from './board'

const PANE = 'agent-board'
const TITLE = '에이전트 현황'
const REMOTE_SERVER = 'claude-code-remote'
const LOCAL_MS = 5_000
const REMOTE_MS = 30_000

// 저장 형식을 바꾸면 shape 태그를 올린다: 예전 버전이 남긴 값은 버려진다.
const local = atom({ plugin: 'agent-board', key: 'local' } as const, EMPTY, {
  shape: 'snap-1',
})
const remote = atom({ plugin: 'agent-board', key: 'remote' } as const, EMPTY, {
  shape: 'snap-1',
})
const activity = atom(
  { plugin: 'agent-board', key: 'activity' } as const,
  {} as Record<string, number>,
  { shape: 'activity-1' },
)

type Engine = EngineInterface

const errText = (err: unknown): string =>
  err instanceof Error ? err.message : String(err)

/** 이 세션 서브에이전트: $.agent.list()를 읽는다. 줄이 바뀔 때만 저장해 다시 그린다. */
async function refreshLocal($: Engine): Promise<void> {
  try {
    const [agents, seen] = await Promise.all([$.agent.list(), read($, activity)])
    const rows = localRows(agents, seen)
    await update($, local, (prev): SourceSnapshot =>
      prev.state === 'ok' && sameRows(prev.rows, rows)
        ? prev
        : { state: 'ok', rows, error: null, fetchedAt: Date.now() },
    )
  } catch (err) {
    await update($, local, (prev): SourceSnapshot => ({
      ...prev,
      state: 'error',
      error: `$.agent.list 실패: ${errText(err)}`,
      fetchedAt: Date.now(),
    }))
  }
}

/** 이 세션이 만든 클라우드 세션: claude-code-remote의 list_sessions를 부른다. */
async function refreshRemote($: Engine): Promise<void> {
  const now = Date.now()
  try {
    const result = await $.mcp.call(REMOTE_SERVER, 'list_sessions', {
      children: true,
      limit: 50,
    })
    const parsed = parseRemote(result)
    await update($, remote, (prev): SourceSnapshot =>
      'error' in parsed
        ? { ...prev, state: 'error', error: parsed.error, fetchedAt: now }
        : { state: 'ok', rows: parsed.rows, error: null, fetchedAt: now },
    )
  } catch (err) {
    await update($, remote, (prev): SourceSnapshot => ({
      ...prev,
      state: 'error',
      error: `${REMOTE_SERVER} 연결 실패: ${errText(err)}`,
      fetchedAt: now,
    }))
  }
}

async function touch($: Engine, agentId: string | undefined): Promise<void> {
  if (!agentId) return
  const at = Date.now()
  await update($, activity, map => ({ ...map, [agentId]: at }))
  await refreshLocal($)
}

const STATUS_COLOR: Record<BoardStatus, 'subtle' | 'warning' | 'success' | 'error'> = {
  대기: 'subtle',
  '작업 중': 'warning',
  완료: 'success',
  오류: 'error',
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    await $.command.register({
      name: 'agent-board',
      description: '에이전트 작업 현황 패널을 열고 바로 새로 읽기',
    })
    await $.tool.register({
      name: 'snapshot',
      description:
        'agent-board 대시보드가 지금 들고 있는 데이터(이 세션 서브에이전트, 이 세션이 만든 클라우드 세션)를 JSON으로 돌려준다. 읽기 전용.',
      isReadOnly: true,
      isConcurrencySafe: true,
    })
    void $.ui.open({ id: PANE, title: TITLE })
    await refreshLocal($)
    await refreshRemote($)
    $.clock.every(LOCAL_MS, () => void refreshLocal($))
    $.clock.every(REMOTE_MS, () => void refreshRemote($))

    return started
  })

  on('command.run', { command: 'agent-board' }, async $ => {
    await $.ui.open({ id: PANE, title: TITLE })
    await refreshLocal($)
    await refreshRemote($)

    return { text: '에이전트 현황 패널을 열고 새로 읽었습니다.' }
  })

  on('tool.run', { tool: 'mcp__agent-board__snapshot' }, async $ => {
    const [l, r] = await Promise.all([read($, local), read($, remote)])

    return { result: JSON.stringify({ local: l, remote: r }, null, 2) }
  })

  // 상태가 바뀌는 순간들: 그때마다 활동 시각을 적고 목록을 다시 읽는다.
  on('agent.spawn', async ($, e, next) => {
    const spawned = await next(e)
    if ('agentId' in spawned) await touch($, spawned.agentId)

    return spawned
  })

  on('agent.report', async ($, e, next) => {
    const reported = await next(e)
    await touch($, e.agentId)

    return reported
  })

  on('tool.call', async ($, e, next) => {
    if (e.agentId) await touch($, e.agentId)

    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    const done = await next(e)
    if (e.agentId) await touch($, e.agentId)

    return done
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    const [l, r] = await Promise.all([read($, local), read($, remote)])
    const width = Math.max(24, (e.props?.bodyColumns ?? 60) - 4)

    const row = (a: BoardRow) => (
      <Box flexDirection="column" marginBottom={1}>
        <Text>
          <Text color={a.status ? STATUS_COLOR[a.status] : 'subtle'} bold>
            {a.status ?? (a.rawStatus ? `알 수 없음(${a.rawStatus})` : '데이터 없음')}
          </Text>
          {'  '}
          <Text bold>{clip(a.name ?? '데이터 없음', width - 10)}</Text>
        </Text>
        <Text dimColor>역할  {a.role ?? '데이터 없음'}</Text>
        <Text dimColor>작업  {clip(a.task ?? '데이터 없음', width - 6)}</Text>
        <Text dimColor>활동  {formatTime(a.lastActivity)}</Text>
      </Box>
    )

    const section = (label: string, s: SourceSnapshot, empty: string) => (
      <Box flexDirection="column" marginBottom={1}>
        <Text>
          <Text bold>{label}</Text>
          <Text dimColor>{`  ${s.fetchedAt ? `읽음 ${formatTime(s.fetchedAt)}` : ''}`}</Text>
        </Text>
        {s.state === 'error' && <Text color="error">오류: {clip(s.error ?? '알 수 없는 오류', width)}</Text>}
        {s.state === 'none' && <Text dimColor>데이터 없음 (아직 읽지 못함)</Text>}
        {s.state === 'ok' && s.rows.length === 0 && <Text dimColor>데이터 없음 ({empty})</Text>}
        {s.rows.map(row)}
      </Box>
    )

    return (
      <Box flexDirection="column" paddingX={1}>
        {section('이 세션의 서브에이전트', l, '실행 중이거나 남아 있는 서브에이전트 없음')}
        {section('이 세션이 만든 클라우드 세션', r, '이 세션이 만든 세션 없음')}
      </Box>
    )
  })
}
