/* ═══════════════════════════════════════════════════════════════════════════
   AI Organiser – frontend  v3
   New in this version:
     • Onboarding walkthrough (first visit)
     • Voice input (Web Speech API)
     • Confidence score badges on action items
     • Duplicate detection warnings
     • Recurring tasks (set + auto-spawn next occurrence)
     • Weekly digest modal
     • Note auto-tagging display
     • Progress bar (task completion %)
     • Keyboard shortcuts panel + number-key nav
   ═══════════════════════════════════════════════════════════════════════════ */

/* ── API ─────────────────────────────────────────────────────────────────── */
const API = {
  async _fetch(path, opts = {}) {
    const res = await fetch(path, opts);
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: res.statusText }));
      throw new Error(err.detail || res.statusText);
    }
    return res.json();
  },
  post:  (p, b) => API._fetch(p, { method:'POST',  headers:{'Content-Type':'application/json'}, body: JSON.stringify(b) }),
  get:   (p)    => API._fetch(p),
  patch: (p, b) => API._fetch(p, { method:'PATCH', headers:{'Content-Type':'application/json'}, body: JSON.stringify(b) }),
  del:   (p)    => API._fetch(p, { method:'DELETE' }),
};

/* ── Helpers ─────────────────────────────────────────────────────────────── */
const $ = id => document.getElementById(id);

function showToast(msg, ms = 3000) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(t._t);
  t._t = setTimeout(() => t.classList.add('hidden'), ms);
}

function esc(s) {
  if (!s) return '';
  return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

function debounce(fn, ms) {
  let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

function priorityLabel(p) { return {1:'🔴 High',2:'🟡 Medium',3:'🟢 Low'}[p] || '🟢 Low'; }

function dateStatus(ds, done) {
  if (!ds || done) return null;
  const today = new Date().toISOString().slice(0,10);
  if (ds < today) return 'overdue';
  if (ds === today) return 'due-today';
  return null;
}

function fmtDate(ds) {
  if (!ds) return null;
  return new Date(ds).toLocaleDateString(undefined, { month:'short', day:'numeric', year:'numeric' });
}

function confClass(score) {
  if (score == null) return '';
  if (score >= 70) return 'conf-high';
  if (score >= 40) return 'conf-med';
  return 'conf-low';
}

function confTip(score) {
  if (score == null) return '';
  if (score >= 70) return `AI confidence: ${score}% (high)`;
  if (score >= 40) return `AI confidence: ${score}% (medium — worth checking)`;
  return `AI confidence: ${score}% (low — please verify)`;
}

/* ── Theme ───────────────────────────────────────────────────────────────── */
const html = document.documentElement;
let theme = localStorage.getItem('theme') || 'dark';
function applyTheme(t) {
  theme = t;
  html.setAttribute('data-theme', t);
  $('theme-toggle').textContent = t === 'dark' ? '🌙' : '☀️';
  localStorage.setItem('theme', t);
}
applyTheme(theme);
$('theme-toggle').addEventListener('click', () => applyTheme(theme === 'dark' ? 'light' : 'dark'));

/* ── Onboarding ──────────────────────────────────────────────────────────── */
const ONBOARDING_KEY = 'ai-organiser-onboarded';
let onboardStep = 1;
const totalSteps = 5;

function buildDots() {
  const wrap = $('onboarding-dots');
  wrap.innerHTML = '';
  for (let i = 1; i <= totalSteps; i++) {
    const d = document.createElement('div');
    d.className = 'onboarding-dot' + (i === onboardStep ? ' active' : '');
    wrap.appendChild(d);
  }
}

function showOnboardStep(n) {
  onboardStep = n;
  document.querySelectorAll('.onboarding-step').forEach(el => {
    el.classList.toggle('active', parseInt(el.dataset.step) === n);
  });
  buildDots();
  $('onboarding-next').textContent = n === totalSteps ? 'Get started →' : 'Next →';
}

$('onboarding-next').addEventListener('click', () => {
  if (onboardStep < totalSteps) {
    showOnboardStep(onboardStep + 1);
  } else {
    $('onboarding').classList.add('hidden');
    localStorage.setItem(ONBOARDING_KEY, '1');
  }
});
$('onboarding-skip').addEventListener('click', () => {
  $('onboarding').classList.add('hidden');
  localStorage.setItem(ONBOARDING_KEY, '1');
});

if (!localStorage.getItem(ONBOARDING_KEY)) {
  showOnboardStep(1);
  $('onboarding').classList.remove('hidden');
}

/* ── Progress bar ────────────────────────────────────────────────────────── */
async function refreshProgress() {
  try {
    const s = await API.get('/api/stats');
    $('today-badge').textContent = s.today_open;
    s.today_open > 0 ? $('today-badge').classList.remove('hidden') : $('today-badge').classList.add('hidden');

    if (s.total > 0) {
      const pct = Math.round((s.done / s.total) * 100);
      $('progress-label').textContent = `${s.done} of ${s.total} tasks done`;
      $('progress-fill').style.width = pct + '%';
      $('progress-pct').textContent = pct + '%';
      $('progress-bar-wrap').classList.remove('hidden');
    } else {
      $('progress-bar-wrap').classList.add('hidden');
    }
  } catch (_) {}
}
refreshProgress();

/* ── Navigation ──────────────────────────────────────────────────────────── */
const VIEWS = ['paste','today','all','chat','history'];

function switchView(name) {
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.view === name));
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.id === `view-${name}`));
  if (name === 'today')   loadToday();
  if (name === 'all')     loadAll();
  if (name === 'history') loadHistory();
}

