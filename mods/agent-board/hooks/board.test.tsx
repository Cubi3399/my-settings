// 테스트 전용 가짜 데이터. 이 파일 밖(실제 대시보드)에서는 쓰지 않는다.
import { expect, mock, test } from 'claude-code/testing'
import type { AgentInfo } from 'claude-code'

const PANE = {
  plugin: 'agent-board',
  component: 'Pane',
  requestId: 'agent-board',
  props: {
    title: '에이전트 현황',
    isFocused: false,
    bodyColumns: 60,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 30 },
    view: {},
  },
} as const

const fakeAgent = (status: AgentInfo['status']): AgentInfo =>
  ({
    id: 'test-agent-1',
    description: 'TEST 에이전트',
    type: 'Explore',
    status,
    kind: 'local_agent',
    taskStatus: 'running',
    label: 'TEST 작업',
    startTime: Date.UTC(2026, 0, 1, 0, 0, 0),
    cwd: '/',
    tokenCount: 0,
  }) as AgentInfo

const emptyRemote = {
  value: { content: [{ type: 'text', text: '{"ccr":{"data":[]}}' }], isError: false },
}

function engine(on: Parameters<typeof mock.clock>[0]) {
  on('command.register', () => ({ value: { command: 'agent-board' } }))
  on('tool.register', () => ({ value: { tool: 'mcp__agent-board__snapshot' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
}

test('상태 변경: 대기 → 작업 중 → 완료가 화면에 차례로 반영된다', async ($, on) => {
  const clock = mock.clock(on)
  engine(on)
  let status: AgentInfo['status'] = 'pending'
  on('agent.list', () => ({ value: [fakeAgent(status)] }))
  on('mcp.call', () => emptyRemote)

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  for (const [next, label] of [
    ['pending', '대기'],
    ['running', '작업 중'],
    ['completed', '완료'],
  ] as const) {
    status = next
    await clock.advance(5_000)
    for (const surface of ['terminal', 'desktop'] as const) {
      const ui = await $.ui.mount({ ...PANE, surface })
      expect((await ui.find({ type: 'Text', text: new RegExp(`^${label}$`) }))?.text).toBe(label)
      expect(await ui.find({ type: 'Text', text: /TEST 작업/ })).toBeTruthy()
      await ui.unmount()
    }
  }
})

test('오류 상태: failed는 오류로 표시된다', async ($, on) => {
  engine(on)
  on('agent.list', () => ({ value: [fakeAgent('failed')] }))
  on('mcp.call', () => emptyRemote)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /^오류$/ }))?.text).toBe('오류')
  await ui.unmount()
})

test('데이터가 없으면 데이터 없음으로 표시하고 가짜 줄을 만들지 않는다', async ($, on) => {
  engine(on)
  on('agent.list', () => ({ value: [] }))
  on('mcp.call', () => emptyRemote)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /데이터 없음 \(실행 중이거나/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /데이터 없음 \(이 세션이 만든 세션 없음\)/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /^(대기|작업 중|완료|오류)$/ })).toBeFalsy()
  await ui.unmount()
})

test('클라우드 세션 읽기에 실패하면 오류 문구를 표시한다', async ($, on) => {
  engine(on)
  on('agent.list', () => ({ value: [] }))
  on('mcp.call', () => ({
    value: { content: [{ type: 'text', text: 'server not connected' }], isError: true },
  }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /오류: server not connected/ })).toBeTruthy()
  await ui.unmount()
})

test('클라우드 세션 응답을 역할·작업·상태·시각으로 옮긴다', async ($, on) => {
  engine(on)
  on('agent.list', () => ({ value: [] }))
  on('mcp.call', () => ({
    value: {
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            ccr: {
              data: [
                {
                  id: 'session_TEST',
                  title: 'TEST 세션',
                  tags: ['role:제작'],
                  status_bucket: 'SESSION_STATUS_BUCKET_WORKING',
                  updated_at: '2026-01-01T00:00:05Z',
                  post_turn_summary: { status_detail: 'TEST 상세' },
                },
              ],
            },
          }),
        },
      ],
      isError: false,
    },
  }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /^작업 중$/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /역할\s+제작/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /작업\s+TEST 상세/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /01-01 00:00:05 UTC/ })).toBeTruthy()
  await ui.unmount()
})
