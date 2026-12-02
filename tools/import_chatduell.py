"""One-off importer: Minecraft Chat-Duell v2.html -> quizzes/private/minecraft-chatduell/quiz.json."""
import json
import re
import sys
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8")

SRC = Path(r"F:\downloads\Minecraft Chat-Duell v2.html")
OUT = Path(__file__).resolve().parent.parent / "quizzes" / "private" / "minecraft-chatduell"


def js_array(html, name):
    """Parse `const NAME=[...];` (JS literal with bare keys and trailing commas) via json.loads."""
    m = re.search(rf"const {name}=(\[.*?\n\]);", html, re.S)
    src = re.sub(r"([{,]\s*)([A-Za-z_]\w*)\s*:", r'\1"\2":', m.group(1))
    src = re.sub(r",(\s*[\]}])", r"\1", src)
    return json.loads(src)


def main():
    html = SRC.read_text(encoding="utf-8")
    rounds = js_array(html, "ROUNDS")
    final = js_array(html, "FINAL")
    quiz = {
        "title": "Minecraft Chat-Duell",
        "mode": "feud",
        "teams": ["Team Rot", "Team Blau"],
        "rounds": [{"q": r["q"], "answers": [{"text": a[0], "points": a[1]} for a in r["a"]]}
                   for r in rounds],
        "final": {"questions": [
            {"q": f["q"], "answers": [{"text": a[0], "points": a[1], "estimated": len(a) > 2 and a[2] == 1}
                                      for a in f["a"]]}
            for f in final]},
    }
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "quiz.json").write_text(json.dumps(quiz, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"{len(quiz['rounds'])} rounds, {len(quiz['final']['questions'])} final questions")
    print("wrote", OUT / "quiz.json")


main()