document.querySelectorAll('.nav-btn').forEach(btn =>
  btn.addEventListener('click', () => switchView(btn.dataset.view))
);

/* ── Keyboard shortcuts ──────────────────────────────────────────────────── */
document.addEventListener('keydown', e => {
  const tag = document.activeElement.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

  if (e.key === '?') { openShortcuts(); return; }
  if (e.key === 'd' || e.key === 'D') { $('btn-digest').click(); return; }
  if (e.key === 'Escape') { closeAllModals(); return; }
  if (['1','2','3','4','5'].includes(e.key)) switchView(VIEWS[parseInt(e.key) - 1]);
});

$('btn-shortcuts').addEventListener('click', openShortcuts);
$('shortcuts-close').addEventListener('click', () => $('shortcuts-overlay').classList.add('hidden'));
$('shortcuts-overlay').addEventListener('click', e => { if (e.target === $('shortcuts-overlay')) $('shortcuts-overlay').classList.add('hidden'); });

function openShortcuts() { $('shortcuts-overlay').classList.remove('hidden'); }

function closeAllModals() {
  ['modal-overlay','shortcuts-overlay','digest-overlay'].forEach(id => $
  (id).classList.add('hidden'));
}

/* ── Weekly digest ───────────────────────────────────────────────────────── */
$('btn-digest').addEventListener('click', async () => {
  $('digest-content').innerHTML = '<span class="spinner"></span> Generating your weekly digest…';
  $('digest-overlay').classList.remove('hidden');
  try {
    const data = await API.get('/api/digest');
    $('digest-content').textContent = data.digest;
  } catch (e) {
    $('digest-content').textContent = `Error: ${e.message}`;
  }
});
$('digest-close').addEventListener('click', () => $('digest-overlay').classList.add('hidden'));
$('digest-overlay').addEventListener('click', e => { if (e.target === $('digest-overlay')) $('digest-overlay').classList.add('hidden'); });

/* ═══════════════════════════════════════════════════════════════════════════
   PASTE NOTES
   ═══════════════════════════════════════════════════════════════════════════ */
let _dirty = false;
$('notes-input').addEventListener('input', () => { _dirty = $('notes-input').value.trim().length > 0; });
window.addEventListener('beforeunload', e => { if (_dirty) { e.preventDefault(); e.returnValue = ''; } });
$('notes-input').addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) $('btn-process').click(); });

$('btn-clear').addEventListener('click', () => {
  $('notes-input').value = '';
  _dirty = false;
  $('result-card').classList.add('hidden');
  $('process-error').classList.add('hidden');
  $('duplicate-warning').classList.add('hidden');
});

$('btn-process').addEventListener('click', async () => {
  const text = $('notes-input').value.trim();
  if (!text) return showToast('Please paste some notes first.');

  const btn = $('btn-process');
  btn.disabled = true;
  btn.innerHTML = '<span class="spinner"></span>Analysing…';
  $('process-error').classList.add('hidden');
  $('duplicate-warning').classList.add('hidden');
  $('result-card').classList.add('hidden');
  // hide alert classes used in new HTML
  document.querySelectorAll('.alert').forEach(el => el.classList.add('hidden'));

  try {
    const data = await API.post('/api/notes', { text });
    _dirty = false;
    renderResult(data);
    refreshProgress();
  } catch (e) {
    $('process-error').textContent = `Error: ${e.message}`;
    $('process-error').classList.remove('hidden');  } finally {
    btn.disabled = false;
    btn.textContent = 'Analyse & Extract';
  }
});

function renderResult(data) {
  $('result-summary-text').textContent = data.summary;
  $('result-count').textContent = `(${data.action_items.length})`;

  // Tags
  const tagRow = $('result-tags');
  tagRow.innerHTML = '';
  if (data.tags) {
    data.tags.split(',').map(t => t.trim()).filter(Boolean).forEach(tag => {
      const span = document.createElement('span');
      span.className = 'note-tag';
      span.textContent = tag;
      tagRow.appendChild(span);
    });
  }

  // Duplicates
  if (data.duplicates && data.duplicates.length) {
    const list = $('duplicate-list');
    list.innerHTML = '';
    data.duplicates.forEach(d => {
      const li = document.createElement('li');
      li.textContent = `"${d.new_task}" looks similar to existing task #${d.existing_id}: "${d.existing_task}" (${d.similarity}% match)`;
      list.appendChild(li);
    });
    $('duplicate-warning').classList.remove('hidden');
  }

  // Items
  const ul = $('result-items-list');
  ul.innerHTML = '';
  data.action_items.forEach(item => ul.appendChild(buildTaskLi(item, false)));

  $('result-card').classList.remove('hidden');
  $('result-card').scrollIntoView({ behavior:'smooth', block:'nearest' });
}

