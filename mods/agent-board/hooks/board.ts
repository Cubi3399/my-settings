import type { AgentInfo, McpToolResult } from 'claude-code'

import type { BoardRow, BoardStatus, SourceSnapshot } from '../types'

export const EMPTY: SourceSnapshot = {
  state: 'none',
  rows: [],
  error: null,
  fetchedAt: null,
}

/** 이 세션 서브에이전트의 상태(AgentStatus)를 대시보드 네 상태로 옮긴다. */
export function localStatus(status: string): BoardStatus | null {
  switch (status) {
    case 'pending':
    case 'waiting':
    case 'idle':
      return '대기'
    case 'running':
      return '작업 중'
    case 'completed':
      return '완료'
    case 'failed':
    case 'killed':
      return '오류'
    default:
      return null
  }
}

/** 클라우드 세션의 status_bucket을 대시보드 네 상태로 옮긴다. */
export function remoteStatus(bucket: string): BoardStatus | null {
  switch (bucket.replace(/^SESSION_STATUS_BUCKET_/, '')) {
    case 'WORKING':
      return '작업 중'
    case 'BLOCKED':
    case 'REVIEW_READY':
      return '대기'
    case 'COMPLETED':
      return '완료'
    case 'FAILED':
      return '오류'
    default:
      return null
  }
}

const text = (v: unknown): string | null =>
  typeof v === 'string' && v.trim() !== '' ? v.trim() : null

/** $.agent.list()의 결과와 기록해 둔 활동 시각으로 줄을 만든다. */
export function localRows(
  agents: readonly AgentInfo[],
  activity: Record<string, number>,
): BoardRow[] {
  return agents.map(a => {
    const seen = activity[a.id]
    const last = Math.max(a.startTime || 0, seen || 0)

    return {
      id: a.id,
      name: text(a.name) ?? text(a.description),
      role: text(a.type),
      task: text(a.label),
      status: localStatus(a.status),
      rawStatus: a.status,
      lastActivity: last > 0 ? last : null,
    }
  })
}

type RemoteSession = {
  id?: unknown
  title?: unknown
  tags?: unknown
  status_bucket?: unknown
  updated_at?: unknown
  post_turn_summary?: { recent_action?: unknown; status_detail?: unknown }
}

/** 역할: 'role:' 태그가 있으면 그 값, 없으면 '데이터 없음'(null). */
function roleOf(tags: unknown): string | null {
  if (!Array.isArray(tags)) return null
  const tag = tags.find(t => typeof t === 'string' && t.startsWith('role:'))

  return typeof tag === 'string' ? text(tag.slice(5)) : null
}

/**
 * list_sessions의 MCP 결과를 줄로 옮긴다. 실패면 { error }.
 * 결과 본문은 안내문으로 감싸여 올 수 있어, 첫 '{'부터 마지막 '}'까지를 JSON으로 읽는다.
 */
export function parseRemote(
  result: McpToolResult,
): { rows: BoardRow[] } | { error: string } {
  const body = result.content
    .map(block => ('text' in block && typeof block.text === 'string' ? block.text : ''))
    .join('\n')
  if (result.isError) return { error: text(body) ?? 'list_sessions 호출 실패' }

  const start = body.indexOf('{')
  const end = body.lastIndexOf('}')
  if (start < 0 || end <= start) return { error: '응답에서 JSON을 찾지 못함' }

  let parsed: unknown
  try {
    parsed = JSON.parse(body.slice(start, end + 1))
  } catch {
    return { error: '응답 JSON을 읽지 못함' }
  }

  const root = (parsed as { ccr?: unknown }).ccr ?? parsed
  const list = (root as { data?: unknown }).data
  if (list === undefined) return { rows: [] }
  if (!Array.isArray(list)) return { error: '응답 형식이 예상과 다름(data가 목록이 아님)' }

  return {
    rows: (list as RemoteSession[]).map(s => {
      const bucket = text(s.status_bucket)
      const updated = text(s.updated_at)
      const ms = updated ? Date.parse(updated) : NaN

      return {
        id: text(s.id) ?? '?',
        name: text(s.title),
        role: roleOf(s.tags),
        task:
          text(s.post_turn_summary?.status_detail) ??
          text(s.post_turn_summary?.recent_action),
        status: bucket ? remoteStatus(bucket) : null,
        rawStatus: bucket,
        lastActivity: Number.isFinite(ms) ? ms : null,
      }
    }),
  }
}

export function formatTime(ms: number | null): string {
  if (ms === null) return '데이터 없음'
  const iso = new Date(ms).toISOString()

  return `${iso.slice(5, 10)} ${iso.slice(11, 19)} UTC`
}

export function clip(s: string, max: number): string {
  const one = s.replace(/\s+/g, ' ')

  return one.length > max ? `${one.slice(0, Math.max(1, max - 1))}…` : one
}

export const sameRows = (a: BoardRow[], b: BoardRow[]): boolean =>
  JSON.stringify(a) === JSON.stringify(b)
