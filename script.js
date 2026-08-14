const $ = (id) => document.getElementById(id);
const landing = $('landing');
const boardView = $('boardView');
const boardCanvas = $('boardCanvas');
const notesLayer = $('notesLayer');
const boardIntro = $('boardIntro');
const ideaInput = $('ideaInput');
const savedState = $('savedState');
const connectionsLayer = $('connectionsLayer');
const drawingCanvas = $('drawingLayer');
const drawCtx = drawingCanvas.getContext('2d');

const colors = ['#ffb7cc', '#b7dafc', '#d9ff43', '#ffdf74', '#d3bdf2', '#f4eee0'];
let notes = JSON.parse(localStorage.getItem('driftboard-notes') || '[]');
let connections = JSON.parse(localStorage.getItem('driftboard-connections') || '[]');
let drawing = JSON.parse(localStorage.getItem('driftboard-drawing') || '[]');
let activeTool = 'select';
let activeColor = colors[0];
let connectionStart = null;
let zoom = 1;
let isDrawing = false;
let currentStroke = [];

$('boardDate').textContent = new Intl.DateTimeFormat('en', { weekday: 'long', month: 'long', day: 'numeric' }).format(new Date());

function persist() {
  localStorage.setItem('driftboard-notes', JSON.stringify(notes));
  localStorage.setItem('driftboard-connections', JSON.stringify(connections));
  localStorage.setItem('driftboard-drawing', JSON.stringify(drawing));
  savedState.textContent = 'Saved just now';
  setTimeout(() => { savedState.textContent = 'Saved locally'; }, 1200);
}

function renderAll() {
  renderNotes();
  requestAnimationFrame(() => { renderConnections(); renderDrawing(); });
}

function renderNotes() {
  notesLayer.replaceChildren();
  boardIntro.hidden = notes.length > 0 || drawing.length > 0;
  notes.forEach((note) => {
    const el = document.createElement('article');
    el.className = `idea-note${note.type === 'list' ? ' list-note' : ''}`;
    el.dataset.id = note.id;
    el.style.left = `${note.x}%`;
    el.style.top = `${note.y}%`;
    el.style.background = note.color;
    el.style.setProperty('--tilt', `${note.tilt}deg`);
    el.innerHTML = `<button class="remove" type="button" aria-label="Remove note">×</button><p></p>${note.type === 'list' ? '<ul></ul><button class="add-list-item" type="button">+ add item</button>' : ''}<time>${note.time}</time><span class="connect-dot" aria-hidden="true"></span>`;
    el.querySelector('p').textContent = note.text;
    if (note.type === 'list') {
      const list = el.querySelector('ul');
      (note.items || []).forEach((item, index) => {
        const li = document.createElement('li');
        li.innerHTML = `<button type="button" class="list-check" aria-label="Mark item complete">${item.done ? '✓' : ''}</button><span></span>`;
        li.querySelector('span').textContent = item.text;
        li.classList.toggle('is-done', item.done);
        li.querySelector('.list-check').addEventListener('click', (event) => { event.stopPropagation(); item.done = !item.done; persist(); renderAll(); });
        list.appendChild(li);
      });
      el.querySelector('.add-list-item').addEventListener('click', (event) => {
        event.stopPropagation(); const item = window.prompt('Add a list item');
        if (item?.trim()) { note.items.push({ text: item.trim(), done: false }); persist(); renderAll(); }
      });
    }
    el.querySelector('.remove').addEventListener('click', () => removeNote(note.id));
    el.addEventListener('dblclick', (event) => { event.stopPropagation(); editNote(note, el); });
    el.addEventListener('click', (event) => {
      if (activeTool !== 'connect' || event.target.closest('button')) return;
      event.stopPropagation();
      handleConnection(note.id, el);
    });
    makeDraggable(el, note);
    notesLayer.appendChild(el);
  });
}

function addNote(text, x, y) {
  const clean = text.trim();
  if (!clean) return;
  const count = notes.length;
  notes.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), type: 'idea', text: clean,
    x: x ?? 9 + ((count * 19) % 67), y: y ?? 12 + ((count * 23) % 52),
    color: activeColor, tilt: [-4, 2, -1, 4, -3, 1][count % 6],
    time: new Intl.DateTimeFormat('en', { hour: 'numeric', minute: '2-digit' }).format(new Date()) });
  persist(); renderAll();
  return notes[notes.length - 1];
}

