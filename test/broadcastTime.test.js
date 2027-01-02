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

test("정정·변경·취소·미루기 문맥이면 바뀐 뒤 시각을 고른다", () => {
  assert.equal(extractBroadcastTime("7시 방송이 취소되고 9시에 켤게요"), "21:00");
  assert.equal(extractBroadcastTime("9시 → 9시 30분으로 미뤄요"), "21:30");
  assert.equal(extractBroadcastTime("저녁 8시에서 9시로 변경"), "21:00");
  assert.equal(extractBroadcastTime("오후 8시 반 → 오후 9시"), "21:00");
  assert.equal(extractBroadcastTime("7시에서 8시로 미뤄졌어요"), "20:00");
  assert.equal(extractBroadcastTime("7시 예정이었는데 8시로 당겨졌어요"), "20:00");
  assert.equal(extractBroadcastTime("원래 8시였는데 7시로 앞당겨요"), "19:00");
  assert.equal(extractBroadcastTime("10시 -> 9시 반"), "21:30");
  assert.equal(extractBroadcastTime("밤 11시에서 다음날 새벽 1시로 변경"), "01:00");
  assert.equal(extractBroadcastTime("오후 8시 30분 -> 오후 9시 30분"), "21:30");
  assert.equal(extractBroadcastTime("오후 8:30 -> 오후 9:00"), "21:00");
  assert.equal(extractBroadcastTime("8시 30분 방송 -> 9시"), "21:00");
  // 정정 문맥이 없으면 뒤에 나온 시각으로 넘어가지 않습니다.
  assert.equal(extractBroadcastTime("오늘 8시 방송! 9시에 다른 게임도 해요"), "20:00");
});

test("반은 30분으로 읽고 24시간 표기와 오전·오후를 갈라 읽는다", () => {
  assert.equal(extractBroadcastTime("오전 10시 반"), "10:30");
  assert.equal(extractBroadcastTime("오후 12시 반"), "12:30");
  assert.equal(extractBroadcastTime("밤 12시 반"), "00:30");
  assert.equal(extractBroadcastTime("9시반"), "21:30");
  assert.equal(extractBroadcastTime("8시 반에"), "20:30");
  assert.equal(extractBroadcastTime("19시"), "19:00");
  assert.equal(extractBroadcastTime("19:30"), "19:30");
  assert.equal(extractBroadcastTime("오전 7시"), "07:00");
  assert.equal(extractBroadcastTime("오후 7시"), "19:00");
  assert.equal(extractBroadcastTime("07시"), "07:00");
  assert.equal(extractBroadcastTime("오전 12시"), "00:00");
  assert.equal(extractBroadcastTime("20시 반"), "20:30");
  assert.equal(extractBroadcastTime("13시 30분"), "13:30");
  assert.equal(extractBroadcastTime("23시 반"), "23:30");
  assert.equal(extractBroadcastTime("00시 30분"), "00:30");
  assert.equal(extractBroadcastTime("23:59"), "23:59");
  assert.equal(extractBroadcastTime("00:00"), "00:00");
  // 잘못된 시각과 시각이 아닌 "반"은 null 입니다.
  assert.equal(extractBroadcastTime("오후 13시"), null);
  assert.equal(extractBroadcastTime("25시"), null);
  assert.equal(extractBroadcastTime("24:00"), null);
  assert.equal(extractBroadcastTime("반띵"), null);
  assert.equal(extractBroadcastTime("반"), null);
  assert.equal(extractBroadcastTime("저녁 반"), null);
});

test("여러 날에 걸친 휴방은 범위로 읽고 오늘 포함 여부로 dayOff 를 정한다", () => {
  const at = (date) => Date.parse(`${date}T10:00:00+09:00`);
  assert.deepEqual(extractDayOffInfo("12/18~20 휴방", { now: NOW }), {
    dayOff: false,
    dayOffLabel: "12/18~20 휴방",
  });
  assert.deepEqual(extractDayOffInfo("12/18~12/20 휴방", { now: NOW }), {
    dayOff: false,
    dayOffLabel: "12/18~20 휴방",
  });
  assert.deepEqual(extractDayOffInfo("18일~20일은 휴방", { now: NOW }), {
    dayOff: false,
    dayOffLabel: "18~20일 휴방",
  });
  assert.deepEqual(extractDayOffInfo("18~20일 동안 휴방", { now: NOW }), {
    dayOff: false,
    dayOffLabel: "18~20일 휴방",
  });
  assert.deepEqual(extractDayOffInfo("18~20일 휴방", { now: at("2026-12-19") }), {
    dayOff: true,
    dayOffLabel: "18~20일 휴방",
  });
  assert.deepEqual(extractDayOffInfo("12/18~20 휴방", { now: at("2026-12-19") }), {
    dayOff: true,
    dayOffLabel: "12/18~20 휴방",
  });
  assert.deepEqual(extractDayOffInfo("18~20일 휴방", { now: at("2026-12-21") }), {
    dayOff: false,
    dayOffLabel: "18~20일 휴방",
  });
  // 해가 바뀌는 범위도 이어서 읽습니다.
  assert.deepEqual(extractDayOffInfo("12월 30일~1월 2일 휴방", { now: at("2026-12-31") }), {
    dayOff: true,
    dayOffLabel: "12월 30일~1월 2일 휴방",
  });
  assert.deepEqual(extractDayOffInfo("12월 30일~1월 2일 휴방", { now: at("2027-01-02") }), {
    dayOff: true,
    dayOffLabel: "12월 30일~1월 2일 휴방",
  });
  assert.deepEqual(extractDayOffInfo("12월 30일~1월 2일 휴방", { now: at("2027-01-03") }), {
    dayOff: false,
    dayOffLabel: "12월 30일~1월 2일 휴방",
  });
});

