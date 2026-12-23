/**
 * omron-profiles.js — Classic Omron WLP (ecbe3980...) memory maps & bitfield decoders.
 * Bit layouts & EEPROM addresses aligned with userx14/omblepy deviceSpecific drivers.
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
  const clockUnset = second === 63;
  const clampedSec = Math.min(second, 59);
  const validDate = month >= 1 && month <= 12 && day >= 1 && day <= 31 && hour <= 23 && minute <= 59;
  const validVitals = sys >= 50 && sys <= 280 && dia >= 25 && dia <= 200 && bpm >= 30 && bpm <= 220;
  return {
    timestamp: validDate ? new Date(year, month - 1, day, hour, minute, clampedSec) : null,
    clockUnset,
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

/**
 * 14-byte Big-Endian record format (BP786N / HEM-7321T / 7322T, 7280T, 7600T, 6232T, 7530T).
 * Verified against userx14/omblepy deviceSpecific drivers.
 */
export function parse14ByteBigEndian(rec, { yearStartBit = 16, swapFlags = false } = {}) {
  if (isEmptySlot(rec)) return null;
  const f32 = readBits(rec, 32, 32, 'big');
  const f33 = readBits(rec, 33, 33, 'big');
  return finalizeRecord(rec, {
    dia:    readBits(rec, 0, 7, 'big'),
    sys:    readBits(rec, 8, 15, 'big') + 25,
    year:   readBits(rec, yearStartBit, 23, 'big') + 2000,
    bpm:    readBits(rec, 24, 31, 'big'),
    mov:    swapFlags ? f33 : f32,
    ihb:    swapFlags ? f32 : f33,
    month:  readBits(rec, 34, 37, 'big'),
    day:    readBits(rec, 38, 42, 'big'),
    hour:   readBits(rec, 43, 47, 'big'),
    minute: readBits(rec, 52, 57, 'big'),
    second: readBits(rec, 58, 63, 'big'),
  });
}

/** 14-byte Little-Endian record format (HEM-7143T) */
export function parse14ByteLittleEndian(rec) {
  if (isEmptySlot(rec)) return null;
  return finalizeRecord(rec, {
    minute: readBits(rec, 52, 57, 'little'),
    second: readBits(rec, 58, 63, 'little'),
    mov:    readBits(rec, 64, 64, 'little'),
    ihb:    readBits(rec, 65, 65, 'little'),
    month:  readBits(rec, 66, 69, 'little'),
    day:    readBits(rec, 70, 74, 'little'),
    hour:   readBits(rec, 75, 79, 'little'),
    year:   readBits(rec, 82, 87, 'little') + 2000,
    bpm:    readBits(rec, 88, 95, 'little'),
    dia:    readBits(rec, 96, 103, 'little'),
    sys:    readBits(rec, 104, 111, 'little') + 25,
  });
}

/** 16-byte Little-Endian record format (HEM-7150T, 7155T, 7156T, 7342T, 7361T, 7377T, 7380T, 7381T) */
export function parse16ByteLittleEndian(rec) {
  if (isEmptySlot(rec)) return null;
  const sysRaw = readBits(rec, 120, 127, 'little');
  if (sysRaw > 0xfa) return null;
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
    sys:    sysRaw + 25,
  });
}

