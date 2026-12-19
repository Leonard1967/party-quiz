// Shrinks the category labels of a .tb board until each one fills its box in at most two lines.
export function fitCats(wrap) {
  wrap.querySelectorAll('.tb-cat span').forEach(sp => {
    const box = sp.parentElement, H = box.clientHeight * 0.88;
    if (!H) return;
    let fs = Math.min(H * 0.62, box.clientWidth * 0.22);
    const set = () => { sp.style.fontSize = fs + 'px'; };
    set();
    while (fs > 8 && (sp.scrollWidth > sp.clientWidth + 1 || sp.offsetHeight > H || sp.offsetHeight > fs * 1.08 * 2.1)) { fs -= 1; set(); }
    fs *= 0.9; set();
  });
}
