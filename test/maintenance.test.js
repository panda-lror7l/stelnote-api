import test from "node:test";
import assert from "node:assert/strict";

import worker from "../src/index.js";
import {
  DEFAULT_MAINTENANCE_MESSAGE,
  MAINTENANCE_BINDING_URL,
  loadMaintenance,
  sanitizeMaintenance,
  unavailableMaintenance,
} from "../src/lib/maintenance.js";
import { stubResponse } from "./helpers.js";

const ORIGIN = "https://stelnote-api.stelnote.workers.dev";

function relayResponse(maintenance, { ok = true, status = 200 } = {}) {
  return stubResponse({ ok, maintenance }, { ok: status >= 200 && status < 300, status });
}

test("sanitizeMaintenance — 정상·조회 실패를 그대로 옮긴다", () => {
  assert.deepEqual(sanitizeMaintenance({ active: false, source: "ok" }), { active: false, source: "ok" });
  assert.deepEqual(sanitizeMaintenance({ active: false, source: "unavailable" }), {
    active: false,
    source: "unavailable",
  });
  assert.deepEqual(sanitizeMaintenance(null), unavailableMaintenance());
  assert.deepEqual(sanitizeMaintenance("{broken"), unavailableMaintenance());
  assert.deepEqual(sanitizeMaintenance([]), unavailableMaintenance());
});

test("sanitizeMaintenance — 점검 중이면 공개 범위(all·stelnote·clip)만 싣고 모르는 범위는 버린다", () => {
  const out = sanitizeMaintenance({
    active: true,
    source: "ok",
    message: "  공지 기능을   점검 중이에요  ",
    updatedAt: 1700000000000.9,
    secret: "should-be-dropped",
    bots: {
      all: { 제보: { message: "전체 봇 제보 점검", since: 100.5 } },
      stelnote: { "봇 공지받기": { message: "", since: "x" } },
      clip: { 하이라이트: { message: "클립 하이라이트 점검", since: 300 } },
      internal: { 비공개기능: { message: "공개 범위 밖 점검", since: 400 } },
      extra: { 비공개기능2: { message: "모르는 범위 점검", since: 500 } },
    },
  });
  assert.equal(out.active, true);
  assert.equal(out.source, "ok");
  assert.equal(out.message, "공지 기능을 점검 중이에요");
  assert.equal(out.updatedAt, 1700000000000);
  assert.deepEqual(Object.keys(out.bots), ["all", "stelnote", "clip"]);
  assert.deepEqual(out.bots.all, { 제보: { message: "전체 봇 제보 점검", since: 100 } });
  assert.deepEqual(out.bots.stelnote, { "봇 공지받기": { message: DEFAULT_MAINTENANCE_MESSAGE, since: 0 } });
  assert.deepEqual(out.bots.clip, { 하이라이트: { message: "클립 하이라이트 점검", since: 300 } });
  const text = JSON.stringify(out);
  assert.equal(text.includes("internal"), false);
  assert.equal(text.includes("extra"), false);
  assert.equal(text.includes("비공개기능"), false);
  assert.equal(text.includes("공개 범위 밖 점검"), false);
  assert.equal(text.includes("should-be-dropped"), false);
});

test("sanitizeMaintenance — active:true 인데 항목이 없으면 메시지만 두고, 길이는 잘라낸다", () => {
  const bare = sanitizeMaintenance({ active: true, message: "잠시 점검 중이에요" });
  assert.equal(bare.active, true);
  assert.equal(bare.bots, undefined);
  assert.equal(bare.message, "잠시 점검 중이에요");

  const long = sanitizeMaintenance({ active: true, message: "가".repeat(500), bots: { all: { ["나".repeat(100)]: { message: "다".repeat(500) } } } });
  assert.equal(long.message.length, 200);
  const [name] = Object.keys(long.bots.all);
  assert.equal(name.length, 40);
  assert.equal(long.bots.all[name].message.length, 200);
});

test("loadMaintenance — 서비스 바인딩(STELNOTE_BOT)을 먼저 쓰고, 없으면 MAINTENANCE_URL 로 부른다", async () => {
  const seen = [];
  const binding = {
    async fetch(url, init) {
      seen.push({ url: String(url), init });
      return relayResponse({ active: true, source: "ok", message: "공지 점검", bots: { all: {}, stelnote: { 공지: { message: "공지 점검", since: 10 } }, clip: {} } });
    },
  };
  const m = await loadMaintenance({ env: { STELNOTE_BOT: binding, MAINTENANCE_URL: "https://should-not-be-used.test/api/maintenance" } });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].url, MAINTENANCE_BINDING_URL);
  assert.equal(seen[0].url, "https://stelnote-bot/api/maintenance");
  assert.equal(m.active, true);
  assert.equal(m.bots.stelnote["공지"].message, "공지 점검");

  const urls = [];
  const fetchImpl = async (url) => {
    urls.push(String(url));
    return relayResponse({ active: false, source: "ok" });
  };
  const plain = await loadMaintenance({ env: { MAINTENANCE_URL: "https://custom.test/api/maintenance" }, fetchImpl });
  assert.deepEqual(urls, ["https://custom.test/api/maintenance"]);
  assert.deepEqual(plain, { active: false, source: "ok" });
});