/* ── Voice input ─────────────────────────────────────────────────────────── */
const voiceBtn = $('btn-voice');
let recognition = null;

if ('webkitSpeechRecognition' in window || 'SpeechRecognition' in window) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  recognition = new SR();
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.lang = 'en-US';

  let finalTranscript = '';

  recognition.onresult = e => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const t = e.results[i][0].transcript;
      if (e.results[i].isFinal) finalTranscript += t + ' ';
      else interim += t;
    }
    $('notes-input').value = finalTranscript + interim;
    _dirty = true;
  };

  recognition.onerror = e => {
    showToast(`Voice error: ${e.error}`);
    voiceBtn.classList.remove('recording');
  };

  recognition.onend = () => voiceBtn.classList.remove('recording');

  voiceBtn.addEventListener('click', () => {
    if (voiceBtn.classList.contains('recording')) {
      recognition.stop();
      voiceBtn.classList.remove('recording');
      voiceBtn.title = 'Click to speak your notes';
    } else {
      finalTranscript = $('notes-input').value;
      recognition.start();
      voiceBtn.classList.add('recording');
      voiceBtn.title = 'Recording… click to stop';
      showToast('🎙 Listening… speak your notes');
    }
  });
} else {
  voiceBtn.title = 'Voice input not supported in this browser';
  voiceBtn.style.opacity = '.4';
  voiceBtn.style.cursor = 'not-allowed';
}

/* ═══════════════════════════════════════════════════════════════════════════
   TODAY'S PLAN  — sectioned by priority or project
   ═══════════════════════════════════════════════════════════════════════════ */
let _todayItems   = [];
let _todaySelected = new Set();
let _todayGroup   = 'priority'; // 'priority' | 'project'

// Segmented control
document.querySelectorAll('.seg-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.seg-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    _todayGroup = btn.dataset.group;
    renderToday();
  });
});

async function loadToday() {
  $('today-sections').innerHTML = '<p style="color:var(--text-3);padding:.5rem">Loading…</p>';
  _todaySelected.clear();
  updateTodayBulk();
  try {
    _todayItems = await API.get('/api/items/today');
    renderToday();
  } catch (e) {
    $('today-sections').innerHTML = `<p style="color:var(--danger)">Failed: ${e.message}</p>`;
  }
}

function renderToday() {
  const wrap = $('today-sections');
  wrap.innerHTML = '';

  if (!_todayItems.length) {
    $('today-empty').classList.remove('hidden');
    $('today-summary-line').textContent = '';
    return;
  }
  $('today-empty').classList.add('hidden');

  const today = new Date().toISOString().slice(0, 10);

  // Summary line
  const overdueCt  = _todayItems.filter(i => i.due_date && i.due_date < today).length;
  const todayCt    = _todayItems.filter(i => i.due_date === today).length;
  const highCt     = _todayItems.filter(i => i.priority === 1).length;
  const parts = [];
  if (overdueCt) parts.push(`${overdueCt} overdue`);
  if (todayCt)   parts.push(`${todayCt} due today`);
  if (highCt)    parts.push(`${highCt} high priority`);
  $('today-summary-line').textContent = parts.length
    ? parts.join(' · ') + ` · ${_todayItems.length} total`
    : `${_todayItems.length} tasks need attention`;

  if (_todayGroup === 'priority') {
    renderTodayByPriority(wrap, today);
  } else {
    renderTodayByProject(wrap);
  }
}

function renderTodayByPriority(wrap, today) {
  const overdue   = _todayItems.filter(i => i.due_date && i.due_date < today);
  const dueToday  = _todayItems.filter(i => i.due_date === today);
  const highPrio  = _todayItems.filter(i => i.priority === 1 && !(i.due_date && i.due_date <= today));
  const remaining = _todayItems.filter(i => !overdue.includes(i) && !dueToday.includes(i) && !highPrio.includes(i));

  const sections = [
    { id: 'sec-overdue',  dot: 'overdue',  label: 'Overdue',          items: overdue   },
    { id: 'sec-today',    dot: 'today',    label: 'Due Today',         items: dueToday  },
    { id: 'sec-high',     dot: 'priority', label: 'High Priority',     items: highPrio  },
    { id: 'sec-other',    dot: 'project',  label: 'Other',             items: remaining },
  ];

  sections.forEach(sec => {
    if (!sec.items.length) return;
    wrap.appendChild(buildSection(sec.id, sec.dot, sec.label, sec.items, true));
  });
}

function renderTodayByProject(wrap) {
  // Group items by project, ungrouped last
  const groups = {};
  _todayItems.forEach(item => {
    const key = item.project || '— No project';
    if (!groups[key]) groups[key] = [];
    groups[key].push(item);
  });

  // Sort: projects with most items first, "No project" last
  const sorted = Object.entries(groups).sort(([a, ia], [b, ib]) => {
    if (a === '— No project') return 1;
    if (b === '— No project') return -1;
    return ib.length - ia.length;
  });

  sorted.forEach(([project, items]) => {
    const id = 'sec-proj-' + project.replace(/\W/g, '_');
    wrap.appendChild(buildSection(id, 'project', project, items, false));
  });
}

