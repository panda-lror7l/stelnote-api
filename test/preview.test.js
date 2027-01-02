import test from "node:test";
import assert from "node:assert/strict";

import { attachPreviews, fetchArticlePreview, htmlToPreview } from "../src/lib/notices.js";
import { articlePayload, lockedArticlePayload, stubResponse } from "./helpers.js";

test("본문 HTML을 문단·줄바꿈을 살린 평문으로 다듬는다", () => {
  const html = `
    <div class="se-viewer">
      <p><span>오후 9시에!</span></p>
      <p><span>&#8203;</span></p>
      <p><span>오고 싶긴한데&nbsp;오늘 일정이 늦게 끝나서 10시에 올 수도 있어요 🥺</span></p>
      <p><span>&lt;휴방 아님&gt; &amp; 시간 변경</span></p>
    </div>`;
  assert.equal(
    htmlToPreview(html),
    "오후 9시에!\n\n오고 싶긴한데 오늘 일정이 늦게 끝나서 10시에 올 수도 있어요 🥺\n\n<휴방 아님> & 시간 변경"
  );
});

test("여러 줄 본문의 <br>·문단 경계를 줄바꿈으로 남기고 빈 줄은 최대 두 줄로 줄인다", () => {
  const html = "<div><p>첫째 줄<br>둘째 줄</p><div><span>셋째 줄</span></div><p>&nbsp;</p><p>&nbsp;</p><p>넷째 줄\t\u00a0  공백  정리</p></div>";
  assert.equal(
    htmlToPreview(html),
    "첫째 줄\n둘째 줄\n셋째 줄\n\n넷째 줄 공백 정리"
  );
  // 리스트 항목과 인용도 줄 단위로 나눕니다.
  assert.equal(htmlToPreview("<ul><li>하나</li><li>둘</li></ul><blockquote>인용</blockquote>"), "하나\n둘\n인용");
});

test("0폭 문자와 과한 공백을 지운다", () => {
  assert.equal(htmlToPreview("<p>\u200b</p><p>  안녕   하세요 </p>"), "안녕 하세요");
  assert.equal(htmlToPreview("<p>\u200b</p>"), "");
  assert.equal(htmlToPreview(null), "");
});

test("긴 본문은 3,500자까지 그대로 두고 넘으면 말줄임표를 붙인다", () => {
  const exactly = "가".repeat(3500);
  assert.equal(htmlToPreview(`<p>${exactly}</p>`), exactly);
  assert.equal(htmlToPreview(`<p>${exactly}</p>`).length, 3500);

  const over = htmlToPreview(`<p>${"가나다라마바사".repeat(600)}</p>`);
  assert.equal(over.length, 3500);
  assert.ok(over.endsWith("…"));
  assert.equal(htmlToPreview("<p>짧은 글</p>", 3), "짧은…");
});

test("3,500자 안의 여러 줄 공지는 줄바꿈을 그대로 두고 자르지 않는다", () => {
  const paragraphs = Array.from({ length: 200 }, (_, i) => `<p>${i + 1}번째 줄: ${"내용 ".repeat(4)}</p>`).join("");
  const preview = htmlToPreview(paragraphs);
  assert.ok(preview.length <= 3500);
  if (preview.length < paragraphs.replace(/<[^>]+>/g, "").length) assert.ok(preview.endsWith("…"));
  assert.match(preview, /1번째 줄: 내용 내용 내용 내용\n2번째 줄: 내용 내용 내용 내용/);
});

