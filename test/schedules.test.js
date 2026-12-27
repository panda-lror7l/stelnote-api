import test from "node:test";
import assert from "node:assert/strict";

import {
  attachScheduleHints,
  fetchTodaySchedules,
  formatScheduleHint,
  kstDate,
  schedulesUrl,
} from "../src/lib/schedules.js";
import { stubResponse } from "./helpers.js";

function schedule(overrides = {}) {
  return {
    id: 1,
    isFixedTime: true,
    remark: "",
    startDateTime: "2026-12-16T18:20:00",
    stellarId: 5,
    stellarNameKor: "아카네 리제",
    title: "저챗 + 크랙 광고 방송 예정",
    ...overrides,
  };
}

test("KST 날짜는 자정 경계를 넘긴 UTC 시각도 KST 로 센다", () => {
  assert.equal(kstDate(Date.parse("2026-12-16T10:00:00+09:00")), "2026-12-16");
  assert.equal(kstDate(Date.parse("2026-12-16T00:30:00+09:00")), "2026-12-16");
  assert.equal(kstDate(Date.parse("2026-12-15T23:30:00Z")), "2026-12-16");
  assert.equal(kstDate(null), null);
});

test("StelLight 조회 주소에 오늘 범위와 size=100 을 넣는다", () => {
  const url = new URL(schedulesUrl("2026-12-16"));
  assert.equal(url.origin + url.pathname, "https://stellight.fans/api/v1/schedules");
  assert.equal(url.searchParams.get("startDateTimeAfter"), "2026-12-16T00:00:00");
  assert.equal(url.searchParams.get("startDateTimeBefore"), "2026-12-16T23:59:59");
  assert.equal(url.searchParams.get("size"), "100");
});

test("일정 힌트는 고정 시간·휴방·시간 미정을 자연스럽게 정리한다", () => {
  assert.equal(
    formatScheduleHint([schedule()]),
    "18:20 · 저챗 + 크랙 광고 방송 예정"
  );
  assert.equal(
    formatScheduleHint([schedule({ isFixedTime: false, startDateTime: "2026-12-16T00:00:00", title: "휴방" })]),
    "오늘 휴방"
  );
  assert.equal(
    formatScheduleHint([schedule({ isFixedTime: false, startDateTime: "2026-12-16T00:00:00", title: "방송 예정" })]),
    "오늘 방송 예정 (시간 미정)"
  );
  // 복수면 시각 순으로 최대 2건을 " / " 로 잇는다.
  assert.equal(
    formatScheduleHint([
      schedule({ id: 2, startDateTime: "2026-12-16T21:00:00", title: "밤 방송" }),
      schedule({ id: 3, startDateTime: "2026-12-16T15:20:00", title: "낮 방송" }),
      schedule({ id: 4, startDateTime: "2026-12-16T23:00:00", title: "세 번째" }),
    ]),
    "15:20 · 낮 방송 / 21:00 · 밤 방송"
  );
  // 고정 시간과 미정이 섞이면 고정 시간이 먼저.
  assert.equal(
    formatScheduleHint([
      schedule({ id: 5, isFixedTime: false, startDateTime: "2026-12-16T00:00:00", title: "방송 예정" }),
      schedule({ id: 6, startDateTime: "2026-12-16T18:00:00", title: "커버곡 공개 예정" }),
    ]),
    "18:00 · 커버곡 공개 예정 / 오늘 방송 예정 (시간 미정)"
  );
  // 휴방과 방송이 함께 있으면 방송 일정을 보여 준다.
  assert.equal(
    formatScheduleHint([
      schedule({ id: 7, isFixedTime: false, startDateTime: "2026-12-16T00:00:00", title: "휴방" }),
      schedule({ id: 8, startDateTime: "2026-12-16T17:30:00", title: "저챗" }),
    ]),
    "17:30 · 저챗"
  );
  assert.equal(formatScheduleHint([]), null);
  assert.equal(formatScheduleHint(null), null);
});

test("StelLight 오늘 일정을 헤더와 함께 한 번 부르고 캐시한다", async () => {
  const store = new Map();
  const previous = globalThis.caches;
  globalThis.caches = {
    default: {
      async match(request) {
        const value = store.get(String(request.url));
        return value ? new Response(value, { headers: { "content-type": "application/json" } }) : undefined;
      },
      async put(request, response) {
        store.set(String(request.url), await response.text());
      },
    },
  };
  try {
    let calls = 0;
    let seen = null;
    const fetchImpl = async (url, init) => {
      calls += 1;
      seen = { url, init };
      return stubResponse({
        content: [
          schedule(),
          { id: 9, isFixedTime: false, startDateTime: "2026-12-16T00:00:00", stellarId: 6, stellarNameKor: "아라하시 타비", title: "휴방" },
        ],
      });
    };
    const now = Date.parse("2026-12-16T12:00:00+09:00");

    const first = await fetchTodaySchedules({ now, fetchImpl });
    assert.equal(calls, 1);
    assert.equal(seen.init.headers["user-agent"], "Mozilla/5.0");
    assert.equal(seen.init.headers.accept, "application/json");
    assert.match(seen.url, /startDateTimeAfter=2026-12-16T00%3A00%3A00/);
    assert.equal(first.get("아카네 리제").length, 1);
    assert.equal(first.get("아라하시 타비")[0].title, "휴방");

    const second = await fetchTodaySchedules({ now, fetchImpl });
    assert.equal(calls, 1, "2분 캐시 안에서는 다시 부르지 않는다");
    assert.equal(second.get("아카네 리제")[0].title, "저챗 + 크랙 광고 방송 예정");
  } finally {
    if (previous === undefined) delete globalThis.caches;
    else globalThis.caches = previous;
  }
});