test("오늘 방송과 다른 날 휴방이 섞인 공지는 오늘 휴방으로 보지 않는다 (R-1007 린 공지)", () => {
  const at = (date) => Date.parse(`${date}T18:24:00+09:00`);
  const title = "오늘 방송! + 휴방 공지!";
  const body = [
    "오후 9시에 옵니다!",
    "",
    "14명을 위한 편지를 써볼게요 하하하",
    "",
    "그리고 이번주는 6일이 아닌 4,5일 이렇게 휴방이",
    "",
    "될 것 같습니다!!",
    "",
    "참고 부탁해요오오오옷!!!!",
    "",
    "구러면 좀 이따 봐요 쿠리미들~",
  ].join("\n");
  assert.deepEqual(extractBroadcastInfo(`${title}\n${body}`, { now: at("2027-01-02") }), {
    broadcastTime: "21:00",
    dayOff: false,
    dayOffLabel: "4,5일 휴방",
  });
  // 제목만 읽어도 "오늘 방송" 이 있으니 오늘 휴방으로 보지 않습니다.
  assert.deepEqual(extractBroadcastInfo(title, { now: at("2027-01-02") }), {
    broadcastTime: null,
    dayOff: false,
    dayOffLabel: "추후 휴방",
  });
  // 실제 휴방 날(1월 4·5일)에는 그날 휴방으로 봅니다.
  assert.deepEqual(extractDayOffInfo(`${title}\n${body}`, { now: at("2027-01-04") }), {
    dayOff: true,
    dayOffLabel: "4,5일 휴방",
  });
  assert.deepEqual(extractDayOffInfo(`${title}\n${body}`, { now: at("2027-01-05") }), {
    dayOff: true,
    dayOffLabel: "4,5일 휴방",
  });
  assert.deepEqual(extractDayOffInfo(`${title}\n${body}`, { now: at("2027-01-06") }), {
    dayOff: false,
    dayOffLabel: "4,5일 휴방",
  });
});

test("오늘 방송 확정 신호와 다른 날·향후 휴방 표현을 갈라 읽는다", () => {
  const at = (date) => Date.parse(`${date}T10:00:00+09:00`);
  // 오늘 방송 시각·인사가 있고 휴방이 내일·다음 주·추후를 가리키면 오늘 휴방이 아닙니다.
  assert.deepEqual(extractBroadcastInfo("오늘 방송! + 내일 휴방", { now: at("2027-01-02") }), {
    broadcastTime: null,
    dayOff: false,
    dayOffLabel: "내일 휴방",
  });
  assert.deepEqual(extractDayOffInfo("오늘 방송! 다음 주는 휴방이에요", { now: at("2027-01-02") }), {
    dayOff: false,
    dayOffLabel: "다음 주 휴방",
  });
  assert.deepEqual(extractDayOffInfo("오늘 9시에 옵니다! 이번주는 휴방이에요", { now: at("2027-01-02") }), {
    dayOff: false,
    dayOffLabel: "추후 휴방",
  });
  assert.deepEqual(extractDayOffInfo("휴방은 추후 공지됩니다. 오늘 8시에 옵니다!", { now: at("2027-01-02") }), {
    dayOff: false,
    dayOffLabel: "추후 휴방",
  });
  assert.deepEqual(extractDayOffInfo("오늘 9시에 옵니다! 모레는 휴방이에요", { now: at("2027-01-02") }), {
    dayOff: false,
    dayOffLabel: "모레 휴방",
  });
  assert.deepEqual(extractDayOffInfo("오늘 방송! + 금요일 휴방", { now: at("2027-01-02") }), {
    dayOff: false,
    dayOffLabel: "금요일 휴방",
  });
  assert.deepEqual(extractBroadcastInfo("오늘 방송! + 1월 18~20일 휴방", { now: at("2027-01-02") }), {
    broadcastTime: null,
    dayOff: false,
    dayOffLabel: "1월 18~20일 휴방",
  });
  assert.deepEqual(extractDayOffInfo("오늘 9시에 방송합니다! 휴방 공지", { now: at("2027-01-02") }), {
    dayOff: false,
    dayOffLabel: "추후 휴방",
  });
  // 다른 날 시각만 있어도 오늘 방송 신호로 세지 않습니다.
  assert.deepEqual(extractDayOffInfo("내일 8시에 옵니다 휴방 공지", { now: at("2027-01-02") }), {
    dayOff: false,
    dayOffLabel: "내일 휴방",
  });
});

