/**
 * omron-ble.js — Zero-dependency Web Bluetooth driver for Omron Classic WLP BP cuffs.
 * Read-only EEPROM acquisition (never writes to settings/calibration regions).
 */

import { OMRON_PROFILES, detectProfile } from './omron-profiles.js?v=6';

export const GATT_BP_UUIDS = {
  SERVICE: 0x1810,
  MEASUREMENT: 0x2a35,
  BATTERY_SERVICE: 0x180f,
  BATTERY_LEVEL: 0x2a19,
  DIS_SERVICE: 0x180a,
  MODEL_STR: 0x2a24,
};

export const OMRON_UUIDS = {
  SERVICE: 'ecbe3980-c9a2-11e1-b1bd-0002a5d5c51b',
  UNLOCK:  'b305b680-aee7-11e1-a730-0002a5d5c51b',
  TX: [
    'db5b55e0-aee7-11e1-965e-0002a5d5c51b',
    'e0b8a060-aee7-11e1-92f4-0002a5d5c51b',
    '0ae12b00-aee8-11e1-a192-0002a5d5c51b',
    '10e1ba60-aee8-11e1-89e5-0002a5d5c51b',
  ],
  RX: [
    '49123040-aee8-11e1-a74d-0002a5d5c51b',
    '4d0bf320-aee8-11e1-a0d9-0002a5d5c51b',
    '5128ce60-aee8-11e1-b84b-0002a5d5c51b',
    '560f1420-aee8-11e1-8184-0002a5d5c51b',
  ],
  DIS_SERVICE: 0x180a,
  MODEL_STR:   0x2a24,
};

export const DEFAULT_BINDKEY_HEX = 'deadbeaf12341234deadbeaf12341234';