test("공개 글은 본문 앞부분을, 회원 전용 글은 null 을 돌려준다", async () => {
  const publicId = "1167112";
  const article = { contentHtml: "<p>오늘 방송은 9시에 켭니다</p>" };
  const fetchImpl = async (url) => {
    assert.match(url, /cafe-articleapi\/v2\.1\/cafes\/29424353\/articles\/1167112/);
    return stubResponse(articlePayload(article));
  };
  const open = await fetchArticlePreview(publicId, { fetchImpl });
  assert.deepEqual(open, { preview: "오늘 방송은 9시에 켭니다", locked: false, broadcastTime: "21:00", dayOff: false, dayOffLabel: null });

  const lockedFetch = async () => stubResponse(lockedArticlePayload(), { ok: false, status: 401 });
  const locked = await fetchArticlePreview("1167098", { fetchImpl: lockedFetch });
  assert.deepEqual(locked, { preview: null, locked: true, broadcastTime: null, dayOff: false, dayOffLabel: null });
});

test("본문이 길어 미리보기에서 잘려도 뒤쪽의 방송 시각을 찾고 휴방도 읽는다", async () => {
  const longHtml = `<p>${"가나다라마바사아자차카타파하 ".repeat(300)}</p><p>오늘은 휴방입니다</p>`;
  const fetchImpl = async () => stubResponse(articlePayload({ contentHtml: longHtml }));
  const result = await fetchArticlePreview("900", { fetchImpl });
  assert.equal(result.preview.length, 3500);
  assert.equal(result.broadcastTime, null);
  assert.equal(result.dayOff, true);

  const lateTime = `<p>${"본문 ".repeat(1300)}</p><p>저녁 8시 반에 방송 켤게요</p>`;
  const timeResult = await fetchArticlePreview("901", {
    fetchImpl: async () => stubResponse(articlePayload({ contentHtml: lateTime })),
  });
  assert.equal(timeResult.broadcastTime, "20:30");
  assert.doesNotMatch(timeResult.preview, /저녁 8시 반/);
});

test("타임아웃·네트워크 오류·이상한 응답은 null 로 넘어간다", async () => {
  const boom = async () => {
    throw new Error("timeout");
  };
  assert.deepEqual(await fetchArticlePreview("1", { fetchImpl: boom }), {
    preview: null,
    locked: false,
    broadcastTime: null,
    dayOff: false,
    dayOffLabel: null,
  });

  const serverError = async () => stubResponse({}, { ok: false, status: 500 });
  assert.deepEqual(await fetchArticlePreview("2", { fetchImpl: serverError }), {
    preview: null,
    locked: false,
    broadcastTime: null,
    dayOff: false,
    dayOffLabel: null,
  });

  const notReadable = async () => stubResponse(articlePayload({ isReadable: false }), { ok: true });
  assert.deepEqual(await fetchArticlePreview("3", { fetchImpl: notReadable }), {
    preview: null,
    locked: false,
    broadcastTime: null,
    dayOff: false,
    dayOffLabel: null,
  });
});

test("아오쿠모 린 오늘 공지 본문은 19:00 방송과 18~20일 휴방으로 나눠 읽는다", async () => {
  const now = Date.parse("2026-12-17T10:20:00+09:00");
  const html =
    "<p>오후 7시쯤에 옵니다! 오늘은 멤버들이랑 멧챠 코와이한 게임을 할거에요 이따 봐요 쿠리미들!! (그리고 18~20일은 휴방이에요!)</p>";
  const fetchImpl = async () => stubResponse(articlePayload({ contentHtml: html }));
  const result = await fetchArticlePreview("1167113", { fetchImpl, now });
  assert.equal(result.broadcastTime, "19:00");
  assert.equal(result.dayOff, false);
  assert.equal(result.dayOffLabel, "18~20일 휴방");

  const notices = [
    { id: "1167113", title: "오늘 방송!", broadcastTime: null, dayOff: false, dayOffLabel: null },
  ];
  const merged = await attachPreviews(notices, { fetchImpl, now });
  assert.equal(merged[0].broadcastTime, "19:00");
  assert.equal(merged[0].dayOff, false);
  assert.equal(merged[0].dayOffLabel, "18~20일 휴방");
});

