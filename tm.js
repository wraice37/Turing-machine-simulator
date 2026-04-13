/* ═══════════════════════════════════════════════════════════
   TURING MACHINE SIMULATOR — tm.js
   ═══════════════════════════════════════════════════════════ */

// ─── STATE ───────────────────────────────────────────────────
let tape = [];
let head = 0;
let currentState = '';
let rules = [];
let history = [];      // array of snapshots for Back
let stepCount = 0;
let running = false;
let runInterval = null;
let blankSymbol = 'B';
let acceptStates = [];
let writtenCells = new Set();
let lastActiveRule = null;

// ─── DOM REFS ────────────────────────────────────────────────
const tapeTrack      = document.getElementById('tape-track');
const statusBar      = document.getElementById('status-bar');
const statusText     = document.getElementById('status-text');
const stepCounter    = document.getElementById('step-counter');
const btnInit        = document.getElementById('btn-initialize');
const btnBack        = document.getElementById('btn-back');
const btnStep        = document.getElementById('btn-step');
const btnRun         = document.getElementById('btn-run');
const ruleTbody      = document.getElementById('rule-tbody');
const ttWrap         = document.getElementById('transition-table-wrap');
const diagramSvg     = document.getElementById('diagram-svg');
const diagramPlaceholder = document.getElementById('diagram-placeholder');

// ─── EXAMPLE TM: Unary Increment (1s and B) ─────────────────
const EXAMPLE_RULES = [
  // This TM reads 1s, replaces trailing B with 1 (adds 1 to unary)
  // Then walks back to the start → accepts
  { state:'q0', read:'1',  write:'1',  dir:'R', next:'q0'      },
  { state:'q0', read:'B',  write:'1',  dir:'L', next:'q1'      },
  { state:'q1', read:'1',  write:'1',  dir:'L', next:'q1'      },
  { state:'q1', read:'B',  write:'B',  dir:'R', next:'qA'      },
];

// ─── RULE TABLE MANAGEMENT ────────────────────────────────────
function addRuleRow(r = {}) {
  const tr = document.createElement('tr');
  tr.innerHTML = `
    <td><input type="text" class="r-state" value="${r.state||''}" placeholder="q0"/></td>
    <td><input type="text" class="r-read"  value="${r.read ||''}" placeholder="0" maxlength="1"/></td>
    <td><input type="text" class="r-write" value="${r.write||''}" placeholder="1" maxlength="1"/></td>
    <td>
      <select class="r-dir">
        <option value="R" ${r.dir==='R'?'selected':''}>R →</option>
        <option value="L" ${r.dir==='L'?'selected':''}>L ←</option>
        <option value="N" ${r.dir==='N'?'selected':''}>N ·</option>
      </select>
    </td>
    <td><input type="text" class="r-next" value="${r.next||''}" placeholder="q1"/></td>
    <td><button class="del-rule" title="Delete">✕</button></td>
  `;
  tr.querySelector('.del-rule').addEventListener('click', () => tr.remove());
  ruleTbody.appendChild(tr);
}

document.getElementById('add-rule-btn').addEventListener('click', () => addRuleRow());
document.getElementById('load-example-btn').addEventListener('click', () => {
  ruleTbody.innerHTML = '';
  document.getElementById('tape-input').value    = '111';
  document.getElementById('blank-symbol').value  = 'B';
  document.getElementById('initial-state').value = 'q0';
  document.getElementById('accept-states').value = 'qA';
  EXAMPLE_RULES.forEach(r => addRuleRow(r));
});

// Load example on first paint
EXAMPLE_RULES.forEach(r => addRuleRow(r));

function readRules() {
  const rows = ruleTbody.querySelectorAll('tr');
  return Array.from(rows).map(tr => ({
    state : tr.querySelector('.r-state').value.trim(),
    read  : tr.querySelector('.r-read').value.trim(),
    write : tr.querySelector('.r-write').value.trim(),
    dir   : tr.querySelector('.r-dir').value,
    next  : tr.querySelector('.r-next').value.trim(),
  })).filter(r => r.state && r.next);
}

