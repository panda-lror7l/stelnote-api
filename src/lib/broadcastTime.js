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
const DAY_OFF_GLOBAL = new RegExp(DAY_OFF.source, "g");

const DAY_MS = 24 * 60 * 60 * 1000;
const KST_MS = 9 * 60 * 60 * 1000;

const WEEKDAY = { 일: 0, 월: 1, 화: 2, 수: 3, 목: 4, 금: 5, 토: 6 };
const WEEK_PREFIX = { "이번": 0, "다음": 1, "다다음": 2 };

// 날짜 토큰: "내일", "오늘", "추후", "12월 18일~20일", "12/18", "4,5일", "18~20일", "금요일", "다음 주 월요일", "주말", "다음 주"
const DATE_TOKEN = new RegExp(
  [
    "(?<rel>내일\\s*모레|내일모레|오늘|내일|모레|글피|추후)",
    "(?<mdKor>\\d{1,2}\\s*월\\s*\\d{1,2}\\s*일?(?:\\s*[~\\-–]\\s*(?:\\d{1,2}\\s*월\\s*)?\\d{1,2}\\s*일?)?)",
    "(?<mdSlash>\\d{1,2}\\s*/\\s*\\d{1,2}(?:\\s*[~\\-–]\\s*(?:\\d{1,2}\\s*/\\s*)?\\d{1,2})?)",
    "(?<dayList>\\d{1,2}\\s*(?:,\\s*\\d{1,2})+\\s*일)",
    "(?<dayRange>\\d{1,2}\\s*일?(?:\\s*[~\\-–]\\s*\\d{1,2}\\s*)?일)",
    "(?<weekday>(?:(?:이번|다음|다다음)\\s*주\\s*)?(?:월|화|수|목|금|토|일)\\s*(?:요일|욜)(?:\\s*[~\\-–]\\s*(?:월|화|수|목|금|토|일)\\s*(?:요일|욜))?)",
    "(?<weekend>(?:(?:이번|다음|다다음)\\s*주\\s*)?주말|(?:이번|다음|다다음)\\s*주말)",
    "(?<futureWeek>다음\\s*주|다다음\\s*주)",
  ].join("|"),
  "g"
);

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
    if (clock) found.push({ index: match.index, end: match.index + match[0].length, clock });
  }
  return found;
}

// 오늘 방송을 확정하는 표현 — 날짜 없는 휴방 언급이 있어도 오늘 방송이 잡혀 있으면
// 그 휴방은 다른 날·향후 이야기로 보고 오늘 휴방으로 세지 않습니다.
const TODAY_BROADCAST_WORD = /(?:오늘|오눌)[^\n.!?。]{0,6}(?:방송|라이브)/;
const LATER_TODAY = /(?:좀\s*)?이따(?:가)?[^\n.!?。]{0,4}(?:봐|봬|만나|올게|갈게)/;
const BROADCAST_AFTER_TIME = new RegExp(
  "^\\s*(?:쯤)?\\s*(?:에|부터)?\\s*(?:[^\\n.!?。]{0,12})?(?:옵니다|옵니당|와요|와용|와영|올게요|올게용|올게|오깨요|오께요|오겠습니다|오겠숩니다|봬요|봬용|봐요|봐용|만나요|만나용|켤게요|켤게용|킬게요|킬게용|켜요|켜용|켜겠|방송합니다|방송할게요|방송할게용|시작합니다|시작할게요|갑니다|갑니당|어겠숩니다)"
);
const OTHER_DAY_BEFORE_TIME = /(?:내일|모레|글피|다음\s*주|다다음\s*주|이번\s*주|요일|주말|\d{1,2}\s*월\s*\d{1,2}\s*일|\d{1,2}\s*일)/;

function sentenceStartBefore(text, index) {
  for (let i = index - 1; i >= 0; i--) {
    if (".!?。\n".includes(text[i])) return i + 1;
  }
  return 0;
}

