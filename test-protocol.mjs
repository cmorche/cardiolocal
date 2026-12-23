/**
 * Comprehensive End-to-End Verification & Performance Suite
 * Covers:
 *   1. KardiaMobile 6L BLE M2 Protocol, SHA-256, Raw CSV (macOS + kardia-rs v2),
 *      14-bit ADC / Electrode-Rail Diagnostics, Ring-Buffer & PKZIP (protocol.js)
 *   2. KardiaMobile AC-009 19 kHz Ultrasonic FM Demodulator, Room-Noise Bandpass,
 *      Welch FFT, db4 Wavelet, kardia-rs Aligned Median Complex (QTcB/QTcF + P/QRS/T* Axes),
 *      & Automated EKG Summary Overview / Points of Interest & Concern (dsp.js)
 *   3. Industry-Standard Vector PDF 1.4 & Dimensioned Vector SVG Reports across 6L and AC-009,
 *      including exact ISO 32000-1 xref byte-offset audit (pdf-report.js)
 *   4. Static DOM ID, Embedded Vector Device Guide Diagrams, Attribution, & English-Only Audit
 */
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';

if (!globalThis.crypto) {
  globalThis.crypto = webcrypto;
}

const require = createRequire(import.meta.url);
const P = require('./protocol.js');
const DSP = require('./dsp.js');
const PDF = require('./pdf-report.js');

function verifyPdfBinaryStructure(pdfBytes, expectedPages, expectedMediaBoxPrefix) {
  const text = new TextDecoder('latin1').decode(pdfBytes);
  assert(text.startsWith('%PDF-1.4\n'), 'Missing %PDF-1.4 header');
  assert(text.endsWith('%%EOF\n'), 'Missing %%EOF trailer');
  assert(text.includes(`/Count ${expectedPages} >>`), `Expected /Count ${expectedPages} in Pages dictionary`);
  assert(text.includes(`/MediaBox [0 0 ${expectedMediaBoxPrefix}`), `Unexpected MediaBox: wanted ${expectedMediaBoxPrefix}`);
  assert(text.includes(PDF.pdfHexText('AUTOMATED OVERVIEW').slice(0, 20)), 'Missing Automated Overview hex text in PDF header');

  const startxrefMatch = /startxref\n(\d+)\n%%EOF/.exec(text);
  assert(startxrefMatch, 'Missing startxref pointer');
  const xrefPos = Number(startxrefMatch[1]);
  assert.equal(text.slice(xrefPos, xrefPos + 5), 'xref\n', 'startxref does not point to xref table!');

  const xrefLines = text.slice(xrefPos).split('\n');
  const headerParts = xrefLines[1].trim().split(/\s+/);
  const totalEntries = Number(headerParts[1]);
  assert(totalEntries >= 6 + expectedPages * 2, 'Too few xref entries');

  for (let id = 1; id < totalEntries; id++) {
    const entry = xrefLines[2 + id];
    assert.equal(entry.length, 19, `xref entry ${id} must be 19 chars + LF = 20 bytes (got ${entry.length})`);
    const offset = Number(entry.slice(0, 10));
    const expectedObjHeader = `${id} 0 obj\n`;
    const actualSlice = text.slice(offset, offset + expectedObjHeader.length);
    assert.equal(actualSlice, expectedObjHeader, `xref byte offset mismatch for obj ${id}: got ${JSON.stringify(actualSlice)}`);
  }
}