test("StelLight 가 실패하거나 이상한 응답을 줘도 조용히 빈 맵", async () => {
  const failing = async () => {
    throw new Error("timeout");
  };
  assert.equal((await fetchTodaySchedules({ now: Date.parse("2026-12-16T12:00:00+09:00"), fetchImpl: failing })).size, 0);

  const serverError = async () => stubResponse({}, { ok: false, status: 500 });
  assert.equal((await fetchTodaySchedules({ fetchImpl: serverError })).size, 0);

  const weird = async () => stubResponse({ content: "nope" });
  assert.equal((await fetchTodaySchedules({ fetchImpl: weird })).size, 0);
});

test("오늘 쓴 미리보기 없는 공지에만 멤버 이름으로 일정 힌트를 붙인다", async () => {
  const now = Date.parse("2026-12-16T17:00:00+09:00");
  const today = Date.parse("2026-12-16T16:32:00+09:00");
  const yesterday = Date.parse("2026-12-15T23:00:00+09:00");
  const notices = [
    { id: "1", memberId: "lize", memberName: "아카네 리제", timestampMs: today, preview: null, previewLocked: true, broadcastTime: null },
    { id: "2", memberId: "rin", memberName: "아오쿠모 린", timestampMs: today, preview: "본문 있음" },
    { id: "3", memberId: "tabi", memberName: "아라하시 타비", timestampMs: today, preview: null, previewLocked: true, broadcastTime: null },
    { id: "4", memberId: "lize", memberName: "아카네 리제", timestampMs: yesterday, preview: null, previewLocked: true },
    { id: "5", memberId: "hina", memberName: "시라유키 히나", timestampMs: today, preview: null, previewLocked: true },
  ];
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return stubResponse({
      content: [
        schedule(),
        schedule({ id: 11, stellarNameKor: "아라하시 타비", isFixedTime: false, startDateTime: "2026-12-16T00:00:00", title: "휴방" }),
      ],
    });
  };

  const result = await attachScheduleHints(notices, { now, fetchImpl });
  assert.equal(calls, 1);
  assert.equal(result[0].scheduleHint, "18:20 · 저챗 + 크랙 광고 방송 예정");
  assert.equal(result[0].broadcastTime, "18:20", "일정에서 읽은 시각을 알림 제목에 쓸 수 있게 같이 담는다");
  assert.equal(result[0].dayOff, undefined);
  assert.equal("scheduleHint" in result[1], false, "preview 가 있으면 붙이지 않는다");
  assert.equal(result[2].scheduleHint, "오늘 휴방");
  assert.equal(result[2].broadcastTime, null);
  assert.equal(result[2].dayOff, true);
  assert.equal("scheduleHint" in result[3], false, "어제 글에는 붙이지 않는다");
  assert.equal(result[4].scheduleHint, null, "일정이 없으면 null");
  // 원본은 건드리지 않는다.
  assert.equal("scheduleHint" in notices[0], false);
});

test("붙일 공지가 없으면 StelLight 를 부르지 않는다", async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return stubResponse({ content: [] });
  };
  const now = Date.parse("2026-12-16T17:00:00+09:00");
  const result = await attachScheduleHints(
    [{ id: "1", memberName: "아카네 리제", timestampMs: now, preview: "본문" }],
    { now, fetchImpl }
  );
  assert.equal(calls, 0);
  assert.equal("scheduleHint" in result[0], false);
});

test("공식 공지(source=official)는 StelLight 일정 조회에서 건너뛴다", async () => {
  const now = Date.parse("2026-12-16T17:00:00+09:00");
  const today = Date.parse("2026-12-16T16:32:00+09:00");
  const officialNotice = {
    id: "official-1",
    memberId: "official",
    memberName: "스텔라이브",
    source: "official",
    timestampMs: today,
    preview: null,
    previewLocked: true,
    broadcastTime: null,
  };

  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return stubResponse({
      content: [
        schedule({ id: 21, stellarNameKor: "스텔라이브", title: "스텔라이브 공지 일정" }),
        schedule(),
      ],
    });
  };

  const onlyOfficial = await attachScheduleHints([officialNotice], { now, fetchImpl });
  assert.equal(calls, 0, "공식 공지만 있으면 일정을 조회하지 않는다");
  assert.equal("scheduleHint" in onlyOfficial[0], false);
  assert.equal(onlyOfficial[0].broadcastTime, null);

  const memberNotice = {
    id: "member-1",
    memberId: "lize",
    memberName: "아카네 리제",
    source: "member",
    timestampMs: today,
    preview: null,
    previewLocked: true,
    broadcastTime: null,
  };
  const mixed = await attachScheduleHints([officialNotice, memberNotice], { now, fetchImpl });
  assert.equal(calls, 1);
  assert.equal("scheduleHint" in mixed[0], false, "공식 공지에는 일정 힌트를 붙이지 않는다");
  assert.equal(mixed[0].broadcastTime, null);
  assert.equal(mixed[1].scheduleHint, "18:20 · 저챗 + 크랙 광고 방송 예정");
  assert.equal(mixed[1].broadcastTime, "18:20");
});
