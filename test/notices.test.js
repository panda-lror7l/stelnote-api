import test from "node:test";
import assert from "node:assert/strict";

import {
  OFFICIAL_BOARD,
  collectNotices,
  decodeEntities,
  fetchMemberNotices,
  filterNotices,
  isUrgent,
  parseNoticeQuery,
  tagsFor,
} from "../src/lib/notices.js";
import { findMember } from "../src/data/members.js";
import { article, cafePayload, stubResponse } from "./helpers.js";

test("제목의 HTML 엔티티를 풀어 쓴다", () => {
  assert.equal(decodeEntities("&quot;오늘&quot; &amp; 내일"), '"오늘" & 내일');
  assert.equal(decodeEntities("&lt;공지&gt;"), "<공지>");
});

test("제목에서 표준 태그를 찾는다", () => {
  assert.deepEqual(tagsFor("오늘은 휴방입니다"), ["휴방"]);
  assert.deepEqual(tagsFor("방송 시간 변경 안내"), ["시간변경", "공지"]);
  assert.deepEqual(tagsFor("시간병경!!"), ["시간변경"]);
  assert.deepEqual(tagsFor("합방 공지"), ["합방", "공지"]);
  assert.deepEqual(tagsFor("오늘은 아무래도"), []);
});

test("일정이 흔들리는 글만 긴급으로 본다", () => {
  assert.equal(isUrgent({ tags: ["휴방"] }), true);
  assert.equal(isUrgent({ tags: ["예정 휴방"] }), true);
  assert.equal(isUrgent({ tags: ["공지"] }), false);
});

test("오늘 방송과 다른 날 휴방이 섞인 제목은 예정 휴방 배지로 분류한다 (R-1007)", () => {
  assert.deepEqual(tagsFor("오늘 방송! + 휴방 공지!"), ["예정 휴방", "공지"]);
  assert.deepEqual(tagsFor("오늘 방송! + 내일 휴방"), ["예정 휴방"]);
  assert.deepEqual(tagsFor("오늘은 휴방입니다"), ["휴방"]);
  assert.deepEqual(tagsFor("휴방 공지! ㅠㅠ"), ["휴방", "공지"]);
});

test("오늘 방송과 휴방이 섞인 제목은 dayOff 를 false 로 두고 예정 휴방 라벨을 남긴다", async () => {
  const member = findMember("rin");
  const now = Date.parse("2027-01-02T18:24:00+09:00");
  const fetchImpl = async () =>
    stubResponse(
      cafePayload([
        article({
          articleId: 2301,
          subject: "오늘 방송! + 휴방 공지!",
          writeDateTimestamp: Date.parse("2027-01-02T17:18:00+09:00"),
        }),
      ])
    );
  const notices = await fetchMemberNotices(member, { fetchImpl, now });
  assert.deepEqual(notices[0].tags, ["예정 휴방", "공지"]);
  assert.equal(notices[0].dayOff, false);
  assert.equal(notices[0].dayOffLabel, "추후 휴방");
  assert.equal(isUrgent(notices[0]), true);
});

test("쿼리 기본값과 검증", () => {
  const base = parseNoticeQuery(new URLSearchParams(""));
  assert.equal(base.limit, 20);
  assert.equal(base.type, "");
  assert.equal(base.member, null);
  assert.equal(base.scope, "members");

  assert.equal(parseNoticeQuery(new URLSearchParams("limit=999")).limit, 50);
  assert.equal(parseNoticeQuery(new URLSearchParams("limit=3")).limit, 3);
  assert.equal(parseNoticeQuery(new URLSearchParams("member=tabi")).member.id, "tabi");
  assert.equal(parseNoticeQuery(new URLSearchParams("member=TABI")).member.id, "tabi");

  assert.equal(parseNoticeQuery(new URLSearchParams("limit=0")).error.code, "invalid_limit");
  assert.equal(parseNoticeQuery(new URLSearchParams("limit=abc")).error.code, "invalid_limit");
  assert.equal(parseNoticeQuery(new URLSearchParams("member=nope")).error.code, "unknown_member");
  assert.equal(parseNoticeQuery(new URLSearchParams("type=urgent")).type, "urgent");
  assert.equal(parseNoticeQuery(new URLSearchParams("type=hot")).error.code, "invalid_type");
});

