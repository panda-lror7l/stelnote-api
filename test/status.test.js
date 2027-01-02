import test from "node:test";
import assert from "node:assert/strict";

import {
  DAY_START_HOUR,
  broadcastDay,
  buildStatus,
  deriveStatus,
  kstDate,
  latestReplayOnDay,
  liveInfo,
  replayInfo,
} from "../src/lib/status.js";
import { findMember } from "../src/data/members.js";
import { article, cafePayload, livePayload, replay, stubResponse, videoPayload } from "./helpers.js";

const NOW = Date.parse("2026-12-13T22:05:00+09:00");
const tabi = findMember("tabi");
const hina = findMember("hina");

function notice(overrides = {}) {
  return {
    id: "1",
    memberId: "tabi",
    title: "오늘 휴방",
    url: "https://cafe.naver.com/tteokbokk1/1",
    timestamp: "2026-12-13T10:00:00.000Z",
    timestampMs: Date.parse("2026-12-13T10:00:00+09:00"),
    isImportant: true,
    tags: ["휴방"],
    ...overrides,
  };
}

test("KST 날짜 경계", () => {
  assert.equal(kstDate(Date.parse("2026-12-13T14:59:00Z")), "2026-12-13");
  assert.equal(kstDate(Date.parse("2026-12-13T15:00:00Z")), "2026-12-14");
});

test("방송일은 06:00 KST 에 넘어간다", () => {
  assert.equal(DAY_START_HOUR, 6);
  assert.equal(broadcastDay(Date.parse("2026-12-14T00:30:00+09:00")), "2026-12-13");
  assert.equal(broadcastDay(Date.parse("2026-12-14T05:59:00+09:00")), "2026-12-13");
  assert.equal(broadcastDay(Date.parse("2026-12-14T06:00:00+09:00")), "2026-12-14");
  assert.equal(broadcastDay(Date.parse("2026-12-14T05:59:00+09:00"), { dayStartHour: 0 }), "2026-12-14");
});

test("OPEN 이면 LIVE, 방송 정보를 정리한다", () => {
  const info = liveInfo(livePayload().content);
  assert.equal(info.title, "명조 공방 같이 보기 !");
  assert.equal(info.viewers, 3378);
  assert.equal(info.thumbnail, "https://example.com/thumb/image_480.jpg");
  assert.equal(info.openedAt, "2026-12-13T11:39:05.000Z");

  const row = deriveStatus(tabi, livePayload().content, [], NOW);
  assert.equal(row.status, "LIVE");
  assert.equal(row.memberName, "아라하시 타비");
  assert.equal(row.live.title, "명조 공방 같이 보기 !");
  assert.equal(row.notice, null);
});

test("CLOSE 면 방송 중으로 보지 않는다", () => {
  const info = liveInfo(livePayload({ status: "CLOSE" }).content);
  assert.equal(info, null);
});

test("오늘 휴방 공지가 있으면 DAY_OFF 로 나눈다", () => {
  const row = deriveStatus(tabi, { status: "CLOSE" }, [notice()], NOW);
  assert.equal(row.status, "DAY_OFF");
  assert.equal(row.notice.title, "오늘 휴방");
  assert.equal(row.noticeTag, "휴방");
  assert.ok(row.notice.tags.includes("휴방"));
  assert.equal(row.ended, null);
});

test("결방·류방 표기도 DAY_OFF 로 묶는다", () => {
  const gyeol = notice({ id: "2", title: "오늘 결방합니다", tags: ["결방"] });
  assert.equal(deriveStatus(tabi, { status: "CLOSE" }, [gyeol], NOW).status, "DAY_OFF");
  assert.equal(deriveStatus(tabi, { status: "CLOSE" }, [gyeol], NOW).noticeTag, "결방");

  const ryubang = notice({ id: "3", title: "류방 공지", tags: ["휴방"] });
  assert.equal(deriveStatus(tabi, { status: "CLOSE" }, [ryubang], NOW).status, "DAY_OFF");
});

test("휴방이 아닌 지각·시간변경 공지는 OFF_AIR_NOTICE 로 남긴다", () => {
  const late = notice({ id: "4", title: "오늘 30분 지각합니다", tags: ["지각"] });
  const row = deriveStatus(tabi, { status: "CLOSE" }, [late], NOW);
  assert.equal(row.status, "OFF_AIR_NOTICE");
  assert.equal(row.noticeTag, null);
  assert.equal(row.notice.title, "오늘 30분 지각합니다");
});

