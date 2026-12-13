// Copyright 2026 Anthropic PBC
// SPDX-License-Identifier: Apache-2.0
//
// Token Weather Alert: Token Weather 예제(Claude Code DevRel)의 수정본.
// 원본에서 바뀐 점
//   1. 컨텍스트 사용량이 WARN_AT(80%) 이상이면 띠 아래에 경고 줄을 하나 더 그린다.
//   2. 80% 선을 아래에서 위로 넘는 순간 한 번 토스트를 띄운다(아래로 내려가면 다시 무장).
//   3. 읽기 전용 도구 `reading`: 지금 들고 있는 측정값을 JSON으로 돌려준다(작동 확인용).
//   4. 측정값마다 측정 시각(at)을 남긴다.
//
// turn.complete: after each main-loop turn, read the context window's fill
// from $.session.usage() (the same figures the status line shows) and keep
// the last HISTORY readings.
// session.start: take a first reading, so the band shows before any turn.
// ui.render (AbovePrompt): icon, forecast word, percent, tokens used of the
// window, a block-character chart of the recent turns, and at WARN_AT or
// above a warning line.
//
// The host reads on(...) and $.noun.method(...) from source, so they are
// spelled literally, and helpers that take $ are top-level functions.

const HISTORY = 12;
const BARS = "▁▂▃▄▅▆▇█";
export const WARN_AT = 80;
export const WARNING_TEXT = `⚠ 컨텍스트 ${WARN_AT}% 이상 사용 중: 작업을 정리하거나 /compact로 요약할 시점입니다`;

// Forecast bands, by percent of the window used.
const FORECAST = [
// Single-width text symbols, not emoji: they line up in every terminal font.
  { upTo: 25, icon: "☀", word: "Clear", color: "yellow" },
  { upTo: 50, icon: "☁", word: "Cloudy", color: "cyan" },
  { upTo: 75, icon: "☂", word: "Showers", color: "blue" },
  { upTo: 90, icon: "☇", word: "Storm", color: "magenta" },
  { upTo: Infinity, icon: "↯", word: "Compact soon", color: "red" },
];

// Readings: { tokens, window, percent, at }, oldest first.
let readings = [];
// 80% 토스트를 이미 띄웠는지. 80% 아래로 내려가면 false로 돌아간다.
let warned = false;

export function register(on) {
  on("session.start", async ($, e, next) => {
    const result = await next(e);
    readings = [];
    warned = false;
    await $.tool.register({
      name: "reading",
      description:
        "token-weather-alert가 지금 들고 있는 컨텍스트 측정값(최근 턴들), 경고 기준, 경고 여부를 JSON으로 돌려준다. 읽기 전용.",
      isReadOnly: true,
      isConcurrencySafe: true,
    });
    await takeReading($);
    return result;
  });

  on("turn.complete", async ($, e, next) => {
    const result = await next(e);
    if (e.agentId) {
      return result;
    }
    await takeReading($);
    return result;
  });

  on("tool.run", { tool: "mcp__token-weather-alert__reading" }, () => {
    const now = readings[readings.length - 1];
    return {
      result: JSON.stringify(
        {
          warnAt: WARN_AT,
          isWarning: Boolean(now && now.percent >= WARN_AT),
          readings,
        },
        null,
        2,
      ),
    };
  });

  on("ui.render", { component: "AbovePrompt" }, ($, e, next) => {
    if (e.hasSurvey || readings.length === 0) {
      return next(e);
    }
    const { Box, Text } = $.ui.resolve(e);
    return band(Box, Text, e.bodyColumns ?? 80);
  });
}

async function takeReading($) {
  try {
    const { context } = await $.session.usage();
    if (!context || !context.window) {
      return;
    }
    const tokens = context.tokens ?? 0;
    const percent = Math.round(context.percent ?? (tokens / context.window) * 100);
    // The session.start reading is 0 before any response; drop it once real readings arrive.
    readings = readings.filter((r) => r.tokens > 0);
    readings.push({ tokens, window: context.window, percent, at: Date.now() });
    if (readings.length > HISTORY) {
      readings = readings.slice(-HISTORY);
    }
    if (percent >= WARN_AT && !warned) {
      warned = true;
      $.ui.toast(WARNING_TEXT, { timeoutMs: 8000 });
    } else if (percent < WARN_AT) {
      warned = false;
    }
    $.ui.invalidate("ui.render");
  } catch {
    // No reading this turn; the band keeps the last one.
  }
}

function band(Box, Text, columns) {
  const now = readings[readings.length - 1];
  const f = forecastFor(now.percent);
  const trend = trendWord();
  const parts = [
    Text({ color: f.color, bold: true, children: `${f.icon}  ${f.word}` }),
    Text({ children: `  ${now.percent}% of context` }),
    Text({ dimColor: true, children: `  ${short(now.tokens)} / ${short(now.window)}` }),
  ];
  if (columns >= 60) {
    parts.push(Text({ dimColor: true, children: "   last turns " }));
    parts.push(Text({ color: f.color, children: chart() }));
    if (trend) {
      parts.push(Text({ dimColor: true, children: `  ${trend}` }));
    }
  }
  const row = Box({ flexDirection: "row", paddingX: 1, children: parts });
  if (now.percent < WARN_AT) {
    return row;
  }
  return Box({
    flexDirection: "column",
    children: [
      row,
      Box({
        paddingX: 1,
        children: [Text({ color: "red", bold: true, children: WARNING_TEXT })],
      }),
    ],
  });
}

function forecastFor(percent) {
  return FORECAST.find((band) => percent < band.upTo) ?? FORECAST[FORECAST.length - 1];
}

// Bars scale to the busiest reading shown, so growth shows at any fill level.
function chart() {
  const top = Math.max(...readings.map((r) => r.tokens), 1);
  const bars = readings.map((r) => BARS[Math.min(BARS.length - 1, Math.floor((r.tokens / top) * (BARS.length - 1)))]);
  return bars.join("");
}

function trendWord() {
  if (readings.length < 2) {
    return "";
  }
  const delta = readings[readings.length - 1].tokens - readings[readings.length - 2].tokens;
  if (delta > 0) return `▲ +${short(delta)} last turn`;
  if (delta < 0) return `▼ ${short(-delta)} last turn`;
  return "steady";
}

function short(n) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n % 1_000_000 === 0 ? 0 : 1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(n % 1_000 === 0 ? 0 : 1)}k`;
  return String(n);
}
