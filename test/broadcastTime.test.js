import test from "node:test";
import assert from "node:assert/strict";

import {
  extractBroadcastInfo,
  extractBroadcastTime,
  extractDayOffInfo,
  isDayOffText,
} from "../src/lib/broadcastTime.js";

const NOW = Date.parse("2026-12-17T10:20:00+09:00"); // 목요일

test("제목·본문의 한국어 시각 표현을 24시간제로 읽는다", () => {
  assert.equal(extractBroadcastTime("오늘 19시에 방송"), "19:00");
  assert.equal(extractBroadcastTime("19시 30분 방송"), "19:30");
  assert.equal(extractBroadcastTime("오후 8시 방송!"), "20:00");
  assert.equal(extractBroadcastTime("저녁 9시 반에 봐요"), "21:30");
  assert.equal(extractBroadcastTime("아침 8시 30분"), "08:30");
  assert.equal(extractBroadcastTime("새벽 1시"), "01:00");
  assert.equal(extractBroadcastTime("오전 10시"), "10:00");
  assert.equal(extractBroadcastTime("낮 2시"), "14:00");
  assert.equal(extractBroadcastTime("밤 12시"), "00:00");
  assert.equal(extractBroadcastTime("오후 12시"), "12:00");
  assert.equal(extractBroadcastTime("8시 반 방송"), "20:30");
  assert.equal(extractBroadcastTime("8시30분"), "20:30");
  assert.equal(extractBroadcastTime("08시 방송"), "08:00");
});

test("콜론 시각도 읽고 시각이 없으면 null", () => {
  assert.equal(extractBroadcastTime("20:00 방송"), "20:00");
  assert.equal(extractBroadcastTime("09:30 등교"), "09:30");
  assert.equal(extractBroadcastTime("9:30 방송"), "21:30");
  assert.equal(extractBroadcastTime("오후 8:30"), "20:30");
  assert.equal(extractBroadcastTime("1시간 30분 걸려요"), null);
  assert.equal(extractBroadcastTime("24시 방송"), null);
  assert.equal(extractBroadcastTime("오늘은 아무래도"), null);
  assert.equal(extractBroadcastTime(null), null);
});

test("여러 시각이 있으면 먼저 나온 시각을 쓴다", () => {
  const text = "오후 9시에 방송 켤게요! 일정이 늦게 끝나서 10시에 올 수도 있어요";
  assert.equal(extractBroadcastTime(text), "21:00");
  assert.equal(extractBroadcastTime("오늘 20:00 방송 / 내일 18:00 방송"), "20:00");
});

test("정정·변경되기 전 시각은 건너뛰고 실제 방송 시각을 고른다", () => {
  const hiyori =
    "토요일은! 다시 방송에서 만나는 날!!👻 낮 회의루 7시 예정이 정정되어서 미리 공지드려요!! 이따 오후 8시 방송에서 만나요 도리!! 오늘은.. 새벽까지 오래 같이 함께해요...🦉🌕";
  assert.equal(extractBroadcastTime(hiyori), "20:00");
  assert.equal(extractBroadcastTime("7시 예정이 정정되어서 오후 8시 방송"), "20:00");
  assert.equal(extractBroadcastTime("7시 -> 8시"), "20:00");
  assert.equal(extractBroadcastTime("7시 → 8시"), "20:00");
  assert.equal(extractBroadcastTime("7시에서 8시로 변경"), "20:00");
  assert.equal(extractBroadcastTime("원래 7시였는데 8시에 킬게요"), "20:00");
  assert.equal(extractBroadcastTime("7시 예정이었으나 8시로 미뤄졌어요"), "20:00");
  assert.equal(extractBroadcastTime("7시 취소하고 8시에 봐요"), "20:00");
  assert.equal(extractBroadcastTime("7시 -> 8시 -> 9시"), "21:00");
  assert.equal(extractBroadcastTime("7시 방송이 8시로 변경되었어요"), "20:00");
});

test("정정·변경 문맥이 없으면 첫 번째 방송 시각을 그대로 쓴다", () => {
  assert.equal(extractBroadcastTime("오늘 7시 방송! 10시에 게임 바꿀게요"), "19:00");
  // "11시로 변경"은 11시가 새 시각이라는 뜻이라, 뒤에 나온 다른 날 시각으로 넘어가지 않는다.
  assert.equal(
    extractBroadcastTime("오늘은 11시 스페이스로 변경되었어요! 토요일은 7시부터 오래 봐요"),
    "23:00"
  );
});

