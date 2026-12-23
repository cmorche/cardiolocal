import { OmronClient, StandardGattBpClient, DEFAULT_BINDKEY_HEX, analyzeBP } from './omron-ble.js?v=6';
import { OMRON_PROFILES } from './omron-profiles.js?v=6';

const STORAGE_KEY = 'omron_ble_bindkey';

function splitCsvLine(line) {
  const fields = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') inQuotes = false;
      else cur += ch;
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      fields.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  fields.push(cur);
  return fields;
}

/**
 * Parse an exported Omron BP CSV string back into analyzed record objects.
 */
export function parseBpCsv(csvText) {
  const lines = String(csvText || '').replace(/\r\n?/g, '\n').split('\n').filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];
  const header = splitCsvLine(lines[0]).map((h) => h.trim().toLowerCase());
  const idx = (name) => header.indexOf(name);

  const iSlot = idx('slot');
  const iUser = idx('user');
  const iTs = idx('timestamp');
  const iSys = idx('sys');
  const iDia = idx('dia');
  const iBpm = idx('bpm');
  const iIhb = idx('ihb');
  const iMov = idx('mov');
  const iHex = idx('raw_hex');

  if (iSys < 0 || iDia < 0 || iBpm < 0) {
    throw new Error('CSV is missing required sys, dia, bpm columns.');
  }

  const records = [];
  for (let r = 1; r < lines.length; r++) {
    const cols = splitCsvLine(lines[r]);
    const sys = Number(cols[iSys]);
    const dia = Number(cols[iDia]);
    const bpm = Number(cols[iBpm]);
    if (!Number.isFinite(sys) || !Number.isFinite(dia) || !Number.isFinite(bpm)) continue;

    const tsStr = iTs >= 0 ? (cols[iTs] || '').trim() : '';
    const parsedTs = tsStr ? new Date(tsStr) : null;
    const validDate = Boolean(parsedTs && Number.isFinite(parsedTs.getTime()));
    const validVitals = sys >= 50 && sys <= 280 && dia >= 25 && dia <= 200 && bpm >= 30 && bpm <= 220;

    const ihbRaw = iIhb >= 0 ? (cols[iIhb] || '').trim().toLowerCase() : '0';
    const movRaw = iMov >= 0 ? (cols[iMov] || '').trim().toLowerCase() : '0';

    records.push(analyzeBP({
      slot: iSlot >= 0 && cols[iSlot] !== '' ? Number(cols[iSlot]) : r - 1,
      user: iUser >= 0 && cols[iUser] !== '' ? Number(cols[iUser]) : 1,
      timestamp: validDate ? parsedTs : null,
      sys,
      dia,
      bpm,
      ihb: ihbRaw === '1' || ihbRaw === 'true',
      mov: movRaw === '1' || movRaw === 'true',
      valid: validDate && validVitals,
      rawHex: iHex >= 0 ? (cols[iHex] || '').trim() : '',
    }));
  }
  return records;
}

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v === null || v === undefined) continue;
    if (k === 'className') node.className = v;
    else if (k === 'textContent') node.textContent = v;
    else if (v === true) node.setAttribute(k, '');
    else node.setAttribute(k, String(v));
  }
  for (const child of children) {
    if (child === null || child === undefined) continue;
    node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return node;
}

/**
 * Generate realistic synthetic Omron BP records for testing without hardware.
 * Occasionally produces flagged/concerning readings (Stage 1/2 HTN, hypotension, IHB, MOV, wide PP).
 */