test("아오쿠모 린 공지 — 오늘 방송과 다른 날 휴방이 섞이면 오늘 휴방이 아니라 방송으로 읽는다 (R-1007)", async () => {
  const now = Date.parse("2027-01-02T18:24:00+09:00");
  const title = "오늘 방송! + 휴방 공지!";
  const html = [
    "<p>오후 9시에 옵니다!</p>",
    "<p>14명을 위한 편지를 써볼게요 하하하</p>",
    "<p>그리고 이번주는 6일이 아닌 4,5일 이렇게 휴방이</p>",
    "<p>될 것 같습니다!!</p>",
    "<p>참고 부탁해요오오오옷!!!!</p>",
    "<p>구러면 좀 이따 봐요 쿠리미들~</p>",
  ].join("");
  const fetchImpl = async () => stubResponse(articlePayload({ subject: title, contentHtml: html }));
  const result = await fetchArticlePreview("1188817", { fetchImpl, now });
  assert.equal(result.broadcastTime, "21:00");
  assert.equal(result.dayOff, false);
  assert.equal(result.dayOffLabel, "4,5일 휴방");

  const notices = [
    {
      id: "1188817",
      title,
      broadcastTime: null,
      dayOff: false,
      dayOffLabel: "추후 휴방",
      tags: ["예정 휴방", "공지"],
    },
  ];
  const merged = await attachPreviews(notices, { fetchImpl, now });
  assert.equal(merged[0].broadcastTime, "21:00");
  assert.equal(merged[0].dayOff, false);
  assert.equal(merged[0].dayOffLabel, "4,5일 휴방");
  assert.deepEqual(merged[0].tags, ["예정 휴방", "공지"]);
});

test("읽은 미리보기는 캐시에 담고 다음에는 원본을 부르지 않는다", async () => {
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
    const fetchImpl = async () => {
      calls += 1;
      return stubResponse(articlePayload({ contentHtml: "<p>캐시 실험</p>" }));
    };
    assert.deepEqual(await fetchArticlePreview("777", { fetchImpl }), {
      preview: "캐시 실험",
      locked: false,
      broadcastTime: null,
      dayOff: false,
      dayOffLabel: null,
    });
    assert.deepEqual(await fetchArticlePreview("777", { fetchImpl }), {
      preview: "캐시 실험",
      locked: false,
      broadcastTime: null,
      dayOff: false,
      dayOffLabel: null,
    });
    assert.equal(calls, 1);
    assert.deepEqual([...store.keys()], ["https://stelnote-api.invalid/cache/article/777/preview-v6"]);

    // 실패는 캐시하지 않아 다음 요청에서 다시 시도합니다.
    const failing = async () => {
      calls += 1;
      throw new Error("boom");
    };
    await fetchArticlePreview("888", { fetchImpl: failing });
    await fetchArticlePreview("888", { fetchImpl: failing });
    assert.equal(calls, 3);
  } finally {
    if (previous === undefined) delete globalThis.caches;
    else globalThis.caches = previous;
  }
});

test("공개 글의 3,500자·줄바꿈 보존 미리보기가 캐시를 거쳐도 그대로 내려온다", async () => {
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
    const html = `<p>${Array.from({ length: 120 }, (_, i) => `${i + 1}번째 문단입니다.`).join("</p><p>")}</p>`;
    const fetchImpl = async () => stubResponse(articlePayload({ contentHtml: html }));
    const first = await fetchArticlePreview("780", { fetchImpl });
    const second = await fetchArticlePreview("780", { fetchImpl });
    assert.equal(first.preview, second.preview);
    assert.ok(second.preview.length > 1000 && second.preview.length <= 3500);
    assert.match(second.preview, /1번째 문단입니다\.\n2번째 문단입니다\./);
    assert.equal(store.size, 1);
  } finally {
    if (previous === undefined) delete globalThis.caches;
    else globalThis.caches = previous;
  }
});