test("휴방·결방 표현을 찾는다", () => {
  assert.equal(isDayOffText("오늘은 휴방입니다"), true);
  assert.equal(isDayOffText("류방 공지"), true);
  assert.equal(isDayOffText("오늘 방송 결방 안내"), true);
  assert.equal(isDayOffText("오늘은 쉽니다"), true);
  assert.equal(isDayOffText("오늘은 쉬어 갑니다"), true);
  assert.equal(isDayOffText("오늘 방송 9시"), false);
  assert.deepEqual(extractBroadcastInfo("오늘은 휴방입니다", { now: NOW }), {
    broadcastTime: null,
    dayOff: true,
    dayOffLabel: "오늘 휴방",
  });
  assert.deepEqual(extractBroadcastInfo("오후 7시에 봬요", { now: NOW }), {
    broadcastTime: "19:00",
    dayOff: false,
    dayOffLabel: null,
  });
});

test("아오쿠모 린 사례 — 오늘 방송 시각과 뒤의 18~20일 휴방을 분리한다", () => {
  const text =
    "오후 7시쯤에 옵니다! 오늘은 멤버들이랑 멧챠 코와이한 게임을 할거에요 이따 봐요 쿠리미들!! (그리고 18~20일은 휴방이에요!)";
  assert.deepEqual(extractBroadcastInfo(text, { now: NOW }), {
    broadcastTime: "19:00",
    dayOff: false,
    dayOffLabel: "18~20일 휴방",
  });
  // 18일이 되면 그날은 휴방으로 본다.
  assert.deepEqual(extractDayOffInfo(text, { now: Date.parse("2026-12-18T10:00:00+09:00") }), {
    dayOff: true,
    dayOffLabel: "18~20일 휴방",
  });
  assert.equal(extractDayOffInfo(text, { now: Date.parse("2026-12-21T10:00:00+09:00") }).dayOff, false);
});

test("날짜·요일이 붙은 휴방은 오늘이 아니면 dayOff 를 false 로 둔다", () => {
  assert.deepEqual(extractDayOffInfo("12/18 휴방", { now: NOW }), { dayOff: false, dayOffLabel: "12/18 휴방" });
  assert.deepEqual(extractDayOffInfo("12/17 휴방", { now: NOW }), { dayOff: true, dayOffLabel: "12/17 휴방" });
  assert.deepEqual(extractDayOffInfo("내일 휴방", { now: NOW }), { dayOff: false, dayOffLabel: "내일 휴방" });
  assert.deepEqual(extractDayOffInfo("모레는 휴방이에요", { now: NOW }), { dayOff: false, dayOffLabel: "모레 휴방" });
  assert.deepEqual(extractDayOffInfo("금요일 휴방", { now: NOW }), { dayOff: false, dayOffLabel: "금요일 휴방" });
  assert.deepEqual(extractDayOffInfo("금요일 휴방", { now: Date.parse("2026-12-18T10:00:00+09:00") }), {
    dayOff: true,
    dayOffLabel: "금요일 휴방",
  });
  assert.deepEqual(extractDayOffInfo("18일 휴방", { now: NOW }), { dayOff: false, dayOffLabel: "18일 휴방" });
  assert.deepEqual(extractDayOffInfo("12월 18일~20일 휴방", { now: NOW }), {
    dayOff: false,
    dayOffLabel: "12월 18~20일 휴방",
  });
  assert.deepEqual(extractDayOffInfo("18~20일은 휴방이에요", { now: Date.parse("2026-12-19T10:00:00+09:00") }), {
    dayOff: true,
    dayOffLabel: "18~20일 휴방",
  });
});

test("날짜 없는 휴방은 오늘 휴방으로 보고 날짜 라벨을 붙인다", () => {
  assert.deepEqual(extractDayOffInfo("휴방합니다", { now: NOW }), { dayOff: true, dayOffLabel: "오늘 휴방" });
  assert.deepEqual(extractDayOffInfo("오늘 휴방", { now: NOW }), { dayOff: true, dayOffLabel: "오늘 휴방" });
  assert.deepEqual(extractDayOffInfo("오늘은 쉽니다", { now: NOW }), { dayOff: true, dayOffLabel: "오늘 휴방" });
  assert.deepEqual(extractDayOffInfo("내일 휴방", { now: NOW }), { dayOff: false, dayOffLabel: "내일 휴방" });
  assert.deepEqual(extractDayOffInfo("오늘 방송 9시", { now: NOW }), { dayOff: false, dayOffLabel: null });
});

test("오늘 휴방과 다른 날 휴방이 함께 있으면 오늘 휴방을 우선한다", () => {
  const info = extractDayOffInfo("오늘은 휴방이고 18~20일도 휴방이에요", { now: NOW });
  assert.equal(info.dayOff, true);
  assert.equal(info.dayOffLabel, "오늘 휴방");
});