test("scope 쿼리 기본값과 검증", () => {
  assert.equal(parseNoticeQuery(new URLSearchParams("")).scope, "members");
  assert.equal(parseNoticeQuery(new URLSearchParams("scope=members")).scope, "members");
  assert.equal(parseNoticeQuery(new URLSearchParams("scope=official")).scope, "official");
  assert.equal(parseNoticeQuery(new URLSearchParams("scope=ALL")).scope, "all");
  assert.equal(parseNoticeQuery(new URLSearchParams("scope=hot")).error.code, "invalid_scope");
  assert.equal(parseNoticeQuery(new URLSearchParams("scope=official&member=tabi")).error.code, "invalid_scope");
  assert.equal(parseNoticeQuery(new URLSearchParams("scope=official&member=nobody")).error.code, "unknown_member");
  const both = parseNoticeQuery(new URLSearchParams("scope=all&member=tabi&limit=5"));
  assert.equal(both.scope, "all");
  assert.equal(both.member.id, "tabi");
  assert.equal(OFFICIAL_BOARD.cafeMenuId, 130);
  assert.equal(OFFICIAL_BOARD.id, "official");
});

test("멤버 게시판 글을 공지 형태로 바꾼다", async () => {
  const member = findMember("tabi");
  const fetchImpl = async (url) => {
    assert.match(url, /search\.menuid=152/);
    return stubResponse(
      cafePayload([
        article({ articleId: 2001, subject: "오늘 &quot;휴방&quot; 합니다" }),
        article({ articleId: 2002, subject: "블라인드", blindArticle: true }),
      ])
    );
  };

  const notices = await fetchMemberNotices(member, { fetchImpl });
  assert.equal(notices.length, 1);
  assert.deepEqual(
    {
      id: notices[0].id,
      memberId: notices[0].memberId,
      memberName: notices[0].memberName,
      source: notices[0].source,
      menuId: notices[0].menuId,
      title: notices[0].title,
      url: notices[0].url,
      menuName: notices[0].menuName,
      timestamp: notices[0].timestamp,
      isImportant: notices[0].isImportant,
      tags: notices[0].tags,
    },
    {
      id: "2001",
      memberId: "tabi",
      memberName: "아라하시 타비",
      source: "member",
      menuId: 152,
      title: '오늘 "휴방" 합니다',
      url: "https://cafe.naver.com/tteokbokk1/2001",
      menuName: "⭐│타비",
      timestamp: "2026-12-13T01:00:00.000Z",
      isImportant: true,
      tags: ["휴방"],
    }
  );
});

test("제목에 적힌 방송 시각과 휴방을 공지에 담는다", async () => {
  const member = findMember("tabi");
  const fetchImpl = async () =>
    stubResponse(
      cafePayload([
        article({ articleId: 2101, subject: "오늘 저녁 8시 반에 방송!", writeDateTimestamp: Date.parse("2026-12-16T12:00:00+09:00") }),
        article({ articleId: 2102, subject: "오늘은 휴방입니다", writeDateTimestamp: Date.parse("2026-12-16T11:00:00+09:00") }),
        article({ articleId: 2103, subject: "오늘은 아무래도", writeDateTimestamp: Date.parse("2026-12-16T10:00:00+09:00") }),
      ])
    );
  const notices = await fetchMemberNotices(member, { fetchImpl, now: Date.parse("2026-12-16T12:00:00+09:00") });
  const byId = Object.fromEntries(notices.map((notice) => [notice.id, notice]));
  assert.equal(byId["2101"].broadcastTime, "20:30");
  assert.equal(byId["2101"].dayOff, false);
  assert.equal(byId["2101"].dayOffLabel, null);
  assert.equal(byId["2102"].broadcastTime, null);
  assert.equal(byId["2102"].dayOff, true);
  assert.equal(byId["2102"].dayOffLabel, "오늘 휴방");
  assert.equal(byId["2103"].broadcastTime, null);
  assert.equal(byId["2103"].dayOff, false);
  assert.equal(byId["2103"].dayOffLabel, null);
});

test("제목에 날짜가 붙은 휴방은 오늘이 아니면 dayOff 를 false 로 둔다", async () => {
  const member = findMember("tabi");
  const fetchImpl = async () =>
    stubResponse(
      cafePayload([
        article({ articleId: 2201, subject: "12/18 휴방", writeDateTimestamp: Date.parse("2026-12-17T10:00:00+09:00") }),
      ])
    );
  const notices = await fetchMemberNotices(member, {
    fetchImpl,
    now: Date.parse("2026-12-17T10:20:00+09:00"),
  });
  assert.equal(notices[0].dayOff, false);
  assert.equal(notices[0].dayOffLabel, "12/18 휴방");
});