// ─── INITIALIZE ──────────────────────────────────────────────
btnInit.addEventListener('click', () => {
  stopRun();
  rules        = readRules();
  blankSymbol  = document.getElementById('blank-symbol').value.trim() || 'B';
  currentState = document.getElementById('initial-state').value.trim() || 'q0';
  acceptStates = document.getElementById('accept-states').value.split(',').map(s => s.trim()).filter(Boolean);
  const inputStr = document.getElementById('tape-input').value;

  tape = inputStr.length ? inputStr.split('') : [blankSymbol];
  // Pad tape with blanks
  for (let i = 0; i < 8; i++) { tape.unshift(blankSymbol); tape.push(blankSymbol); }
  head = 8;  // start after the leading blanks

  history = [];
  stepCount = 0;
  writtenCells = new Set();
  lastActiveRule = null;

  setButtons(true);
  setStatus('initialized', `State: <strong>${currentState}</strong> — Machine initialized. Step through the computation.`);
  renderTape();
  renderTransitionTable();
  renderDiagram();
});

// ─── STEP ────────────────────────────────────────────────────
function step() {
  if (!tape.length) return;
  if (isHalted()) { stopRun(); return; }

  // Save snapshot
  history.push({
    tape: [...tape],
    head,
    state: currentState,
    writtenCells: new Set(writtenCells),
    stepCount,
    lastActiveRule,
  });

  const sym = tape[head] ?? blankSymbol;
  const rule = rules.find(r => r.state === currentState && r.read === sym);

  if (!rule) {
    // No rule found → reject
    lastActiveRule = null;
    setStatus('rejected', `⛔ Rejected — No rule for (${currentState}, "${sym}")`);
    stopRun();
    renderTape();
    renderTransitionTable();
    renderDiagram();
    return;
  }

  lastActiveRule = rule;

  // Apply rule
  tape[head] = rule.write;
  writtenCells.add(head);
  if      (rule.dir === 'R') head++;
  else if (rule.dir === 'L') head--;
  currentState = rule.next;
  stepCount++;

  // Extend tape if needed
  if (head < 0)           { tape.unshift(blankSymbol); head = 0; writtenCells = new Set([...writtenCells].map(i => i+1)); }
  if (head >= tape.length){ tape.push(blankSymbol); }
  if (head < 3)           { for(let i=0;i<4;i++){ tape.unshift(blankSymbol); head+=1; } }
  if (head > tape.length - 4){ for(let i=0;i<4;i++) tape.push(blankSymbol); }

  stepCounter.textContent = `Step: ${stepCount}`;

  if (acceptStates.includes(currentState)) {
    setStatus('accepted', `✔ Accepted — Reached accept state <strong>${currentState}</strong> in ${stepCount} step(s)`);
    stopRun();
  } else {
    setStatus('running-state', `State: <strong>${currentState}</strong>`);
  }

  renderTape();
  renderTransitionTable();
  renderDiagram();
}

function isHalted() {
  return acceptStates.includes(currentState);
}

// ─── BACK ────────────────────────────────────────────────────
btnBack.addEventListener('click', () => {
  if (!history.length) return;
  stopRun();
  const snap = history.pop();
  tape         = snap.tape;
  head         = snap.head;
  currentState = snap.state;
  writtenCells = snap.writtenCells;
  stepCount    = snap.stepCount;
  lastActiveRule = snap.lastActiveRule;
  stepCounter.textContent = `Step: ${stepCount}`;
  setStatus('initialized', `State: <strong>${currentState}</strong> — Stepped back.`);
  renderTape();
  renderTransitionTable();
  renderDiagram();
});

btnStep.addEventListener('click', step);

// ─── RUN / STOP ──────────────────────────────────────────────
btnRun.addEventListener('click', () => {
  if (running) { stopRun(); return; }
  running = true;
  btnRun.textContent = '';
  btnRun.innerHTML = `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/></svg> Stop`;
  btnRun.classList.add('running');
  statusBar.classList.add('running-state');
  runInterval = setInterval(() => {
    if (isHalted()) { stopRun(); return; }
    step();
  }, 600);
});

