import test from "node:test";
import assert from "node:assert/strict";

import { buildStatus, deriveStatus, kstDate, liveInfo } from "../src/lib/status.js";
import { findMember } from "../src/data/members.js";
import { article, cafePayload, livePayload, stubResponse } from "./helpers.js";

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

test("오늘 휴방 공지가 있으면 OFF_AIR_NOTICE", () => {
  const row = deriveStatus(tabi, { status: "CLOSE" }, [notice()], NOW);
  assert.equal(row.status, "OFF_AIR_NOTICE");
  assert.equal(row.notice.title, "오늘 휴방");
  assert.ok(row.notice.tags.includes("휴방"));
});

test("어제 공지나 중요하지 않은 공지는 상태를 바꾸지 않는다", () => {
  const yesterday = notice({ timestampMs: Date.parse("2026-12-12T23:00:00+09:00") });
  assert.equal(deriveStatus(tabi, { status: "CLOSE" }, [yesterday], NOW).status, "STANDBY");

  const casual = notice({ tags: ["공지"], isImportant: true });
  assert.equal(deriveStatus(tabi, { status: "CLOSE" }, [casual], NOW).status, "STANDBY");
});

test("다른 멤버의 공지는 내 상태에 쓰지 않는다", () => {
  const other = notice({ memberId: "hina" });
  assert.equal(deriveStatus(tabi, { status: "CLOSE" }, [other], NOW).status, "STANDBY");
});

test("전체 상태를 세고 요약을 만든다", async () => {
  const fetchImpl = async (url) => {
    if (url.includes("live-detail")) {
      const live = url.includes(tabi.chzzkId);
      return stubResponse(live ? livePayload() : { code: 200, content: { status: "CLOSE" } });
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
  assert.equal(data.summary.total, 15);
  assert.equal(data.summary.live, 1);
  assert.equal(data.summary.offAirNotice, 0);
  assert.equal(data.summary.standby, 14);
  const tabiRow = data.members.find((row) => row.memberId === "tabi");
  assert.equal(tabiRow.status, "LIVE");

  const hinaRow = data.members.find((row) => row.memberId === "hina");
  assert.equal(hinaRow.status, "STANDBY");
  assert.equal(hinaRow.notice, null);
});

test("생방송이 아니고 오늘 휴방 공지가 있으면 집계에도 잡힌다", async () => {
  const fetchImpl = async (url) => {
    if (url.includes("live-detail")) return stubResponse({ code: 200, content: { status: "CLOSE" } });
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
  assert.equal(data.summary.offAirNotice, 1);
  const row = data.members.find((item) => item.memberId === hina.id);
  assert.equal(row.status, "OFF_AIR_NOTICE");
  assert.ok(row.notice.tags.includes("휴방"));
});