export function generateSyntheticBpRecords(count = 4, { forceFlagged = null } = {}) {
  const scenarios = [
    { label: 'Normal Resting', sys: [108, 118], dia: [66, 78], bpm: [58, 76], ihb: 0.0, mov: 0.0 },
    { label: 'Elevated', sys: [121, 128], dia: [70, 79], bpm: [64, 82], ihb: 0.0, mov: 0.0 },
    { label: 'Stage 1 Hypertension', sys: [131, 138], dia: [80, 88], bpm: [70, 88], ihb: 0.15, mov: 0.1 },
    { label: 'Stage 2 Hypertension (Flagged)', sys: [144, 168], dia: [91, 104], bpm: [78, 102], ihb: 0.35, mov: 0.15 },
    { label: 'Hypotension (Flagged)', sys: [82, 89], dia: [52, 59], bpm: [88, 108], ihb: 0.1, mov: 0.0 },
    { label: 'Ectopy / IHB (Flagged)', sys: [124, 146], dia: [74, 92], bpm: [66, 98], ihb: 1.0, mov: 0.1 },
    { label: 'Wide Pulse Pressure + MOV', sys: [148, 162], dia: [68, 76], bpm: [72, 92], ihb: 0.15, mov: 1.0 },
  ];
  const randInt = (lo, hi) => lo + Math.floor(Math.random() * (hi - lo + 1));
  const shouldFlag = forceFlagged === null ? Math.random() < 0.55 : Boolean(forceFlagged);

  const nowMs = Date.now();
  const records = [];
  for (let i = 0; i < count; i++) {
    let pick;
    if (i === 0 && shouldFlag) {
      pick = scenarios[2 + Math.floor(Math.random() * (scenarios.length - 2))];
    } else if (i === 0) {
      pick = scenarios[0];
    } else {
      pick = scenarios[Math.floor(Math.random() * scenarios.length)];
    }

    const sys = randInt(pick.sys[0], pick.sys[1]);
    const dia = Math.min(sys - 22, randInt(pick.dia[0], pick.dia[1]));
    const bpm = randInt(pick.bpm[0], pick.bpm[1]);
    const ihb = Math.random() < pick.ihb;
    const mov = Math.random() < pick.mov;
    const ts = new Date(nowMs - i * (i === 0 ? 0 : randInt(25, 180) * 60 * 1000) - randInt(0, 4) * 60 * 1000);
    const fakeHex = Array.from({ length: 14 }, (_, b) =>
      ((sys + dia + bpm + i * 17 + b * 31) & 0xff).toString(16).padStart(2, '0')
    ).join(' ');

    records.push(analyzeBP({
      slot: i,
      user: 1,
      modelLabel: 'OMRON BP786N [SYNTHETIC]',
      timestamp: ts,
      sys,
      dia,
      bpm,
      ihb,
      mov,
      valid: true,
      synthetic: true,
      rawHex: fakeHex,
    }));
  }
  return records;
}