function buildSection(id, dotClass, label, items, withDrag) {
  const section = document.createElement('div');
  section.className = 'today-section';
  section.id = id;

  const header = document.createElement('div');
  header.className = 'today-section-header';
  header.innerHTML = `
    <span class="section-dot ${dotClass}"></span>
    <span class="section-title">${esc(label)}</span>
    <span class="section-count">${items.length}</span>
    <span class="section-chevron">▾</span>
  `;
  header.addEventListener('click', () => section.classList.toggle('collapsed'));

  const body = document.createElement('div');
  body.className = 'today-section-body';
  items.forEach(item => body.appendChild(buildTaskLi(item, withDrag)));

  if (withDrag) initDragSort(body);

  section.appendChild(header);
  section.appendChild(body);
  return section;
}

function updateTodayBulk() {
  const bar = $('today-bulk');
  _todaySelected.size > 0
    ? (bar.classList.remove('hidden'), $('today-selected-count').textContent = `${_todaySelected.size} selected`)
    : bar.classList.add('hidden');
}

$('today-bulk-done').addEventListener('click',   () => bulkDo([..._todaySelected], true,  'today'));
$('today-bulk-delete').addEventListener('click', async () => {
  if (!confirm(`Delete ${_todaySelected.size} task(s)?`)) return;
  bulkDel([..._todaySelected], 'today');
});
$('today-bulk-cancel').addEventListener('click', () => { _todaySelected.clear(); renderToday(); updateTodayBulk(); });

/* ═══════════════════════════════════════════════════════════════════════════
   ALL TASKS
   ═══════════════════════════════════════════════════════════════════════════ */
let _allItems = [];
let _allSelected = new Set();

async function loadAll() {
  const search = $('search-input').value.trim();
  const url = search ? `/api/items?search=${encodeURIComponent(search)}` : '/api/items';
  try {
    _allItems = await API.get(url);
    _allSelected.clear(); updateAllBulk(); renderAll();
  } catch (e) { showToast(`Failed: ${e.message}`); }
}

function renderAll() {
  const showOpen = $('filter-open').checked;
  const showDone = $('filter-done').checked;
  const prio = $('filter-priority').value;
  const filtered = _allItems.filter(i => {
    if (i.done && !showDone) return false;
    if (!i.done && !showOpen) return false;
    if (prio && String(i.priority) !== prio) return false;
    return true;
  });
  const list = $('all-list');
  list.innerHTML = '';
  filtered.length
    ? ($('all-empty').classList.add('hidden'), filtered.forEach(i => list.appendChild(buildTaskLi(i, false))))
    : $('all-empty').classList.remove('hidden');
}

function updateAllBulk() {
  const bar = $('all-bulk');
  _allSelected.size > 0
    ? (bar.classList.remove('hidden'), $('all-selected-count').textContent = `${_allSelected.size} selected`)
    : bar.classList.add('hidden');
}

$('search-input').addEventListener('input', debounce(loadAll, 300));
$('filter-open').addEventListener('change', renderAll);
$('filter-done').addEventListener('change', renderAll);
$('filter-priority').addEventListener('change', renderAll);

$('all-bulk-done').addEventListener('click',   () => bulkDo([..._allSelected], true,  'all'));
$('all-bulk-delete').addEventListener('click', async () => { if (!confirm(`Delete ${_allSelected.size} task(s)?`)) return; bulkDel([..._allSelected], 'all'); });
$('all-bulk-cancel').addEventListener('click', () => { _allSelected.clear(); renderAll(); updateAllBulk(); });

$('btn-export').addEventListener('click', () => { window.location.href = '/api/export/csv'; });

/* ── Bulk helpers ────────────────────────────────────────────────────────── */
async function bulkDo(ids, done, ctx) {
  try {
    await API.post('/api/items/bulk-update', { ids, done });
    showToast(`${ids.length} task(s) marked ${done ? 'done' : 'open'}.`);
    if (ctx === 'today') { _todaySelected.clear(); await loadToday(); }
    if (ctx === 'all')   { _allSelected.clear();   await loadAll();   }
    refreshProgress();
  } catch (e) { showToast(`Error: ${e.message}`); }
}

async function bulkDel(ids, ctx) {
  try {
    await API.post('/api/items/bulk-delete', { ids });
    showToast(`${ids.length} task(s) deleted.`);
    if (ctx === 'today') { _todaySelected.clear(); await loadToday(); }
    if (ctx === 'all')   { _allSelected.clear();   await loadAll();   }
    refreshProgress();
  } catch (e) { showToast(`Error: ${e.message}`); }
}

/* ═══════════════════════════════════════════════════════════════════════════
   TASK CARD BUILDER
   ═══════════════════════════════════════════════════════════════════════════ */
