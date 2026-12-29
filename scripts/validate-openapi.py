"""OpenAPI 3.1 명세와 응답 예시, classifyClip 결과 25건를 검사합니다.

저장소 루트 기준으로 실행합니다: python3 scripts/validate-openapi.py
선택 인자: v1 응답 JSON 파일들을 저장한 디렉터리.
"""
import json
from pathlib import Path
import subprocess
import sys

import yaml
from jsonschema import Draft202012Validator, FormatChecker
from openapi_spec_validator import validate

ROOT = Path(__file__).resolve().parent.parent
spec = yaml.safe_load((ROOT / "openapi.yaml").read_text(encoding="utf-8"))
validate(spec)
print("OpenAPI 3.1 OK")
comp = spec["components"]


def validator(schema):
    return Draft202012Validator({"components": comp, **schema}, format_checker=FormatChecker())


def schema_for(path):
    return spec["paths"][path]["get"]["responses"]["200"]["content"]["application/json"]["schema"]


for path, definition in spec["paths"].items():
    operation = definition["get"]
    responses = operation["responses"]
    assert "content" not in comp["responses"][responses["304"]["$ref"].split("/")[-1]]
    for status, entry in responses.items():
        if status in ("200", "304"):
            continue
        media = comp["responses"][entry["$ref"].split("/")[-1]]["content"]["application/problem+json"]
        if "example" in media:
            assert media["example"]["status"] == int(status)
            validator(media["schema"]).validate(media["example"])
    for ex in responses["200"]["content"]["application/json"].get("examples", {}).values():
        validator(schema_for(path)).validate(comp["examples"][ex["$ref"].split("/")[-1]]["value"])
print("Response examples OK")

data = subprocess.check_output(
    [
        "node",
        "--input-type=module",
        "-e",
        """
import { classifyClip } from './src/lib/classifyClip.js';
import { cases } from './test/fixtures/clip-cases.js';
console.log(JSON.stringify(cases.map(([title]) => ({title, ...classifyClip(title)}))));
""",
    ],
    cwd=ROOT,
)
rows = json.loads(data)
sample = comp["examples"]["Clips"]["value"]["clips"][0]
clip = validator(comp["schemas"]["Clip"])
assert len(rows) == 25 and len({row["title"] for row in rows}) == 25
assert {**sample, **rows[0]} == sample
for row in rows:
    clip.validate({**sample, **row})
for primary, secondary in [
    ("기타", ["노래"]),
    ("게임", ["기타"]),
    ("토크", ["노래", "노래"]),
    ("합방", ["게임", "노래", "토크"]),
    ("기타", ["기타"]),
    ("미등록", []),
    *((tag, [tag]) for tag in comp["schemas"]["ClipTag"]["enum"]),
]:
    assert not clip.is_valid({**sample, "primaryTag": primary, "secondaryTags": secondary})
print("25 classifications and invalid tag combinations OK")

if len(sys.argv) > 1:
    for filename, path in {
        "api.json": "",
        "members.json": "/members",
        "status.json": "/status",
        "chat-stats.json": "/live/chat-stats",
        "filter.txt": "/live/chat-stats",
        "notices.json": "/notices",
        "important.json": "/notices",
        "urgent.txt": "/notices",
        "official.txt": "/notices",
        "songs.json": "/songs",
        "all.txt": "/songs",
    }.items():
        payload = json.loads((Path(sys.argv[1]) / filename).read_text(encoding="utf-8"))
        validator(schema_for("/api" + path)).validate(payload)
        print(filename, "OK")
