const canvas = document.getElementById('grid');
const ctx = canvas.getContext('2d');
const label = document.getElementById('reset');

const CELL = 24;          // size of one grid square at 100% zoom
const MAJOR = 5;          // every 5th line is darker
const MIN = 0.1, MAX = 8; // zoom limits

// x, y = the grid point shown at the center of the screen, so resizing keeps it centered
const view = { x: 0, y: 0, zoom: 1 };

// The chosen squares, as { col, row } or null. Pathfinding code can read these.
const points = { start: null, end: null };
// Wall squares, stored as "col,row". Pathfinding code should use isWall().
const walls = new Set();
const isWall = (col, row) => walls.has(`${col},${row}`);

let mode = null;      // 'start', 'end', 'wall', or null for no tool (dragging just pans)
let stroke = null;    // the wall line being drawn right now
let hover = null;     // square under the mouse
let width = 0, height = 0, dpr = 1, queued = false;
let searches = [];    // the pathfinding runs being shown, one per half of the grid (see startSearch())
let compare = false;  // true when the grid is split to race two algorithms
let notice = '';      // one-off message shown in the info row

// In compare mode the canvas is split into two halves that show the same view of the grid
const paneWidth = () => compare ? Math.floor(width / 2) : width;

function redraw() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(draw);
}

function draw() {
  queued = false;
  const css = getComputedStyle(document.documentElement);
  const color = name => css.getPropertyValue(name).trim();

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = color('--paper');
  ctx.fillRect(0, 0, width, height);

  // Draw each half separately, clipped so it can't spill into the other
  const w = paneWidth();
  for (let i = 0; i < (compare ? 2 : 1); i++) {
    ctx.save();
    ctx.translate(i * w, 0);
    ctx.beginPath();
    ctx.rect(0, 0, w, height);
    ctx.clip();
    drawPane(searches[i], w, color);
    ctx.restore();
  }
  if (compare) {
    ctx.fillStyle = color('--ink');
    ctx.fillRect(w - 1, 0, 2, height); // divider between the halves
  }
  label.textContent = Math.round(view.zoom * 100) + '%';
}

