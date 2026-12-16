// 카페 공지 제목·본문에서 방송 예정 시각(HH:MM, 24시간제)과 휴방 여부를 읽습니다.
// 알림 제목 옆에 "⏰ 19:00 방송" 처럼 바로 보여 주려고 씁니다.

const AM = new Set(["오전", "새벽", "아침"]);
const PM = new Set(["오후", "낮", "저녁", "밤"]);
const MERIDIEM = "(오전|오후|새벽|아침|낮|저녁|밤)";

// "오후 8시 30분", "저녁 9시 반", "19시", "8시" — "1시간" 같은 말은 "시" 뒤에 "간"이 와서 걸러집니다.
const KOREAN_TIME = new RegExp(
  `${MERIDIEM}?\\s*(?<![\\d:])(\\d{1,2})\\s*시(?!간)(?:\\s*(\\d{1,2})\\s*분|\\s*(반))?`,
  "g"
);
// "20:00", "오후 8:30"
const COLON_TIME = new RegExp(`${MERIDIEM}?\\s*(?<![\\d:])(\\d{1,2}):(\\d{2})(?!\\d)`, "g");

const DAY_OFF = /휴방|휴뱅|류방|결방|쉬어\s*(?:가|갑|갈|려|요)|쉬는\s*날|쉽니다|쉴게요|쉬어요/;

function toClock(meridiem, rawHour, hour, minute) {
  if (!Number.isInteger(hour) || !Number.isInteger(minute)) return null;
  if (minute < 0 || minute > 59) return null;
  let h = hour;
  if (meridiem) {
    if (h < 1 || h > 12) return null;
    if (AM.has(meridiem)) h = h === 12 ? 0 : h;
    else if (PM.has(meridiem)) h = h === 12 ? (meridiem === "밤" ? 0 : 12) : h + 12;
  } else if (!/^0\d$/.test(rawHour) && h >= 1 && h <= 12) {
    // 기준 없는 "8시"는 저녁 방송으로 보고 오후로 읽습니다. "08시"처럼 0을 붙인 24시 표기는 그대로 둡니다.
    if (h < 12) h += 12;
  }
  if (h < 0 || h > 23) return null;
  return `${String(h).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

function collectTimes(text, pattern) {
  const found = [];
  const value = String(text || "");
  pattern.lastIndex = 0;
  let match;
  while ((match = pattern.exec(value))) {
    if (!match[0].length) {
      pattern.lastIndex += 1;
      continue;
    }
    const meridiem = match[1] || "";
    const rawHour = match[2];
    let minute = 0;
    if (pattern === KOREAN_TIME) {
      if (match[3] !== undefined) minute = Number(match[3]);
      else if (match[4]) minute = 30;
    } else {
      minute = Number(match[3]);
    }
    const clock = toClock(meridiem, rawHour, Number(rawHour), minute);
    if (clock) found.push({ index: match.index, clock });
  }
  return found;
}

/** 글에서 가장 먼저 나오는 방송 시각을 "HH:MM" 으로 돌려줍니다. 없으면 null. */
export function extractBroadcastTime(text) {
  const found = [...collectTimes(text, KOREAN_TIME), ...collectTimes(text, COLON_TIME)].sort(
    (a, b) => a.index - b.index
  );
  return found.length ? found[0].clock : null;
}

/** 제목·본문이 휴방·결방을 말하는지. */
export function isDayOffText(text) {
  return DAY_OFF.test(String(text || ""));
}

/** 글 하나에서 시각과 휴방 여부를 함께 읽습니다. */
export function extractBroadcastInfo(text) {
  return { broadcastTime: extractBroadcastTime(text), dayOff: isDayOffText(text) };
}