test("진짜 오늘 휴방 공지는 오늘 방송 시각이 있어도 오늘 휴방으로 남긴다", () => {
  const at = (date) => Date.parse(`${date}T10:00:00+09:00`);
  assert.deepEqual(extractBroadcastInfo("오늘 방송은 휴방입니다", { now: at("2027-01-02") }), {
    broadcastTime: null,
    dayOff: true,
    dayOffLabel: "오늘 휴방",
  });
  assert.deepEqual(extractBroadcastInfo("오늘은 휴방! 오후 9시에 옵니다", { now: at("2027-01-02") }), {
    broadcastTime: "21:00",
    dayOff: true,
    dayOffLabel: "오늘 휴방",
  });
  assert.deepEqual(extractBroadcastInfo("오늘은 휴방이고 내일은 8시 방송", { now: at("2027-01-02") }), {
    broadcastTime: "20:00",
    dayOff: true,
    dayOffLabel: "오늘 휴방",
  });
  // 제목의 "휴방 공지"만 있고 본문이 오늘 못 온다는 이야기면 그대로 오늘 휴방입니다.
  const rinDec27 = [
    "휴방 공지! ㅠㅠ",
    "오늘 생각보다 일이 많아서",
    "예정보다 더 늦게 집에 도착할 것 같아서 아숩게도 오늘 못 오게될 것 같슙니다 미안합니다!!!",
    "열시미 일하구 내일 찾아올게요...",
    "우우 내일 봐요 우리",
  ].join("\n");
  assert.deepEqual(extractDayOffInfo(rinDec27, { now: at("2026-12-27") }), {
    dayOff: true,
    dayOffLabel: "오늘 휴방",
  });
});

test("요일·주말 휴방은 그 날에만 dayOff 를 true 로 두고 결방 문구도 읽는다", () => {
  const at = (date) => Date.parse(`${date}T10:00:00+09:00`);
  assert.deepEqual(extractDayOffInfo("이번 주 금요일 휴방", { now: NOW }), {
    dayOff: false,
    dayOffLabel: "이번 주 금요일 휴방",
  });
  assert.deepEqual(extractDayOffInfo("이번 주 금요일 휴방", { now: at("2026-12-18") }), {
    dayOff: true,
    dayOffLabel: "이번 주 금요일 휴방",
  });
  assert.deepEqual(extractDayOffInfo("다음 주 월요일 휴방", { now: at("2026-12-21") }), {
    dayOff: false,
    dayOffLabel: "다음 주 월요일 휴방",
  });
  assert.deepEqual(extractDayOffInfo("주말 휴방", { now: NOW }), { dayOff: false, dayOffLabel: "주말 휴방" });
  assert.deepEqual(extractDayOffInfo("주말 휴방", { now: at("2026-12-19") }), { dayOff: true, dayOffLabel: "주말 휴방" });
  assert.deepEqual(extractDayOffInfo("이번 주 주말 휴방", { now: at("2026-12-20") }), {
    dayOff: true,
    dayOffLabel: "이번 주 주말 휴방",
  });
  assert.deepEqual(extractDayOffInfo("오늘 결방", { now: NOW }), { dayOff: true, dayOffLabel: "오늘 결방" });
  assert.deepEqual(extractDayOffInfo("내일 결방", { now: NOW }), { dayOff: false, dayOffLabel: "내일 결방" });
  assert.deepEqual(extractDayOffInfo("결방합니다", { now: NOW }), { dayOff: true, dayOffLabel: "오늘 결방" });
  // 오늘 휴방 표현과 내일 방송 시각이 섞여도 오늘 휴방을 우선합니다.
  assert.deepEqual(extractBroadcastInfo("오늘은 휴방이고 내일은 8시 방송", { now: NOW }), {
    broadcastTime: "20:00",
    dayOff: true,
    dayOffLabel: "오늘 휴방",
  });
  // 오늘 방송 시각과 다른 날 휴방은 따로 담습니다.
  assert.deepEqual(extractBroadcastInfo("18~20일은 휴방이고 오늘 7시 반 방송!", { now: NOW }), {
    broadcastTime: "19:30",
    dayOff: false,
    dayOffLabel: "18~20일 휴방",
  });
});
