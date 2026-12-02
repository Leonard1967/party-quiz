"""One-off importer: Quizduell v2.html -> quizzes/private/quizduell/quiz.json + img/."""
import base64
import hashlib
import json
import re
import shutil
import sys
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8")

SRC = Path(r"F:\downloads\Quizduell v2.html")
OUT = Path(__file__).resolve().parent.parent / "quizzes" / "private" / "quizduell"
EXT = {"image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp", "image/svg+xml": "svg"}

written = {}  # sha1 -> rel path, so identical images are stored once


def save_data_url(url, name):
    if not url:
        return None
    m = re.match(r"data:([^;,]+);base64,(.*)", url, re.S)
    mime, blob = m.group(1), base64.b64decode(m.group(2))
    digest = hashlib.sha1(blob).hexdigest()
    if digest in written:
        print(f"  {name}: same bytes as {written[digest]}, reused")
        return written[digest]
    rel = f"img/{name}.{EXT[mime]}"
    (OUT / rel).write_bytes(blob)
    written[digest] = rel
    print(f"  {rel} ({len(blob)} B)")
    return rel


def main():
    html = SRC.read_text(encoding="utf-8")
    line = next(ln for ln in html.splitlines() if ln.startswith("const DATA = "))
    data = json.loads(line[len("const DATA = "):].rstrip().rstrip(";"))

    m = re.search(r"let state = \{.*?teams: (\[.*?\])\s*\};", html)
    teams = re.findall(r"name: '([^']*)'", m.group(1)) if m else []
    teams = teams or ["Team 1", "Team 2"]

    if OUT.exists():
        shutil.rmtree(OUT)
    (OUT / "img").mkdir(parents=True)

    categories = []
    for ci, cat in enumerate(data["cats"], 1):
        questions = []
        for qi, q in enumerate(cat["qs"], 1):
            questions.append({
                "value": q["v"],
                "q": q["q"],
                "a": q["a"],
                "qImg": save_data_url(q.get("qi"), f"c{ci}-{qi}-{q['v']}-q"),
                "aImg": save_data_url(q.get("ai"), f"c{ci}-{qi}-{q['v']}-a"),
            })
        categories.append({"name": cat["name"], "questions": questions})

    quiz = {
        "title": "Quizduell",
        "mode": "board",
        "theme": "quizduell",
        "teams": teams,
        "valuePrefix": "",
        "wrong": 0.5,
        "logo": save_data_url(data.get("logo"), "logo"),
        "boards": [{"name": "Board 1", "categories": categories}],
    }
    (OUT / "quiz.json").write_text(json.dumps(quiz, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print("teams:", teams)
    print("wrote", OUT / "quiz.json")


main()
