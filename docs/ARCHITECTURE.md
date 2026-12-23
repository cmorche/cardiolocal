# Architecture & Signal-Processing Reference

CardioLocal (Kardia ECG + Omron BP Web Suite) is intentionally built with **zero external runtime dependencies** and **zero build step** so the entire application can be audited, hosted statically, or run locally from any HTTP server.

## File Layout

| File | Responsibility |
| --- | --- |
| `index.html` | English-only semantic UI, 6L/AC-009 mode switcher, Automated Overview card, Calibrated Strip Inspector, Device Guide modal with embedded vector SVGs, and Report/Synthesizer modals. |
| `styles.css` | Dark/light theme tokens, mobile-responsive sticky controls, compact 6-lead grid, and GPU-composited animations (`prefers-reduced-motion` aware). |
| `protocol.js` | KardiaMobile 6L Web BLE UUIDs, synchronous FIPS 180-4 SHA-256 `M2 K<token>` handshake builder, 36-byte dual-channel `i16` decoder, zero-allocation ring-buffer writer, `raw-packets.csv` & `kardia-rs` CSV parsers, `±20,000` raw-count electrode-rail diagnostics, and uncompressed PKZIP + CRC-32 archive writer. |
| `dsp.js` | Fused quadrature I/Q 19 kHz FM demodulator (`200 Hz/mV`), zero-phase ultrasonic room-noise bandpass (`17.2–20.8 kHz`), `filtfilt` biquad & 50/60 Hz harmonic notch filters, 4-level `db4` wavelet denoiser, Welch 4096-pt Radix-2 FFT, dual-channel Pan-Tompkins QRS detector, `kardia-rs`-style aligned median-complex delineator (`PR`, `QRS`, `QT`, `QTcB`, `QTcF`, J+60ms ST, Einthoven `P/QRS/T*` axes), Automated Clinical Overview engine, multi-rhythm synthesizer, and 16-bit PCM WAV encoder. |
| `pdf-report.js` | Pure JavaScript ISO 32000-1 Vector PDF 1.4 generator, dimensioned Vector SVG exporter, and High-DPI PNG canvas renderer with exact millimeter grid math (`1 mm` minor / `5 mm` major, `250 mm = 10 s @ 25 mm/s`). |
| `app.js` | Application state machine, Web Bluetooth & Web Audio acquisition loops, 60 fps canvas renderers, pinch/drag strip caliper interactions, and export orchestration. |
| `theme-init.js` | Pre-paint dark/light theme initializer reading `16bit-theme-mode` from `localStorage` so cloned copies run locally with zero 404s. |
| `omron-profiles.js` | Classic Omron WLP (`ecbe3980...`) memory maps & 14B BE / 14B LE / 16B LE bitfield decoders for all 14 `omblepy` models + `detectProfile()`. |
| `omron-ble.js` | Read-only Web Bluetooth GATT clients for Classic WLP (16B bindkey, 4 TX/4 RX striping, XOR checksum, incremental `onBlock` streaming) AND Standard Bluetooth SIG `0x1810` / `0x2A35` (`StandardGattBpClient`, `decodeSfloat16`, `parseGattBpMeasurement`), plus `analyzeBP` & `correlateBpToEcg`. |
| `omron-ui.js` | Trusted-Types-safe (`document.createElement` only, zero `.innerHTML`) Omron BP panel, CSV import/export (`parseBpCsv`), and `generateSyntheticBpRecords()`. |
| `omron-bridge.js` | ES module bridge mounting `omron-ui.js` into `index.html` and syncing with `window.KardiaAppBp`. |
| `omron-pdf-block.js` | Standalone pure-JS PDF 1.4 content-stream helper (`/F1`, `/F2`) for single-block BP summaries outside `pdf-report.js`. |
| `omron-test.html` | Standalone CSP-clean Omron test harness (`omron-test.css` + `omron-test.js`). |
| `test-protocol.mjs` | Node.js end-to-end verification suite covering protocol vectors, CSV parsers, 30 s FM DSP benchmarks, 6 clinical/artifact overview scenarios, PDF `xref` byte-offset audit, SVG validation, Omron decoders/CSV/PDF BP band, Trusted Types/CSP checks, and DOM binding audit. |