function buildTaskLi(item, withDrag) {
  const li = document.createElement('li');
  li.className = `task-item p${item.priority}${item.done ? ' done' : ''}`;
  li.dataset.id = item.id;

  const status = dateStatus(item.due_date, item.done);
  const meta = [];

  if (item.owner) {
    const cc = confClass(item.confidence_owner);
    const tip = confTip(item.confidence_owner);
    meta.push(`<span class="tag">👤 ${esc(item.owner)}${cc ? `<span class="confidence-dot ${cc}" title="${tip}"></span>` : ''}</span>`);
  }
  if (item.due_date) {
    const lbl = status === 'overdue' ? ' — overdue' : status === 'due-today' ? ' — today' : '';
    const cc = confClass(item.confidence_date);
    const tip = confTip(item.confidence_date);
    meta.push(`<span class="tag ${status||''}">📅 ${fmtDate(item.due_date)}${lbl}${cc ? `<span class="confidence-dot ${cc}" title="${tip}"></span>` : ''}</span>`);
  }
  if (item.project) meta.push(`<span class="tag">📁 ${esc(item.project)}</span>`);
  meta.push(`<span class="tag">${priorityLabel(item.priority)}</span>`);
  if (item.is_recurring) meta.push(`<span class="tag recurring">🔁 ${item.recur_interval || 'recurring'}</span>`);

  const dragCol = withDrag ? `<span class="drag-handle" title="Drag to reorder">⠿</span>` : '';

  li.innerHTML = `
    ${dragCol}
    <input type="checkbox" class="task-checkbox" ${item.done ? 'checked' : ''} title="Mark done" />
    <div class="task-body">
      <div class="task-title">${esc(item.task)}</div>
      ${meta.length ? `<div class="task-meta">${meta.join('')}</div>` : ''}
    </div>
    <input type="checkbox" class="task-select" title="Select for bulk action" />
  `;

  // Done checkbox — uses /complete endpoint for recurring tasks
  const cb = li.querySelector('.task-checkbox');
  cb.addEventListener('click', async e => {
    e.stopPropagation();
    try {
      if (cb.checked && item.is_recurring) {
        const res = await API.post(`/api/items/${item.id}/complete`, {});
        item.done = true;
        li.classList.add('done');
        if (res.next_item) showToast(`✓ Done. Next occurrence created for ${res.next_item.due_date}.`);
        else showToast('Marked done ✓');
      } else {
        await API.patch(`/api/items/${item.id}`, { done: cb.checked });
        item.done = cb.checked;
        li.classList.toggle('done', item.done);
        showToast(item.done ? 'Marked done ✓' : 'Reopened');
      }
      refreshProgress();
    } catch (err) {
      cb.checked = !cb.checked;
      showToast(`Error: ${err.message}`);
    }
  });

  // Select checkbox
  const sel = li.querySelector('.task-select');
  sel.addEventListener('click', e => {
    e.stopPropagation();
    if (sel.checked) { _todaySelected.add(item.id); _allSelected.add(item.id); li.classList.add('selected'); }
    else             { _todaySelected.delete(item.id); _allSelected.delete(item.id); li.classList.remove('selected'); }
    updateTodayBulk(); updateAllBulk();
  });

  // Click body → edit
  li.addEventListener('click', e => {
    if (e.target === cb || e.target === sel || e.target.classList.contains('drag-handle') || e.target.classList.contains('confidence-dot')) return;
    openEditModal(item, li);
  });

  return li;
}

/* ═══════════════════════════════════════════════════════════════════════════
   DRAG-TO-REORDER
   ═══════════════════════════════════════════════════════════════════════════ */
function initDragSort(container) {
  let src = null;
  container.querySelectorAll('.drag-handle').forEach(handle => {
    const li = handle.closest('.task-item');
    li.setAttribute('draggable', 'true');

    li.addEventListener('dragstart', e => { src = li; li.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; });
    li.addEventListener('dragend', async () => {
      li.classList.remove('dragging');
      container.querySelectorAll('.task-item').forEach(el => el.classList.remove('drag-over'));
      const ids = [...container.querySelectorAll('.task-item')].map(el => parseInt(el.dataset.id));
      try { await API.post('/api/items/reorder', ids); } catch (_) {}
    });
    li.addEventListener('dragover', e => {
      e.preventDefault(); e.dataTransfer.dropEffect = 'move';
      if (li !== src) { container.querySelectorAll('.task-item').forEach(el => el.classList.remove('drag-over')); li.classList.add('drag-over'); }
    });
    li.addEventListener('drop', e => {
      e.preventDefault();
      if (src && src !== li) { src.getBoundingClientRect().top < li.getBoundingClientRect().top ? li.after(src) : li.before(src); }
      li.classList.remove('drag-over');
    });
  });
}

/* ═══════════════════════════════════════════════════════════════════════════
   EDIT MODAL
   ═══════════════════════════════════════════════════════════════════════════ */
let _mItem = null, _mLi = null;