function addList(title, x, y, askForItem = false) {
  const clean = title.trim(); if (!clean) return;
  const firstItem = askForItem ? window.prompt('First list item (optional)') : '';
  const count = notes.length;
  notes.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), type: 'list', text: clean,
    items: firstItem?.trim() ? [{ text: firstItem.trim(), done: false }] : [],
    x: Math.max(0, x ?? 16), y: Math.max(0, y ?? 16), color: activeColor, tilt: 0,
    time: new Intl.DateTimeFormat('en', { hour: 'numeric', minute: '2-digit' }).format(new Date()) });
  persist(); renderAll(); setTool('select');
  return notes[notes.length - 1];
}

function removeNote(id) {
  notes = notes.filter((item) => item.id !== id);
  connections = connections.filter((line) => line.from !== id && line.to !== id);
  persist(); renderAll();
}

function editNote(note, el) {
  const text = el.querySelector('p');
  text.contentEditable = 'true'; text.focus();
  const range = document.createRange(); range.selectNodeContents(text); range.collapse(false);
  window.getSelection().removeAllRanges(); window.getSelection().addRange(range);
  const finish = () => { text.contentEditable = 'false'; note.text = text.textContent.trim() || note.text; persist(); renderAll(); };
  text.addEventListener('blur', finish, { once: true });
  text.addEventListener('keydown', (event) => { if (event.key === 'Escape' || (event.key === 'Enter' && !event.shiftKey)) { event.preventDefault(); text.blur(); } });
}

function makeDraggable(el, note) {
  let offsetX = 0, offsetY = 0, moved = false;
  el.addEventListener('pointerdown', (event) => {
    if (activeTool !== 'select' || event.target.closest('button') || event.target.isContentEditable) return;
    const rect = el.getBoundingClientRect(); offsetX = event.clientX - rect.left; offsetY = event.clientY - rect.top; moved = false;
    el.setPointerCapture(event.pointerId); el.classList.add('is-dragging');
  });
  el.addEventListener('pointermove', (event) => {
    if (!el.hasPointerCapture(event.pointerId)) return;
    moved = true;
    const canvas = boardCanvas.getBoundingClientRect();
    const x = Math.max(0, Math.min(canvas.width - el.offsetWidth, event.clientX - canvas.left - offsetX));
    const y = Math.max(0, Math.min(canvas.height - el.offsetHeight, event.clientY - canvas.top - offsetY));
    el.style.left = `${x}px`; el.style.top = `${y}px`;
    note.x = (x / canvas.width) * 100; note.y = (y / canvas.height) * 100;
    renderConnections();
  });
  el.addEventListener('pointerup', (event) => {
    if (!el.hasPointerCapture(event.pointerId)) return;
    el.releasePointerCapture(event.pointerId); el.classList.remove('is-dragging'); if (moved) persist();
  });
}

function handleConnection(id, el) {
  if (!connectionStart) { connectionStart = id; el.classList.add('is-connecting'); return; }
  if (connectionStart !== id && !connections.some((c) => [c.from, c.to].includes(connectionStart) && [c.from, c.to].includes(id))) {
    connections.push({ id: Date.now().toString(36), from: connectionStart, to: id }); persist();
  }
  connectionStart = null; document.querySelectorAll('.is-connecting').forEach((node) => node.classList.remove('is-connecting')); renderConnections();
}

function renderConnections() {
  const canvasRect = boardCanvas.getBoundingClientRect();
  connectionsLayer.setAttribute('viewBox', `0 0 ${canvasRect.width} ${canvasRect.height}`);
  connectionsLayer.replaceChildren();
  connections.forEach((line) => {
    const a = document.querySelector(`[data-id="${line.from}"]`), b = document.querySelector(`[data-id="${line.to}"]`);
    if (!a || !b) return;
    const ar = a.getBoundingClientRect(), br = b.getBoundingClientRect();
    const x1 = ar.left - canvasRect.left + ar.width / 2, y1 = ar.top - canvasRect.top + ar.height / 2;
    const x2 = br.left - canvasRect.left + br.width / 2, y2 = br.top - canvasRect.top + br.height / 2;
    const bend = Math.max(40, Math.abs(x2 - x1) * .35);
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', `M${x1} ${y1} C${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2} ${y2}`);
    connectionsLayer.appendChild(path);
  });
}