// Draw the grid, one search and the markers into an area `width` wide.
// The parameters shadow the globals of the same name, so this code is unchanged from the single view.
function drawPane(search, width, color) {
  const step = CELL * view.zoom;
  const originX = width / 2 - view.x * view.zoom;
  const originY = height / 2 - view.y * view.zoom;
  const snap = v => (Math.round(v * dpr) + 0.5) / dpr; // keeps lines crisp
  const corner = cell => [originX + cell.col * step, originY + cell.row * step];
  const onScreen = (x, y) => x <= width && y <= height && x + step >= 0 && y + step >= 0;
  const fillKey = key => {
    const [col, row] = key.split(',').map(Number);
    const [x, y] = corner({ col, row });
    if (onScreen(x, y)) ctx.fillRect(x, y, step + 0.5, step + 0.5);
  };

  // Search colors go under the grid lines so the squares stay readable
  if (search) {
    ctx.fillStyle = color('--visited');
    for (const key of search.settled) fillKey(key);
    ctx.fillStyle = color('--frontier');
    for (const key of search.dist.keys()) if (!search.settled.has(key)) fillKey(key);
    if (search.path) {
      ctx.fillStyle = color('--path');
      for (const key of search.path) fillKey(key);
    }
    if (search.current && !search.done) {
      ctx.fillStyle = color('--current');
      fillKey(search.current);
    }
  }

  function lines(major) {
    ctx.beginPath();
    for (let i = Math.ceil(-originX / step); originX + i * step <= width; i++) {
      if ((i % MAJOR === 0) !== major) continue;
      const x = snap(originX + i * step);
      ctx.moveTo(x, 0); ctx.lineTo(x, height);
    }
    for (let i = Math.ceil(-originY / step); originY + i * step <= height; i++) {
      if ((i % MAJOR === 0) !== major) continue;
      const y = snap(originY + i * step);
      ctx.moveTo(0, y); ctx.lineTo(width, y);
    }
    ctx.strokeStyle = color(major ? '--major' : '--minor');
    ctx.lineWidth = 1 / dpr * Math.max(1, Math.round(dpr));
    ctx.stroke();
  }

  // Fade the small squares out when zoomed far away so they don't turn to mush
  ctx.globalAlpha = Math.min(1, Math.max(0, (step - 4) / 6));
  if (ctx.globalAlpha > 0) lines(false);
  ctx.globalAlpha = 1;
  lines(true);

  const size = Math.max(step, 6); // keeps markers visible when zoomed far out

  ctx.fillStyle = color('--wall');
  for (const key of walls) fillKey(key); // slight overlap so walls look solid

  if (search) {
    // Each reached square shows the number its algorithm orders by (the distance, or f for A*),
    // with A*'s g and h in the top corners when there is room
    const algo = ALGORITHMS[search.algo];
    if (step >= 20) {
      const corners = algo.corners && step >= 44;
      const main = `600 ${Math.min(step * 0.4, 16)}px system-ui, sans-serif`;
      const small = `${Math.min(step * 0.22, 11)}px system-ui, sans-serif`;
      ctx.fillStyle = color('--ink');
      ctx.textBaseline = 'middle';
      for (const [key, g] of search.dist) {
        if (key === search.startKey || key === search.endKey) continue;
        const [col, row] = key.split(',').map(Number);
        const [x, y] = corner({ col, row });
        if (!onScreen(x, y)) continue;
        ctx.font = main;
        ctx.textAlign = 'center';
        ctx.fillText(algo.label ? algo.label(search, key, g) : g, x + step / 2, y + step * (corners ? 0.6 : 0.5));
        if (!corners) continue;
        const [left, right] = algo.corners(search, key, g);
        ctx.font = small;
        ctx.textAlign = 'left';
        ctx.fillText(left, x + 3, y + step * 0.2);
        ctx.textAlign = 'right';
        ctx.fillText(right, x + step - 3, y + step * 0.2);
      }
    }
    // Dashed outline of the area the search may explore
    const b = search.bounds;
    const [x0, y0] = corner({ col: b.minCol, row: b.minRow });
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = color('--ink');
    ctx.globalAlpha = 0.45;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x0, y0, (b.maxCol - b.minCol + 1) * step, (b.maxRow - b.minRow + 1) * step);
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  }

  if (hover) {
    ctx.fillStyle = color('--major');
    ctx.globalAlpha = 0.3;
    ctx.fillRect(...corner(hover), step, step);
    ctx.globalAlpha = 1;
  }

  for (const name of ['start', 'end']) {
    if (!points[name]) continue;
    const [x, y] = corner(points[name]);
    ctx.fillStyle = color('--' + name);
    ctx.fillRect(x, y, size, size);
    if (step >= 14) {
      ctx.fillStyle = '#fff';
      ctx.font = `700 ${step * 0.6}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(name[0].toUpperCase(), x + step / 2, y + step / 2);
    }
  }

  // Outline the square the algorithm will process on its next step (drawn last so markers don't hide it)
  const next = search && !search.done && ALGORITHMS[search.algo].next(search);
  if (next) {
    const [col, row] = next.split(',').map(Number);
    const [x, y] = corner({ col, row });
    const w = Math.max(2, Math.min(3, step * 0.12));
    ctx.strokeStyle = color('--next');
    ctx.lineWidth = w;
    ctx.strokeRect(x + w / 2, y + w / 2, Math.max(step, 6) - w, Math.max(step, 6) - w);
  }
}

function resize() {
  width = canvas.clientWidth;
  height = canvas.clientHeight;
  dpr = window.devicePixelRatio || 1; // changes with browser zoom
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  draw();
}

// Which half of the canvas x is over (always 0 outside compare mode), and x measured from that half's left edge.
// Only square lookups and zooming use half-relative positions. Drags keep whole-canvas positions,
// otherwise crossing the middle line would look like a jump of half the screen.
const paneAt = x => compare && x >= paneWidth() ? 1 : 0;
const inPane = (x, pane = paneAt(x)) => x - pane * paneWidth();

// Zoom while keeping the grid point under canvas position (sx, sy) in place
function zoomAt(factor, sx = paneWidth() / 2, sy = height / 2) {
  const next = Math.min(MAX, Math.max(MIN, view.zoom * factor));
  const shift = 1 / view.zoom - 1 / next;
  view.x += (inPane(sx) - paneWidth() / 2) * shift;
  view.y += (sy - height / 2) * shift;
  view.zoom = next;
  redraw();
}

function pan(dx, dy) {
  view.x -= dx / view.zoom;
  view.y -= dy / view.zoom;
  redraw();
}

// Pointer position on the whole canvas
const local = e => {
  const r = canvas.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
};

canvas.addEventListener('wheel', e => {
  e.preventDefault();
  const unit = e.deltaMode === 1 ? 16 : 1;
  const delta = Math.max(-100, Math.min(100, e.deltaY * unit));
  const p = local(e);
  // A trackpad pinch arrives as ctrl + wheel with small deltas
  zoomAt(Math.exp(-delta * (e.ctrlKey ? 0.01 : 0.002)), p.x, p.y);
}, { passive: false });

// Which grid square is under canvas position p. Pass pane to measure from a given half,
// e.g. the half a wall stroke started in, even when the pointer has crossed the middle.
function cellAt(p, pane = paneAt(p.x)) {
  return {
    col: Math.floor((view.x + (inPane(p.x, pane) - paneWidth() / 2) / view.zoom) / CELL),
    row: Math.floor((view.y + (p.y - height / 2) / view.zoom) / CELL),
  };
}

const sameCell = (a, b) => a && b && a.col === b.col && a.row === b.row;

function setMode(next) {
  mode = next ?? null;
  canvas.classList.toggle('drawing', mode === 'wall');
  for (const name of ['start', 'end', 'wall']) {
    document.getElementById('set-' + name).setAttribute('aria-pressed', name === mode);
  }
}

// Fill in the live info row under the buttons. Values with nothing to show read "–".
const setStat = (id, value) => { document.getElementById(id).textContent = value; };
const searchStats = document.getElementById('s-search');
const paneInfo = [0, 1].map(i => {
  const box = document.getElementById('pane-' + i);
  const fields = searchStats.cloneNode(true); // the same fields as the info row
  fields.removeAttribute('id');
  box.append(fields);
  return box;
});
const algoName = value => document.querySelector(`#algorithm option[value="${value}"]`).textContent;

// Fill one set of search fields (the info row, or one half's box) for search s running algorithm algoValue
function fillSearchStats(root, s, algoValue) {
  const none = '–';
  const set = (k, value) => { root.querySelector(`[data-k="${k}"]`).textContent = value; };
  const algo = ALGORITHMS[algoValue];
  const live = s && s.current && !s.done;
  let state = none;
  if (s) state = s.path ? 'Found' : s.done ? 'No path' : running ? 'Running' : s.current ? 'Paused' : 'Ready';
  set('state', state);
  set('current', live ? `(${s.current.replace(',', ', ')})` : none);
  set('detail', live ? (algo.detail ? algo.detail(s) : `distance ${s.dist.get(s.current)}`) : none);
  set('visited', s ? s.settled.size : none);
  set('frontier', s ? s.dist.size - s.settled.size : none);
  root.querySelector('[data-k="round-wrap"]').hidden = algoValue !== 'bellmanFord';
  set('round', s?.round ?? none);
  set('path', s?.path ? `${s.path.length + 1} steps${algo.shortest ? ' (shortest)' : ''}` : none);
  // Time only shows in compare mode: it counts while running and stops when this run finishes
  root.querySelector('[data-k="time-wrap"]').hidden = !compare;
  // Once finished, the real computing time joins the animation time
  set('time', s ? formatTime(s.finishedAt ?? runTime) + (s.cpu != null ? ` (${formatCpu(s.cpu)} CPU)` : '') : none);
}

const formatTime = ms => (ms / 1000).toFixed(1) + ' s';
const formatCpu = ms => (ms < 1 ? ms.toFixed(2) : ms < 10 ? ms.toFixed(1) : Math.round(ms)) + ' ms';

function showPoints() {
  const text = p => p ? `(${p.col}, ${p.row})` : 'not set';
  setStat('s-start', text(points.start));
  setStat('s-end', text(points.end));
  setStat('s-walls', walls.size);

  const algos = chosenAlgorithms();
  searchStats.hidden = compare; // in compare mode each half shows these fields instead
  if (!compare) fillSearchStats(searchStats, searches[0], algos[0]);
  paneInfo.forEach((box, i) => {
    box.hidden = !compare;
    if (!compare) return;
    if (i === 0) box.querySelector('.pane-name').textContent = algoName(algos[i]); // the right box has its own menu
    fillSearchStats(box, searches[i], algos[i]);
  });

  const s = searches[0], algo = s && ALGORITHMS[s.algo];
  let note = notice;
  if (!note && compare && searches.length && allDone()) {
    // Both runs take one step per tick, so fewer iterations means it finished first
    note = searches.map(r => `${algoName(r.algo)} ${r.path ? 'reached the end' : 'gave up'} after ${r.iterations} iterations (${formatTime(r.finishedAt ?? runTime)}${r.cpu != null ? `, ${formatCpu(r.cpu)} of computing` : ''})`).join(', ') + '.';
  }
  if (!note && !compare && s?.path && !algo.shortest) note = 'This algorithm finds a path, not always the shortest one.';
  if (!note && !compare && s?.done && !s.path) note = 'No path inside the dashed area.';
  if (!note && !searches.length && (!points.start || !points.end)) note = 'Choose Start, End or Wall, then click the grid.';
  if (!note && compare && !searches.length) note = 'Press Run to race both algorithms on the same maze.';
  setStat('note', note);
  redraw();
}

// ---------- Undo / redo ----------
// Every change to the maze first saves a snapshot of the walls and points. Ctrl+Z steps back, Ctrl+Y forward.
const undoStack = [], redoStack = [];
const snapshot = () => ({ walls: [...walls], start: points.start, end: points.end });

function saveUndo() {
  undoStack.push(snapshot());
  if (undoStack.length > 200) undoStack.shift(); // keep memory bounded
  redoStack.length = 0; // a new change makes the old "future" unreachable
}

function restore(snap) {
  walls.clear();
  for (const key of snap.walls) walls.add(key);
  points.start = snap.start;
  points.end = snap.end;
  resetSearch();
  showPoints();
}

function undo() { if (undoStack.length) { redoStack.push(snapshot()); restore(undoStack.pop()); } }
function redo() { if (redoStack.length) { undoStack.push(snapshot()); restore(redoStack.pop()); } }

const markerAt = cell => ['start', 'end'].find(name => sameCell(points[name], cell));

// Clicking a marked square removes it. Otherwise the current point moves there.
// Either way the tool switches off afterwards, so the next drag pans.
function placePoint(cell) {
  saveUndo();
  const existing = ['start', 'end'].find(name => sameCell(points[name], cell));
  if (existing) {
    points[existing] = null;
  } else {
    points[mode] = cell;
    walls.delete(`${cell.col},${cell.row}`);
  }
  setMode(null);
  resetSearch();
  showPoints();
}

// Clicking a tool's button again switches it off
const toggleMode = name => () => setMode(mode === name ? null : name);
document.getElementById('set-start').onclick = toggleMode('start');
document.getElementById('set-end').onclick = toggleMode('end');
// Add or remove one wall square. Start and end squares are never covered.
function setWall(cell, on) {
  if (sameCell(points.start, cell) || sameCell(points.end, cell)) return;
  const key = `${cell.col},${cell.row}`;
  if (walls.has(key) === on) return;
  on ? walls.add(key) : walls.delete(key);
  stroke?.changed.push(key);
  resetSearch();
}

// Fill every square from the last one to this one, so fast drags leave no gaps.
// Squares always share an edge, so a pathfinder can't slip through diagonally.
function drawTo(cell) {
  let { col, row } = stroke.last;
  const dx = Math.abs(cell.col - col), dy = Math.abs(cell.row - row);
  const sx = Math.sign(cell.col - col), sy = Math.sign(cell.row - row);
  for (let ix = 0, iy = 0; ix < dx || iy < dy;) {
    if ((1 + 2 * ix) * dy < (1 + 2 * iy) * dx) { col += sx; ix++; }
    else { row += sy; iy++; }
    setWall({ col, row }, stroke.on);
  }
  stroke.last = cell;
  showPoints();
}

// Starting on a wall erases; starting on an empty square draws.
// The whole stroke is one undo step.
function startStroke(id, cell) {
  saveUndo();
  stroke = { id, last: cell, on: !isWall(cell.col, cell.row), changed: [] };
  setWall(cell, stroke.on);
  showPoints();
}

// A second finger means the user wanted to pinch, so take the line back
function cancelStroke() {
  if (!stroke) return;
  for (const key of stroke.changed) stroke.on ? walls.delete(key) : walls.add(key);
  undoStack.pop(); // the stroke was taken back, so drop its undo step too
  stroke = null;
  resetSearch();
  showPoints();
}

document.getElementById('set-wall').onclick = toggleMode('wall');
document.getElementById('clear-walls').onclick = () => {
  if (walls.size) saveUndo();
  walls.clear(); resetSearch(); showPoints();
};
document.getElementById('clear').onclick = () => {
  if (walls.size || points.start || points.end) saveUndo();
  walls.clear();
  resetSearch();
  points.start = points.end = null;
  setMode(null);
  showPoints();
};

// Drag with one pointer, pinch with two. A press that barely moves is a click.
// Pressing on the S or E marker drags that marker instead, whatever tool is on.
let press = null;
let markerDrag = null; // { id, name, pane, moved } while an S or E marker is being dragged
const pointers = new Map();
canvas.addEventListener('pointerdown', e => {
  if (e.button > 2) return;
  const first = pointers.size === 0;
  const left = e.button === 0;
  const p = local(e);
  press = null;
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, p);
  if (!first) { cancelStroke(); markerDrag = null; }
  else if (left && markerAt(cellAt(p))) {
    markerDrag = { id: e.pointerId, name: markerAt(cellAt(p)), pane: paneAt(p.x), moved: false };
  }
  else if (left && mode === 'wall') {
    startStroke(e.pointerId, cellAt(p));
    stroke.pane = paneAt(p.x); // the whole line is measured from this half
    return;
  }
  else if (left && mode) press = { ...p, id: e.pointerId }; // with no tool, left-drag just pans
  canvas.classList.add('dragging');
});
canvas.addEventListener('pointermove', e => {
  const now = local(e);
  if (e.pointerType === 'mouse') {
    hover = cellAt(now);
    canvas.classList.toggle('on-marker', !!markerAt(hover)); // a "move" cursor over S and E
    redraw();
  }
  const prev = pointers.get(e.pointerId);
  if (!prev) return;
  if (markerDrag?.id === e.pointerId) {
    pointers.set(e.pointerId, now);
    const { name } = markerDrag;
    const cell = cellAt(now, markerDrag.pane);
    // Markers can't land on a wall or on each other; they wait at the last open square
    if (sameCell(points[name], cell) || markerAt(cell) || isWall(cell.col, cell.row)) return;
    if (!markerDrag.moved) { saveUndo(); markerDrag.moved = true; } // the whole drag is one undo step
    points[name] = cell;
    resetSearch();
    return showPoints();
  }
  if (stroke?.id === e.pointerId) {
    pointers.set(e.pointerId, now);
    return drawTo(cellAt(now, stroke.pane));
  }
  if (press && Math.hypot(now.x - press.x, now.y - press.y) > 5) press = null;
  if (press) return; // don't pan until it is clearly a drag
  const other = [...pointers].find(([id]) => id !== e.pointerId)?.[1];
  pointers.set(e.pointerId, now);
  if (!other) return pan(now.x - prev.x, now.y - prev.y);
  const before = Math.hypot(prev.x - other.x, prev.y - other.y);
  const after = Math.hypot(now.x - other.x, now.y - other.y);
  pan((now.x - prev.x) / 2, (now.y - prev.y) / 2);
  if (before > 0) zoomAt(after / before, (now.x + other.x) / 2, (now.y + other.y) / 2);
});
const release = e => {
  pointers.delete(e.pointerId);
  if (stroke?.id === e.pointerId) {
    if (!stroke.changed.length) undoStack.pop(); // nothing changed, so no undo step
    stroke = null;
  }
  if (markerDrag?.id === e.pointerId) markerDrag = null;
  if (!pointers.size) canvas.classList.remove('dragging');
};
canvas.addEventListener('pointerup', e => {
  // Clicking (not dragging) a marker with Start or End on removes it, as before
  if (markerDrag?.id === e.pointerId && !markerDrag.moved && (mode === 'start' || mode === 'end')) {
    placePoint(cellAt(local(e), markerDrag.pane));
  }
  if (press && press.id === e.pointerId) placePoint(cellAt(local(e)));
  press = null;
  release(e);
});
canvas.addEventListener('pointercancel', e => { press = null; release(e); });
// Right or middle button drags the grid, even while drawing walls
canvas.addEventListener('contextmenu', e => e.preventDefault());
canvas.addEventListener('mousedown', e => { if (e.button === 1) e.preventDefault(); });
canvas.addEventListener('pointerleave', () => { hover = null; redraw(); });

const reset = () => { view.x = 0; view.y = 0; view.zoom = 1; redraw(); };
document.getElementById('in').onclick = () => zoomAt(1.25);
document.getElementById('out').onclick = () => zoomAt(0.8);
label.onclick = reset;

// Keyboard shortcuts:
//   S / E / W   Start, End, Wall tool        Space   Run / Pause        N   one Step
//   C           Compare                      Esc     tool off           Ctrl+Z / Ctrl+Y (or Ctrl+Shift+Z)  undo / redo
//   + / - / 0   zoom in, out, reset          arrows  move the grid      Enter  place at the center (with a tool on)
addEventListener('keydown', e => {
  const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName); // don't steal keys from the menus and slider
  const key = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && !e.altKey && !typing) {
    if (key === 'z' && !e.shiftKey) undo();
    else if (key === 'y' || (key === 'z' && e.shiftKey)) redo();
    else return; // leave other browser shortcuts alone
    return e.preventDefault();
  }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const moves = { ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60] };
  const once = !typing && !e.repeat; // toggles shouldn't flicker when a key is held down
  if (e.key === '+' || e.key === '=') zoomAt(1.25);
  else if (e.key === '-') zoomAt(0.8);
  else if (e.key === '0') reset();
  else if (e.key === 'Escape' && mode) setMode(null);
  else if (key === 's' && once) toggleMode('start')();
  else if (key === 'e' && once) toggleMode('end')();
  else if (key === 'w' && once) toggleMode('wall')();
  else if (key === 'c' && once) compareButton.click();
  else if (key === 'n' && !typing) document.getElementById('step').click(); // hold N to keep stepping
  // Space on a focused button already presses that button, so only take it elsewhere
  else if (e.key === ' ' && once && e.target.tagName !== 'BUTTON') runButton.click();
  else if (e.key === 'Enter' && document.activeElement === canvas && mode) {
    const cell = cellAt({ x: paneWidth() / 2, y: height / 2 });
    if (mode !== 'wall') placePoint(cell);
    else if (!markerAt(cell)) { saveUndo(); setWall(cell, !isWall(cell.col, cell.row)); showPoints(); }
  }
  else if (moves[e.key] && document.activeElement === canvas) pan(...moves[e.key]);
  else return;
  e.preventDefault();
});

