# CardioLocal (Kardia ECG + Omron BP Web Suite)

A **100% client-side, zero-dependency web application** (`HTML`, `CSS`, and vanilla `JavaScript`) for acquiring, decoding, analyzing, and exporting recordings from **both** generations of AliveCor KardiaMobile hardware **and** Omron Classic WLP blood pressure cuffs directly in your browser—no backend, no accounts, and no cloud uploads.

- **Live Web App:** https://16bit.io/kardiadecode/
- **Project Write-Up:** https://16bit.io/kardia-ecg-web-decoder

> **Experimental Research Software — Not a Medical Device**
> Voltage scaling (`6,553.6 counts/mV` provisional on 6L; `200 Hz/mV` nominal on AC-009), signal polarity, automated interval/axis estimates, and rhythm summaries are **not** clinically validated. This tool provides no medical diagnosis or treatment advice, and limb-only hardware does **not** measure precordial chest leads (`V1–V6`). Always use the official Kardia app and consult a qualified clinician for medical decisions.

---

## Supported Hardware

| Device | Transport | Leads & Sample Rate | Browser Support |
| --- | --- | --- | --- |
| **KardiaMobile 6L (`AC-019`)** | Web Bluetooth LE (`M2` stream) + Raw CSV Replay | 6 Limb Leads (`I, II, III, aVR, aVL, aVF`) @ `300 Hz` | Chrome, Chromium, Edge, Brave, Opera (Desktop/Android); Bluefy on iOS; Raw CSV replay in all browsers |
| **KardiaMobile Classic (`AC-009`)** | 19 kHz Ultrasonic FM Audio (`48 kHz` Mic / Audio Upload) | Single-Lead (`Lead I`) @ `600 Hz` | Chrome, Edge, Firefox, Safari (Desktop & iOS/Android) |
| **Omron Classic WLP (`14` models: `BP786N / HEM-7321T`, `7143T`, `7150T`, `7155T`, `7156T`, `7280T`, `7322T`, `7342T`, `7361T`, `7377T`, `7380T`, `7381T`, `7530T`, `7600T`) + Standard `0x1810` BLE** | Web Bluetooth LE (`ecbe3980...` or `0x1810`/`0x2A35`) + CSV Import/Export | Systolic/Diastolic, Pulse, `IHB`/`MOV`, Timestamp (Read-Only) | Chrome, Chromium, Edge, Brave, Opera (Desktop/Android); CSV & Synth in all browsers |

---

## Key Features

- **KardiaMobile 6L BLE (`protocol.js`):**
  - Web Bluetooth GATT client implementing the `M2 K<token>` SHA-256 compatibility handshake and 36-byte dual-channel signed `int16` frame unpacking (`I`, `II`, derived `III`, `aVR`, `aVL`, `aVF`).
  - Reads optional Battery (`2A19`) and Device Info (`2A24/2A26/2A27`) while avoiding Web Bluetooth blocklisted Serial (`2A25`).
  - Detects `±20,000` raw-count electrode-rail dropouts (automatically falling back to `Lead I` when used hand-to-hand).
  - Imports/replays raw BLE capture CSVs from both `Skjld-labs` (`raw-packets.csv`) and `kardia-rs` (`kardia_raw_capture_v1/v2`), and exports lossless `.zip` bundles (`raw-packets.csv`, `samples.csv`, `metadata.json`).
- **KardiaMobile Classic `AC-009` 19 kHz Ultrasonic FM (`dsp.js`):**
  - Captures raw unprocessed `48 kHz` microphone audio (disabling OS AEC/NS/AGC/VoiceIsolation) with optional zero-phase `17.2–20.8 kHz` room-noise stripping, live carrier-lock SNR meter, countdown auto-stop, live BPM, and `17–21 kHz` Welch FFT spectrum.
  - Drag-and-drop WAV/FLAC/OGG/MP3 decoding and 16-bit PCM WAV export.
- **Automated EKG Overview & Points of Interest (`dsp.js`):**
  - Zero-phase `filtfilt` biquads, `50/60 Hz` harmonic notch, and 4-level Daubechies `db4` wavelet denoising (plus an unfiltered median-offset mode).
  - Aligned median-beat complex delineation with confidence-gated `GOOD / MARGINAL / INSUFFICIENT` quality scoring for HR, HRV (`SDNN`/`RMSSD`), `PR`, `QRS`, `QT`, Bazett `QTcB`, Fridericia `QTcF`, J+60ms ST offset, and Einthoven orthogonal `P / QRS / T*` frontal axes.
  - Plain-English summary narrative and prioritized **Concern / Interest / Normal** finding cards with one-click animated **Jump @ t** strip inspection.