function openEditModal(item, li) {
  _mItem = item; _mLi = li;

  $('modal-task').value          = item.task        || '';
  $('modal-owner').value         = item.owner       || '';
  $('modal-due').value           = item.due_date    || '';
  $('modal-priority').value      = item.priority    || 3;
  $('modal-project').value       = item.project     || '';
  $('modal-recurring').checked   = !!item.is_recurring;
  $('modal-recur-interval').value= item.recur_interval || 'weekly';
  $('modal-recur-interval').classList.toggle('hidden', !item.is_recurring);

  $('modal-save').onclick   = saveModal;
  $('modal-delete').onclick = deleteModal;
  $('modal-cancel').onclick = closeModal;
  $('modal-overlay').classList.remove('hidden');
  $('modal-task').focus();
}

$('modal-recurring').addEventListener('change', () => {
  $('modal-recur-interval').classList.toggle('hidden', !$('modal-recurring').checked);
});

async function saveModal() {
  const updates = {
    task:           $('modal-task').value.trim()     || null,
    owner:          $('modal-owner').value.trim()    || null,
    due_date:       $('modal-due').value             || null,
    priority:       parseInt($('modal-priority').value),
    project:        $('modal-project').value.trim()  || null,
    is_recurring:   $('modal-recurring').checked,
    recur_interval: $('modal-recurring').checked ? $('modal-recur-interval').value : null,
  };
  if (!updates.task) return showToast('Task description cannot be empty.');
  try {
    const updated = await API.patch(`/api/items/${_mItem.id}`, updates);
    Object.assign(_mItem, updated);
    _mLi.replaceWith(buildTaskLi(_mItem, !!_mLi.querySelector('.drag-handle')));
    closeModal(); showToast('Task updated.');
  } catch (e) { showToast(`Error: ${e.message}`); }
}

async function deleteModal() {
  if (!confirm('Delete this task?')) return;
  try {
    await API.del(`/api/items/${_mItem.id}`);
    _mLi.remove(); closeModal(); showToast('Task deleted.'); refreshProgress();
  } catch (e) { showToast(`Error: ${e.message}`); }
}

function closeModal() {
  $('modal-overlay').classList.add('hidden');
  _mItem = null; _mLi = null;
}

$('modal-close').addEventListener('click', closeModal);
$('modal-overlay').addEventListener('click', e => { if (e.target === $('modal-overlay')) closeModal(); });

/* ═══════════════════════════════════════════════════════════════════════════
   ASK AI CHAT
   ═══════════════════════════════════════════════════════════════════════════ */
const chatBox = $('chat-messages');

function addBubble(text, role) {
  const d = document.createElement('div');
  d.className = `chat-bubble ${role}`;
  d.textContent = text;
  chatBox.appendChild(d);
  chatBox.scrollTop = chatBox.scrollHeight;
  return d;
}

async function sendChat() {
  const inp = $('chat-input');
  const q = inp.value.trim();
  if (!q) return;
  inp.value = '';
  addBubble(q, 'user');
  const thinking = addBubble('Thinking…', 'ai thinking');
  $('btn-chat-send').disabled = true;
  try {
    const data = await API.post('/api/chat', { question: q });
    thinking.textContent = data.answer;
    thinking.classList.remove('thinking');
  } catch (e) {
    thinking.textContent = `Error: ${e.message}`;
    thinking.classList.remove('thinking');
  } finally {
    $('btn-chat-send').disabled = false;
    inp.focus();
  }
}

$('btn-chat-send').addEventListener('click', sendChat);
$('chat-input').addEventListener('keydown', e => { if (e.key === 'Enter') sendChat(); });

// Suggestion chips
document.querySelectorAll('.suggestion-chip').forEach(chip => {
  chip.addEventListener('click', () => {
    $('chat-input').value = chip.dataset.q;
    sendChat();
  });
});

/* ═══════════════════════════════════════════════════════════════════════════
   NOTE HISTORY
   ═══════════════════════════════════════════════════════════════════════════ */
async function loadHistory() {
  const list = $('history-list');
  list.innerHTML = '<li style="color:var(--text-muted);padding:.5rem">Loading…</li>';
  try {
    const notes = await API.get('/api/notes');
    list.innerHTML = '';
    if (!notes.length) {
      $('history-empty').classList.remove('hidden');
    } else {
      $('history-empty').classList.add('hidden');
      notes.forEach(n => list.appendChild(buildHistoryLi(n)));
    }
  } catch (e) {
    list.innerHTML = `<li style="color:var(--danger)">Failed: ${e.message}</li>`;
  }
}