function sizeDrawingCanvas() {
  const rect = boardCanvas.getBoundingClientRect(), ratio = window.devicePixelRatio || 1;
  drawingCanvas.width = rect.width * ratio; drawingCanvas.height = rect.height * ratio;
  drawingCanvas.style.width = `${rect.width}px`; drawingCanvas.style.height = `${rect.height}px`;
  drawCtx.setTransform(ratio, 0, 0, ratio, 0, 0);
}

function renderDrawing() {
  sizeDrawingCanvas();
  const rect = boardCanvas.getBoundingClientRect();
  drawCtx.clearRect(0, 0, rect.width, rect.height); drawCtx.strokeStyle = 'rgba(238,234,221,.78)'; drawCtx.lineWidth = 2.2; drawCtx.lineCap = 'round'; drawCtx.lineJoin = 'round';
  drawing.forEach((stroke) => {
    if (stroke.length < 2) return; drawCtx.beginPath();
    stroke.forEach((point, index) => { const x = point.x * rect.width, y = point.y * rect.height; index ? drawCtx.lineTo(x, y) : drawCtx.moveTo(x, y); }); drawCtx.stroke();
  });
}

drawingCanvas.addEventListener('pointerdown', (event) => {
  if (activeTool !== 'draw') return; isDrawing = true; currentStroke = []; drawingCanvas.setPointerCapture(event.pointerId);
});
drawingCanvas.addEventListener('pointermove', (event) => {
  if (!isDrawing) return; const rect = boardCanvas.getBoundingClientRect(); currentStroke.push({ x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height });
  drawing.push(currentStroke); renderDrawing(); drawing.pop();
});
drawingCanvas.addEventListener('pointerup', (event) => { if (!isDrawing) return; isDrawing = false; drawingCanvas.releasePointerCapture(event.pointerId); if (currentStroke.length > 1) drawing.push(currentStroke); persist(); renderDrawing(); });

const toolLabels = { select: 'Move ideas and lists', note: 'Drop a new idea', list: 'Make a checklist', draw: 'Draw a loose thought', connect: 'Draw a line between two things' };
function setTool(tool) {
  activeTool = tool; connectionStart = null;
  document.querySelectorAll('.tool[data-tool]').forEach((button) => button.classList.toggle('is-active', button.dataset.tool === tool));
  document.querySelectorAll('.is-connecting').forEach((node) => node.classList.remove('is-connecting'));
  $('toolName').textContent = toolLabels[tool]; boardCanvas.dataset.tool = tool;
  if (tool === 'connect') showAction('Line tool: click one card, then another');
  if (tool === 'draw') showAction('Draw directly anywhere on the board');
  if (tool === 'select') showAction('Move tool active');
}
function showAction(message) {
  const toast = $('actionToast'); toast.textContent = message; toast.hidden = false;
  clearTimeout(showAction.timer); showAction.timer = setTimeout(() => { toast.hidden = true; }, 2200);
}

function createFromToolbar(type) {
  const columns = window.innerWidth < 700 ? 2 : 4;
  const column = notes.length % columns;
  const row = Math.floor(notes.length / columns) % 3;
  const x = window.innerWidth < 700 ? 4 + column * 50 : 9 + column * 22;
  const y = 10 + row * 27;
  const item = type === 'list'
    ? addList('New list', x, y)
    : addNote('Untitled idea', x, y);
  setTool('select');
  requestAnimationFrame(() => {
    if (type === 'list') showAction('List added — use “+ add item” to build it');
    else showAction('Idea added — double-click it to write');
  });
}

document.querySelectorAll('.tool[data-tool]').forEach((button) => button.addEventListener('click', () => {
  const tool = button.dataset.tool;
  if (tool === 'note' || tool === 'list') createFromToolbar(tool); else setTool(tool);
}));
document.querySelectorAll('.swatch').forEach((button) => button.addEventListener('click', () => { activeColor = button.dataset.color; document.querySelectorAll('.swatch').forEach((b) => b.classList.toggle('is-active', b === button)); }));

