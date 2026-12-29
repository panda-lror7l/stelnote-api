import assert from "node:assert/strict";
import test from "node:test";
import { stubResponse } from "./helpers.js";
import { xClipsDoc } from "./fixtures/x-clips.js";
import {
  X_CLIPS_URL,
  CLIPS_SOURCE_TTL_SEC,
  clearClipsSourceMemo,
  clipsFromX,
  loadClipsSource,
  mapXClip,
} from "../src/lib/clips.js";

function fakeStore() {
  const entries = new Map();
  return {
    entries,
    async match(key) {
      const hit = entries.get(key.url);
      return hit ? hit.clone() : undefined;
    },
    async put(key, response) {
      entries.set(key.url, response.clone());
    },
  };
}

function fakeFetch(calls, { doc = xClipsDoc, fail = false, status = 200 } = {}) {
  return async (url) => {
    calls.push(String(url));
    if (fail) throw new Error("connect failed https://internal.example/secret");
    if (status !== 200) return { ok: false, status, async json() { return {}; }, async text() { return "boom"; } };
    return stubResponse(doc);
  };
}

test("clipsFromX: 모양 맞추기·잘못된 항목·중복 id 제외", () => {
  clearClipsSourceMemo();
  const clips = clipsFromX(xClipsDoc);
  assert.deepEqual(clips.map((clip) => clip.id), [
    "x-2137365615434412183",
    "x-2137000000000000002",
    "x-2137000000000000003",
    "x-2137000000000000004",
    "x-2137000000000000005",
  ]);
  assert.deepEqual(clips[0], {
    id: "x-2137365615434412183",
    memberIds: ["tabi"],
    title: "#tabiclip 노래방에서 신곡 불러봄",
    url: "https://x.com/fan_one/status/2137365615434412183",
    publishedAt: "2026-12-28T01:50:47.000Z",
  });
  // 본문 해시태그로 합방·콜라보 멤버도 memberIds 에 들어가고, 수집 때 붙은 멤버가 맨 앞입니다.
  assert.deepEqual(clips[1].memberIds, ["mary", "toa", "hiyori"]);
  // 제어 문자·줄바꿈은 한 줄로 다듬고, handle 이 없으면 i/web 주소를 씁니다.
  assert.equal(clips[4].title, "#toaclip_ 그냥 조용한 날");
  assert.equal(clips[4].url, "https://x.com/i/web/status/2137000000000000005");
  assert.equal(clips[3].publishedAt, "2026-12-27T13:00:00.000Z");
  assert.equal(mapXClip(null), null);
  assert.deepEqual(clipsFromX(null), []);
  assert.deepEqual(clipsFromX({ clips: "nope" }), []);
});

test("loadClipsSource: 원본 받기 → 메모 → 캐시 순서로 재사용한다", async () => {
  clearClipsSourceMemo();
  const store = fakeStore();
  const calls = [];
  const fetchImpl = fakeFetch(calls);
  let now = 1_800_000_000_000;

  const first = await loadClipsSource({ store, fetchImpl, now: () => now });
  assert.equal(first.ok, true);
  assert.equal(first.source, "upstream");
  assert.equal(first.clips.length, 5);
  assert.deepEqual(calls, [X_CLIPS_URL]);
  assert.equal(store.entries.size, 1);
  const stored = [...store.entries.values()][0];
  assert.equal(stored.headers.get("x-sn-stored"), String(now));

  now += 1000;
  const memo = await loadClipsSource({ store, fetchImpl, now: () => now });
  assert.equal(memo.source, "memo");
  assert.equal(calls.length, 1);

  clearClipsSourceMemo();
  now += 1000;
  const cache = await loadClipsSource({ store, fetchImpl, now: () => now });
  assert.equal(cache.source, "cache");
  assert.equal(cache.clips.length, 5);
  assert.equal(calls.length, 1);
});

test("loadClipsSource: 원본이 오래됐으면 다시 받고, 실패하면 마지막 수집분을 쓴다", async () => {
  clearClipsSourceMemo();
  const store = fakeStore();
  const calls = [];
  let now = 1_800_000_000_000;
  const okFetch = fakeFetch(calls);
  await loadClipsSource({ store, fetchImpl: okFetch, now: () => now });
  assert.equal(calls.length, 1);

  const staleAt = now + CLIPS_SOURCE_TTL_SEC * 1000 + 1000;
  clearClipsSourceMemo();
  const stale = await loadClipsSource({
    store,
    fetchImpl: fakeFetch(calls, { fail: true }),
    now: () => staleAt,
  });
  assert.equal(stale.ok, true);
  assert.equal(stale.source, "stale");
  assert.equal(stale.clips.length, 5);
  assert.equal(calls.length, 2);

  // 실패 뒤에는 잠시 메모로 재시도를 줄인다.
  const memo = await loadClipsSource({
    store,
    fetchImpl: fakeFetch(calls, { fail: true }),
    now: () => staleAt + 1000,
  });
  assert.equal(memo.source, "memo");
  assert.equal(calls.length, 2);

  // 다시 받으면 새 수집분으로 바꾼다.
  clearClipsSourceMemo();
  const freshAt = now + CLIPS_SOURCE_TTL_SEC * 1000 + 60_000;
  const oneClip = {
    ...xClipsDoc,
    clips: [{ ...xClipsDoc.clips[0], id: "2137999999999999999", text: "#tabiclip 새 클립" }],
  };
  const fresh = await loadClipsSource({ store, fetchImpl: fakeFetch(calls, { doc: oneClip }), now: () => freshAt });
  assert.equal(fresh.source, "upstream");
  assert.equal(fresh.clips.length, 1);
  assert.equal([...store.entries.values()][0].headers.get("x-sn-stored"), String(freshAt));
});

test("loadClipsSource: 캐시도 없고 원본도 실패하면 ok:false 이며 원문을 남기지 않는다", async () => {
  clearClipsSourceMemo();
  const calls = [];
  const fail = await loadClipsSource({ store: fakeStore(), fetchImpl: fakeFetch(calls, { fail: true }), now: () => 1 });
  assert.deepEqual(fail, { ok: false });

  clearClipsSourceMemo();
  const down = await loadClipsSource({ store: fakeStore(), fetchImpl: fakeFetch(calls, { status: 503 }), now: () => 1 });
  assert.deepEqual(down, { ok: false });

  clearClipsSourceMemo();
  const empty = await loadClipsSource({ store: fakeStore(), fetchImpl: fakeFetch(calls, { doc: { clips: [] } }), now: () => 1 });
  assert.deepEqual(empty, { ok: false });

  clearClipsSourceMemo();
  const broken = {
    async match() { throw new Error("cache down"); },
    async put() { throw new Error("cache down"); },
  };
  const recovered = await loadClipsSource({ store: broken, fetchImpl: fakeFetch(calls), now: () => 1 });
  assert.equal(recovered.ok, true);
  assert.equal(recovered.source, "upstream");
});