export function mountOmronPanel(container, { onRecordsLoaded = null, onRecordSelected = null } = {}) {
  let savedKey = DEFAULT_BINDKEY_HEX;
  try {
    savedKey = window.localStorage.getItem(STORAGE_KEY) || DEFAULT_BINDKEY_HEX;
  } catch (_) {}

  const modelSelect = el('select', { id: 'omron-model' }, [
    el('option', { value: 'auto', textContent: 'Auto-Detect (via DIS)' }),
    ...Object.values(OMRON_PROFILES).map((p) =>
      el('option', { value: p.id, selected: p.id === 'bp786n', textContent: p.name })
    ),
  ]);
  const userSelect = el('select', { id: 'omron-user' });
  const limitSelect = el('select', { id: 'omron-limit' }, [
    el('option', { value: '4', selected: true, textContent: 'First 4 (Verify)' }),
    el('option', { value: '20', textContent: 'Latest 20' }),
    el('option', { value: '100', textContent: 'All' }),
  ]);
  const keyInput = el('input', { id: 'omron-key', type: 'text', size: 34, maxlength: 32, value: savedKey });

  const btnPair = el('button', { id: 'btn-pair', className: 'primary', type: 'button', textContent: '1. Pair & Read (-P- Mode)' });
  const btnRead = el('button', { id: 'btn-read', type: 'button', textContent: '2. Unlock & Read' });
  const btnGattBp = el('button', { id: 'btn-gatt-bp', type: 'button', textContent: '3. Standard BLE BP (0x1810)' });
  const btnSynthBp = el('button', { id: 'btn-synth-bp', type: 'button', textContent: 'Synthesize BP Data' });
  const btnImportCsv = el('button', { id: 'btn-import-csv', type: 'button', textContent: 'Import CSV' });
  const csvFileInput = el('input', { id: 'omron-csv-file', className: 'hidden-input', type: 'file', accept: '.csv,text/csv' });
  const btnCsv = el('button', { id: 'btn-csv', type: 'button', disabled: true, textContent: 'Export CSV' });

  const logEl = el('pre', {
    id: 'omron-log',
    role: 'log',
    'aria-live': 'polite',
    tabindex: '0',
    textContent: 'Ready. Classic WLP (14 models): hold BT 3-5s until -P- blinks for first run. Modern/SIG cuffs: OS-pair then click 3. Standard BLE BP (0x1810).',
  });
  const tableWrap = el('div', {
    id: 'omron-table-wrap',
    tabindex: '0',
    role: 'region',
    'aria-label': 'Decoded Omron blood pressure readings',
  });

  container.replaceChildren(
    el('div', { className: 'row' }, [
      el('label', { for: 'omron-model' }, ['Model: ']), modelSelect,
      el('label', { for: 'omron-user' }, ['User: ']), userSelect,
      el('label', { for: 'omron-limit' }, ['Slots: ']), limitSelect,
      el('label', { for: 'omron-key' }, ['Bindkey: ']), keyInput,
    ]),
    el('div', { className: 'row' }, [btnPair, btnRead, btnGattBp, btnSynthBp, btnImportCsv, csvFileInput, btnCsv]),
    logEl,
    tableWrap
  );

  let lastRecords = [];
  let selectedSlot = null;
  let activeGattClient = null;

  const log = (msg) => {
    const ts = new Date().toLocaleTimeString();
    logEl.textContent += `\n[${ts}] ${msg}`;
    logEl.scrollTop = logEl.scrollHeight;
  };

  function syncUserDropdown() {
    const prof = OMRON_PROFILES[modelSelect.value];
    const addrs = prof ? prof.userStartAddresses : [0x02ac, 0x0824];
    userSelect.replaceChildren(
      ...addrs.map((a, i) =>
        el('option', { value: i, textContent: `User ${i + 1} (0x${a.toString(16).toUpperCase()})` })
      )
    );
  }
  modelSelect.addEventListener('change', syncUserDropdown);
  syncUserDropdown();

  function selectRecord(rec) {
    selectedSlot = rec ? rec.slot : null;
    tableWrap.querySelectorAll('tbody tr').forEach((tr) => {
      const isSel = Number(tr.dataset.slot) === selectedSlot;
      tr.classList.toggle('is-selected', isSel);
      const selBtn = tr.querySelector('.bp-select-btn');
      if (selBtn) {
        selBtn.textContent = isSel ? '● PDF' : 'Attach';
        selBtn.setAttribute('aria-pressed', String(isSel));
      }
    });
    if (onRecordSelected) onRecordSelected(rec);
  }

  function renderTable(records) {
    if (!records.length) {
      tableWrap.replaceChildren(el('p', { className: 'muted-note', textContent: 'No non-empty records found in selected slots.' }));
      return;
    }

    const headers = ['PDF', 'Slot', 'Timestamp', 'SYS/DIA', 'Pulse', 'MAP / PP', 'Stage', 'Flags', 'Raw Hex'];
    const tbody = el('tbody');
    for (const r of records) {
      const cls = !r.valid ? 'bad' : r.ihb ? 'warn' : 'ok';
      const timeStr = r.timestamp ? r.timestamp.toLocaleString() : 'INVALID DATE';
      const flags = `${r.ihb ? 'IHB ' : ''}${r.mov ? 'MOV' : ''}`.trim();
      const selBtn = el('button', {
        type: 'button',
        className: 'bp-select-btn',
        'aria-pressed': 'false',
        'aria-label': `Attach slot ${r.slot} (${r.sys}/${r.dia} mmHg) to PDF report`,
        textContent: 'Attach',
      });
      const tr = el('tr', {
        className: 'bp-row',
        'data-slot': r.slot,
      }, [
        el('td', { className: 'sel-cell' }, [selBtn]),
        el('td', { textContent: String(r.slot) }),
        el('td', { textContent: timeStr }),
        el('td', {}, [el('strong', { textContent: `${r.sys}/${r.dia}` })]),
        el('td', { textContent: String(r.bpm) }),
        el('td', { textContent: `${r.map} / PP ${r.pulsePressure}` }),
        el('td', {}, [el('span', { className: `badge ${cls}`, textContent: r.valid ? r.stage : 'CHECK BITFIELDS' })]),
        el('td', { textContent: flags }),
        el('td', {}, [el('code', { textContent: r.rawHex || '' })]),
      ]);
      tbody.appendChild(tr);
    }

    const table = el('table', {}, [
      el('caption', { className: 'visually-hidden', textContent: 'Synced or imported Omron blood pressure readings. Use the Attach button in each row to link a reading to the ECG overview and PDF report.' }),
      el('thead', {}, [el('tr', {}, headers.map((h) => el('th', { scope: 'col', textContent: h })))]),
      tbody,
    ]);
    tableWrap.replaceChildren(table);

    tbody.addEventListener('click', (e) => {
      const tr = e.target.closest('tr[data-slot]');
      if (!tr) return;
      const rec = lastRecords.find((r) => r.slot === Number(tr.dataset.slot));
      if (rec) selectRecord(rec);
    });
  }

  function applyLoadedRecords(records, sourceDesc) {
    lastRecords = records;
    btnCsv.disabled = records.length === 0;
    renderTable(records);
    const firstValid = records.find((r) => r.valid) || null;
    selectRecord(firstValid);
    if (onRecordsLoaded) onRecordsLoaded(records, selectRecord);
    log(`Done. ${sourceDesc}: ${records.length} record(s).`);
  }

  async function runSync(pairFirst) {
    if (!navigator.bluetooth) {
      log('ERROR: Web Bluetooth is unavailable in this browser/context. Use Chrome, Edge, or Brave over HTTPS (or localhost).');
      return;
    }
    const bindkeyHex = keyInput.value.trim().toLowerCase();
    try {
      window.localStorage.setItem(STORAGE_KEY, bindkeyHex);
    } catch (_) {}

    const profileArg = modelSelect.value === 'auto' ? 'auto' : OMRON_PROFILES[modelSelect.value];
    btnPair.disabled = true;
    btnRead.disabled = true;
    const omron = new OmronClient({ bindkeyHex, profile: profileArg, onLog: log });

    try {
      await omron.connect();
      if (pairFirst) await omron.pairAndWriteKey();
      else await omron.unlock();

      await omron.startTransmission();
      const userIdx = Math.min(Number(userSelect.value), omron.profile.userStartAddresses.length - 1);
      const limit = Math.min(Number(limitSelect.value), omron.profile.recordsPerUser[userIdx]);
      log(`Reading ${limit} slot(s) for User ${userIdx + 1} using ${omron.profile.name}...`);

      let liveFirstValid = null;
      const { records } = await omron.readUserRecords(userIdx, limit, (rec, soFar) => {
        lastRecords = soFar.slice();
        btnCsv.disabled = lastRecords.length === 0;
        renderTable(lastRecords);
        if (!liveFirstValid && rec.valid) {
          liveFirstValid = rec;
          selectRecord(rec);
        }
        log(`Live slot ${rec.slot}: ${rec.sys}/${rec.dia} mmHg, ${rec.bpm} bpm (${rec.valid ? rec.stage : 'CHECK'})`);
      });
      await omron.endTransmission();

      applyLoadedRecords(records, 'Decoded');
    } catch (err) {
      log(`ERROR: ${err.message}`);
      console.error(err);
    } finally {
      omron.disconnect();
      btnPair.disabled = false;
      btnRead.disabled = false;
    }
  }

  btnPair.addEventListener('click', () => runSync(true));
  btnRead.addEventListener('click', () => runSync(false));
  btnGattBp.addEventListener('click', async () => {
    if (activeGattClient) {
      activeGattClient.disconnect();
      activeGattClient = null;
      btnGattBp.textContent = '3. Standard BLE BP (0x1810)';
      log('Disconnected Standard BLE BP (0x1810).');
      return;
    }
    if (!navigator.bluetooth) {
      log('ERROR: Web Bluetooth is unavailable in this browser/context. Use Chrome, Edge, or Brave over HTTPS (or localhost).');
      return;
    }
    btnPair.disabled = true;
    btnRead.disabled = true;
    btnGattBp.textContent = 'Stop BLE BP (0x1810)';
    const client = new StandardGattBpClient({
      onLog: log,
      onRecord: (_rec, allRecords) => {
        applyLoadedRecords(allRecords.slice(), '0x1810 Indication');
      },
    });
    activeGattClient = client;
    try {
      await client.connectAndListen();
    } catch (err) {
      log(`0x1810 ERROR: ${err.message}`);
      client.disconnect();
      activeGattClient = null;
      btnGattBp.textContent = '3. Standard BLE BP (0x1810)';
    } finally {
      btnPair.disabled = false;
      btnRead.disabled = false;
    }
  });
  const runSynthBp = (opts = {}) => {
    const limit = Math.min(20, Math.max(4, Number(limitSelect.value) || 4));
    const records = generateSyntheticBpRecords(limit, opts);
    const flagged = records.filter((r) => r.stage !== 'Normal' || r.ihb || r.mov).length;
    applyLoadedRecords(records, `Synthesized (${flagged} flagged)`);
    return records;
  };
  btnSynthBp.addEventListener('click', () => runSynthBp());
  btnImportCsv.addEventListener('click', () => csvFileInput.click());
  csvFileInput.addEventListener('change', async () => {
    const file = csvFileInput.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const records = parseBpCsv(text);
      applyLoadedRecords(records, `Imported CSV (${file.name})`);
    } catch (err) {
      log(`CSV IMPORT ERROR: ${err.message}`);
    } finally {
      csvFileInput.value = '';
    }
  });
  btnCsv.addEventListener('click', () => {
    const header = 'slot,user,timestamp,sys,dia,bpm,pulse_pressure,map,shock_index,rpp,stage,ihb,mov,raw_hex';
    const lines = lastRecords.map((r) => [
      r.slot, r.user, r.timestamp ? r.timestamp.toISOString() : '',
      r.sys, r.dia, r.bpm, r.pulsePressure, r.map, r.shockIndex, r.rpp,
      `"${r.stage}"`, r.ihb ? 1 : 0, r.mov ? 1 : 0, `"${r.rawHex}"`
    ].join(','));
    const blob = new Blob([[header, ...lines].join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `omron-bp-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  return { synthesize: runSynthBp };
}