/** 제목·본문이 오늘 방송을 확정하는지 — "오늘 방송", "오후 9시에 옵니다/봬요/켜요", "좀 이따 봐요". */
export function hasTodayBroadcastSignal(text) {
  const value = String(text || "");
  if (!value) return false;
  if (TODAY_BROADCAST_WORD.test(value)) return true;
  if (LATER_TODAY.test(value)) return true;
  const times = [...collectTimes(value, KOREAN_TIME), ...collectTimes(value, COLON_TIME)].sort(
    (a, b) => a.index - b.index
  );
  for (const time of times) {
    const after = value.slice(time.end, time.end + 32);
    if (!BROADCAST_AFTER_TIME.test(after)) continue;
    // 같은 문장 앞쪽에 다른 날을 가리키는 말이 있으면 오늘 방송으로 보지 않습니다. (예: "내일 8시에 옵니다")
    const before = value.slice(sentenceStartBefore(value, time.index), time.index);
    if (OTHER_DAY_BEFORE_TIME.test(before)) continue;
    return true;
  }
  return false;
}

// "7시 예정이 정정되어서 ... 8시", "7시 -> 8시", "7시에서 8시로 변경", "원래 7시였는데 8시" 처럼
// 앞 시각이 정정·변경·취소된 옛 시각이면 건너뛰고 뒤에 나온 실제 방송 시각을 고릅니다.
const TIME_ARROW = /(?:->|=>|→|⇒|➡|▶|↦|＞)/;
const CHANGE_VERB = "(?:변경|정정|수정|바뀌|바꾸|바꿔|바뀐|바꾼|미뤄|미루|당겨|당기|옮겨|옮기|앞당|연기|늦춰|늦추)";
const NEXT_IS_CHANGED_TIME = new RegExp(`^\\s*(?:로|으로)\\s*${CHANGE_VERB}`);
const DESTINATION_CHANGE = new RegExp(`(?:로|으로)\\s*${CHANGE_VERB}[가-힣]*`, "g");
const SUPERSEDE_WORDS =
  /정정|변경|수정|바뀜|바꿈|취소|말고|아니라|아니고|대신|빼고|미뤄|미루|당겨|당기|옮겨|앞당|연기|늦어|밀려|밀렸|였는데|었는데|이었는데|였으나|었으나|이었으나|였지만|었지만|였는디|었는디|예정이었|하려고했|할려고했/;

function supersededByNext(text, current, next) {
  const between = text.slice(current.end, next.index);
  // "7시 -> 8시", "7시 → 8시"
  if (TIME_ARROW.test(between)) return true;
  // "7시에서 8시로 변경", "7시 방송이 8시로 변경" — 뒤 시각이 바뀐 새 시각입니다.
  if (
    between.length <= 24 &&
    !/[.!?。\n]/.test(between) &&
    NEXT_IS_CHANGED_TIME.test(text.slice(next.end, next.end + 24))
  ) {
    return true;
  }
  // "11시 스페이스로 변경되었어요"처럼 시각 뒤에 붙은 "~로 변경"은 그 시각이 새 시각이라는 말이라 빼고 봅니다.
  const spoken = between.slice(0, 80).replace(DESTINATION_CHANGE, " ").replace(/\s+/g, "");
  return SUPERSEDE_WORDS.test(spoken);
}

/** 글에서 방송 시각을 "HH:MM" 으로 돌려줍니다. 없으면 null. 정정·변경 문맥이 있으면 바뀐 뒤 시각을 씁니다. */
export function extractBroadcastTime(text) {
  const value = String(text || "");
  const found = [...collectTimes(value, KOREAN_TIME), ...collectTimes(value, COLON_TIME)].sort(
    (a, b) => a.index - b.index
  );
  for (let i = 0; i < found.length; i++) {
    if (i + 1 < found.length && supersededByNext(value, found[i], found[i + 1])) continue;
    return found[i].clock;
  }
  return null;
}

/** 제목·본문이 휴방·결방을 말하는지. */
export function isDayOffText(text) {
  return DAY_OFF.test(String(text || ""));
}

function ordinal(year, month, day) {
  return Math.floor(Date.UTC(year, month - 1, day) / DAY_MS);
}

function kstToday(nowMs) {
  const d = new Date(Number(nowMs) + KST_MS);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    dow: d.getUTCDay(),
    ord: Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / DAY_MS),
  };
}

function pickRange(candidates, todayOrd) {
  const inside = candidates.find((range) => todayOrd >= range.start && todayOrd <= range.end);
  if (inside) return inside;
  let best = candidates[0];
  let bestDistance = Infinity;
  for (const range of candidates) {
    const distance = Math.min(Math.abs(range.start - todayOrd), Math.abs(range.end - todayOrd));
    if (distance < bestDistance) {
      best = range;
      bestDistance = distance;
    }
  }
  return best;
}