function buildHistoryLi(note) {
  const li = document.createElement('li');
  li.className = 'history-item';
  const d = new Date(note.created_at + 'Z');
  const ds = d.toLocaleString(undefined, { month:'short', day:'numeric', year:'numeric', hour:'2-digit', minute:'2-digit' });

  let tagsHtml = '';
  if (note.tags) {
    const chips = note.tags.split(',').map(t => t.trim()).filter(Boolean)
      .map(t => `<span class="note-tag">${esc(t)}</span>`).join('');
    tagsHtml = `<div class="h-tags tag-row">${chips}</div>`;
  }

  li.innerHTML = `
    <div class="h-date">${ds}</div>
    <div class="h-summary">${esc(note.summary || '(no summary)')}</div>
    ${tagsHtml}
    <div class="history-item-actions">
      <button class="secondary" data-action="view-raw">View raw</button>
      <button class="danger"    data-action="del-note">Delete</button>
    </div>
  `;

  li.querySelector('[data-action="view-raw"]').addEventListener('click', async () => {
    const full = await API.get(`/api/notes/${note.id}`);
    openRawModal(full.raw_text);
  });
  li.querySelector('[data-action="del-note"]').addEventListener('click', async () => {
    if (!confirm('Delete this note? Action items from it will remain.')) return;
    await API.del(`/api/notes/${note.id}`);
    li.remove(); showToast('Note deleted.');
  });
  return li;
}

function openRawModal(text) {
  const fields = document.querySelector('.modal-fields');
  const actions = document.querySelector('.modal-actions');
  const fBak = fields.innerHTML, aBak = actions.innerHTML;
  const h3 = document.querySelector('#modal-overlay .modal h3');
  const h3Bak = h3.textContent;

  h3.textContent = 'Raw note';
  fields.innerHTML = `<pre style="white-space:pre-wrap;font-size:.85rem;color:var(--text-muted);max-height:50vh;overflow:auto">${esc(text)}</pre>`;
  actions.innerHTML = '<button class="secondary" id="raw-close">Close</button>';
  $('raw-close').addEventListener('click', () => {
    h3.textContent = h3Bak;
    fields.innerHTML = fBak;
    actions.innerHTML = aBak;
    closeModal();
    // Re-attach modal listeners
    $('modal-save').onclick   = saveModal;
    $('modal-delete').onclick = deleteModal;
    $('modal-cancel').onclick = closeModal;
    $('modal-recurring').addEventListener('change', () => {
      $('modal-recur-interval').classList.toggle('hidden', !$('modal-recurring').checked);
    });
  });
  $('modal-overlay').classList.remove('hidden');
}

/* ═══════════════════════════════════════════════════════════════════════════
   REMINDERS  — browser notifications for due / overdue tasks
   Settings are persisted in localStorage.
   ═══════════════════════════════════════════════════════════════════════════ */

const REMINDER_KEY = 'ai-organiser-reminders';
let _reminderTimer = null;

function loadReminderPrefs() {
  try { return JSON.parse(localStorage.getItem(REMINDER_KEY)) || {}; } catch { return {}; }
}
function saveReminderPrefs(prefs) {
  localStorage.setItem(REMINDER_KEY, JSON.stringify(prefs));
}

/* ── Open / close modal ──────────────────────────────────────────────────── */
$('btn-reminders').addEventListener('click', openReminders);
$('reminders-close').addEventListener('click', () => $('reminders-overlay').classList.add('hidden'));
$('reminders-overlay').addEventListener('click', e => {
  if (e.target === $('reminders-overlay')) $('reminders-overlay').classList.add('hidden');
});

function openReminders() {
  const prefs = loadReminderPrefs();
  $('reminders-enabled').checked   = !!prefs.enabled;
  $('reminders-interval').value    = prefs.interval || '60';
  $('reminders-scope').value       = prefs.scope    || 'both';
  $('reminders-options').classList.toggle('hidden', !prefs.enabled);
  updateReminderStatus();
  checkNotifPermission();
  renderReminderLog();
  $('reminders-overlay').classList.remove('hidden');
}

/* ── Enable / disable toggle ─────────────────────────────────────────────── */
$('reminders-enabled').addEventListener('change', async () => {
  const enabled = $('reminders-enabled').checked;
  $('reminders-options').classList.toggle('hidden', !enabled);

  if (enabled) {
    const granted = await requestNotifPermission();
    if (granted) {
      const prefs = loadReminderPrefs();
      prefs.enabled = true;
      saveReminderPrefs(prefs);
      startReminderTimer();
      updateReminderStatus();
      showToast('🔔 Reminders enabled');
    } else {
      $('reminders-enabled').checked = false;
      $('reminders-options').classList.add('hidden');
      $('reminders-permission-banner').classList.remove('hidden');
    }
  } else {
    const prefs = loadReminderPrefs();
    prefs.enabled = false;
    saveReminderPrefs(prefs);
    stopReminderTimer();
    updateReminderStatus();
    showToast('🔕 Reminders disabled');
  }
});

/* ── Interval / scope changes ────────────────────────────────────────────── */
$('reminders-interval').addEventListener('change', () => {
  const prefs = loadReminderPrefs();
  prefs.interval = $('reminders-interval').value;
  saveReminderPrefs(prefs);
  if (prefs.enabled) { stopReminderTimer(); startReminderTimer(); }
  updateReminderStatus();
});

$('reminders-scope').addEventListener('change', () => {
  const prefs = loadReminderPrefs();
  prefs.scope = $('reminders-scope').value;
  saveReminderPrefs(prefs);
});