boardCanvas.addEventListener('dblclick', (event) => {
  if (event.target.closest('.idea-note') || activeTool === 'draw') return;
  const rect = boardCanvas.getBoundingClientRect();
  const x = ((event.clientX - rect.left - 95) / rect.width) * 100, y = ((event.clientY - rect.top - 62) / rect.height) * 100;
  const thought = window.prompt('What are you thinking?'); if (thought) addNote(thought, Math.max(0, x), Math.max(0, y));
});
boardCanvas.addEventListener('click', (event) => {
  if (!['note', 'list'].includes(activeTool) || event.target.closest('.idea-note')) return;
  const rect = boardCanvas.getBoundingClientRect(), thought = window.prompt(activeTool === 'list' ? 'Name this list' : 'Drop a thought');
  if (!thought) return;
  const x = Math.max(0, ((event.clientX - rect.left - 95) / rect.width) * 100), y = Math.max(0, ((event.clientY - rect.top - 62) / rect.height) * 100);
  activeTool === 'list' ? addList(thought, x, y, true) : addNote(thought, x, y);
});

function applyZoom(next) { zoom = Math.max(.65, Math.min(1.35, next)); $('zoomValue').textContent = `${Math.round(zoom * 100)}%`; notesLayer.style.transform = `scale(${zoom})`; notesLayer.style.transformOrigin = 'center'; renderConnections(); }
$('zoomIn').addEventListener('click', () => applyZoom(zoom + .1)); $('zoomOut').addEventListener('click', () => applyZoom(zoom - .1));

$('searchNotes').addEventListener('input', (event) => { const query = event.target.value.toLowerCase(); document.querySelectorAll('.idea-note').forEach((el) => el.classList.toggle('is-muted', !el.innerText.toLowerCase().includes(query))); });
$('captureForm').addEventListener('submit', (event) => { event.preventDefault(); addNote(ideaInput.value); ideaInput.value = ''; ideaInput.focus(); });

const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognition;
if (SpeechRecognition) {
  recognition = new SpeechRecognition(); recognition.continuous = true; recognition.interimResults = true; recognition.lang = navigator.language || 'en-US';
  recognition.onresult = (event) => { let transcript = ''; for (let i = event.resultIndex; i < event.results.length; i++) transcript += event.results[i][0].transcript; ideaInput.value = transcript; $('voiceStatus').textContent = transcript || 'Listening…'; };
  recognition.onend = () => { $('voiceButton').classList.remove('is-listening'); $('voiceToast').hidden = true; if (ideaInput.value.trim()) { addNote(ideaInput.value); ideaInput.value = ''; } };
  recognition.onerror = (event) => { $('voiceStatus').textContent = event.error === 'not-allowed' ? 'Microphone permission needed' : 'Couldn’t hear that'; setTimeout(() => { $('voiceToast').hidden = true; }, 1800); };
}
$('voiceButton').addEventListener('click', () => {
  if (!recognition) { $('voiceToast').hidden = false; $('voiceStatus').textContent = 'Voice capture isn’t supported here'; return; }
  $('voiceToast').hidden = false; $('voiceStatus').textContent = 'Listening…'; $('voiceButton').classList.add('is-listening'); recognition.start();
});
$('stopVoice').addEventListener('click', () => recognition?.stop());

$('openBoard').addEventListener('click', () => { landing.hidden = true; boardView.hidden = false; boardView.classList.add('is-opening'); renderAll(); setTimeout(() => ideaInput.focus(), 300); });
$('closeBoard').addEventListener('click', () => { boardView.hidden = true; landing.hidden = false; });
$('clearBoard').addEventListener('click', () => { if ((notes.length || drawing.length) && window.confirm('Clear every note, line, and drawing from this board?')) { notes = []; connections = []; drawing = []; persist(); renderAll(); } });
window.addEventListener('resize', renderAll);
window.addEventListener('keydown', (event) => { if (/input|textarea/i.test(document.activeElement.tagName)) return; const map = { v: 'select', n: 'note', l: 'list', d: 'draw', c: 'connect' }; if (map[event.key.toLowerCase()]) setTool(map[event.key.toLowerCase()]); });