test("오늘 방송과 다른 날 휴방이 섞인 공지는 휴방(DAY_OFF)이 아니라 일정 공지로 본다 (R-1007)", () => {
  const mixed = notice({ id: "7", title: "오늘 방송! + 휴방 공지!", tags: ["예정 휴방", "공지"] });
  const row = deriveStatus(tabi, { status: "CLOSE" }, [mixed], NOW);
  assert.equal(row.status, "OFF_AIR_NOTICE");
  assert.equal(row.noticeTag, null);
  assert.equal(row.notice.title, "오늘 방송! + 휴방 공지!");
});

test("어제 공지나 중요하지 않은 공지는 상태를 바꾸지 않는다", () => {
  const yesterday = notice({ timestampMs: Date.parse("2026-12-12T23:00:00+09:00") });
  assert.equal(deriveStatus(tabi, { status: "CLOSE" }, [yesterday], NOW).status, "STANDBY");

  const casual = notice({ tags: ["공지"], isImportant: true });
  assert.equal(deriveStatus(tabi, { status: "CLOSE" }, [casual], NOW).status, "STANDBY");
});

test("전날 올린 '내일 휴방' 글은 오늘 휴방으로 본다", () => {
  const eveningBefore = notice({
    id: "5",
    title: "내일은 휴방입니다",
    timestampMs: Date.parse("2026-12-12T21:00:00+09:00"),
  });
  assert.equal(deriveStatus(tabi, { status: "CLOSE" }, [eveningBefore], NOW).status, "DAY_OFF");

  const old = notice({
    id: "6",
    title: "내일은 휴방입니다",
    timestampMs: Date.parse("2026-12-11T21:00:00+09:00"),
  });
  assert.equal(deriveStatus(tabi, { status: "CLOSE" }, [old], NOW).status, "STANDBY");
});

test("새벽 5시에 올린 '오늘 휴방' 글도 그 날 공지로 본다", () => {
  const earlyMorning = notice({
    id: "7",
    title: "오늘 휴방 공지",
    timestampMs: Date.parse("2026-12-13T05:53:00+09:00"),
  });
  assert.equal(deriveStatus(tabi, { status: "CLOSE" }, [earlyMorning], NOW).status, "DAY_OFF");

  const nextDayNow = Date.parse("2026-12-14T02:00:00+09:00");
  const nextDay = notice({
    id: "8",
    title: "오늘 휴방 공지",
    timestampMs: Date.parse("2026-12-13T21:00:00+09:00"),
  });
  // 자정을 넘겨도 06:00 전까지는 같은 방송일이라 그날 휴방을 그대로 보여 줍니다.
  assert.equal(deriveStatus(tabi, { status: "CLOSE" }, [nextDay], nextDayNow).status, "DAY_OFF");
  // 새 방송일(06:00 이후)이 되면 전날 공지는 빠집니다.
  const morningAfter = Date.parse("2026-12-14T09:00:00+09:00");
  assert.equal(deriveStatus(tabi, { status: "CLOSE" }, [nextDay], morningAfter).status, "STANDBY");
});

test("다른 멤버의 공지는 내 상태에 쓰지 않는다", () => {
  const other = notice({ memberId: "hina" });
  assert.equal(deriveStatus(tabi, { status: "CLOSE" }, [other], NOW).status, "STANDBY");
});

test("오늘 다시보기가 있으면 ENDED_TODAY 로 방종 처리한다", () => {
  const videos = [replay({ publishDate: "2026-12-13 20:00:00", duration: 3600 })];
  const row = deriveStatus(tabi, { status: "CLOSE" }, [], NOW, videos);
  assert.equal(row.status, "ENDED_TODAY");
  assert.equal(row.ended.title, "명조 공방 같이 보기 !");
  assert.equal(row.ended.durationSec, 3600);
  assert.equal(row.ended.endedAt, "2026-12-13T11:00:00.000Z");
  assert.equal(row.ended.openedAt, "2026-12-13T10:00:00.000Z");
  assert.equal(row.ended.url, "https://chzzk.naver.com/video/111");
  assert.equal(row.notice, null);
});

test("어제 다시보기만 있으면 대기로 둔다", () => {
  const videos = [
    replay({ publishDate: "2026-12-12 21:00:00" }),
    replay({ videoNo: 99, publishDate: "2026-12-10 22:00:00" }),
  ];
  assert.equal(deriveStatus(tabi, { status: "CLOSE" }, [], NOW, videos).status, "STANDBY");
  assert.equal(latestReplayOnDay(videos, NOW), null);
});

test("새벽 1시에 끝난 방송도 같은 방송일 방종으로 본다", () => {
  const dawnNow = Date.parse("2026-12-14T02:00:00+09:00");
  const videos = [replay({ publishDate: "2026-12-14 01:20:00", duration: 7200 })];
  const row = deriveStatus(tabi, { status: "CLOSE" }, [], dawnNow, videos);
  assert.equal(row.status, "ENDED_TODAY");
  assert.equal(broadcastDay(Date.parse(row.ended.endedAt)), "2026-12-13");
});