function hexToBytes(hex) {
  const clean = String(hex || '').replace(/\s+/g, '');
  if (!/^[0-9a-fA-F]{32}$/.test(clean)) {
    throw new Error('Bindkey must be 32 hex chars (16 bytes).');
  }
  const out = new Uint8Array(16);
  for (let i = 0; i < 16; i++) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function xorChecksum(bytes) {
  let acc = 0;
  for (let i = 0; i < bytes.length; i++) acc ^= bytes[i];
  return acc & 0xff;
}

export function analyzeBP(rec) {
  const pulsePressure = rec.sys - rec.dia;
  const map = Math.round(rec.dia + pulsePressure / 3);
  const shockIndex = +(rec.bpm / rec.sys).toFixed(2);
  const rpp = rec.sys * rec.bpm;

  let stage = 'Normal';
  if (rec.sys > 180 || rec.dia > 120) stage = 'Hypertensive Crisis';
  else if (rec.sys >= 140 || rec.dia >= 90) stage = 'Stage 2 Hypertension';
  else if (rec.sys < 90 || rec.dia < 60) stage = 'Hypotension';
  else if (rec.sys >= 130 || rec.dia >= 80) stage = 'Stage 1 Hypertension';
  else if (rec.sys >= 120 && rec.dia < 80) stage = 'Elevated';

  return { ...rec, pulsePressure, map, shockIndex, rpp, stage };
}

/**
 * Find the valid BP record closest in timestamp to `ecgDate` within `maxDeltaMin`.
 */
export function correlateBpToEcg(bpRecords, ecgDate, maxDeltaMin = 15) {
  if (!Array.isArray(bpRecords) || !bpRecords.length || !ecgDate) return null;
  const targetMs = ecgDate instanceof Date ? ecgDate.getTime() : Date.parse(ecgDate);
  if (!Number.isFinite(targetMs)) return null;
  const maxDeltaMs = maxDeltaMin * 60 * 1000;

  let best = null;
  let bestDelta = Infinity;
  for (const rec of bpRecords) {
    if (!rec || !rec.valid || !rec.timestamp) continue;
    const recMs = rec.timestamp instanceof Date ? rec.timestamp.getTime() : Date.parse(rec.timestamp);
    if (!Number.isFinite(recMs)) continue;
    const delta = Math.abs(recMs - targetMs);
    if (delta <= maxDeltaMs && delta < bestDelta) {
      bestDelta = delta;
      best = rec;
    }
  }
  return best;
}

export class OmronClient {
  constructor({ bindkeyHex = DEFAULT_BINDKEY_HEX, profile = OMRON_PROFILES.bp786n, onLog = console.log } = {}) {
    this.bindkey = hexToBytes(bindkeyHex);
    this.profile = profile;
    this.disModel = '';
    this.log = onLog;
    this.device = null;
    this.server = null;
    this.unlockChar = null;
    this.txChars = [];
    this.rxChars = [];
    this._unlockResolver = null;
    this._rxResolver = null;
    this._rxChunks = [null, null, null, null];
  }

  async connect() {
    this.device = await navigator.bluetooth.requestDevice({
      filters: [{ services: [OMRON_UUIDS.SERVICE] }],
      optionalServices: [OMRON_UUIDS.SERVICE, OMRON_UUIDS.DIS_SERVICE],
    });

    this.log(`Connecting to ${this.device.name || 'Omron BP'}...`);
    this.server = await this.device.gatt.connect();

    try {
      const dis = await this.server.getPrimaryService(OMRON_UUIDS.DIS_SERVICE);
      const modelVal = await (await dis.getCharacteristic(OMRON_UUIDS.MODEL_STR)).readValue();
      this.disModel = new TextDecoder().decode(modelVal).trim();
      this.log(`DIS Model: ${this.disModel}`);
    } catch {
      this.disModel = '';
    }

    if (this.profile === 'auto') {
      const matched = detectProfile(this.disModel, this.device.name);
      if (!matched) {
        throw new Error(`Auto-detect could not match "${this.disModel || this.device.name}". Select a profile manually.`);
      }
      this.profile = matched;
      this.log(`Auto-selected profile: ${matched.name}${matched.verified ? '' : ' [UNVERIFIED — verify Slot 0 against LCD]'}`);
    }

    const svc = await this.server.getPrimaryService(OMRON_UUIDS.SERVICE);
    this.unlockChar = await svc.getCharacteristic(OMRON_UUIDS.UNLOCK);
    this.txChars = await Promise.all(OMRON_UUIDS.TX.map((u) => svc.getCharacteristic(u)));
    this.rxChars = await Promise.all(OMRON_UUIDS.RX.map((u) => svc.getCharacteristic(u)));

    this.unlockChar.addEventListener('characteristicvaluechanged', (e) => {
      const data = new Uint8Array(e.target.value.buffer);
      if (this._unlockResolver) {
        const res = this._unlockResolver;
        this._unlockResolver = null;
        res(data);
      }
    });
    await this.unlockChar.startNotifications();

    for (let ch = 0; ch < 4; ch++) {
      this.rxChars[ch].addEventListener('characteristicvaluechanged', (e) => {
        this._handleRxChunk(ch, new Uint8Array(e.target.value.buffer));
      });
      await this.rxChars[ch].startNotifications();
    }
  }

  _handleRxChunk(ch, chunk) {
    this._rxChunks[ch] = chunk;
    if (!this._rxChunks[0]) return;
    const totalLen = this._rxChunks[0][0];
    if (totalLen === 0 || totalLen > 64) return;
    const neededChannels = Math.ceil(totalLen / 16);
    for (let i = 0; i < neededChannels; i++) {
      if (!this._rxChunks[i]) return;
    }
    const merged = new Uint8Array(neededChannels * 16);
    for (let i = 0; i < neededChannels; i++) merged.set(this._rxChunks[i], i * 16);
    const packet = merged.slice(0, totalLen);
    if (this._rxResolver) {
      const res = this._rxResolver;
      this._rxResolver = null;
      res(packet);
    }
  }

  async _writeChar(char, payload) {
    if (typeof char.writeValueWithResponse === 'function') {
      return char.writeValueWithResponse(payload);
    }
    return char.writeValue(payload);
  }

  async _writeUnlock(payload, timeoutMs = 5000) {
    const waitResp = new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this._unlockResolver = null;
        reject(new Error('Unlock characteristic timeout'));
      }, timeoutMs);
      this._unlockResolver = (data) => {
        clearTimeout(timer);
        resolve(data);
      };
    });
    await this._writeChar(this.unlockChar, payload);
    return waitResp;
  }

  async pairAndWriteKey() {
    this.log('Entering key programming mode (ensure cuff shows blinking -P-)...');
    const enterCmd = new Uint8Array(17);
    enterCmd[0] = 0x02;
    const r1 = await this._writeUnlock(enterCmd);
    if (r1[0] !== 0x82 || r1[1] !== 0x00) {
      throw new Error(`Key programming rejected: ${[...r1].map((b) => b.toString(16)).join(' ')}`);
    }
    const progCmd = new Uint8Array(17);
    progCmd[0] = 0x00;
    progCmd.set(this.bindkey, 1);
    const r2 = await this._writeUnlock(progCmd);
    if (r2[0] !== 0x80 || r2[1] !== 0x00) {
      throw new Error(`Key write failed: ${[...r2].map((b) => b.toString(16)).join(' ')}`);
    }
    this.log('Bindkey programmed successfully.');
  }

  async unlock() {
    const cmd = new Uint8Array(17);
    cmd[0] = 0x01;
    cmd.set(this.bindkey, 1);
    const resp = await this._writeUnlock(cmd);
    if (resp[0] !== 0x81 || resp[1] !== 0x00) {
      throw new Error(`Unlock failed (${[...resp].map((b) => b.toString(16)).join(' ')}). Power-cycle cuff & pair.`);
    }
    this.log('Unlocked cuff.');
  }

  async _sendCommand(packet, timeoutMs = 5000) {
    this._rxChunks = [null, null, null, null];
    const waitResp = new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this._rxResolver = null;
        reject(new Error('RX response timeout'));
      }, timeoutMs);
      this._rxResolver = (data) => {
        clearTimeout(timer);
        resolve(data);
      };
    });
    for (let offset = 0, ch = 0; offset < packet.length; offset += 16, ch++) {
      await this._writeChar(this.txChars[ch], packet.slice(offset, offset + 16));
    }
    const resp = await waitResp;
    if (xorChecksum(resp) !== 0) {
      throw new Error(`RX XOR checksum mismatch on packet len=${resp.length}`);
    }
    return resp;
  }

  startTransmission() {
    return this._sendCommand(new Uint8Array([0x08, 0x00, 0x00, 0x00, 0x00, 0x10, 0x00, 0x18]));
  }

  endTransmission() {
    return this._sendCommand(new Uint8Array([0x08, 0x0f, 0x00, 0x00, 0x00, 0x00, 0x00, 0x07]));
  }

  async readEeprom(startAddr, totalBytes, onBlock = null) {
    const out = new Uint8Array(totalBytes);
    const step = this.profile.blockSize;
    for (let offset = 0; offset < totalBytes; offset += step) {
      const chunkLen = Math.min(step, totalBytes - offset);
      const addr = startAddr + offset;
      const cmd = new Uint8Array([
        0x08, 0x01, 0x00,
        (addr >> 8) & 0xff,
        addr & 0xff,
        chunkLen & 0xff,
        0x00,
        0x00,
      ]);
      cmd[7] = xorChecksum(cmd.slice(0, 7));
      const resp = await this._sendCommand(cmd);
      const block = resp.slice(6, 6 + chunkLen);
      out.set(block, offset);
      if (typeof onBlock === 'function') onBlock(block, offset, out);
    }
    return out;
  }

  async readUserRecords(userIndex = 0, limitRecords = null, onRecordDecoded = null) {
    const startAddr = this.profile.userStartAddresses[userIndex];
    const count = limitRecords ?? this.profile.recordsPerUser[userIndex];
    const recSize = this.profile.recordByteSize;
    const modelLabel = this.disModel || this.profile.name;
    const records = [];
    let decodedSlots = 0;

    const raw = await this.readEeprom(startAddr, count * recSize, (block, offset, buf) => {
      const bytesReady = offset + block.length;
      const slotsReady = Math.min(count, Math.floor(bytesReady / recSize));
      while (decodedSlots < slotsReady) {
        const i = decodedSlots++;
        const slice = buf.slice(i * recSize, (i + 1) * recSize);
        const parsed = this.profile.parseRecord(slice);
        if (parsed) {
          const analyzed = analyzeBP({ slot: i, user: userIndex + 1, modelLabel, ...parsed });
          records.push(analyzed);
          if (typeof onRecordDecoded === 'function') onRecordDecoded(analyzed, records);
        }
      }
    });
    return { raw, records };
  }

  disconnect() {
    if (this.device?.gatt?.connected) this.device.gatt.disconnect();
  }
}