test("목록 앞쪽에만 preview 를 붙이고 회원 전용 글은 표시한다", async () => {
  const notices = [
    { id: "1", title: "공개 글" },
    { id: "2", title: "회원 전용 글" },
    { id: "3", title: "범위 밖" },
  ];
  const fetchImpl = async (url) => {
    if (url.includes("/articles/1")) return stubResponse(articlePayload({ contentHtml: "<p>1번 본문</p>" }));
    if (url.includes("/articles/2")) return stubResponse(lockedArticlePayload(), { ok: false, status: 401 });
    throw new Error(`unexpected ${url}`);
  };

  const withPreviews = await attachPreviews(notices, { fetchImpl, max: 2 });
  assert.deepEqual(withPreviews[0].preview, "1번 본문");
  assert.equal(withPreviews[0].previewLocked, undefined);
  assert.equal(withPreviews[1].preview, null);
  assert.equal(withPreviews[1].previewLocked, true);
  assert.equal("preview" in withPreviews[2], false);
  // 원본 목록은 건드리지 않습니다.
  assert.equal("preview" in notices[0], false);
});

test("본문에서 찾은 방송 시각·휴방을 공지에 합치고 제목 시각은 덮어쓰지 않는다", async () => {
  const notices = [
    { id: "1", title: "오늘 방송", broadcastTime: null, dayOff: false },
    { id: "2", title: "오늘 21시 방송", broadcastTime: "21:00", dayOff: false },
    { id: "3", title: "휴방", broadcastTime: null, dayOff: true },
  ];
  const fetchImpl = async (url) => {
    if (url.includes("/articles/1")) {
      return stubResponse(articlePayload({ contentHtml: "<p>오후 8시에 방송 켤게요</p>" }));
    }
    if (url.includes("/articles/2")) {
      return stubResponse(articlePayload({ contentHtml: "<p>오후 10시에 방송 켤게요</p>" }));
    }
    return stubResponse(articlePayload({ contentHtml: "<p>오늘은 휴방입니다</p>" }));
  };
  const result = await attachPreviews(notices, { fetchImpl });
  assert.equal(result[0].broadcastTime, "20:00");
  assert.equal(result[1].broadcastTime, "21:00");
  assert.equal(result[2].dayOff, true);
  assert.equal(notices[0].broadcastTime, null, "원본은 그대로");
});

test("본문이 빈 공개 글과 회원 전용 글은 모두 preview null 이지만 previewLocked 로 갈린다", async () => {
  const emptyFetch = async () => stubResponse(articlePayload({ contentHtml: "<p>\u200b</p>" }));
  const empty = await fetchArticlePreview("910", { fetchImpl: emptyFetch });
  assert.deepEqual(empty, { preview: null, locked: false, broadcastTime: null, dayOff: false, dayOffLabel: null });

  const nullBody = await fetchArticlePreview("911", {
    fetchImpl: async () => stubResponse(articlePayload({ contentHtml: null })),
  });
  assert.equal(nullBody.preview, null);
  assert.equal(nullBody.locked, false);

  const lockedFetch = async () => stubResponse(lockedArticlePayload(), { ok: false, status: 401 });
  const locked = await fetchArticlePreview("912", { fetchImpl: lockedFetch });
  assert.equal(locked.preview, null);
  assert.equal(locked.locked, true);

  const notices = [
    { id: "910", title: "빈 본문 공개 글", broadcastTime: null, dayOff: false, dayOffLabel: null },
    { id: "912", title: "회원 전용 글", broadcastTime: null, dayOff: false, dayOffLabel: null },
  ];
  const withPreviews = await attachPreviews(notices, {
    fetchImpl: async (url) => (url.includes("/articles/910") ? emptyFetch() : lockedFetch()),
  });
  assert.equal(withPreviews[0].preview, null);
  assert.equal(withPreviews[0].previewLocked, undefined);
  assert.equal(withPreviews[1].preview, null);
  assert.equal(withPreviews[1].previewLocked, true);
});
