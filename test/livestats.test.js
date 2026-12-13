import test from "node:test";
import assert from "node:assert/strict";

import worker from "../src/index.js";
import { normalizeLiveStats, selectMember } from "../src/lib/livestats.js";
import { stubResponse } from "./helpers.js";

const ORIGIN = "https://stelnote-api.stelnote.workers.dev";
const INTERNAL = "http://10.0.0.5:7042";
const ENV = { CLIP_BOT_STATS_URL: INTERNAL };

function upstream({ members = [], monitored = 15, updatedAt = "2026-12-14T12:00:10.000Z" } = {}) {
  return { ok: true, updatedAt, monitored, liveCount: members.length, windowSec: 10, sampleSec: 60, members };
}

function tabi(overrides = {}) {
  return {
    member: "tabi",
    name: "아라하시 타비",
    color: "#a9e5ff",
    title: "명조 공방 같이 보기 !",
    category: "talk",
    viewers: 3378,
    chatPerMin: 74,
    baselinePerMin: 31,
    ratio: 2.4,
    laughShare: 0.41,
    donations: 1,
    donationAmount: 0,
    peaks: 2,
    fireIndex: 62,
    sampleSec: 60,
    windows: 6,
    startedAt: "2026-12-14T11:00:00.000Z",
    durationMin: 60,
    url: "https://chzzk.naver.com/live/a6c4ddb09cdb160478996007bff35296",
    ...overrides,
  };
}

function nana(overrides = {}) {
  return {
    member: "nana",
    name: "하나코 나나",
    title: "극악무도한 뭐시기",
    viewers: 4015,
    chatPerMin: 20,
    baselinePerMin: 25,
    ratio: 0.8,
    laughShare: 0.12,
    donations: 0,
    peaks: 0,
    fireIndex: 18,
    sampleSec: 60,
    windows: 6,
    startedAt: "2026-12-14T10:00:00.000Z",
    durationMin: 120,
    ...overrides,
  };
}

async function call(path, { env = ENV } = {}) {
  return worker.fetch(new Request(ORIGIN + path), env, { waitUntil() {} });
}

function withFetch(handler) {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push(String(url));
    return handler(String(url), init);
  };
  return {
    calls,
    restore() {
      globalThis.fetch = original;
    },
  };
}

test("생방 두 명의 화력을 화력 지수 순으로", async () => {
  const stub = withFetch(() => stubResponse(upstream({ members: [nana(), tabi()] })));
  try {
    const response = await call("/api/live/chat-stats");
    assert.equal(response.status, 200);
    const data = await response.json();

    assert.equal(data.ok, true);
    assert.equal(data.liveCount, 2);
    assert.equal(data.monitored, 15);
    assert.equal(data.updatedAt, "2026-12-14T12:00:10.000Z");
    assert.equal(data.windowSec, 10);
    assert.equal(data.sampleSec, 60);
    assert.equal(data.members.length, 2);
    assert.equal(data.members[0].memberId, "tabi", "화력 지수가 높은 쪽이 먼저");
    assert.equal(data.members[1].memberId, "nana");
    assert.equal(data.summary.liveCount, 2);
    assert.equal(data.summary.totalChatPerMin, 94);
    assert.deepEqual(data.summary.hottest, { memberId: "tabi", memberName: "아라하시 타비", fireIndex: 62 });

    const row = data.members[0];
    assert.equal(row.memberName, "아라하시 타비");
    assert.equal(row.color, "#a9e5ff");
    assert.equal(row.title, "명조 공방 같이 보기 !");
    assert.equal(row.category, "talk");
    assert.equal(row.viewers, 3378);
    assert.equal(row.chatPerMin, 74);
    assert.equal(row.baselinePerMin, 31);
    assert.equal(row.ratio, 2.4);
    assert.equal(row.laughShare, 0.41);
    assert.equal(row.fireIndex, 62);
    assert.equal(row.startedAt, "2026-12-14T11:00:00.000Z");
    assert.equal(row.chzzkUrl, "https://chzzk.naver.com/live/a6c4ddb09cdb160478996007bff35296");

    assert.equal(stub.calls.length, 1, "한 번만 불러온다");
    assert.match(stub.calls[0], /\/live-stats$/);
    assert.doesNotMatch(JSON.stringify(data), /10\.0\.0\.5|7042/, "내부 주소는 응답에 없어야 한다");
  } finally {
    stub.restore();
  }
});