async function main() {
  console.log('1. Verifying 6L BLE Protocol, SHA-256 vectors & Raw CSV parsers (macOS + kardia-rs v2)...');
  const selfRes = P.runSelfTests();
  assert.equal(selfRes.ok, true);
  for (let len = 0; len < 150; len += 7) {
    const buf = new Uint8Array(len);
    for (let i = 0; i < len; i++) buf[i] = (i * 73 + len) & 0xff;
    const jsHex = P.bytesToHex(P.sha256(buf));
    const wcHex = P.bytesToHex(new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', buf)));
    assert.equal(jsHex, wcHex);
  }

  // Test kardia-rs v2 3-col (unix_micros,characteristic_uuid,payload_hex) & raw-packets.csv round-trip
  const sampleHex = P.bytesToHex(P.generateSyntheticM2Packet(0, () => ({ leadI: 0.4, leadII: 0.9 })));
  const kardiaRsV2Csv = [
    '# kardia_raw_capture_v2',
    '# requested_mode=M2',
    'unix_micros,characteristic_uuid,payload_hex',
    `1700000000012000,ac060002-78fc-48fe-8e23-433b3a1942d0,01`,
    `1700000000042000,ac060003-78fc-48fe-8e23-433b3a1942d0,${sampleHex}`
  ].join('\n');
  const parsedV2 = P.parseRawCaptureCSV(kardiaRsV2Csv);
  assert.equal(parsedV2.format, 'kardia_raw_capture_v2');
  assert.equal(parsedV2.requestedMode, 'M2');
  assert.equal(parsedV2.packets.length, 2);
  const reExported = P.exportRawPacketsCSV(parsedV2.packets);
  assert.equal(P.parseRawCaptureCSV(reExported).packets.length, 2);
  console.log('   ' + selfRes.summary + ' | kardia_raw_capture_v2 + raw-packets.csv parsers OK');

  console.log('2. Benchmarking & verifying AC-009 19 kHz Ultrasonic FM DSP + Automated Overview...');
  const tGen0 = performance.now();
  const fmSynth = DSP.generateSyntheticFmAudio({
    bpm: 72,
    duration: 30,
    rhythm: 'nsr',
    mains: '60',
    wander: 'resp',
    noise: 'clean_drop'
  });
  const tGenMs = performance.now() - tGen0;
  assert.equal(fmSynth.audio.length, 30 * 48000);

  const isolated = DSP.isolateUltrasonicBand(fmSynth.audio.subarray(0, 48000 * 4), fmSynth.fs, 19000);
  assert.equal(isolated.length, 48000 * 4);

  const tDsp0 = performance.now();
  const spec = DSP.computeWelchSpectrum(fmSynth.audio, fmSynth.fs, 4096);
  const pSig = DSP.bandPower(spec.psd, fmSynth.fs, 4096, 18550, 19450);
  const pNoise = 0.5 * (
    DSP.bandPower(spec.psd, fmSynth.fs, 4096, 16500, 17600) +
    DSP.bandPower(spec.psd, fmSynth.fs, 4096, 20400, 21500)
  );
  const snrDb = 10 * Math.log10(pSig / Math.max(1e-18, pNoise));
  assert(snrDb > 15, `Expected strong 19 kHz carrier SNR > 15 dB, got ${snrDb.toFixed(1)} dB`);

  const demod = DSP.demodulateKardiaFM(fmSynth.audio, fmSynth.fs, 19000, 200);
  assert.equal(demod.ecgFs, 600);
  const trim = Math.round(0.45 * demod.ecgFs);
  const rawTrimmed = demod.rawMv.slice(trim, demod.rawMv.length - trim);
  const filt1L = DSP.filterEcgBaseband(rawTrimmed, demod.ecgFs, {
    bandpass: 'standard',
    notch: 'auto',
    wavelet: 'standard'
  });
  const det1L = DSP.detectBeatsAndMetrics(filt1L.denoised, demod.ecgFs);
  const ov1L = DSP.evaluateClinicalOverview({
    isSixLead: false,
    ecgFs: demod.ecgFs,
    leadsMv: [filt1L.denoised],
    beats: det1L.beats,
    metrics: det1L.metrics,
    carrierSnrDb: snrDb
  });
  const tDspMs = performance.now() - tDsp0;

  assert(det1L.metrics !== null, 'Expected valid metrics from 30s 19 kHz FM decode');
  assert(Math.abs(det1L.metrics.hr - 72) < 1.8, `Expected decoded HR ~72 BPM, got ${det1L.metrics.hr.toFixed(2)}`);
  assert(det1L.metrics.qtcF !== null && det1L.metrics.qtcB !== null, 'Expected Fridericia QTcF and Bazett QTcB');
  assert.equal(ov1L.quality, 'GOOD');
  assert.equal(ov1L.severity, 'normal');
  console.log(
    `   30s 48 kHz FM synth: ${tGenMs.toFixed(1)} ms | Full FFT + I/Q Demod + filtfilt + db4 + Median Delineation: ${tDspMs.toFixed(1)} ms (HR=${det1L.metrics.hr.toFixed(1)} BPM, QTcF=${det1L.metrics.qtcF} ms, SNR=+${snrDb.toFixed(1)} dB)`
  );

  // Verify 16-bit PCM WAV encoding
  const wavBytes = DSP.encodeWav16Bytes([fmSynth.audio.subarray(0, 4800)], 48000);
  assert.equal(wavBytes.byteLength, 44 + 4800 * 2);
  assert.equal(new TextDecoder().decode(wavBytes.subarray(0, 4)), 'RIFF');

  console.log('3. Synthesizing 30s 6-Lead M2 Session & testing Automated Overview across 5 rhythm/artifact scenarios...');
  function synth6L(rhythm, bpm, durSec = 24, railCh2 = false) {
    const sched = DSP.buildBeatSchedule(durSec + 1, rhythm, bpm);
    const ptrRef = { idx: 0 };
    const pkts = [];
    const totalPkts = Math.ceil((durSec * 300) / 9);
    for (let p = 0; p < totalPkts; p++) {
      const pkt = P.generateSyntheticM2Packet(p * 9, (tSec) => {
        const pair = DSP.evaluateSyntheticLeadPairMv(tSec, sched.beatList, ptrRef, {
          rhythm,
          wanderAmp: 0.12,
          mainsFreq: 60,
          mainsAmp: 0.05
        });
        if (railCh2) pair.leadIIMv = 4.6; // > 30,000 raw counts => bottom knee electrode rail!
        return pair;
      });
      pkts.push({
        receivedUnixS: 1700000000 + p * 0.03,
        elapsedS: p * 0.03,
        characteristic: P.CANONICAL_UUID.ecg,
        data: pkt
      });
    }
    const ext = P.extractSixLeadCaptureData(pkts, P.PROVISIONAL_COUNTS_PER_MV);
    const filt = ext.leadsMv.map((ch) =>
      DSP.filterEcgBaseband(ch, 300, { bandpass: 'standard', notch: 'auto', wavelet: 'standard' }).denoised
    );
    const ch2Railed = ext.transport.ch2RailSamples / ext.transport.totalSamplePairs > 0.15;
    const det = DSP.detectBeatsAndMetrics(ch2Railed ? filt[0] : filt[1], 300, {
      leadI: filt[0],
      leadII: ch2Railed ? null : filt[1]
    });
    const axis = ch2Railed ? null : (det.metrics?.qrsAxisDeg ?? DSP.computeFrontalAxisDegrees(filt[0], filt[5], det.beats, 300));
    const ov = DSP.evaluateClinicalOverview({
      isSixLead: true,
      ecgFs: 300,
      leadsMv: filt,
      beats: det.beats,
      metrics: det.metrics,
      frontalAxisDeg: axis,
      transport: ext.transport
    });
    return { ext, filt, det, axis, ov };
  }

  const sNsr = synth6L('nsr', 68, 30);
  assert(Math.abs(sNsr.det.metrics.hr - 68) < 1.8);
  assert(sNsr.axis !== null && sNsr.axis >= 20 && sNsr.axis <= 80, `Expected normal QRS axis, got ${sNsr.axis}`);
  assert.equal(sNsr.ov.severity, 'normal');

  const sTachy = synth6L('tachy', 124, 20);
  assert(sTachy.ov.findings.some((f) => f.category === 'Rate' && f.severity !== 'normal'), 'Expected Rate flag for 124 BPM');

  const sBrady = synth6L('brady', 44, 24);
  assert(sBrady.ov.findings.some((f) => f.category === 'Rate' && f.severity === 'concern'), 'Expected Rate concern for 44 BPM');

  const sPvc = synth6L('pvc', 72, 26);
  const ectopyFinding = sPvc.ov.findings.find((f) => f.category === 'Ectopy');
  assert(ectopyFinding && ectopyFinding.inspectTimeSec !== null, 'Expected Ectopy finding with jump timestamp for PVC rhythm');

  const sAfib = synth6L('afib', 92, 26);
  assert(sAfib.ov.findings.some((f) => f.category === 'Rhythm' && f.severity !== 'normal'), 'Expected Rhythm irregularity finding for AFib');

  const sRail = synth6L('nsr', 70, 18, true);
  assert(sRail.ov.findings.some((f) => f.category === 'Electrode Contact' && f.severity === 'concern'), 'Expected Ch2 rail electrode drop concern');

  console.log(
    `   Verified 6 scenarios: NSR (${sNsr.ov.headline}), Tachy, Brady, PVC (jump@${ectopyFinding.inspectTimeSec.toFixed(1)}s), AFib, & Ch2 Knee Electrode Drop!`
  );

  console.log('4. Generating & validating Vector PDF 1.4 + Vector SVG Reports for BOTH models...');
  const tPdf0 = performance.now();
  const pdf6LComplete = PDF.generateVectorPdfBytes({
    isSixLead: true,
    synthetic: true,
    layout: 'standard_6l_complete',
    paperSize: 'letter',
    paperSpeed: 25,
    gainMmPerMv: 10,
    ecgFs: 300,
    leadsMv: sNsr.filt,
    beats: sNsr.det.beats,
    metrics: sNsr.det.metrics,
    overview: sNsr.ov,
    frontalAxisDeg: sNsr.axis,
    sourceLabel: 'Synthetic 6L M2',
    filterSummary: '0.52-40 Hz · Notch(auto) · db4',
    calibrationNote: 'Provisional 6553.6 counts/mV',
    patientName: 'Test Subject',
    patientDob: '1980-01-01',
    patientNotes: '6-lead vector verification'
  });
  verifyPdfBinaryStructure(pdf6LComplete, 4, '792.00 612.00');

  const svg6L = PDF.generateVectorSvgString({
    isSixLead: true,
    synthetic: true,
    layout: 'summary_6l',
    paperSize: 'a4',
    paperSpeed: 25,
    gainMmPerMv: 10,
    ecgFs: 300,
    leadsMv: sPvc.filt,
    beats: sPvc.det.beats,
    metrics: sPvc.det.metrics,
    overview: sPvc.ov,
    frontalAxisDeg: sPvc.axis,
    sourceLabel: 'Synthetic 6L PVC'
  });
  assert(svg6L.startsWith('<?xml') && svg6L.includes('<svg ') && svg6L.includes('width="297mm"'), 'Invalid A4 Vector SVG output');
  assert(svg6L.includes('Summary: '), 'Vector SVG missing Automated Summary text');

  const pdf1LRhythm = PDF.generateVectorPdfBytes({
    isSixLead: false,
    synthetic: true,
    layout: 'rhythm_1l',
    paperSize: 'letter',
    paperSpeed: 25,
    gainMmPerMv: 10,
    ecgFs: demod.ecgFs,
    singleLeadMv: filt1L.denoised,
    singleLeadLabel: 'Lead I (19 kHz FM)',
    beats: det1L.beats,
    metrics: det1L.metrics,
    overview: ov1L,
    sourceLabel: 'AC-009 19 kHz FM',
    calibrationNote: 'FM 200 Hz/mV'
  });
  verifyPdfBinaryStructure(pdf1LRhythm, 1, '792.00 612.00');
  const tPdfMs = performance.now() - tPdf0;
  fs.writeFileSync('/tmp/verify-6l.pdf', pdf6LComplete);
  fs.writeFileSync('/tmp/verify-1l.pdf', pdf1LRhythm);
  console.log(
    `   PDFs & SVG verified: 6L 4-page PDF (${(pdf6LComplete.byteLength / 1024).toFixed(1)} KB), 6L A4 SVG (${(svg6L.length / 1024).toFixed(1)} KB), AC-009 PDF (${(pdf1LRhythm.byteLength / 1024).toFixed(1)} KB) in ${tPdfMs.toFixed(1)} ms`
  );

  console.log('5. Auditing HTML DOM IDs, Embedded Vector Device Guide Diagrams, Attribution & English-Only Cleanliness...');
  const html = fs.readFileSync(new URL('./index.html', import.meta.url), 'utf8');
  const appJs = fs.readFileSync(new URL('./app.js', import.meta.url), 'utf8');

  const dollarRegex = /\$\(\s*['"]([^'"]+)['"]\s*\)/g;
  let m;
  let domChecked = 0;
  while ((m = dollarRegex.exec(appJs)) !== null) {
    const id = m[1];
    assert(html.includes(`id="${id}"`), `Missing DOM id in index.html: #${id}`);
    domChecked++;
  }
  for (let i = 0; i < 6; i++) {
    assert(html.includes(`id="traceCanvas${i}"`), `Missing #traceCanvas${i}`);
    assert(html.includes(`id="scaleNote${i}"`), `Missing #scaleNote${i}`);
  }

  // Verify English-only: zero data-i18n attributes, zero langToggleBtn, zero I18N dictionary
  assert(!html.includes('data-i18n='), 'Found leftover data-i18n attribute in index.html');
  assert(!html.includes('langToggleBtn'), 'Found leftover langToggleBtn in index.html');
  assert(!appJs.includes('langToggleBtn') && !appJs.includes('const I18N'), 'Found leftover multi-language code in app.js');

  // Verify embedded vector SVG diagrams in Device Guide modal
  const svgMatches = html.match(/<svg\b/g) || [];
  assert(svgMatches.length >= 4, `Expected >= 4 embedded <svg> graphics in index.html, found ${svgMatches.length}`);

  // Verify GitHub attribution for all 3 repositories
  assert(html.includes('https://github.com/Skjld-labs/kardia-ecg-reader-macos-public'), 'Missing Skjld-labs attribution');
  assert(html.includes('https://github.com/ShaneBreazeale/kardia-rs'), 'Missing ShaneBreazeale/kardia-rs attribution');
  assert(html.includes('https://github.com/joshuamcateer/kardiadecode'), 'Missing joshuamcateer/kardiadecode attribution');

  console.log(`   Verified ${domChecked} $() DOM bindings, ${svgMatches.length} embedded vector SVGs, 3 GitHub attributions, and 100% English-only build!`);

  console.log('6. Verifying Omron BP786N / Classic WLP decoders, CSV round-trip, correlation & PDF BP band...');
  const { parse14ByteBigEndian, parse14ByteLittleEndian, parse16ByteLittleEndian, detectProfile, OMRON_PROFILES } = await import('./omron-profiles.js');
  const { analyzeBP, correlateBpToEcg, decodeSfloat16, parseGattBpMeasurement } = await import('./omron-ble.js');
  const { renderBpPdfBlock } = await import('./omron-pdf-block.js');
  const { parseBpCsv, generateSyntheticBpRecords } = await import('./omron-ui.js');

  function writeBitsBig(buf, firstBit, lastBit, value) {
    let val = BigInt.asUintN(buf.length * 8, 0n);
    for (let i = 0; i < buf.length; i++) val = (val << 8n) | BigInt(buf[i]);
    const totalBits = BigInt(buf.length * 8);
    const width = BigInt(lastBit - firstBit + 1);
    const shift = totalBits - 1n - BigInt(lastBit);
    const mask = ((1n << width) - 1n) << shift;
    val = (val & ~mask) | ((BigInt(value) & ((1n << width) - 1n)) << shift);
    for (let i = buf.length - 1; i >= 0; i--) { buf[i] = Number(val & 0xffn); val >>= 8n; }
  }
  function writeBitsLittle(buf, firstBit, lastBit, value) {
    let val = 0n;
    for (let i = buf.length - 1; i >= 0; i--) val = (val << 8n) | BigInt(buf[i]);
    const totalBits = BigInt(buf.length * 8);
    const width = BigInt(lastBit - firstBit + 1);
    const shift = totalBits - 1n - BigInt(lastBit);
    const mask = ((1n << width) - 1n) << shift;
    val = (val & ~mask) | ((BigInt(value) & ((1n << width) - 1n)) << shift);
    for (let i = 0; i < buf.length; i++) { buf[i] = Number(val & 0xffn); val >>= 8n; }
  }

  // Empty slot checks
  assert(parse14ByteBigEndian(new Uint8Array(14).fill(0xff)) === null, '14B all-0xFF slot should return null');
  assert(parse16ByteLittleEndian(new Uint8Array(16).fill(0x00)) === null, '16B all-0x00 slot should return null');

  // 14B BE (BP786N / HEM-7322T, omblepy layout) synthetic record: 2026-12-22 06:30:15, 118/76 mmHg, 64 bpm, IHB=1, MOV=0
  const rec14 = new Uint8Array(14);
  writeBitsBig(rec14, 0, 7, 76);
  writeBitsBig(rec14, 8, 15, 118 - 25);
  writeBitsBig(rec14, 16, 23, 26);
  writeBitsBig(rec14, 24, 31, 64);
  writeBitsBig(rec14, 32, 32, 0);
  writeBitsBig(rec14, 33, 33, 1);
  writeBitsBig(rec14, 34, 37, 12);
  writeBitsBig(rec14, 38, 42, 22);
  writeBitsBig(rec14, 43, 47, 6);
  writeBitsBig(rec14, 52, 57, 30);
  writeBitsBig(rec14, 58, 63, 15);
  const dec14 = parse14ByteBigEndian(rec14);
  assert(dec14 && dec14.valid && dec14.sys === 118 && dec14.dia === 76 && dec14.bpm === 64 && dec14.ihb && !dec14.mov && !dec14.clockUnset, '14B BE decode mismatch');
  assert(dec14.timestamp.getFullYear() === 2026 && dec14.timestamp.getMonth() === 11 && dec14.timestamp.getDate() === 22, '14B BE date mismatch');

  // 14B BE swapped flags (HEM-6232T) & clockUnset (second === 63)
  const rec14Swapped = rec14.slice();
  writeBitsBig(rec14Swapped, 58, 63, 63);
  const dec6232 = OMRON_PROFILES.hem_6232t.parseRecord(rec14Swapped);
  assert(dec6232 && dec6232.mov && !dec6232.ihb && dec6232.clockUnset && dec6232.timestamp.getSeconds() === 59, 'HEM-6232T swapped flags or clockUnset mismatch');

  // 14B LE (HEM-7143T) synthetic record: 2026-12-22 08:15:20, 124/80 mmHg, 68 bpm, IHB=1
  const rec14Le = new Uint8Array(14);
  writeBitsLittle(rec14Le, 52, 57, 15);
  writeBitsLittle(rec14Le, 58, 63, 20);
  writeBitsLittle(rec14Le, 64, 64, 0);
  writeBitsLittle(rec14Le, 65, 65, 1);
  writeBitsLittle(rec14Le, 66, 69, 12);
  writeBitsLittle(rec14Le, 70, 74, 22);
  writeBitsLittle(rec14Le, 75, 79, 8);
  writeBitsLittle(rec14Le, 82, 87, 26);
  writeBitsLittle(rec14Le, 88, 95, 68);
  writeBitsLittle(rec14Le, 96, 103, 80);
  writeBitsLittle(rec14Le, 104, 111, 124 - 25);
  const dec14Le = parse14ByteLittleEndian(rec14Le);
  assert(dec14Le && dec14Le.valid && dec14Le.sys === 124 && dec14Le.dia === 80 && dec14Le.bpm === 68 && dec14Le.ihb, '14B LE (HEM-7143T) decode mismatch');

  // 16B LE (HEM-7156T) synthetic record + sys > 0xFA sentinel check
  const rec16 = new Uint8Array(16);
  writeBitsLittle(rec16, 68, 73, 45);
  writeBitsLittle(rec16, 74, 79, 5);
  writeBitsLittle(rec16, 80, 80, 1);
  writeBitsLittle(rec16, 81, 81, 0);
  writeBitsLittle(rec16, 82, 85, 12);
  writeBitsLittle(rec16, 86, 90, 22);
  writeBitsLittle(rec16, 91, 95, 7);
  writeBitsLittle(rec16, 98, 103, 26);
  writeBitsLittle(rec16, 104, 111, 72);
  writeBitsLittle(rec16, 112, 119, 84);
  writeBitsLittle(rec16, 120, 127, 132 - 25);
  const dec16 = parse16ByteLittleEndian(rec16);
  assert(dec16 && dec16.valid && dec16.sys === 132 && dec16.dia === 84 && dec16.bpm === 72 && dec16.mov && !dec16.ihb, '16B LE decode mismatch');
  const rec16Sentinel = rec16.slice();
  writeBitsLittle(rec16Sentinel, 120, 127, 0xfb);
  assert(parse16ByteLittleEndian(rec16Sentinel) === null, '16B LE sys > 0xFA sentinel should return null');

  // Verify all 14 omblepy Classic WLP profiles are registered
  const expected14 = ['bp786n','hem_7280t','hem_7600t','hem_6232t','hem_7530t','hem_7143t','hem_7150t','hem_7155t','hem_7156t','hem_7342t','hem_7361t','hem_7377t','hem_7380t','hem_7381t'];
  for (const k of expected14) assert(Boolean(OMRON_PROFILES[k]), `Missing Omron profile: ${k}`);

  // Standard Bluetooth SIG 0x1810 / 0x2A35 SFLOAT-16 & measurement decoder (mmHg + kPa)
  assert(decodeSfloat16(0x0078) === 120 && Math.abs(decodeSfloat16(0xf0a0) - 16.0) < 1e-6 && Number.isNaN(decodeSfloat16(0x07ff)), 'SFLOAT-16 decode mismatch');
  const gattMmHg = new Uint8Array(19);
  const gattView = new DataView(gattMmHg.buffer);
  gattView.setUint8(0, 0x1e); // mmHg + timestamp + pulse + user + status
  gattView.setUint16(1, 126, true); // SYS
  gattView.setUint16(3, 82, true);  // DIA
  gattView.setUint16(5, 97, true);  // MAP
  gattView.setUint16(7, 2026, true);
  gattView.setUint8(9, 12);
  gattView.setUint8(10, 23);
  gattView.setUint8(11, 7);
  gattView.setUint8(12, 30);
  gattView.setUint8(13, 0);
  gattView.setUint16(14, 71, true); // BPM
  gattView.setUint8(16, 0);         // User 1
  gattView.setUint16(17, 0x05, true); // MOV (0x01) + IHB (0x04)
  const decGatt = parseGattBpMeasurement(gattMmHg);
  assert(decGatt.valid && decGatt.sys === 126 && decGatt.dia === 82 && decGatt.bpm === 71 && decGatt.mov && decGatt.ihb, '0x2A35 mmHg decode mismatch');
  const gattKpa = new Uint8Array([0x01, 0xa0, 0xf0, 0x64, 0xf0, 0x78, 0xf0]); // 16.0 kPa (~120 mmHg), 10.0 kPa (~75 mmHg)
  const decGattKpa = parseGattBpMeasurement(gattKpa);
  assert(decGattKpa.sys === 120 && decGattKpa.dia === 75, '0x2A35 kPa conversion mismatch');

  // Profile auto-detect
  assert(detectProfile('HEM-7321T', '')?.id === 'bp786n', 'Failed to detect BP786N / HEM-7321T');
  assert(detectProfile('', 'BLEsmart_000101_7156T')?.id === 'hem_7156t', 'Failed to detect HEM-7156T');
  assert(detectProfile('UNKNOWN-MODEL', 'NoMatch') === null, 'Unknown model should return null');

  // Derived metrics & correlation
  const bpA = analyzeBP({ slot: 0, user: 1, ...dec14 });
  const bpB = analyzeBP({ slot: 1, user: 1, ...dec16 });
  assert(bpA.pulsePressure === 42 && bpA.map === 90 && bpA.stage === 'Normal', 'BP derived metrics mismatch for bpA');
  assert(bpB.stage === 'Stage 1 Hypertension', 'BP stage mismatch for bpB');
  const matched = correlateBpToEcg([bpA, bpB], new Date(2026, 11, 22, 6, 34, 0), 15);
  assert(matched && matched.slot === 0, 'correlateBpToEcg should match closest reading within 15 min');
  assert(correlateBpToEcg([bpA, bpB], new Date(2026, 11, 22, 9, 0, 0), 15) === null, 'correlateBpToEcg should return null outside window');

  // PDF block & escaping check
  const pdfOps = renderBpPdfBlock(bpA);
  assert(pdfOps.includes('/F2 10 Tf') && pdfOps.includes('/F1 8.5 Tf') && pdfOps.includes('118/76 mmHg'), 'renderBpPdfBlock missing expected PDF ops');

  // CSV round-trip
  const csvSample = [
    'slot,user,timestamp,sys,dia,bpm,pulse_pressure,map,shock_index,rpp,stage,ihb,mov,raw_hex',
    `0,1,${bpA.timestamp.toISOString()},118,76,64,42,90,0.54,7552,"Normal",1,0,"${bpA.rawHex}"`
  ].join('\n');
  const imported = parseBpCsv(csvSample);
  assert(imported.length === 1 && imported[0].valid && imported[0].sys === 118 && imported[0].ihb, 'parseBpCsv round-trip failed');

  // PDF 1.4 export with BP band attached (Letter + A4)
  const pdfWithBp = PDF.generateVectorPdfBytes({
    isSixLead: true,
    synthetic: true,
    layout: 'summary_6l',
    paperSize: 'a4',
    paperSpeed: 25,
    gainMmPerMv: 10,
    ecgFs: 300,
    leadsMv: sPvc.filt,
    beats: sPvc.det.beats,
    metrics: sPvc.det.metrics,
    overview: sPvc.ov,
    bpRecord: bpA,
    sourceLabel: 'Synthetic 6L + BP786N'
  });
  verifyPdfBinaryStructure(pdfWithBp, 1, '841.89 595.28');
  const pdfWithBpText = new TextDecoder('latin1').decode(pdfWithBp);
  assert(pdfWithBpText.includes(PDF.pdfHexText('OMRON BP786N').slice(0, -1)), 'PDF with bpRecord missing BP summary band');

  // Automated Overview + BP findings integration
  const bpOnlyOv = DSP.evaluateBpOnlyOverview(bpA);
  assert(bpOnlyOv && bpOnlyOv.findings.some((f) => f.category === 'Blood Pressure (Omron)'), 'evaluateBpOnlyOverview missing BP findings');
  const combinedOv = DSP.evaluateClinicalOverview({
    isSixLead: true,
    ecgFs: 300,
    leadsMv: sPvc.filt,
    beats: sPvc.det.beats,
    metrics: sPvc.det.metrics,
    bpRecord: analyzeBP({ slot: 2, user: 1, timestamp: new Date(), sys: 152, dia: 94, bpm: 105, ihb: true, mov: false, valid: true, rawHex: '' })
  });
  assert(combinedOv.severity === 'concern', 'Stage 2 BP should elevate combined overview to concern');
  assert(combinedOv.overviewText.includes('Paired Omron BP: 152/94 mmHg'), 'Combined overview narrative missing BP summary');
  assert(combinedOv.findings.some((f) => f.title.includes('Stage 2 Hypertension')), 'Combined overview missing Stage 2 finding');
  assert(combinedOv.findings.some((f) => f.title.includes('Irregular Heartbeat (IHB)')), 'Combined overview missing IHB finding');
  assert(combinedOv.findings.some((f) => f.title.includes('Cuff Pulse vs. ECG Rate Difference')), 'Combined overview missing pulse-vs-ECG concordance check');

  // Synthetic Omron BP generator (both normal and forced flagged)
  const synthNormal = generateSyntheticBpRecords(4, { forceFlagged: false });
  const synthFlagged = generateSyntheticBpRecords(4, { forceFlagged: true });
  assert(synthNormal.length === 4 && synthNormal.every((r) => r.valid && r.synthetic), 'Synthetic normal BP records invalid');
  assert(synthFlagged[0].stage !== 'Normal' || synthFlagged[0].ihb || synthFlagged[0].mov, 'Forced flagged synthetic BP should produce a flagged Slot 0');
  assert(html.includes('id="guideTabOmron"') && html.includes('id="guidePaneOmron"'), 'index.html missing Omron Device Guide tab/pane');

  // CSP & Trusted Types check on omron-test.html and omron-ui.js
  const omronHtml = fs.readFileSync(new URL('./omron-test.html', import.meta.url), 'utf8');
  const omronUiJs = fs.readFileSync(new URL('./omron-ui.js', import.meta.url), 'utf8');
  assert(!omronHtml.includes('<style>') && !/<script[^>]*>\s*[^<\s]/.test(omronHtml), 'omron-test.html must not contain inline <style> or <script> blocks');
  assert(!omronUiJs.includes('.innerHTML'), 'omron-ui.js must not use .innerHTML (blocked by require-trusted-types-for script)');
  assert(html.includes('id="omronMount"') && html.includes('./omron-bridge.js'), 'index.html missing Omron Companion mount or bridge script');

  console.log('   PASS: 14B BE / 16B LE decoders, detectProfile, correlateBpToEcg, CSV import, Overview BP findings, PDF BP band & CSP check OK!');
  console.log('ALL UNIFIED SUITE TESTS PASSED!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
