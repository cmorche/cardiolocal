/**
 * omron-profiles.js — Classic Omron WLP (ecbe3980...) memory maps & bitfield decoders.
 * All profiles are read-only and sanity-checked to prevent silent offset mismatches.
 */

export function readBits(bytes, firstBit, lastBit, endianness = 'big') {
  let val = 0n;
  if (endianness === 'big') {
    for (let i = 0; i < bytes.length; i++) val = (val << 8n) | BigInt(bytes[i]);
  } else {
    for (let i = bytes.length - 1; i >= 0; i--) val = (val << 8n) | BigInt(bytes[i]);
  }
  const totalBits = BigInt(bytes.length * 8);
  const shift = totalBits - 1n - BigInt(lastBit);
  const width = BigInt(lastBit - firstBit + 1);
  return Number((val >> shift) & ((1n << width) - 1n));
}

function finalizeRecord(rec, { year, month, day, hour, minute, second, sys, dia, bpm, mov, ihb }) {
  const validDate = month >= 1 && month <= 12 && day >= 1 && day <= 31 && hour <= 23 && minute <= 59;
  const validVitals = sys >= 50 && sys <= 280 && dia >= 25 && dia <= 200 && bpm >= 30 && bpm <= 220;
  return {
    timestamp: validDate ? new Date(year, month - 1, day, hour, minute, Math.min(second, 59)) : null,
    rawDate: { year, month, day, hour, minute, second },
    sys,
    dia,
    bpm,
    mov: Boolean(mov),
    ihb: Boolean(ihb),
    valid: validDate && validVitals,
    rawHex: [...rec].map((b) => b.toString(16).padStart(2, '0')).join(' '),
  };
}

function isEmptySlot(rec) {
  return rec.every((b) => b === 0xff) || rec.every((b) => b === 0x00);
}

/** 14-byte Big-Endian record format (HEM-7322T, BP786N / HEM-7321T, HEM-7342T) */
export function parse14ByteBigEndian(rec) {
  if (isEmptySlot(rec)) return null;
  return finalizeRecord(rec, {
    year:   readBits(rec, 0, 5, 'big') + 2000,
    month:  readBits(rec, 6, 9, 'big'),
    day:    readBits(rec, 10, 14, 'big'),
    hour:   readBits(rec, 15, 19, 'big'),
    minute: readBits(rec, 20, 25, 'big'),
    second: readBits(rec, 26, 31, 'big'),
    mov:    readBits(rec, 32, 32, 'big'),
    ihb:    readBits(rec, 33, 33, 'big'),
    sys:    readBits(rec, 34, 41, 'big') + 25,
    dia:    readBits(rec, 42, 49, 'big'),
    bpm:    readBits(rec, 50, 57, 'big'),
  });
}

/** 16-byte Little-Endian record format (HEM-7156T / BP7250, HEM-7155T, HEM-7361T, HEM-7600T) */
export function parse16ByteLittleEndian(rec) {
  if (isEmptySlot(rec)) return null;
  return finalizeRecord(rec, {
    minute: readBits(rec, 68, 73, 'little'),
    second: readBits(rec, 74, 79, 'little'),
    mov:    readBits(rec, 80, 80, 'little'),
    ihb:    readBits(rec, 81, 81, 'little'),
    month:  readBits(rec, 82, 85, 'little'),
    day:    readBits(rec, 86, 90, 'little'),
    hour:   readBits(rec, 91, 95, 'little'),
    year:   readBits(rec, 98, 103, 'little') + 2000,
    bpm:    readBits(rec, 104, 111, 'little'),
    dia:    readBits(rec, 112, 119, 'little'),
    sys:    readBits(rec, 120, 127, 'little') + 25,
  });
}

export const OMRON_PROFILES = {
  bp786n: {
    id: 'bp786n',
    name: 'BP786N / HEM-7322T (10 Series / M6)',
    matchTokens: ['BP786', '7321T', '7322T'],
    verified: true,
    userStartAddresses: [0x02ac, 0x0824],
    recordsPerUser: [100, 100],
    recordByteSize: 0x0e,
    blockSize: 0x38,
    parseRecord: parse14ByteBigEndian,
  },
  hem_7156t: {
    id: 'hem_7156t',
    name: 'HEM-7156T / BP7250 (5 Series)',
    matchTokens: ['7156T', 'BP7250'],
    verified: true,
    userStartAddresses: [0x0098, 0x0458],
    recordsPerUser: [60, 60],
    recordByteSize: 0x10,
    blockSize: 0x10,
    parseRecord: parse16ByteLittleEndian,
  },
  hem_7155t: {
    id: 'hem_7155t',
    name: 'HEM-7155T / BP7350 / M4 (Unverified)',
    matchTokens: ['7155T', 'BP7350', 'M4'],
    verified: false,
    userStartAddresses: [0x0098, 0x0458],
    recordsPerUser: [60, 60],
    recordByteSize: 0x10,
    blockSize: 0x10,
    parseRecord: parse16ByteLittleEndian,
  },
  hem_7600t: {
    id: 'hem_7600t',
    name: 'HEM-7600T / BP7000 EVOLV (Unverified)',
    matchTokens: ['7600T', 'BP7000', 'EVOLV'],
    verified: false,
    userStartAddresses: [0x02ac],
    recordsPerUser: [100],
    recordByteSize: 0x0e,
    blockSize: 0x38,
    parseRecord: parse14ByteBigEndian,
  },
  hem_7361t: {
    id: 'hem_7361t',
    name: 'HEM-7361T / M7 Intelli IT (Unverified)',
    matchTokens: ['7361T', 'M7'],
    verified: false,
    userStartAddresses: [0x0098, 0x06d8],
    recordsPerUser: [100, 100],
    recordByteSize: 0x10,
    blockSize: 0x10,
    parseRecord: parse16ByteLittleEndian,
  },
};

export function detectProfile(disModelStr = '', deviceName = '') {
  const haystack = `${disModelStr} ${deviceName}`.toUpperCase();
  for (const profile of Object.values(OMRON_PROFILES)) {
    if (profile.matchTokens.some((t) => haystack.includes(t))) return profile;
  }
  return null;
}