// ---------- Pathfinding ----------

const PAD = 10; // empty squares searched beyond the outermost start, end or wall
const RATES = [1, 2, 5, 10, 25, 50, 100, 250, 600, 1500]; // squares per second at each speed
const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]]; // up, right, down, left
const cellKey = (col, row) => `${col},${row}`;

// Priority queue: always hands back the entry with the smallest priority p.
// Ties go to the smaller tiebreak t, then to whichever was added first.
class MinHeap {
  constructor() { this.items = []; this.count = 0; }
  get size() { return this.items.length; }
  static less(a, b) { return a.p !== b.p ? a.p < b.p : a.t !== b.t ? a.t < b.t : a.n < b.n; }
  push(p, t, key) {
    const a = this.items;
    a.push({ p, t, key, n: this.count++ });
    for (let i = a.length - 1; i > 0;) {
      const parent = (i - 1) >> 1;
      if (!MinHeap.less(a[i], a[parent])) break;
      [a[i], a[parent]] = [a[parent], a[i]];
      i = parent;
    }
  }
  pop() {
    const a = this.items, top = a[0], last = a.pop();
    if (a.length) {
      a[0] = last;
      for (let i = 0; ;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < a.length && MinHeap.less(a[l], a[m])) m = l;
        if (r < a.length && MinHeap.less(a[r], a[m])) m = r;
        if (m === i) break;
        [a[i], a[m]] = [a[m], a[i]];
        i = m;
      }
    }
    return top;
  }
}