function normalizeRange(month, startDay, endMonth, endDay) {
  let em = endMonth == null ? month : endMonth;
  if (endDay != null && em === month && endDay < startDay) em = month + 1;
  else if (endDay != null && em < month) em = em + 12;
  return { sm: month, em };
}

function buildRangeCandidates(today, sm, sd, em, ed) {
  const candidates = [];
  for (const yearOffset of [-1, 0, 1]) {
    const year = today.year + yearOffset;
    const start = ordinal(year, sm, sd);
    const end = ed == null ? start : ordinal(year, em, ed);
    candidates.push({ start, end: Math.max(start, end) });
  }
  return candidates;
}

function parseDateToken(match, today, followingText) {
  const groups = match.groups || {};
  const raw = match[0].trim();

  if (groups.rel) {
    const rel = raw.replace(/\s+/g, "");
    if (rel === "추후") return { label: "추후", isToday: false };
    const offset = rel === "오늘" ? 0 : rel === "내일" ? 1 : rel === "모레" || rel === "내일모레" ? 2 : rel === "글피" ? 3 : 0;
    const target = today.ord + offset;
    return { label: rel, isToday: target === today.ord };
  }

  // "3일 동안" 같은 기간 표현은 날짜가 아니지만, "18~20일 동안" 처럼 범위가 있으면 날짜로 읽습니다.
  if (groups.dayRange && /^\s*(?:동안|간|차|째)/.test(followingText) && !/[~\-–]/.test(raw)) return null;

  if (groups.mdKor) {
    const parsed = raw
      .replace(/\s+/g, " ")
      .match(/^(\d{1,2})\s*월\s*(\d{1,2})\s*일?(?:\s*[~\-–]\s*(?:(\d{1,2})\s*월\s*)?(\d{1,2})\s*일?)?$/);
    if (!parsed) return null;
    const month = Number(parsed[1]);
    const startDay = Number(parsed[2]);
    const endMonthRaw = parsed[3] ? Number(parsed[3]) : month;
    const endDay = parsed[4] !== undefined ? Number(parsed[4]) : null;
    if (month < 1 || month > 12 || startDay < 1 || startDay > 31) return null;
    if (endDay !== null && (endMonthRaw < 1 || endMonthRaw > 12 || endDay < 1 || endDay > 31)) return null;
    const { sm, em } = normalizeRange(month, startDay, endMonthRaw, endDay);
    const range = pickRange(buildRangeCandidates(today, sm, startDay, em, endDay), today.ord);
    const isToday = today.ord >= range.start && today.ord <= range.end;
    let label;
    if (endDay === null) label = `${month}월 ${startDay}일`;
    else if (endMonthRaw === month) label = `${month}월 ${startDay}~${endDay}일`;
    else label = `${month}월 ${startDay}일~${endMonthRaw}월 ${endDay}일`;
    return { label, isToday };
  }

  if (groups.mdSlash) {
    const parsed = raw
      .replace(/\s+/g, "")
      .match(/^(\d{1,2})\/(\d{1,2})(?:[~\-–](?:(\d{1,2})\/)?(\d{1,2}))?$/);
    if (!parsed) return null;
    const month = Number(parsed[1]);
    const startDay = Number(parsed[2]);
    const endMonthRaw = parsed[3] ? Number(parsed[3]) : month;
    const endDay = parsed[4] !== undefined ? Number(parsed[4]) : null;
    if (month < 1 || month > 12 || startDay < 1 || startDay > 31) return null;
    if (endDay !== null && (endMonthRaw < 1 || endMonthRaw > 12 || endDay < 1 || endDay > 31)) return null;
    const { sm, em } = normalizeRange(month, startDay, endMonthRaw, endDay);
    const range = pickRange(buildRangeCandidates(today, sm, startDay, em, endDay), today.ord);
    const isToday = today.ord >= range.start && today.ord <= range.end;
    let label;
    if (endDay === null) label = `${month}/${startDay}`;
    else if (endMonthRaw !== month) label = `${month}/${startDay}~${endMonthRaw}/${endDay}`;
    else label = `${month}/${startDay}~${endDay}`;
    return { label, isToday };
  }

  if (groups.dayList) {
    const days = raw.replace(/\s+/g, "").replace(/일$/, "").split(",").map(Number);
    if (days.some((day) => !Number.isInteger(day) || day < 1 || day > 31)) return null;
    let best = null;
    let bestDistance = Infinity;
    for (const monthOffset of [-1, 0, 1]) {
      const base = new Date(Date.UTC(today.year, today.month - 1 + monthOffset, 1));
      const year = base.getUTCFullYear();
      const month = base.getUTCMonth() + 1;
      const ords = days.map((day) => ordinal(year, month, day));
      const distance = Math.min(...ords.map((ord) => Math.abs(ord - today.ord)));
      const isToday = ords.includes(today.ord);
      if (isToday || distance < bestDistance) {
        best = { label: `${days.join(",")}일`, isToday };
        bestDistance = distance;
      }
      if (isToday) break;
    }
    return best;
  }

  if (groups.dayRange) {
    const parsed = raw.replace(/\s+/g, "").match(/^(\d{1,2})일?(?:[~\-–](\d{1,2}))?일$/);
    if (!parsed) return null;
    const startDay = Number(parsed[1]);
    const endDay = parsed[2] !== undefined ? Number(parsed[2]) : null;
    if (startDay < 1 || startDay > 31) return null;
    if (endDay !== null && (endDay < 1 || endDay > 31)) return null;
    const candidates = [];
    for (const monthOffset of [-1, 0, 1]) {
      const month = today.month + monthOffset;
      const { sm, em } = normalizeRange(month, startDay, month, endDay);
      const start = ordinal(today.year, sm, startDay);
      const end = endDay === null ? start : ordinal(today.year, em, endDay);
      candidates.push({ start, end: Math.max(start, end) });
    }
    const range = pickRange(candidates, today.ord);
    const isToday = today.ord >= range.start && today.ord <= range.end;
    const label = endDay === null ? `${startDay}일` : `${startDay}~${endDay}일`;
    return { label, isToday };
  }

  if (groups.weekday) {
    const compact = raw.replace(/\s+/g, " ");
    const m = compact.match(
      /^(?:(이번|다음|다다음)\s*주\s*)?(월|화|수|목|금|토|일)\s*(?:요일|욜)(?:\s*[~\-–]\s*(월|화|수|목|금|토|일)\s*(?:요일|욜))?$/
    );
    if (!m) return null;
    const prefix = m[1] || null;
    const startChar = m[2];
    const endChar = m[3] || null;
    const startDow = WEEKDAY[startChar];
    const daysSinceMon = (today.dow + 6) % 7;
    const weekStart = today.ord - daysSinceMon;
    let start;
    let end;
    if (prefix) {
      const weekOffset = WEEK_PREFIX[prefix] ?? 0;
      start = weekStart + weekOffset * 7 + ((startDow + 6) % 7);
      if (endChar) end = weekStart + weekOffset * 7 + ((WEEKDAY[endChar] + 6) % 7);
      else end = start;
      if (end < start) end += 7;
    } else if (endChar) {
      start = weekStart + ((startDow + 6) % 7);
      end = weekStart + ((WEEKDAY[endChar] + 6) % 7);
      if (end < start) end += 7;
    } else {
      const ahead = (startDow - today.dow + 7) % 7;
      start = today.ord + ahead;
      end = start;
    }
    const isToday = today.ord >= start && today.ord <= end;
    const label = `${prefix ? `${prefix} 주 ` : ""}${startChar}${endChar ? `~${endChar}` : ""}요일`;
    return { label, isToday };
  }

  if (groups.weekend) {
    const m = raw.replace(/\s+/g, " ").trim().match(/^(?:(이번|다음|다다음)\s*(?:주\s*)?)?주말$/);
    if (!m) return null;
    const prefix = m[1] || null;
    const daysSinceMon = (today.dow + 6) % 7;
    const weekStart = today.ord - daysSinceMon;
    const weekOffset = prefix ? WEEK_PREFIX[prefix] ?? 0 : 0;
    const start = weekStart + weekOffset * 7 + 5; // 토요일
    const end = start + 1; // 일요일
    const isToday = today.ord >= start && today.ord <= end;
    const label = `${prefix ? `${prefix} 주 ` : ""}주말`;
    return { label, isToday };
  }

  if (groups.futureWeek) {
    const m = raw.replace(/\s+/g, " ").trim().match(/^(다음|다다음)\s*주$/);
    if (!m) return null;
    return { label: `${m[1]} 주`, isToday: false };
  }

  return null;
}