function stopRun() {
  running = false;
  clearInterval(runInterval);
  runInterval = null;
  btnRun.innerHTML = `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg> Run`;
  btnRun.classList.remove('running');
  statusBar.classList.remove('running-state');
}

function setButtons(initialized) {
  btnBack.disabled = !initialized;
  btnStep.disabled = !initialized;
  btnRun.disabled  = !initialized;
}

// ─── STATUS ──────────────────────────────────────────────────
function setStatus(type, msg) {
  statusBar.className = 'status-bar';
  if (type !== 'initialized') statusBar.classList.add(type);
  statusText.innerHTML = msg;
}

// ─── TAPE RENDER ─────────────────────────────────────────────
function renderTape() {
  tapeTrack.innerHTML = '';
  const WINDOW = 18;
  let start = Math.max(0, head - Math.floor(WINDOW/2));
  let end   = Math.min(tape.length, start + WINDOW);
  if (end - start < WINDOW) start = Math.max(0, end - WINDOW);

  for (let i = start; i < end; i++) {
    const cell = document.createElement('div');
    cell.className = 'cell' + (i === head ? ' active' : '') + (writtenCells.has(i) ? ' written' : '');

    const box = document.createElement('div');
    box.className = 'cell-box';
    box.textContent = tape[i] ?? blankSymbol;

    const stateLabel = document.createElement('div');
    stateLabel.className = 'cell-state';
    stateLabel.textContent = i === head ? currentState : '—';

    const idxLabel = document.createElement('div');
    idxLabel.className = 'cell-idx';
    idxLabel.textContent = i;

    cell.appendChild(box);
    cell.appendChild(stateLabel);
    cell.appendChild(idxLabel);
    tapeTrack.appendChild(cell);
  }
}