// The grid never ends, so the search stays inside a box around everything placed
function searchBounds() {
  const b = { minCol: Infinity, minRow: Infinity, maxCol: -Infinity, maxRow: -Infinity };
  const grow = (col, row) => {
    b.minCol = Math.min(b.minCol, col); b.maxCol = Math.max(b.maxCol, col);
    b.minRow = Math.min(b.minRow, row); b.maxRow = Math.max(b.maxRow, row);
  };
  grow(points.start.col, points.start.row);
  grow(points.end.col, points.end.row);
  for (const key of walls) grow(...key.split(',').map(Number));
  b.minCol -= PAD; b.minRow -= PAD; b.maxCol += PAD; b.maxRow += PAD;
  return b;
}

// Open squares beside key, inside the search area, in DIRS order
function neighbours(s, key) {
  const [col, row] = key.split(',').map(Number);
  const b = s.bounds, out = [];
  for (const [dc, dr] of DIRS) {
    const c = col + dc, r = row + dr;
    if (c < b.minCol || c > b.maxCol || r < b.minRow || r > b.maxRow || isWall(c, r)) continue;
    out.push(cellKey(c, r));
  }
  return out;
}

// A* guess of the distance left: squares across plus squares down to the end, ignoring walls
function guess(s, key) {
  const [col, row] = key.split(',').map(Number);
  return Math.abs(col - s.end.col) + Math.abs(row - s.end.row);
}