function afterLastBreak(text) {
  for (let i = text.length - 1; i >= 0; i--) {
    if (".!?。\n".includes(text[i])) return text.slice(i + 1);
  }
  return text;
}

function beforeFirstBreak(text) {
  const match = text.match(/[.!?。\n]/);
  return match ? text.slice(0, match.index) : text;
}

function dateTokensIn(segment, today) {
  const tokens = [];
  DATE_TOKEN.lastIndex = 0;
  let match;
  while ((match = DATE_TOKEN.exec(segment))) {
    if (!match[0].length) {
      DATE_TOKEN.lastIndex += 1;
      continue;
    }
    const following = segment.slice(match.index + match[0].length);
    const token = parseDateToken(match, today, following);
    if (token) tokens.push({ ...token, index: match.index, end: match.index + match[0].length, raw: match[0] });
  }
  return tokens;
}

const BROADCAST_NOUN = /방송|라이브/;
const LIST_CONNECTOR = /[+&/,]|및|그리고|겸/;
const TIME_WORD = /\d{1,2}\s*시(?!간)|\d{1,2}:\d{2}/;

// 휴방 낱말 앞에 붙은 날짜 토큰을 고릅니다.
// "오늘 방송! + 휴방 공지" 처럼 "오늘" 이 오늘 방송을 꾸미는 말이면 휴방 날짜로 붙이지 않습니다.
function attachedDayOffToken(before, today) {
  const tokens = dateTokensIn(before, today);
  if (!tokens.length) return null;
  const token = tokens[tokens.length - 1];
  if (token.label === "오늘") {
    const between = before.slice(token.end);
    if (BROADCAST_NOUN.test(between) && (LIST_CONNECTOR.test(between) || TIME_WORD.test(between))) {
      const earlier = tokens
        .slice(0, -1)
        .reverse()
        .find((candidate) => candidate.label !== "오늘");
      return earlier || null;
    }
  }
  return token;
}

