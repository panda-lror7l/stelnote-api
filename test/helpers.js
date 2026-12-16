export function stubResponse(data, { ok = true, status = 200 } = {}) {
  return { ok, status, async json() { return data; }, async text() { return JSON.stringify(data); } };
}

export function article(overrides = {}) {
  return {
    articleId: 1000,
    subject: "오늘 방송",
    writerNickname: "아라하시 타비",
    menuId: 152,
    menuName: "⭐│타비",
    writeDateTimestamp: Date.parse("2026-12-13T10:00:00+09:00"),
    blindArticle: false,
    ...overrides,
  };
}

export function cafePayload(list) {
  return { message: { status: "200", result: { cafeId: 29424353, articleList: list } } };
}

export function livePayload(overrides = {}) {
  return {
    code: 200,
    content: {
      liveId: 1,
      liveTitle: "명조 공방 같이 보기 !",
      status: "OPEN",
      concurrentUserCount: 3378,
      liveCategory: "talk",
      liveCategoryValue: "talk",
      openDate: "2026-12-13 20:39:05",
      liveImageUrl: "https://example.com/thumb/image_{type}.jpg",
      ...overrides,
    },
  };
}

/** 다시보기 목록 API 응답. */
export function videoPayload(list = []) {
  return { code: 200, content: { page: 0, size: list.length, data: list } };
}

/** 다시보기 한 건. publishDate 는 KST 표기 문자열입니다. */
export function replay(overrides = {}) {
  const publishDate = overrides.publishDate || "2026-12-13 20:00:00";
  const duration = overrides.duration === undefined ? 3600 : overrides.duration;
  const publishDateAt =
    overrides.publishDateAt === undefined
      ? Date.parse(`${publishDate.replace(" ", "T")}+09:00`)
      : overrides.publishDateAt;
  return {
    videoNo: 111,
    videoId: "ABCDEF",
    videoTitle: "명조 공방 같이 보기 !",
    videoType: "REPLAY",
    publishDate,
    publishDateAt,
    duration,
    thumbnailImageUrl: "https://example.com/vod.jpg",
    readCount: 541,
    videoCategoryValue: "talk",
    ...overrides,
  };
}

/** 카페 글 본문 API 응답. 공개 글 모양입니다. */
export function articlePayload({ contentHtml = "<p>안녕하세요</p>", isReadable = true } = {}) {
  return { result: { article: { id: 1000, subject: "제목", contentHtml, isReadable } } };
}

/** 회원 전용 글 응답(로그인 필요). */
export function lockedArticlePayload() {
  return { result: { errorCode: "0004", reason: "로그인하지 않았습니다.", message: "errorCode: 0004, message: 로그인 하지 않음" } };
}