test("다시보기가 아닌 영상은 방송 기록으로 보지 않는다", () => {
  assert.equal(replayInfo({ videoType: "CLIP", publishDateAt: Date.parse("2026-12-13T11:00:00Z") }), null);
  const videos = [{ videoType: "CLIP", videoNo: 5, publishDateAt: Date.parse("2026-12-13T11:00:00Z") }];
  assert.equal(deriveStatus(tabi, { status: "CLOSE" }, [], NOW, videos).status, "STANDBY");
});

test("방종과 휴방 공지가 함께 있으면 방종을 먼저 보여 준다", () => {
  const videos = [replay({ publishDate: "2026-12-13 20:00:00" })];
  const row = deriveStatus(tabi, { status: "CLOSE" }, [notice()], NOW, videos);
  assert.equal(row.status, "ENDED_TODAY");
});

test("방송 중이면 다시보기가 있어도 LIVE", () => {
  const videos = [replay({ publishDate: "2026-12-13 20:00:00" })];
  const row = deriveStatus(tabi, livePayload().content, [], NOW, videos);
  assert.equal(row.status, "LIVE");
  assert.equal(row.ended, null);
});

test("전체 상태를 세고 요약을 만든다", async () => {
  const fetchImpl = async (url) => {
    if (url.includes("live-detail")) {
      const live = url.includes(tabi.chzzkId);
      return stubResponse(live ? livePayload() : { code: 200, content: { status: "CLOSE" } });
    }
    if (url.includes("/videos?")) {
      const endsToday = url.includes(findMember("nana").chzzkId);
      return stubResponse(
        videoPayload([replay({ publishDate: endsToday ? "2026-12-13 21:00:00" : "2026-12-12 21:00:00" })])
      );
    }
    if (url.includes("search.menuid=152")) {
      return stubResponse(
        cafePayload([
          article({ articleId: 500, subject: "오늘은 휴방!", writeDateTimestamp: Date.parse("2026-12-13T09:00:00+09:00") }),
        ])
      );
    }
    return stubResponse(cafePayload([]));
  };

  const data = await buildStatus({ fetchImpl, now: NOW });
  assert.equal(data.day, "2026-12-13");
  assert.equal(data.dayStartHour, 6);
  assert.equal(data.summary.total, 15);
  assert.equal(data.summary.live, 1);
  assert.equal(data.summary.endedToday, 1);
  assert.equal(data.summary.offAirNotice, 0);
  assert.equal(data.summary.dayOff, 0);
  assert.equal(data.summary.standby, 13);

  const tabiRow = data.members.find((row) => row.memberId === "tabi");
  assert.equal(tabiRow.status, "LIVE");

  const nanaRow = data.members.find((row) => row.memberId === "nana");
  assert.equal(nanaRow.status, "ENDED_TODAY");

  const hinaRow = data.members.find((row) => row.memberId === "hina");
  assert.equal(hinaRow.status, "STANDBY");
  assert.equal(hinaRow.notice, null);
});

test("생방송이 아니고 오늘 휴방 공지가 있으면 집계에도 잡힌다", async () => {
  const fetchImpl = async (url) => {
    if (url.includes("live-detail")) return stubResponse({ code: 200, content: { status: "CLOSE" } });
    if (url.includes("/videos?")) return stubResponse(videoPayload([]));
    if (url.includes("search.menuid=149")) {
      return stubResponse(
        cafePayload([
          article({ articleId: 501, subject: "류방 공지", writeDateTimestamp: Date.parse("2026-12-13T08:00:00+09:00") }),
        ])
      );
    }
    return stubResponse(cafePayload([]));
  };

  const data = await buildStatus({ fetchImpl, now: NOW });
  assert.equal(data.summary.dayOff, 1);
  assert.equal(data.summary.standby, 14);
  const row = data.members.find((item) => item.memberId === hina.id);
  assert.equal(row.status, "DAY_OFF");
  assert.equal(row.noticeTag, "휴방");
  assert.ok(row.notice.tags.includes("휴방"));
});

test("다시보기 조회가 실패해도 상태는 계속 나온다", async () => {
  const fetchImpl = async (url) => {
    if (url.includes("live-detail")) return stubResponse({ code: 200, content: { status: "CLOSE" } });
    if (url.includes("/videos?")) return stubResponse({}, { ok: false, status: 500 });
    return stubResponse(cafePayload([]));
  };

  const data = await buildStatus({ fetchImpl, now: NOW });
  assert.equal(data.summary.total, 15);
  assert.equal(data.summary.standby, 15);
});
