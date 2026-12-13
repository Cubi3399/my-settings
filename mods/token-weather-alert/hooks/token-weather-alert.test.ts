// 테스트 전용 모의 사용량. 실제 세션 값이 아니다.
import { expect, test } from 'claude-code/testing'

const WINDOW = 200_000

function engine(on: any, usage: { percent: number }) {
  const toasts: string[] = []
  on('tool.register', () => ({ value: { tool: 'mcp__token-weather-alert__reading' } }))
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('turn.complete', () => ({ text: '' }))
  on('session.usage', () => ({
    value: { context: { tokens: usage.percent * WINDOW / 100, window: WINDOW, percent: usage.percent } },
  }))
  on('ui.toast', (_: unknown, e: { text: string }) => {
    toasts.push(e.text)
    return { value: undefined }
  })
  on('ui.invalidate', () => ({ value: undefined }))
  return toasts
}

async function draw($: any, surface: "terminal" | "desktop") {
  const ui = await $.ui.mount({ plugin: 'token-weather-alert', component: 'AbovePrompt', surface, props: {} })
  const warning = await ui.find({ type: 'Text', text: /컨텍스트 80% 이상 사용 중/ })
  const percent = await ui.find({ type: 'Text', text: /% of context/ })
  await ui.unmount()
  return { warning, percent: percent?.text }
}

test('79%에서는 경고가 없고 80%부터 경고 줄과 토스트가 나온다', async ($, on) => {
  const usage = { percent: 79 }
  const toasts = engine(on, usage)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  for (const surface of ["terminal", "desktop"] as const) {
    const at79 = await draw($, surface)
    expect(at79.percent).toContain('79% of context')
    expect(at79.warning).toBeFalsy()
  }
  expect(toasts.length).toBe(0)

  usage.percent = 80
  await $.turn.complete({ answer: '', reason: 'answer' })
  for (const surface of ["terminal", "desktop"] as const) {
    const at80 = await draw($, surface)
    expect(at80.percent).toContain('80% of context')
    expect(at80.warning).toBeTruthy()
  }
  expect(toasts.length).toBe(1)
})

test('80% 이상에 머무르면 토스트는 한 번뿐이고, 아래로 내려갔다 다시 넘으면 또 뜬다', async ($, on) => {
  const usage = { percent: 81 }
  const toasts = engine(on, usage)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  expect(toasts.length).toBe(1)

  usage.percent = 85
  await $.turn.complete({ answer: '', reason: 'answer' })
  expect(toasts.length).toBe(1)
  expect((await draw($, 'desktop')).warning).toBeTruthy()

  usage.percent = 70
  await $.turn.complete({ answer: '', reason: 'answer' })
  expect((await draw($, 'desktop')).warning).toBeFalsy()

  usage.percent = 90
  await $.turn.complete({ answer: '', reason: 'answer' })
  expect(toasts.length).toBe(2)
})

test('턴이 끝날 때마다 측정값이 쌓이고 reading 도구가 그대로 돌려준다', async ($, on) => {
  const usage = { percent: 10 }
  engine(on, usage)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  usage.percent = 12
  await $.turn.complete({ answer: '', reason: 'answer' })
  usage.percent = 15
  await $.turn.complete({ answer: '', reason: 'answer' })

  const out = await $.tool.call({ tool: 'mcp__token-weather-alert__reading' })
  const data = JSON.parse(out.result)
  expect(data.readings.map((r: { percent: number }) => r.percent)).toEqual([10, 12, 15])
  expect(data.isWarning).toBe(false)
  expect((await draw($, 'desktop')).percent).toContain('15% of context')
})