// Mark the search finished. If the end was reached, walk the prev links back to recover the route.
function finish(s, found) {
  s.done = true;
  if (!found) return;
  s.path = [];
  for (let k = s.prev.get(s.endKey); k !== s.startKey; k = s.prev.get(k)) s.path.push(k);
}

// Shared by Dijkstra and A*: take the unfinished square with the lowest priority,
// finish it, then offer its neighbours a shorter route. h is the guess added to the priority.
function bestFirstStep(s, h) {
  while (s.queue.size) {
    const { key } = s.queue.pop();
    if (s.settled.has(key)) continue; // an old, longer entry for a square already finished
    s.settled.add(key);
    s.current = key;
    if (key === s.endKey) return finish(s, true);
    const d = s.dist.get(key) + 1; // every move costs 1
    for (const next of neighbours(s, key)) {
      if (s.settled.has(next) || d >= (s.dist.get(next) ?? Infinity)) continue;
      s.dist.set(next, d);
      s.prev.set(next, key);
      const left = h(next);
      s.queue.push(d + left, left, next);
    }
    return;
  }
  finish(s, false); // nothing left to try: the end can't be reached
}

// The square Dijkstra or A* will take next. Old entries for finished squares are dropped
// here; the step would skip them anyway.
function peekHeap(s) {
  while (s.queue.size && s.settled.has(s.queue.items[0].key)) s.queue.pop();
  return s.queue.items[0]?.key;
}