/**
 * Decode an IEEE-11073 16-bit SFLOAT (12-bit signed mantissa, 4-bit signed exponent).
 */
export function decodeSfloat16(rawUint16) {
  if (rawUint16 === 0x07ff || rawUint16 === 0x0800 || rawUint16 === 0x07fe || rawUint16 === 0x0802 || rawUint16 === 0x0801) {
    return NaN;
  }
  let mantissa = rawUint16 & 0x0fff;
  if (mantissa >= 0x0800) mantissa -= 0x1000;
  let exponent = (rawUint16 >> 12) & 0x0f;
  if (exponent >= 0x08) exponent -= 0x10;
  return mantissa * Math.pow(10, exponent);
}

/**
 * Parse a Bluetooth SIG Blood Pressure Measurement (0x2A35) notification/indication.
 */
export function parseGattBpMeasurement(bytesOrView, { slot = 0, modelLabel = 'Standard BLE BP (0x1810)' } = {}) {
  const bytes = bytesOrView instanceof DataView
    ? new Uint8Array(bytesOrView.buffer, bytesOrView.byteOffset, bytesOrView.byteLength)
    : new Uint8Array(bytesOrView);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  if (bytes.length < 7) throw new Error('Invalid 0x2A35 Blood Pressure Measurement payload.');
  const flags = view.getUint8(0);
  const isKpa = Boolean(flags & 0x01);
  const hasTimestamp = Boolean(flags & 0x02);
  const hasPulse = Boolean(flags & 0x04);
  const hasUserId = Boolean(flags & 0x08);
  const hasStatus = Boolean(flags & 0x10);
  const scale = isKpa ? 7.50062 : 1;

  const sys = Math.round(decodeSfloat16(view.getUint16(1, true)) * scale);
  const dia = Math.round(decodeSfloat16(view.getUint16(3, true)) * scale);
  let offset = 7; // Skip flags (1) + SYS (2) + DIA (2) + MAP (2)

  let timestamp = null;
  if (hasTimestamp && bytes.length >= offset + 7) {
    const year = view.getUint16(offset, true);
    const month = view.getUint8(offset + 2);
    const day = view.getUint8(offset + 3);
    const hour = view.getUint8(offset + 4);
    const minute = view.getUint8(offset + 5);
    const second = Math.min(view.getUint8(offset + 6), 59);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31 && hour <= 23 && minute <= 59) {
      timestamp = new Date(year, month - 1, day, hour, minute, second);
    }
    offset += 7;
  }

  let bpm = 0;
  if (hasPulse && bytes.length >= offset + 2) {
    bpm = Math.round(decodeSfloat16(view.getUint16(offset, true)));
    offset += 2;
  }

  let user = 1;
  if (hasUserId && bytes.length >= offset + 1) {
    user = view.getUint8(offset) + 1;
    offset += 1;
  }

  let mov = false;
  let ihb = false;
  if (hasStatus && bytes.length >= offset + 2) {
    const status = view.getUint16(offset, true);
    mov = Boolean(status & 0x01);
    ihb = Boolean(status & 0x04);
  }

  const valid = Number.isFinite(sys) && Number.isFinite(dia) &&
    sys >= 50 && sys <= 280 && dia >= 25 && dia <= 200 &&
    (bpm === 0 || (bpm >= 30 && bpm <= 220));

  return analyzeBP({
    slot,
    user,
    modelLabel,
    timestamp,
    sys,
    dia,
    bpm: bpm || 70,
    mov,
    ihb,
    valid,
    rawHex: [...bytes].map((b) => b.toString(16).padStart(2, '0')).join(' '),
  });
}

