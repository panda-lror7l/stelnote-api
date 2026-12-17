import test from "node:test";
import assert from "node:assert/strict";

import { attachPreviews, fetchArticlePreview, htmlToPreview } from "../src/lib/notices.js";
import { articlePayload, lockedArticlePayload, stubResponse } from "./helpers.js";

test("본문 HTML을 한 줄 평문으로 다듬는다", () => {
  const html = `
    <div class="se-viewer">
      <p><span>오후 9시에!</span></p>
      <p><span>&#8203;</span></p>
      <p><span>오고 싶긴한데&nbsp;오늘 일정이 늦게 끝나서 10시에 올 수도 있어요 🥺</span></p>
      <p><span>&lt;휴방 아님&gt; &amp; 시간 변경</span></p>
    </div>`;
  assert.equal(
    htmlToPreview(html),
    "오후 9시에! 오고 싶긴한데 오늘 일정이 늦게 끝나서 10시에 올 수도 있어요 🥺 <휴방 아님> & 시간 변경"
  );
});

test("0폭 문자와 과한 공백을 지운다", () => {
  assert.equal(htmlToPreview("<p>\u200b</p><p>  안녕   하세요 </p>"), "안녕 하세요");
  assert.equal(htmlToPreview("<p>\u200b</p>"), "");
  assert.equal(htmlToPreview(null), "");
});

test("긴 본문은 180자에서 자르고 말줄임표를 붙인다", () => {
  const long = htmlToPreview(`<p>${"가나다라마바사".repeat(60)}</p>`);
  assert.equal(long.length, 180);
  assert.ok(long.endsWith("…"));
  assert.equal(htmlToPreview("<p>짧은 글</p>", 3), "짧은…");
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
  const longHtml = `<p>${"가나다라마바사아자차카타파하 ".repeat(30)}</p><p>오늘은 휴방입니다</p>`;
  const fetchImpl = async () => stubResponse(articlePayload({ contentHtml: longHtml }));
  const result = await fetchArticlePreview("900", { fetchImpl });
  assert.equal(result.preview.length, 180);
  assert.equal(result.broadcastTime, null);
  assert.equal(result.dayOff, true);

  const lateTime = `<p>${"본문 ".repeat(100)}</p><p>저녁 8시 반에 방송 켤게요</p>`;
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