// Every search keeps the same picture-friendly state, so drawing and the status line work for all:
//   dist    the distance label each found square has right now
//   prev    the square each one was reached from
//   settled squares the algorithm has processed ("Visited"); found but not settled is the "Frontier"
const ALGORITHMS = {
  dijkstra: {
    about: 'Dijkstra: always processes the closest unfinished square, so the first time it reaches the end, the route is the shortest.',
    shortest: true,
    init(s) { s.queue = new MinHeap(); s.queue.push(0, 0, s.startKey); },
    step(s) { bestFirstStep(s, () => 0); },
    next: peekHeap,
  },
  astar: {
    about: 'A*: Dijkstra plus a guess of the distance left (h = squares across + squares down), so it heads toward the end. Picks the lowest f = g + h. Squares show f, with g and h in the top corners when zoomed in.',
    shortest: true,
    init(s) { const h = guess(s, s.startKey); s.queue = new MinHeap(); s.queue.push(h, h, s.startKey); },
    step(s) { bestFirstStep(s, key => guess(s, key)); },
    next: peekHeap,
    label: (s, key, g) => g + guess(s, key),          // f, the number A* orders by
    corners: (s, key, g) => [g, guess(s, key)],       // g top left, h top right
    detail(s) {
      const g = s.dist.get(s.current), h = guess(s, s.current);
      return `g ${g} + h ${h} = f ${g + h}`;
    },
  },
  bfs: {
    about: 'Breadth-first search: processes squares in the order they were found (first in, first out), spreading one ring at a time. Shortest when every move costs the same.',
    shortest: true,
    init(s) { s.queue = [s.startKey]; s.head = 0; },
    next: s => s.queue[s.head], // the oldest square found
    step(s) {
      if (s.head === s.queue.length) return finish(s, false);
      const key = s.queue[s.head++];
      s.settled.add(key);
      s.current = key;
      if (key === s.endKey) return finish(s, true);
      for (const next of neighbours(s, key)) {
        if (s.dist.has(next)) continue; // already found: the first route to it is the shortest
        s.dist.set(next, s.dist.get(key) + 1);
        s.prev.set(next, key);
        s.queue.push(next);
      }
    },
  },
  dfs: {
    about: 'Depth-first search: always continues from the newest square found (last in, first out), following one route as far as it goes before backing up. Finds a path, not always the shortest.',
    shortest: false,
    init(s) { s.stack = [s.startKey]; },
    next(s) { // the newest square found, after dropping copies of squares already visited
      while (s.stack.length && s.settled.has(s.stack.at(-1))) s.stack.pop();
      return s.stack.at(-1);
    },
    step(s) {
      while (s.stack.length) {
        const key = s.stack.pop();
        if (s.settled.has(key)) continue; // reached again by a newer route that was processed first
        s.settled.add(key);
        s.current = key;
        if (key === s.endKey) return finish(s, true);
        const d = s.dist.get(key) + 1;
        // Pushed in reverse so the first direction (up) comes off the stack first
        for (const next of neighbours(s, key).reverse()) {
          if (s.settled.has(next)) continue;
          s.dist.set(next, d); // the newest route wins, matching the stack order
          s.prev.set(next, key);
          s.stack.push(next);
        }
        return;
      }
      finish(s, false);
    },
  },
  bellmanFord: {
    about: 'Bellman-Ford: sweeps every square row by row, passing each distance on to its neighbours, and repeats until a full round changes nothing. Slower, but it also works when some moves cost less than zero.',
    shortest: true,
    init(s) {
      s.order = []; // every open square in reading order
      const b = s.bounds;
      for (let r = b.minRow; r <= b.maxRow; r++) {
        for (let c = b.minCol; c <= b.maxCol; c++) if (!isWall(c, r)) s.order.push(cellKey(c, r));
      }
      s.index = 0;
      s.round = 1;
      s.changed = false;
    },
    next(s) { // the next square in reading order that has a distance to pass on
      for (let i = s.index; i < s.order.length; i++) if (s.dist.has(s.order[i])) return s.order[i];
      if (s.changed) return s.order.find(key => s.dist.has(key)); // a new round starts from the top
      return null; // this round changed nothing, so the search ends
    },
    step(s) {
      for (;;) {
        if (s.index === s.order.length) {
          if (!s.changed) return finish(s, s.dist.has(s.endKey)); // a quiet round: every distance is final
          s.round++;
          s.changed = false;
          s.index = 0;
        }
        const key = s.order[s.index++];
        if (!s.dist.has(key)) continue; // no distance yet, so nothing to pass on
        s.settled.add(key);
        s.current = key;
        const d = s.dist.get(key) + 1;
        for (const next of neighbours(s, key)) {
          if (d >= (s.dist.get(next) ?? Infinity)) continue;
          s.dist.set(next, d);
          s.prev.set(next, key);
          s.settled.delete(next); // its distance changed, so it must pass the news on again
          s.changed = true;
        }
        return;
      }
    },
    detail(s) { return `distance ${s.dist.get(s.current)}`; }, // the round has its own field
  },
};