test("loadMaintenance — 실패·시간 초과·이상한 응답은 점검 아님(fail-open, active:false)", async () => {
  const down = { active: false, source: "unavailable" };
  const run = (fetchImpl, timeoutMs) => loadMaintenance({ env: { MAINTENANCE_URL: "https://custom.test/api/maintenance" }, fetchImpl, timeoutMs });

  assert.deepEqual(await run(async () => relayResponse({}, { status: 500 })), down);
  assert.deepEqual(await run(async () => relayResponse({ active: true, message: "점검" }, { ok: false })), down);
  assert.deepEqual(await run(async () => { throw new Error("network down"); }), down);
  assert.deepEqual(await run(async () => ({ ok: true, status: 200, async json() { throw new Error("bad json"); } })), down);
  assert.deepEqual(await run(async () => stubResponse({ ok: false, maintenance: { active: true, message: "x" } })), down);
  assert.deepEqual(await run(async () => stubResponse(null)), down);

  const hanging = async (url, init) =>
    new Promise((_, reject) => {
      init.signal.addEventListener("abort", () => reject(init.signal.reason || new Error("aborted")));
    });
  assert.deepEqual(await run(hanging, 15), down);
});

async function callIndex(env) {
  const request = new Request(`${ORIGIN}/api`);
  return worker.fetch(request, env, { waitUntil() {} });
}

test("/api 색인 — maintenance 필드에 공개 범위 점검 상태가 실리고, 공개 범위 밖 잠금은 빠진다", async () => {
  const env = {
    STELNOTE_BOT: {
      fetch: async () =>
        relayResponse({
          active: true,
          source: "ok",
          message: "공지 기능을 점검 중이에요",
          bots: {
            all: { 공지: { message: "공지 기능을 점검 중이에요", since: 100 } },
            stelnote: { "봇 공지받기": { message: "지금은 봇 공지 설정을 점검 중이에요", since: 200 } },
            clip: { 하이라이트: { message: "하이라이트 점검 중이에요", since: 300 } },
            internal: { 비공개기능: { message: "공개 범위 밖 점검", since: 400 } },
          },
          updatedAt: 400,
        }),
    },
  };
  const response = await callIndex(env);
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.ok, true);
  assert.equal(data.name, "StelNote Fan API");
  assert.equal(data.members, 15);
  assert.equal(data.endpoints.length, 6, "기존 색인 응답은 그대로");
  assert.equal(data.maintenance.active, true);
  assert.equal(data.maintenance.message, "공지 기능을 점검 중이에요");
  assert.deepEqual(Object.keys(data.maintenance.bots), ["all", "stelnote", "clip"]);
  assert.equal(data.maintenance.bots.all["공지"].since, 100);
  assert.equal(data.maintenance.bots.stelnote["봇 공지받기"].message, "지금은 봇 공지 설정을 점검 중이에요");
  assert.equal(data.maintenance.bots.clip["하이라이트"].message, "하이라이트 점검 중이에요");
  const text = JSON.stringify(data.maintenance);
  assert.equal(text.includes("internal"), false);
  assert.equal(text.includes("비공개기능"), false);
  assert.equal(text.includes("공개 범위 밖 점검"), false);
});

test("/api 색인 — 조회가 실패해도 200 을 유지하고 가짜 점검을 띄우지 않는다", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error("relay down");
  };
  try {
    const response = await callIndex({});
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(data.ok, true);
    assert.equal(data.version, "1.0.0");
    assert.deepEqual(data.maintenance, { active: false, source: "unavailable" });
    assert.equal(data.maintenance.active, false);
    assert.equal(data.maintenance.bots, undefined);
  } finally {
    globalThis.fetch = original;
  }
});

test("/api 색인 — 정상 상태는 active:false, source:ok", async () => {
  const env = { STELNOTE_BOT: { fetch: async () => relayResponse({ active: false, source: "ok" }) } };
  const data = await (await callIndex(env)).json();
  assert.deepEqual(data.maintenance, { active: false, source: "ok" });
});