export const OMRON_PROFILES = {
  bp786n: {
    id: 'bp786n',
    name: 'BP786N / HEM-7321T / 7322T (10 Series / M6)',
    matchTokens: ['BP786', '7321T', '7322T'],
    verified: true,
    userStartAddresses: [0x02ac, 0x0824],
    recordsPerUser: [100, 100],
    recordByteSize: 0x0e,
    blockSize: 0x38,
    parseRecord: (r) => parse14ByteBigEndian(r),
  },
  hem_7280t: {
    id: 'hem_7280t',
    name: 'HEM-7280T (M700 / 10 Series)',
    matchTokens: ['7280T'],
    verified: true,
    userStartAddresses: [0x02ac, 0x0824],
    recordsPerUser: [100, 100],
    recordByteSize: 0x0e,
    blockSize: 0x38,
    parseRecord: (r) => parse14ByteBigEndian(r),
  },
  hem_7600t: {
    id: 'hem_7600t',
    name: 'HEM-7600T / BP7000 (EVOLV)',
    matchTokens: ['7600T', 'BP7000', 'EVOLV'],
    verified: true,
    userStartAddresses: [0x02ac],
    recordsPerUser: [100],
    recordByteSize: 0x0e,
    blockSize: 0x38,
    parseRecord: (r) => parse14ByteBigEndian(r),
  },
  hem_6232t: {
    id: 'hem_6232t',
    name: 'HEM-6232T / RS7 (7 Series Wrist)',
    matchTokens: ['6232T', 'RS7'],
    verified: true,
    userStartAddresses: [0x02e8, 0x0860],
    recordsPerUser: [100, 100],
    recordByteSize: 0x0e,
    blockSize: 0x38,
    parseRecord: (r) => parse14ByteBigEndian(r, { yearStartBit: 18, swapFlags: true }),
  },
  hem_7530t: {
    id: 'hem_7530t',
    name: 'HEM-7530T (Complete ECG+BP)',
    matchTokens: ['7530T'],
    verified: true,
    userStartAddresses: [0x02e8],
    recordsPerUser: [90],
    recordByteSize: 0x0e,
    blockSize: 0x10,
    parseRecord: (r) => parse14ByteBigEndian(r, { yearStartBit: 18 }),
  },
  hem_7143t: {
    id: 'hem_7143t',
    name: 'HEM-7143T (M2+ / 3 Series)',
    matchTokens: ['7143T'],
    verified: true,
    userStartAddresses: [0x02e8],
    recordsPerUser: [30],
    recordByteSize: 0x0e,
    blockSize: 0x2c,
    parseRecord: parse14ByteLittleEndian,
  },
  hem_7150t: {
    id: 'hem_7150t',
    name: 'HEM-7150T / BP7150 (3 Series)',
    matchTokens: ['7150T', 'BP7150'],
    verified: true,
    userStartAddresses: [0x0098],
    recordsPerUser: [60],
    recordByteSize: 0x10,
    blockSize: 0x10,
    parseRecord: parse16ByteLittleEndian,
  },
  hem_7155t: {
    id: 'hem_7155t',
    name: 'HEM-7155T / BP7350 (M4 / X4 Smart)',
    matchTokens: ['7155T', 'BP7350', 'M4'],
    verified: true,
    userStartAddresses: [0x0098, 0x0458],
    recordsPerUser: [60, 60],
    recordByteSize: 0x10,
    blockSize: 0x10,
    parseRecord: parse16ByteLittleEndian,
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
  hem_7342t: {
    id: 'hem_7342t',
    name: 'HEM-7342T / BP7450 (10 Series)',
    matchTokens: ['7342T', 'BP7450'],
    verified: true,
    userStartAddresses: [0x0098, 0x06d8],
    recordsPerUser: [100, 100],
    recordByteSize: 0x10,
    blockSize: 0x10,
    parseRecord: parse16ByteLittleEndian,
  },
  hem_7361t: {
    id: 'hem_7361t',
    name: 'HEM-7361T (M7 / M500 Intelli IT)',
    matchTokens: ['7361T', 'M7'],
    verified: true,
    userStartAddresses: [0x0098, 0x06d8],
    recordsPerUser: [100, 100],
    recordByteSize: 0x10,
    blockSize: 0x10,
    parseRecord: parse16ByteLittleEndian,
  },
  hem_7377t: {
    id: 'hem_7377t',
    name: 'HEM-7377T (M7 Intelli IT)',
    matchTokens: ['7377T'],
    verified: true,
    userStartAddresses: [0x01cc, 0x080c],
    recordsPerUser: [100, 100],
    recordByteSize: 0x10,
    blockSize: 0x38,
    parseRecord: parse16ByteLittleEndian,
  },
  hem_7380t: {
    id: 'hem_7380t',
    name: 'HEM-7380T (M7 / X7 AFib)',
    matchTokens: ['7380T'],
    verified: true,
    userStartAddresses: [0x01c4, 0x0804],
    recordsPerUser: [100, 100],
    recordByteSize: 0x10,
    blockSize: 0x10,
    parseRecord: parse16ByteLittleEndian,
  },
  hem_7381t: {
    id: 'hem_7381t',
    name: 'HEM-7381T',
    matchTokens: ['7381T'],
    verified: true,
    userStartAddresses: [0x080c, 0x0e4c],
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