/* ── Test button ─────────────────────────────────────────────────────────── */
$('reminders-test').addEventListener('click', async () => {
  const granted = await requestNotifPermission();
  if (!granted) { showToast('Notifications are blocked in your browser settings.'); return; }
  fireNotification('🔔 AI Organiser — test reminder', 'Reminders are working correctly.', []);
  showToast('Test notification sent!');
});

/* ── Permission helpers ──────────────────────────────────────────────────── */
async function requestNotifPermission() {
  if (!('Notification' in window)) return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied')  return false;
  const result = await Notification.requestPermission();
  return result === 'granted';
}

function checkNotifPermission() {
  const blocked = !('Notification' in window) || Notification.permission === 'denied';
  $('reminders-permission-banner').classList.toggle('hidden', !blocked);
}

/* ── Status display ──────────────────────────────────────────────────────── */
function updateReminderStatus() {
  const prefs = loadReminderPrefs();
  const badge = $('reminders-status-text');
  const next  = $('reminders-next-check');

  if (prefs.enabled) {
    badge.textContent = 'On';
    badge.classList.add('on');
    const mins = parseInt(prefs.interval || 60);
    next.textContent = `every ${mins < 60 ? mins + ' min' : (mins / 60) + ' hr'}`;
  } else {
    badge.textContent = 'Off';
    badge.classList.remove('on');
    next.textContent = '—';
  }
}

/* ── Timer ───────────────────────────────────────────────────────────────── */
function startReminderTimer() {
  stopReminderTimer();
  const prefs = loadReminderPrefs();
  const ms = parseInt(prefs.interval || 60) * 60 * 1000;
  runReminderCheck();                            // fire immediately
  _reminderTimer = setInterval(runReminderCheck, ms);
}

function stopReminderTimer() {
  if (_reminderTimer) { clearInterval(_reminderTimer); _reminderTimer = null; }
}

/* ── Check and notify ────────────────────────────────────────────────────── */
async function runReminderCheck() {
  const prefs = loadReminderPrefs();
  if (!prefs.enabled) return;
  if (!('Notification' in window) || Notification.permission !== 'granted') return;

  try {
    const items = await API.get('/api/items/today');
    const today = new Date().toISOString().slice(0, 10);
    const scope = prefs.scope || 'both';

    let targets = [];
    if (scope === 'both' || scope === 'overdue') {
      targets = targets.concat(items.filter(i => i.due_date && i.due_date < today));
    }
    if (scope === 'both' || scope === 'today') {
      targets = targets.concat(items.filter(i => i.due_date === today));
    }
    // Deduplicate by id
    targets = [...new Map(targets.map(i => [i.id, i])).values()];
    if (!targets.length) return;

    const overdueCt = targets.filter(i => i.due_date < today).length;
    const todayCt   = targets.filter(i => i.due_date === today).length;
    const parts = [];
    if (overdueCt) parts.push(`${overdueCt} overdue`);
    if (todayCt)   parts.push(`${todayCt} due today`);

    const title = `🔔 AI Organiser — ${targets.length} task${targets.length !== 1 ? 's' : ''} need attention`;
    const preview = targets.slice(0, 3).map(i => `• ${i.task}`).join('\n');
    const body  = parts.join(' · ') + '\n' + preview
                + (targets.length > 3 ? `\n• …and ${targets.length - 3} more` : '');

    fireNotification(title, body, targets);
    addReminderLog(targets.length);
  } catch (_) {}
}

function fireNotification(title, body, tasks) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;

  const n = new Notification(title, {
    body,
    icon: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><text y=".9em" font-size="90">🧠</text></svg>',
    tag: 'ai-organiser-reminder',   // replaces previous notification of same type
    requireInteraction: tasks.length > 0,
  });

  // Click notification → focus app and go to Today's Plan
  n.onclick = () => { window.focus(); switchView('today'); n.close(); };
}

/* ── Log ─────────────────────────────────────────────────────────────────── */
function addReminderLog(count) {
  const prefs = loadReminderPrefs();
  prefs.log = prefs.log || [];
  prefs.log.unshift({
    text: `${count} task${count !== 1 ? 's' : ''} needed attention`,
    time: new Date().toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }),
  });
  prefs.log = prefs.log.slice(0, 10);
  saveReminderPrefs(prefs);
  renderReminderLog();
}

function renderReminderLog() {
  const prefs = loadReminderPrefs();
  const ul = $('reminders-log');
  ul.innerHTML = '';
  if (!prefs.log || !prefs.log.length) {
    ul.innerHTML = '<li class="reminders-log-empty">No notifications sent yet.</li>';
    return;
  }
  prefs.log.forEach(entry => {
    const li = document.createElement('li');
    li.innerHTML = `<span>${esc(entry.text)}</span><span class="reminders-log-time">${esc(entry.time)}</span>`;
    ul.appendChild(li);
  });
}

/* ── Auto-start on page load if previously enabled ───────────────────────── */
(function initReminders() {
  const prefs = loadReminderPrefs();
  if (prefs.enabled && 'Notification' in window && Notification.permission === 'granted') {
    startReminderTimer();
  }
})();