const algorithmInput = document.getElementById('algorithm');
const algorithmB = document.getElementById('algorithm-b');
// The algorithm for each half: just the main one, or both in compare mode
const chosenAlgorithms = () => compare ? [algorithmInput.value, algorithmB.value] : [algorithmInput.value];

// A fresh run of one algorithm on the current maze
function makeSearch(algo) {
  const startKey = cellKey(points.start.col, points.start.row);
  const s = {
    algo,
    startKey,
    end: points.end,
    endKey: cellKey(points.end.col, points.end.row),
    bounds: searchBounds(),
    dist: new Map([[startKey, 0]]),
    prev: new Map(),
    settled: new Set(),
    current: null, path: null, done: false,
    iterations: 0,     // steps taken, to see which run finishes first
    finishedAt: null,  // running time (ms) when this run finished, for the compare timer
    cpu: null,         // real computing time (ms) for the whole search, measured when it finishes
  };
  ALGORITHMS[algo].init(s);
  return s;
}

// One fresh run per half, all on the same maze
function startSearch() {
  runTime = 0; // the compare timer starts over with each new run
  searches = chosenAlgorithms().map(algo => makeSearch(algo));
}

// How long the computer really needs for the whole search, without the animation.
// One search is often far quicker than the browser's clock can measure, so repeat it for ~30 ms and average.
function benchmark(algo) {
  const t0 = performance.now();
  let runs = 0, t = t0;
  do {
    const s = makeSearch(algo);
    while (!s.done) ALGORITHMS[algo].step(s);
    runs++;
    t = performance.now();
  } while (t - t0 < 30 && runs < 1000);
  return (t - t0) / runs;
}

