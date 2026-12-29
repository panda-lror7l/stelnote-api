import assert from "node:assert/strict";
import test from "node:test";
import { classifyClip, scoreClip } from "../src/lib/classifyClip.js";
import { cases } from "./fixtures/clip-cases.js";

for (const [title, primaryTag, secondaryTags] of cases) {
  test(`classifyClip: ${title}`, () => {
    assert.deepEqual(classifyClip(title), { primaryTag, secondaryTags }, JSON.stringify(scoreClip(title)));
  });
}

test("classifyClip: 빈 제목은 기타, 문자열이 아닌 입력은 TypeError", () => {
  assert.deepEqual(classifyClip("   "), { primaryTag: "기타", secondaryTags: [] });
  assert.throws(() => classifyClip(123), TypeError);
});