test("공지가 없는 멤버는 외부 호출 없이 빈 배열", async () => {
  let called = 0;
  const notices = await fetchMemberNotices(findMember("gangji"), {
    fetchImpl: async () => {
      called += 1;
      return stubResponse(cafePayload([]));
    },
  });
  assert.deepEqual(notices, []);
  assert.equal(called, 0);
});

test("여러 게시판을 합치고 중복을 지우며 최신 순으로 정렬한다", async () => {
  const fetchImpl = async (url) => {
    if (url.includes("menuid=152")) {
      return stubResponse(
        cafePayload([
          article({ articleId: 1, writeDateTimestamp: Date.parse("2026-12-13T11:00:00+09:00") }),
          article({ articleId: 2, writeDateTimestamp: Date.parse("2026-12-13T09:00:00+09:00") }),
        ])
      );
    }
    return stubResponse(
      cafePayload([article({ articleId: 3, writeDateTimestamp: Date.parse("2026-12-13T12:00:00+09:00") })])
    );
  };

  const { notices, failed } = await collectNotices({
    members: [findMember("tabi"), findMember("hina"), findMember("tabi")],
    fetchImpl,
  });

  assert.deepEqual(failed, []);
  assert.deepEqual(
    notices.map((notice) => notice.id),
    ["3", "1", "2"]
  );
});

test("한 게시판이 실패해도 나머지는 돌려준다", async () => {
  const fetchImpl = async (url) => {
    if (url.includes("menuid=152")) throw new Error("boom");
    return stubResponse(cafePayload([article({ articleId: 9 })]));
  };

  const { notices, failed } = await collectNotices({
    members: [findMember("tabi"), findMember("hina")],
    fetchImpl,
  });

  assert.deepEqual(failed, ["tabi"]);
  assert.equal(notices.length, 1);
  assert.equal(notices[0].memberId, "hina");
});

test("멤버·키워드·종류로 거른다", () => {
  const list = [
    { id: "1", memberId: "tabi", title: "오늘 휴방", isImportant: true, tags: ["휴방"] },
    { id: "2", memberId: "tabi", title: "잡담", isImportant: false, tags: [] },
    { id: "3", memberId: "hina", title: "시간 변경", isImportant: true, tags: ["시간변경"] },
  ];

  assert.deepEqual(filterNotices(list, { memberId: "tabi" }).map((n) => n.id), ["1", "2"]);
  assert.deepEqual(filterNotices(list, { type: "important" }).map((n) => n.id), ["1", "3"]);
  assert.deepEqual(filterNotices(list, { type: "urgent" }).map((n) => n.id), ["1", "3"]);
  assert.deepEqual(filterNotices(list, { keyword: "휴방" }).map((n) => n.id), ["1"]);
});

test("기본 scope(members)는 멤버 게시판만 불러 공식 공지사항 게시판을 부르지 않는다", async () => {
  const requested = [];
  const fetchImpl = async (url) => {
    requested.push(url);
    return stubResponse(cafePayload([article({ articleId: 10, menuId: 152 })]));
  };
  const { notices } = await collectNotices({
    members: [findMember("tabi"), findMember("hina")],
    fetchImpl,
    useCache: false,
  });
  assert.equal(requested.length, 2);
  assert.ok(requested.every((url) => !url.includes("menuid=130")));
  assert.ok(notices.every((notice) => notice.source === "member"));
});

test("scope=official 은 스텔라이브 공지사항 게시판(menuId 130)만 공지 모양으로 읽는다", async () => {
  const requested = [];
  const fetchImpl = async (url) => {
    requested.push(url);
    assert.match(url, /search\.menuid=130/);
    return stubResponse(
      cafePayload([
        article({
          articleId: 1178342,
          menuId: 130,
          menuName: "공지사항",
          writerNickname: "스텔라이브",
          subject: "스텔라이브 에버리스 사키하네 후야 신의상 공개!",
          writeDateTimestamp: Date.parse("2026-12-25T10:00:00+09:00"),
        }),
        article({ articleId: 1178343, menuId: 130, menuName: "공지사항", subject: "블라인드", blindArticle: true }),
      ])
    );
  };
  const { notices, failed } = await collectNotices({ scope: "official", fetchImpl, useCache: false });
  assert.deepEqual(failed, []);
  assert.equal(requested.length, 1);
  assert.equal(notices.length, 1);
  assert.equal(notices[0].id, "1178342");
  assert.equal(notices[0].memberId, "official");
  assert.equal(notices[0].memberName, "스텔라이브");
  assert.equal(notices[0].source, "official");
  assert.equal(notices[0].menuId, 130);
  assert.equal(notices[0].menuName, "공지사항");
  assert.equal(notices[0].url, "https://cafe.naver.com/tteokbokk1/1178342");
});

