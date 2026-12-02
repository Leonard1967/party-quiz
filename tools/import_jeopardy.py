"""One-off importer: Jeopardy v4 pptx -> quizzes/private/valorant-jeopardy/quiz.json + img/."""
import io
import json
import re
import shutil
import sys
from pathlib import Path

from PIL import Image
from pptx import Presentation
from pptx.enum.shapes import MSO_SHAPE_TYPE

sys.stdout.reconfigure(encoding="utf-8")

SRC = Path(r"F:\downloads\Jeopardy v4 zwei Boards.pptx")
OUT = Path(__file__).resolve().parent.parent / "quizzes" / "private" / "valorant-jeopardy"
CATEGORY_NAMES = [
    "Hintergrundwissen",
    "Errate den Ort",
    "Ingame-Mechaniken",
    "Wessen Ability?",
    "Welcher Agent steckt hinter den Emojis?",
]
MAX_SIDE = 1920
MAX_PNG_BYTES = 1.5 * 1024 * 1024

prs = Presentation(SRC)
slides = list(prs.slides)


def slide_no(slide):
    return slides.index(slide) + 1


def link_target(shape):
    target = shape.click_action.target_slide
    return target if target is not None else None


def iter_shapes(shapes):
    for sh in shapes:
        if sh.shape_type == MSO_SHAPE_TYPE.GROUP:
            yield from iter_shapes(sh.shapes)
        else:
            yield sh


def clean(text):
    lines = [re.sub(r" {2,}", " ", ln).rstrip() for ln in text.replace("\x0b", "\n").split("\n")]
    text = "\n".join(lines).strip()
    return re.sub(r" +\?", "?", text)


def body_text(slide):
    """Text of the slide minus the header (topmost text box) and click buttons."""
    texts = [sh for sh in iter_shapes(slide.shapes)
             if sh.has_text_frame and sh.text_frame.text.strip() and link_target(sh) is None]
    texts.sort(key=lambda sh: sh.top)
    body = texts[1:]
    if len(body) != 1:
        print(f"WARN slide {slide_no(slide)}: {len(body)} body text boxes")
    return "\n".join(clean(sh.text_frame.text) for sh in body)


def button_target(slide):
    targets = [link_target(sh) for sh in iter_shapes(slide.shapes) if link_target(sh) is not None]
    assert len(targets) == 1, f"slide {slide_no(slide)}: {len(targets)} buttons"
    return targets[0]


def save_picture(slide, name):
    pics = [sh for sh in iter_shapes(slide.shapes) if sh.shape_type == MSO_SHAPE_TYPE.PICTURE]
    if not pics:
        return None
    if len(pics) > 1:
        print(f"NOTE slide {slide_no(slide)}: {len(pics)} pictures, taking the largest")
    pic = max(pics, key=lambda sh: sh.width * sh.height)
    blob, ext = pic.image.blob, pic.image.ext.lower()
    img = Image.open(io.BytesIO(blob))
    changed = False
    if max(img.size) > MAX_SIDE:
        img.thumbnail((MAX_SIDE, MAX_SIDE), Image.LANCZOS)
        changed = True
    if ext == "png" and changed:
        buf = io.BytesIO()
        img.save(buf, "PNG", optimize=True)
        blob = buf.getvalue()
    elif ext in ("jpg", "jpeg") and changed:
        buf = io.BytesIO()
        img.convert("RGB").save(buf, "JPEG", quality=88)
        blob = buf.getvalue()
    elif changed:
        print(f"WARN slide {slide_no(slide)}: cannot re-encode {ext}, kept original")
    if ext == "png" and len(blob) > MAX_PNG_BYTES:
        buf = io.BytesIO()
        img.convert("RGB").save(buf, "JPEG", quality=88)
        blob, ext = buf.getvalue(), "jpg"
    if ext == "jpeg":
        ext = "jpg"
    rel = f"img/{name}.{ext}"
    (OUT / rel).write_bytes(blob)
    print(f"  slide {slide_no(slide)} -> {rel} ({img.size[0]}x{img.size[1]}, {len(blob)} B)")
    return rel


def main():
    if OUT.exists():
        shutil.rmtree(OUT)
    (OUT / "img").mkdir(parents=True)

    board = slides[1]
    shapes = [sh for sh in board.shapes if sh.has_text_frame]
    headers = sorted((sh for sh in shapes if link_target(sh) is None and sh.top > 300000
                      and sh.top < 1000000), key=lambda sh: sh.left)
    assert len(headers) == 5, len(headers)
    categories = []
    for ci, (hdr, name) in enumerate(zip(headers, CATEGORY_NAMES), 1):
        assert hdr.text_frame.text.strip().upper() == name.upper(), (hdr.text_frame.text, name)
        cells = sorted((sh for sh in shapes if sh.left == hdr.left and link_target(sh) is not None),
                       key=lambda sh: sh.top)
        questions = []
        for cell in cells:
            value = int(cell.text_frame.text.strip().lstrip("$"))
            q_slide = link_target(cell)
            a_slide = button_target(q_slide)
            assert button_target(a_slide) == board, f"slide {slide_no(a_slide)} does not return to board"
            print(f"c{ci} {value}: slides {slide_no(q_slide)}/{slide_no(a_slide)}")
            questions.append({
                "value": value,
                "q": body_text(q_slide),
                "a": body_text(a_slide),
                "qImg": save_picture(q_slide, f"c{ci}-{value}-q"),
                "aImg": save_picture(a_slide, f"c{ci}-{value}-a"),
            })
        categories.append({"name": name, "questions": questions})

    final_btn = [sh for sh in board.shapes if link_target(sh) is not None
                 and "final" in sh.text_frame.text.lower()]
    cat_slide = link_target(final_btn[0])
    q_slide = button_target(cat_slide)
    a_slide = button_target(q_slide)
    print(f"final: slides {slide_no(cat_slide)}/{slide_no(q_slide)}/{slide_no(a_slide)}")
    final = {
        "category": body_text(cat_slide).split("\n")[-1],
        "q": body_text(q_slide),
        "a": body_text(a_slide),
        "qImg": save_picture(q_slide, "final-q"),
        "aImg": save_picture(a_slide, "final-a"),
    }

    quiz = {
        "title": "Valorant Jeopardy",
        "mode": "board",
        "theme": "jeopardy",
        "teams": ["Team 1", "Team 2"],
        "valuePrefix": "$",
        "wrong": 1,
        "logo": None,
        "boards": [{"name": "Board 1", "categories": categories}],
        "final": final,
    }
    (OUT / "quiz.json").write_text(json.dumps(quiz, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print("wrote", OUT / "quiz.json")


main()
