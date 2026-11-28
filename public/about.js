const el = id => document.getElementById(id);
const row = el('aboutPaintingRow');
const figure = el('aboutFigure');
const note = el('aboutNote');

// Point the hand-drawn arrow left (side by side) or up (stacked), chosen by measuring
// whether the note dropped below the figure once the row wrapped.
function checkStacked() {
  if (!row || !figure || !note) return;
  const stacked = note.getBoundingClientRect().top > figure.getBoundingClientRect().bottom - 20;
  row.dataset.stacked = String(stacked);
}
if (row) {
  const ro = new ResizeObserver(checkStacked);
  ro.observe(document.body);
  requestAnimationFrame(checkStacked);
  window.addEventListener('resize', checkStacked);
}