---

## KardiaMobile 6L (`AC-019`) BLE Protocol

- **Vendor Service:** `ac060001-78fc-48fe-8e23-433b3a1942d0`
- **Command Characteristic (Write + Indicate):** `ac060002-78fc-48fe-8e23-433b3a1942d0`
- **ECG Stream Characteristic (Notify):** `ac060003-78fc-48fe-8e23-433b3a1942d0`
- **Start Handshake:** Computes `SHA-256` over the advertised device local name (ASCII), derives the compatibility token, and writes `M2 K<token>` to `ac060002` after enabling indications, then subscribes to `ac060003`.
- **Frame Format:** Each notification is `36` bytes (`9` sample pairs × `4` bytes per pair = signed little-endian `int16` `Ch1` (`Lead I`) and `Ch2` (`Lead II`) @ `300 Hz`, ~`33.33` packets/sec).
- **Provisional Scale & Derived Leads:**
  - Provisional specification-derived scale (documented in `ShaneBreazeale/kardia-rs`): `10 mV / 65536 = 0.000152587890625 mV/count` (`6,553.6 counts/mV`), reflecting a 14-bit ADC left-aligned in `int16`.
  - Einthoven/Goldberger limb derivations:
    - `III = II - I`
    - `aVR = -(I + II) / 2`
    - `aVL = I - II / 2`
    - `aVF = II - I / 2`

---

## KardiaMobile Classic (`AC-009`) 19 kHz Ultrasonic FM Pipeline

1. **Acquisition:** Requests `48 kHz` mono audio with `echoCancellation`, `noiseSuppression`, `autoGainControl`, and `voiceIsolation` disabled.
2. **Ultrasonic Isolation (Optional):** Zero-phase 4th-order bandpass centered around `19 kHz` (`17.2–20.8 kHz`) strips audible room speech before saving or demodulating.
3. **Quadrature I/Q FM Demodulation:** Mixes down by `19.0 kHz`, low-pass filters baseband I/Q, computes instantaneous phase difference `atan2(I_prev*Q - Q_prev*I, I_prev*I + Q_prev*Q)`, decimates to `600 Hz`, and converts frequency deviation to millivolts at `200 Hz/mV`.
4. **Baseband Filtering:** Zero-phase `filtfilt` bandpass (`0.52–40 Hz` standard, `0.05–40 Hz` diagnostic, `1.0–30 Hz` monitor, or unfiltered median-offset), auto `50/60 Hz` harmonic notch, and 4-level Daubechies `db4` soft-threshold wavelet denoising.

---

## Omron Classic WLP (`ecbe3980...`) & Standard GATT (`0x1810`) Blood Pressure

- **Classic WLP (14 `omblepy` Models):** Service `ecbe3980-c9a2-11e1-b1bd-0002a5d5c51b`, Unlock `b305b680-aee7-11e1-a730-0002a5d5c51b`, 4 TX / 4 RX channels, plus DIS `0x180a` (`0x2a24` Model String). Strictly read-only EEPROM commands (`0x0000` / `0x0100` / `0x0f00`); supports 14B BE, 14B LE (`HEM-7143T`), and 16B LE formats.
- **Standard Bluetooth SIG (`0x1810` / `0x2A35`):** `StandardGattBpClient` subscribes to `0x2A35` Blood Pressure Measurement indications (IEEE-11073 SFLOAT-16 mmHg/kPa, timestamp, pulse, `mov`/`ihb` status bits) and reads optional Battery (`0x2A19`) & DIS (`0x2A24`) for modern OS-paired cuffs.
- **Sequential BP + ECG Correlation:** BP and ECG are captured sequentially (not simultaneously) to avoid cuff motor/EMG artifact on Lead I and acoustic interference on AC-009. `correlateBpToEcg()` matches the closest valid reading within `15` minutes and feeds `evaluateBpFindings()` + `pdf-report.js`'s reserved `20 mm` BP summary band.
- **Trusted Types & CSP:** `omron-ui.js` avoids `.innerHTML` completely and `omron-test.html` uses external CSS/JS so the suite passes `require-trusted-types-for 'script'` and `default-src 'self'`.