test("scope=all 은 멤버 게시판과 공식 공지사항 게시판을 합쳐 최신 순으로 돌려준다", async () => {
  const requested = [];
  const fetchImpl = async (url) => {
    requested.push(url);
    if (url.includes("menuid=130")) {
      return stubResponse(
        cafePayload([
          article({
            articleId: 500,
            menuId: 130,
            menuName: "공지사항",
            writeDateTimestamp: Date.parse("2026-12-25T12:00:00+09:00"),
          }),
        ])
      );
    }
    return stubResponse(
      cafePayload([
        article({ articleId: 400, menuId: 152, writeDateTimestamp: Date.parse("2026-12-25T11:00:00+09:00") }),
      ])
    );
  };
  const { notices } = await collectNotices({
    scope: "all",
    members: [findMember("tabi")],
    fetchImpl,
    useCache: false,
  });
  assert.ok(requested.some((url) => url.includes("menuid=130")));
  assert.ok(requested.some((url) => url.includes("menuid=152")));
  assert.deepEqual(
    notices.map((notice) => [notice.id, notice.source]),
    [
      ["500", "official"],
      ["400", "member"],
    ]
  );
});

test("공식 공지사항 게시판이 실패해도 멤버 공지는 그대로 돌려준다", async () => {
  const fetchImpl = async (url) => {
    if (url.includes("menuid=130")) throw new Error("boom");
    return stubResponse(cafePayload([article({ articleId: 600, menuId: 152 })]));
  };
  const { notices, failed } = await collectNotices({
    scope: "all",
    members: [findMember("tabi")],
    fetchImpl,
    useCache: false,
  });
  assert.deepEqual(failed, ["official"]);
  assert.equal(notices.length, 1);
  assert.equal(notices[0].memberId, "tabi");
});

test("articleList 가 배열이 아니면 수집 실패로 던진다", async () => {
  const member = findMember("tabi");
  const malformed = [
    {},
    { message: {} },
    { message: { result: {} } },
    { message: { result: { articleList: null } } },
    { message: { result: { articleList: "nope" } } },
    { message: { result: { articleList: { articleId: 1 } } } },
  ];
  for (const payload of malformed) {
    await assert.rejects(
      () => fetchMemberNotices(member, { fetchImpl: async () => stubResponse(payload), useCache: false }),
      /articleList missing/
    );
  }
});

test("정상적인 빈 articleList 는 실패가 아니라 빈 목록이다", async () => {
  const member = findMember("tabi");
  const notices = await fetchMemberNotices(member, {
    fetchImpl: async () => stubResponse(cafePayload([])),
    useCache: false,
  });
  assert.deepEqual(notices, []);

  const official = await collectNotices({
    scope: "official",
    fetchImpl: async () => stubResponse(cafePayload([])),
    useCache: false,
  });
  assert.deepEqual(official.notices, []);
  assert.deepEqual(official.failed, []);
});

test("잘못된 articleList 응답은 failedMembers 에 남긴다", async () => {
  const malformedOfficial = await collectNotices({
    scope: "official",
    fetchImpl: async () => stubResponse({ message: { result: {} } }),
    useCache: false,
  });
  assert.deepEqual(malformedOfficial.notices, []);
  assert.deepEqual(malformedOfficial.failed, ["official"]);

  const fetchImpl = async (url) => {
    if (url.includes("menuid=152")) return stubResponse({ message: { result: { articleList: null } } });
    return stubResponse(cafePayload([article({ articleId: 700, menuId: 149 })]));
  };
  const mixed = await collectNotices({
    members: [findMember("tabi"), findMember("hina")],
    fetchImpl,
    useCache: false,
  });
  assert.deepEqual(mixed.failed, ["tabi"]);
  assert.equal(mixed.notices.length, 1);
  assert.equal(mixed.notices[0].memberId, "hina");
});
