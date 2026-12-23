# Supported Devices & Connection Guide

## 1. KardiaMobile 6L (`AC-019`) — 6-Lead Mode (BLE)

1. **Free the Single BLE Bond:** Quit the official Kardia mobile app (or temporarily toggle off phone Bluetooth). The 6L stores only **one active BLE bond**.
   - If your browser stalls with *Insufficient Authentication* (`ATT Error 5`), forget the 6L in your phone's Bluetooth settings, remove the **CR2016 coin cell** for ~15 seconds to clear the bond, reinsert the battery, and pair directly with your computer/device.
2. **Wake Immediately Before Connecting:** The 6L has no power button and only advertises briefly when touched. Rest your thumbs on the two top metal electrodes right before clicking **Connect 6L & Record**, and accept any OS Bluetooth pairing prompt.
3. **Orientation & Electrode Contact:**
   - Keep the center triangle symbol pointing upright/away from your torso so **Left Hand** touches the left pad (`LA`) and **Right Hand** touches the right pad (`RA`). Reversing the bar inverts `Lead I` and `aVR`.
   - Press the underside 3rd electrode gently against bare skin on your **left knee or inner left ankle (`LL`)** for 30 seconds.

### Linux + BlueZ Tip
- In Chrome/Chromium/Brave on Linux, enable `chrome://flags/#enable-experimental-web-platform-features`.
- Pair and trust the device once via desktop Bluetooth settings or `bluetoothctl` if Web Bluetooth requires an encrypted bond for the vendor `ac06000x` characteristics.

---

## 2. KardiaMobile 6L — 1-Lead Hand-to-Hand Posture

If bare knee/ankle contact isn't convenient, you can rest the 6L on a table and touch only the two top electrodes:
- **Channel 1 (`Lead I`)** records cleanly.
- **Channel 2 (`Lead II`)** floats near ADC rail (`> ±20,000` raw counts), which the app automatically detects—flagging the bottom-electrode open circuit and falling back to **Lead I** for beat detection and strip inspection.
- Choose **Single-Lead Continuous (`3 × 10 s`)** when exporting a PDF/SVG report from a hand-to-hand capture.

---

## 3. KardiaMobile Classic (`AC-009`) — 19 kHz Ultrasonic FM

1. Place the `AC-009` card **`2–5 cm`** from your phone or laptop microphone (facing the mic port).
2. Click **Record 19 kHz Audio** and grant Microphone permission.
3. Rest two fingers of each hand lightly on the left and right metal pads—the card activates automatically and emits an inaudible `19.0 kHz` FM carrier (`±200 Hz/mV`).
4. Watch the **Carrier Lock SNR** bar turn green (`> +8 dB`); hold still until the countdown auto-stops (default `30 s`).
5. **Tip:** If your OS forces aggressive voice noise suppression that attenuates `19 kHz`, record a raw `48 kHz` uncompressed `.wav` externally and drag-and-drop it onto the page.

---

## 4. Omron Blood Pressure Cuffs (`14` Classic WLP Models + Standard `0x1810`)

1. **Single-Host Bluetooth Limit:** Turn off Bluetooth on any phone running *Omron Connect* so it does not grab the cuff before your browser connects.
2. **Classic WLP (`14` Models: `BP786N / HEM-7321T`, `7143T`, `7150T`, `7155T`, `7156T`, `7280T`, `7322T`, `7342T`, `7361T`, `7377T`, `7380T`, `7381T`, `7530T`, `7600T`, `6232T`):** Hold BT for `3–5 s` until `-P-` blinks, then click **1. Pair & Read (-P- Mode)** to program the 16-byte bindkey (persisted in `localStorage`). Rejected bindkeys latch until power-cycled. Subsequent runs use **2. Unlock & Read**.
3. **Standard BLE BP (`0x1810` / `0x2A35`):** For modern SIG-compliant Omron or generic BLE cuffs, pair in your OS Bluetooth settings first, then click **3. Standard BLE BP (0x1810)** and press the cuff BT button briefly for transfer mode.
4. **Sequential BP → ECG Workflow:** Measure BP first while sitting quietly with your arm supported at heart level, then record your Kardia ECG within `1–15` minutes. Simultaneous cuff inflation injects EMG/motor artifact into Lead I and drowns out AC-009's 19 kHz carrier.