const allDone = () => searches.every(s => s.done);

// Advance every unfinished run by one step, so they stay in lockstep
function stepSearch() {
  for (const s of searches) {
    if (s.done) continue;
    ALGORITHMS[s.algo].step(s);
    s.iterations++;
    if (!s.done) continue;
    s.finishedAt = runTime; // stop this run's timer
    if (compare) s.cpu = benchmark(s.algo);
  }
}

const runButton = document.getElementById('run');
const speedInput = document.getElementById('speed');
const rate = () => RATES[speedInput.value - 1];
let running = false, lastTime = 0, budget = 0, frame = 0;
let runTime = 0; // ms spent running (not paused) since the current searches started

function updateControls() {
  const started = searches.some(s => s.current);
  runButton.textContent = running ? 'Pause' : searches.length && !allDone() && started ? 'Resume' : 'Run';
  document.getElementById('clear-path').disabled = !searches.length;
  document.getElementById('speed-out').textContent = `${rate()} squares/s`;
}

function resetSearch() {
  searches = [];
  running = false;
  notice = '';
  updateControls();
}

// Make sure there is an unfinished search to work on. Returns false if there can't be one.
function ensureSearch() {
  if (!points.start || !points.end) {
    notice = 'Place a start and an end first';
    showPoints();
    return false;
  }
  notice = '';
  if (!searches.length || allDone()) startSearch();
  return true;
}

// Steps build up over time at the chosen rate, so slow speeds take one step at a time
// and fast speeds take several per frame
function tick(time) {
  if (!running) return;
  budget = Math.min(budget + Math.max(0, time - lastTime) / 1000 * rate(), Math.max(1, rate() / 10));
  runTime += Math.max(0, time - lastTime);
  lastTime = time;
  while (budget >= 1 && !allDone()) { stepSearch(); budget--; }
  if (allDone()) running = false;
  updateControls();
  showPoints();
  if (running) frame = requestAnimationFrame(tick);
}

runButton.onclick = () => {
  if (running) { running = false; updateControls(); showPoints(); return; }
  if (!ensureSearch()) return;
  setMode(null); // drop the Start/End/Wall tool so dragging pans while you watch
  running = true;
  budget = 1; // first step right away
  lastTime = performance.now();
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(tick);
  updateControls();
};
document.getElementById('step').onclick = () => {
  running = false;
  if (!ensureSearch()) return;
  setMode(null); // like Run: drop the tool so dragging pans
  stepSearch();
  updateControls();
  showPoints();
};
document.getElementById('clear-path').onclick = () => { resetSearch(); showPoints(); };
speedInput.oninput = updateControls;
// Picking an algorithm clears the old run and explains the new one
for (const input of [algorithmInput, algorithmB]) {
  input.onchange = () => {
    resetSearch();
    notice = ALGORITHMS[input.value].about;
    input.title = notice;
    showPoints();
  };
  input.title = ALGORITHMS[input.value].about;
}

// Compare splits the grid in two and races the second algorithm against the first
const compareButton = document.getElementById('compare');
compareButton.onclick = () => {
  // The info row loses its search fields in compare mode. Keep its height so the grid doesn't jump.
  const stats = document.getElementById('stats');
  stats.style.minHeight = compare ? '' : stats.offsetHeight + 'px';
  compare = !compare;
  compareButton.setAttribute('aria-pressed', compare);
  setMode(null); // drop the Start/End/Wall tool so dragging pans, as Run does
  if (compare && algorithmB.value === algorithmInput.value) {
    algorithmB.value = algorithmInput.value === 'astar' ? 'dijkstra' : 'astar';
    algorithmB.title = ALGORITHMS[algorithmB.value].about;
  }
  resetSearch();
  showPoints();
};
updateControls();
showPoints();

resize();
new ResizeObserver(resize).observe(canvas);
addEventListener('resize', resize); // catches browser zoom changes
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', redraw);
new MutationObserver(redraw).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