test("아무도 방송 중이 아니면 0과 빈 목록", async () => {
  const stub = withFetch(() => stubResponse(upstream({ members: [] })));
  try {
    const response = await call("/api/live/chat-stats");
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(data.ok, true);
    assert.equal(data.liveCount, 0);
    assert.deepEqual(data.members, []);
    assert.equal(data.monitored, 15);
    assert.equal(data.updatedAt, "2026-12-14T12:00:10.000Z");
    assert.deepEqual(data.summary, { liveCount: 0, totalChatPerMin: 0, hottest: null });
  } finally {
    stub.restore();
  }
});

test("member 로 한 명만 고르고, 모르는 멤버는 400", async () => {
  const stub = withFetch(() => stubResponse(upstream({ members: [tabi(), nana()] })));
  try {
    const one = await (await call("/api/live/chat-stats?member=tabi")).json();
    assert.equal(one.member, "tabi");
    assert.equal(one.liveCount, 1);
    assert.equal(one.members.length, 1);
    assert.equal(one.members[0].memberId, "tabi");
    assert.equal(one.monitored, 15, "전체 감시 인원은 그대로");

    const off = await (await call("/api/live/chat-stats?member=hina")).json();
    assert.equal(off.liveCount, 0);
    assert.deepEqual(off.members, []);

    const unknown = await call("/api/live/chat-stats?member=nobody");
    assert.equal(unknown.status, 400);
    assert.equal((await unknown.json()).error.code, "unknown_member");
  } finally {
    stub.restore();
  }
});

test("클립봇이 응답하지 않으면 502, 내부 주소는 숨긴다", async () => {
  const stub = withFetch(() => {
    throw new Error(`upstream 502 ${INTERNAL}/live-stats`);
  });
  try {
    const response = await call("/api/live/chat-stats");
    assert.equal(response.status, 502);
    const text = await response.text();
    assert.doesNotMatch(text, /10\.0\.0\.5|7042/);
    const data = JSON.parse(text);
    assert.equal(data.ok, false);
    assert.equal(data.error.code, "live_stats_unavailable");
  } finally {
    stub.restore();
  }
});

test("주소가 설정되지 않았으면 503", async () => {
  const response = await call("/api/live/chat-stats", { env: {} });
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error.code, "live_stats_unavailable");
});

test("첫 주소가 막히면 두 번째 주소로 한 번 더 시도한다", async () => {
  const stub = withFetch((url) => {
    if (url.startsWith(INTERNAL)) throw new Error("error code: 1003");
    return stubResponse(upstream({ members: [tabi()] }));
  });
  try {
    const response = await call("/api/live/chat-stats", {
      env: { CLIP_BOT_STATS_URL: INTERNAL, CLIP_BOT_STATS_URL_ALT: "http://fallback.example:7042" },
    });
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(data.liveCount, 1);
    assert.equal(stub.calls.length, 2);
    assert.match(stub.calls[1], /^http:\/\/fallback\.example:7042\/live-stats$/);
  } finally {
    stub.restore();
  }
});

test("이상한 값도 숫자와 null 로 다듬는다", () => {
  const data = normalizeLiveStats({
    updatedAt: "어제",
    monitored: "15",
    members: [
      { member: "tabi", name: "아라하시 타비", chatPerMin: "74", ratio: "2.44", laughShare: 1.7, fireIndex: 130, viewers: -3 },
      { member: "누구", title: "이름 없는 방송", fireIndex: null },
      null,
      { nonsense: true },
    ],
  });

  assert.equal(data.ok, true);
  assert.equal(data.members.length, 2, "멤버도 제목도 없는 줄은 버린다");
  const row = data.members[0];
  assert.equal(row.chatPerMin, 74);
  assert.equal(row.ratio, 2.4);
  assert.equal(row.laughShare, 1, "0~1 로 자른다");
  assert.equal(row.fireIndex, 100);
  assert.equal(row.viewers, -3);
  assert.ok(Number.isFinite(Date.parse(data.updatedAt)), "읽을 수 없는 updatedAt 은 지금 시각");
});

test("selectMember 는 빈 값을 그대로 돌려준다", () => {
  const base = normalizeLiveStats({ members: [tabi()] });
  assert.equal(selectMember(base, null), base);
  const only = selectMember(base, "hina");
  assert.equal(only.liveCount, 0);
  assert.equal(only.summary.hottest, null);
});
