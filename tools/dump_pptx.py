import sys
sys.stdout.reconfigure(encoding="utf-8")
from pptx import Presentation
from pptx.util import Emu
p = Presentation(sys.argv[1])
for i, s in enumerate(p.slides, 1):
    parts = []
    for sh in s.shapes:
        t = sh.shape_type
        txt = sh.text_frame.text.replace("\n", " | ") if sh.has_text_frame and sh.text_frame.text.strip() else ""
        link = ""
        if sh.has_text_frame:
            for para in sh.text_frame.paragraphs:
                for r in para.runs:
                    if r.hyperlink and r.hyperlink._hlinkClick is not None:
                        link = " ->link"
        if getattr(sh, "click_action", None) and sh.click_action.target_slide is not None:
            link = " ->slide%d" % (p.slides.index(sh.click_action.target_slide) + 1)
        if t == 13:
            parts.append("[PIC %dx%d]" % (sh.width // 12700, sh.height // 12700))
        elif txt:
            parts.append(txt[:110] + link)
    print(i, " || ".join(parts))