// ─── TRANSITION TABLE RENDER ──────────────────────────────────
function renderTransitionTable() {
  if (!rules.length) { ttWrap.innerHTML = '<p class="placeholder-msg">No rules defined.</p>'; return; }

  let html = `<table><thead><tr>
    <th>State</th><th>Read</th><th>Write</th><th>Move</th><th>Next State</th>
  </tr></thead><tbody>`;

  rules.forEach((r, idx) => {
    const isActive = lastActiveRule &&
      lastActiveRule.state === r.state &&
      lastActiveRule.read  === r.read &&
      lastActiveRule.next  === r.next;
    html += `<tr class="${isActive ? 'active-rule' : ''}">
      <td>${r.state}</td>
      <td>${r.read}</td>
      <td>${r.write}</td>
      <td>${r.dir === 'R' ? 'R →' : r.dir === 'L' ? 'L ←' : 'N ·'}</td>
      <td>${r.next}</td>
    </tr>`;
  });
  html += '</tbody></table>';
  ttWrap.innerHTML = html;

  // Scroll active rule into view
  const activeRow = ttWrap.querySelector('.active-rule');
  if (activeRow) activeRow.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

// ─── TRANSITION DIAGRAM RENDER ────────────────────────────────
function renderDiagram() {
  diagramPlaceholder.style.display = 'none';
  diagramSvg.innerHTML = '';

  if (!rules.length) {
    diagramPlaceholder.style.display = 'block';
    diagramPlaceholder.textContent = 'No rules to diagram.';
    return;
  }

  // Collect all states
  const stateSet = new Set();
  rules.forEach(r => { stateSet.add(r.state); stateSet.add(r.next); });
  const states = Array.from(stateSet);

  // Position states in a circle / smart layout
  const svgEl = diagramSvg;
  const W = svgEl.clientWidth || 900;
  const H = 420;
  const cx = W / 2, cy = H / 2;
  const n = states.length;
  const R = Math.min(cx - 80, cy - 60, 40 * n);

  const statePos = {};
  states.forEach((s, i) => {
    const angle = (2 * Math.PI * i / n) - Math.PI / 2;
    statePos[s] = {
      x: cx + R * Math.cos(angle),
      y: cy + R * Math.sin(angle),
    };
  });

  // SVG defs
  const defs = svgEl.appendChild(document.createElementNS('http://www.w3.org/2000/svg','defs'));
  // arrowhead marker
  const mkr = defs.appendChild(document.createElementNS('http://www.w3.org/2000/svg','marker'));
  mkr.setAttribute('id','arrowhead'); mkr.setAttribute('markerWidth','8'); mkr.setAttribute('markerHeight','8');
  mkr.setAttribute('refX','6'); mkr.setAttribute('refY','3'); mkr.setAttribute('orient','auto');
  const poly = mkr.appendChild(document.createElementNS('http://www.w3.org/2000/svg','polygon'));
  poly.setAttribute('points','0 0, 8 3, 0 6'); poly.setAttribute('fill','#2a4060');

  // active arrowhead
  const mkrA = defs.appendChild(document.createElementNS('http://www.w3.org/2000/svg','marker'));
  mkrA.setAttribute('id','arrowhead-active'); mkrA.setAttribute('markerWidth','8'); mkrA.setAttribute('markerHeight','8');
  mkrA.setAttribute('refX','6'); mkrA.setAttribute('refY','3'); mkrA.setAttribute('orient','auto');
  const polyA = mkrA.appendChild(document.createElementNS('http://www.w3.org/2000/svg','polygon'));
  polyA.setAttribute('points','0 0, 8 3, 0 6'); polyA.setAttribute('fill','#00d4ff');

  // Group edges by (from, to) to stack labels
  const edgeMap = {};
  rules.forEach(r => {
    const key = `${r.state}→${r.next}`;
    if (!edgeMap[key]) edgeMap[key] = { from: r.state, to: r.next, labels: [] };
    edgeMap[key].labels.push(`${r.read}/${r.write},${r.dir}`);
  });

  const NODE_R = 28;

  // Draw edges
  Object.values(edgeMap).forEach(edge => {
    const { from, to, labels } = edge;
    const p1 = statePos[from];
    const p2 = statePos[to];
    const isActive = lastActiveRule && lastActiveRule.state === from && lastActiveRule.next === to;
    const edgeColor = isActive ? '#00d4ff' : '#2a4060';
    const labelColor = isActive ? '#00d4ff' : '#5a7a9a';
    const markerUrl = isActive ? 'url(#arrowhead-active)' : 'url(#arrowhead)';

    const g = svgEl.appendChild(document.createElementNS('http://www.w3.org/2000/svg','g'));

    if (from === to) {
      // Self-loop
      const lx = p1.x, ly = p1.y - NODE_R - 30;
      const path = g.appendChild(document.createElementNS('http://www.w3.org/2000/svg','path'));
      path.setAttribute('d', `M${p1.x-14},${p1.y-NODE_R} C${p1.x-40},${p1.y-90} ${p1.x+40},${p1.y-90} ${p1.x+14},${p1.y-NODE_R}`);
      path.setAttribute('class','d-edge-path' + (isActive?' active':''));
      path.setAttribute('stroke', edgeColor);
      path.setAttribute('marker-end', markerUrl);
      path.setAttribute('fill','none');
      path.setAttribute('stroke-width', isActive?'2.2':'1.8');

      const txt = g.appendChild(document.createElementNS('http://www.w3.org/2000/svg','text'));
      txt.setAttribute('x', lx); txt.setAttribute('y', ly - 10);
      txt.setAttribute('class','d-edge-label' + (isActive?' active':''));
      txt.setAttribute('fill', labelColor);
      txt.textContent = labels.join(' | ');
    } else {
      // Check if reverse edge exists
      const revKey = `${to}→${from}`;
      const hasReverse = !!edgeMap[revKey];

      const dx = p2.x - p1.x, dy = p2.y - p1.y;
      const dist = Math.sqrt(dx*dx + dy*dy);
      const ux = dx/dist, uy = dy/dist;
      const nx = -uy, ny = ux;
      const curve = hasReverse ? 30 : 0;

      const sx = p1.x + ux*NODE_R + nx*curve;
      const sy = p1.y + uy*NODE_R + ny*curve;
      const ex = p2.x - ux*NODE_R + nx*curve;
      const ey = p2.y - uy*NODE_R + ny*curve;
      const midX = (sx+ex)/2 + nx*curve*0.6;
      const midY = (sy+ey)/2 + ny*curve*0.6;

      const path = g.appendChild(document.createElementNS('http://www.w3.org/2000/svg','path'));
      const d = curve === 0
        ? `M${sx},${sy} L${ex},${ey}`
        : `M${sx},${sy} Q${midX},${midY} ${ex},${ey}`;
      path.setAttribute('d', d);
      path.setAttribute('stroke', edgeColor);
      path.setAttribute('marker-end', markerUrl);
      path.setAttribute('fill','none');
      path.setAttribute('stroke-width', isActive?'2.2':'1.8');

      const txt = g.appendChild(document.createElementNS('http://www.w3.org/2000/svg','text'));
      txt.setAttribute('x', midX); txt.setAttribute('y', midY - 8);
      txt.setAttribute('class','d-edge-label' + (isActive?' active':''));
      txt.setAttribute('fill', labelColor);
      txt.setAttribute('text-anchor','middle');
      txt.setAttribute('font-family',"'Share Tech Mono', monospace");
      txt.setAttribute('font-size','10');
      txt.textContent = labels.join(' | ');
    }
  });

  // Draw state nodes
  const initState = document.getElementById('initial-state').value.trim();
  states.forEach(s => {
    const { x, y } = statePos[s];
    const isAccept  = acceptStates.includes(s);
    const isCurrent = s === currentState;
    const g = svgEl.appendChild(document.createElementNS('http://www.w3.org/2000/svg','g'));
    g.setAttribute('class','d-state-group');

    // accept double ring
    if (isAccept) {
      const outer = g.appendChild(document.createElementNS('http://www.w3.org/2000/svg','circle'));
      outer.setAttribute('cx', x); outer.setAttribute('cy', y); outer.setAttribute('r', NODE_R + 6);
      outer.setAttribute('class','d-accept-ring');
      outer.setAttribute('stroke','#39ff8f');
    }

    const circle = g.appendChild(document.createElementNS('http://www.w3.org/2000/svg','circle'));
    circle.setAttribute('cx', x); circle.setAttribute('cy', y); circle.setAttribute('r', NODE_R);
    let cls = 'd-state-circle';
    if (isAccept)  cls += ' accept';
    if (isCurrent) cls += ' current';
    circle.setAttribute('class', cls);
    if (isCurrent) {
      circle.setAttribute('fill','rgba(0,212,255,0.15)');
      circle.setAttribute('stroke','#00d4ff');
      circle.setAttribute('stroke-width','2.5');
      circle.setAttribute('filter','drop-shadow(0 0 10px rgba(0,212,255,0.5))');
    } else if (isAccept) {
      circle.setAttribute('stroke','#39ff8f');
      circle.setAttribute('stroke-width','2.5');
    } else {
      circle.setAttribute('stroke','#2a4060');
    }

    const label = g.appendChild(document.createElementNS('http://www.w3.org/2000/svg','text'));
    label.setAttribute('x', x); label.setAttribute('y', y);
    label.setAttribute('class','d-state-label' + (isCurrent?' current':''));
    label.setAttribute('font-family',"'Share Tech Mono', monospace");
    label.setAttribute('font-size','12');
    label.setAttribute('text-anchor','middle');
    label.setAttribute('dominant-baseline','middle');
    label.setAttribute('fill', isCurrent ? '#00d4ff' : '#c8d8e8');
    label.textContent = s;

    // Arrow into initial state
    if (s === initState) {
      const arr = svgEl.insertBefore(
        document.createElementNS('http://www.w3.org/2000/svg','line'),
        svgEl.firstChild
      );
      arr.setAttribute('x1', x - NODE_R - 30); arr.setAttribute('y1', y);
      arr.setAttribute('x2', x - NODE_R - 2);  arr.setAttribute('y2', y);
      arr.setAttribute('stroke','#2a4060'); arr.setAttribute('stroke-width','1.8');
      arr.setAttribute('marker-end','url(#arrowhead)');
    }
  });
}

// Re-render diagram on window resize
let resizeTimer;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    if (tape.length) renderDiagram();
  }, 200);
});