- **Omron Classic WLP (`14` Models) & Standard BLE BP (`0x1810`) (`omron-ble.js`, `omron-profiles.js`, `omron-ui.js`):**
  - Read-only Web Bluetooth EEPROM acquisition over `ecbe3980-c9a2-11e1-b1bd-0002a5d5c51b` (16-byte bindkey unlock, 4 TX / 4 RX striping, XOR checksum validation, DIS `0x2a24` auto-detection) **plus** Standard Bluetooth SIG Blood Pressure (`0x1810` / `0x2A35` IEEE-11073 SFLOAT-16 indications) via `StandardGattBpClient`.
  - Supports all `14` `omblepy`-verified Classic WLP profiles across 14B BE (`BP786N`, `7280T`, `7600T`, `6232T`, `7530T`), 14B LE (`7143T`), and 16B LE (`7150T`, `7155T`, `7156T`, `7342T`, `7361T`, `7377T`, `7380T`, `7381T`).
  - Streams live decoded BP telemetry (`SYS/DIA`, `Pulse`, `MAP`, `Pulse Pressure`, `Shock Index`, `RPP`, ACC/AHA stage, `IHB`/`MOV`), supports CSV import/export and synthetic BP generation, and auto-correlates sequential BP + ECG captures (`<= 15 min` window via `correlateBpToEcg`).
  - Strict Trusted Types & CSP compliant (zero `.innerHTML`, zero inline scripts/styles); `omron-pdf-block.js` is also included as a standalone PDF 1.4 snippet helper alongside `pdf-report.js`'s reserved BP summary band.
- **Interactive Device Guide & Industry-Standard Vector Reports (`pdf-report.js`):**
  - Header **Device Guide** modal with custom embedded vector `<svg>` diagrams for `6L` 6-lead knee/ankle mode, `6L` 1-lead hand-to-hand mode, `AC-009` 19 kHz acoustic coupling, and `Omron BP786N` Classic WLP pairing + sequential workflow.
  - Pure JavaScript **Vector PDF 1.4**, dimensioned **Vector SVG**, and **High-DPI PNG** exporters with exact `1.0 mm` / `5.0 mm` medical rose grids, `1 mV × 0.20 s` calibration pulses, optional reserved Omron BP summary band above the grid, US Letter & A4 Landscape layouts (`2×3` + rhythm + full continuation for 6L; `3 × 10 s` for 1L), source anonymization, and embedded Automated Overview box.

---

## Documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — Module layout, BLE `M2` protocol details, 19 kHz FM DSP pipeline, median-beat delineation, and Vector PDF 1.4 layout math.
- [docs/DEVICES.md](docs/DEVICES.md) — Hardware activation, electrode placement, single-bond CR2016 reset, Linux BlueZ setup, and ultrasonic microphone troubleshooting.

---

## Quick Start

Web Bluetooth and live Microphone capture require a secure context (`https://` or `http://localhost`):

```bash
git clone https://github.com/cmorche/cardiolocal.git
cd cardiolocal
python3 -m http.server 8080
```

Open **http://localhost:8080** in your browser. Use the built-in **Synthesizer** modal (`NSR`, `Tachycardia`, `Bradycardia`, `PVC`, `AFib`) to test both 6L and AC-009 workflows without hardware.

### Run Verification & Benchmark Suite

```bash
node test-protocol.mjs
```

---

## Open-Source Attribution & Credits

This project builds directly upon the reverse-engineering, protocol analysis, and signal-processing work of the following open-source projects:

- **[ShaneBreazeale/kardia-rs](https://github.com/ShaneBreazeale/kardia-rs)** (MIT OR Apache-2.0) — KardiaMobile 6L BLE `M2` reverse-engineering documentation, provisional `10 mV / 65536` (`6,553.6 counts/mV`) 14-bit ADC scale, `±20,000` raw-count electrode-rail diagnostics, aligned median-complex delineation (`QTcF`, Einthoven `P/QRS/T*` frontal axes), `kardia_raw_capture_v1/v2` CSV format, and clinical report layout conventions.
- **[Skjld-labs/kardia-ecg-reader-macos-public](https://github.com/Skjld-labs/kardia-ecg-reader-macos-public)** by **Skjld Labs** — macOS Swift KardiaMobile 6L BLE reader architecture, `M2` SHA-256 handshake test vectors, and lossless `raw-packets.csv` / `samples.csv` / `metadata.json` export design.
- **[joshuamcateer/kardiadecode](https://github.com/joshuamcateer/kardiadecode)** & **KardiaDecode v1.7** — Foundational KardiaMobile `AC-009` 19 kHz ultrasonic FM (`200 Hz/mV`) quadrature demodulation and wavelet DSP pipeline.
- **[userx14/omblepy](https://github.com/userx14/omblepy)** — Classic Omron WLP (`ecbe3980...`) EEPROM memory maps and verified 14-model bitfield decoders.
- **[StanfordSpezi/SpeziDevices](https://github.com/StanfordSpezi/SpeziDevices)** (`SpeziOmron`) — Bluetooth SIG Blood Pressure (`0x1810` / `0x2A35`) discovery and pairing/transfer behavior insights.

*Kardia* and *KardiaMobile* are trademarks of AliveCor, Inc. This independent open-source project is not affiliated with or endorsed by AliveCor.

## License

Licensed under the [MIT License](LICENSE).