/**
 * Read-only Web Bluetooth client for Standard Bluetooth SIG Blood Pressure Service (0x1810).
 * Supports modern Omron cuffs & generic BLE BP monitors (OS-paired; indications on 0x2A35).
 */
export class StandardGattBpClient {
  constructor({ onLog = console.log, onRecord = null } = {}) {
    this.log = onLog;
    this.onRecord = onRecord;
    this.device = null;
    this.server = null;
    this.measChar = null;
    this.modelLabel = 'Standard BLE BP (0x1810)';
    this.records = [];
  }

  async connectAndListen() {
    this.device = await navigator.bluetooth.requestDevice({
      filters: [{ services: [GATT_BP_UUIDS.SERVICE] }],
      optionalServices: [GATT_BP_UUIDS.SERVICE, GATT_BP_UUIDS.DIS_SERVICE, GATT_BP_UUIDS.BATTERY_SERVICE],
    });
    this.log(`Connecting to ${this.device.name || 'Standard BLE BP'} (0x1810)...`);
    this.server = await this.device.gatt.connect();

    try {
      const dis = await this.server.getPrimaryService(GATT_BP_UUIDS.DIS_SERVICE);
      const val = await (await dis.getCharacteristic(GATT_BP_UUIDS.MODEL_STR)).readValue();
      const modelStr = new TextDecoder().decode(val).trim();
      if (modelStr) {
        this.modelLabel = modelStr;
        this.log(`DIS Model: ${modelStr}`);
      }
    } catch {
      if (this.device.name) this.modelLabel = this.device.name;
    }

    try {
      const batSvc = await this.server.getPrimaryService(GATT_BP_UUIDS.BATTERY_SERVICE);
      const batVal = await (await batSvc.getCharacteristic(GATT_BP_UUIDS.BATTERY_LEVEL)).readValue();
      this.log(`Battery: ${batVal.getUint8(0)}%`);
    } catch {}

    const bpSvc = await this.server.getPrimaryService(GATT_BP_UUIDS.SERVICE);
    this.measChar = await bpSvc.getCharacteristic(GATT_BP_UUIDS.MEASUREMENT);
    this.measChar.addEventListener('characteristicvaluechanged', (e) => {
      try {
        const rec = parseGattBpMeasurement(e.target.value, {
          slot: this.records.length,
          modelLabel: this.modelLabel,
        });
        this.records.push(rec);
        this.log(`0x2A35 slot ${rec.slot}: ${rec.sys}/${rec.dia} mmHg, ${rec.bpm} bpm (${rec.stage})`);
        if (typeof this.onRecord === 'function') this.onRecord(rec, this.records);
      } catch (err) {
        this.log(`0x2A35 parse error: ${err.message}`);
      }
    });
    await this.measChar.startNotifications();
    this.log('Subscribed to 0x1810 / 0x2A35 indications. Waiting for cuff transfer...');
  }

  disconnect() {
    if (this.device?.gatt?.connected) this.device.gatt.disconnect();
  }
}