function collectDayOffMentions(text, nowMs) {
  const value = String(text || "");
  if (!value) return [];
  const today = kstToday(nowMs);
  const mentions = [];
  DAY_OFF_GLOBAL.lastIndex = 0;
  let match;
  while ((match = DAY_OFF_GLOBAL.exec(value))) {
    if (!match[0].length) {
      DAY_OFF_GLOBAL.lastIndex += 1;
      continue;
    }
    const start = match.index;
    const end = start + match[0].length;
    const before = afterLastBreak(value.slice(Math.max(0, start - 48), start));
    let token = attachedDayOffToken(before, today);
    if (!token) {
      const after = beforeFirstBreak(value.slice(end, end + 28));
      const tokens = dateTokensIn(after, today);
      token = tokens.length ? tokens[0] : null;
    }
    const suffix = /결방/.test(match[0]) ? "결방" : "휴방";
    mentions.push({
      isToday: Boolean(token && token.isToday),
      label: token ? `${token.label} ${suffix}` : null,
      suffix,
    });
  }
  return mentions;
}

/** 글의 휴방·결방 표현이 오늘인지, 아니면 어떤 날짜를 말하는지 읽습니다. */
export function extractDayOffInfo(text, { now = Date.now() } = {}) {
  const value = String(text || "");
  const mentions = collectDayOffMentions(value, now);
  if (!mentions.length) return { dayOff: false, dayOffLabel: null };
  const todayMention = mentions.find((mention) => mention.isToday);
  if (todayMention) return { dayOff: true, dayOffLabel: todayMention.label };
  // 다른 날을 가리키는 날짜가 붙은 휴방이 있으면 그 날짜를 라벨로 씁니다. (예: "4,5일 휴방", "내일 휴방")
  const dated = mentions.find((mention) => mention.label);
  if (dated) return { dayOff: false, dayOffLabel: dated.label };
  // 날짜가 없는 휴방은 오늘 방송 확정 신호가 있으면 다른 날·향후 휴방으로 봅니다.
  const generic = mentions[0];
  if (hasTodayBroadcastSignal(value)) {
    return { dayOff: false, dayOffLabel: `추후 ${generic.suffix}` };
  }
  return { dayOff: true, dayOffLabel: `오늘 ${generic.suffix}` };
}

/** 글 하나에서 시각과 휴방 여부·휴방 날짜를 함께 읽습니다. */
export function extractBroadcastInfo(text, { now = Date.now() } = {}) {
  const dayOff = extractDayOffInfo(text, { now });
  return {
    broadcastTime: extractBroadcastTime(text),
    dayOff: dayOff.dayOff,
    dayOffLabel: dayOff.dayOffLabel,
  };
}
