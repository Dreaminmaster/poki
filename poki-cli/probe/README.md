# Poki CLI Empirical Probe (Throwaway Prototype)

This directory contains a throwaway empirical probe harness used to settle three implementation questions on macOS before building the Poki CLI daemon:

1. Writing spreadsheet cells in Apple Numbers (`Numbers Creator Studio.app`): `pi-computer-use` `act_ui` (`setText` and `click + typeText + keypress`) vs AppleScript vs JXA.
2. Opening demo `.eml` files without exposing any real Mail inbox.
3. End-to-end quote transfer latency, focus preservation (`lsappinfo front`), and failure-mode honesty (prematurely closed email window, empty cell readback).

## Setup

Always install npm dependencies with `--ignore-scripts` so the postinstall hook never rebuilds or re-signs `~/Applications/pi-computer-use.app`:

```bash
npm install --ignore-scripts
```

Compile the isolated standalone demo email viewer (no Mail accounts, opens a single `.eml` file in background):

```bash
mkdir -p .build/DemoMailViewer.app/Contents/MacOS
swiftc -O demo-mail-viewer/main.swift -o .build/DemoMailViewer.app/Contents/MacOS/DemoMailViewer
```

## Scripts

- `lib/numbers-io.mts`: Independent AppleScript readback, cell clearing, cell-by-cell verifier, AppleScript/JXA writers, and `lsappinfo front` helper.
- `probe-v6-capabilities.mts`: Read-only probe against `~/Library/Caches/pi-computer-use/bridge.sock` recording protocol v6 switches (`cursorOverlay` vs `setActivityGlow`).
- `bench-numbers-write.mts`: Interleaved 10-trial benchmark comparing AppleScript, JXA, `act_ui(setText)`, and `act_ui(click+typeText+Return)` in strict background mode (`PI_COMPUTER_USE_HEADLESS=1`, `PI_COMPUTER_USE_CURSOR_OVERLAY=0`). Clears and verifies target cells empty before every run.
- `bench-email-open.mts`: Compares `Mail.app`, `qlmanage -p`, `TextEdit.app`, and `DemoMailViewer.app` on `fixtures/quote-01.eml`, checking real-inbox isolation, focus preservation, and semantic AX readback.
- `bench-e2e-and-failure.mts`: Runs 10 consecutive end-to-end transfers across `fixtures/quote-01.eml` through `fixtures/quote-10.eml` plus failure-injection checks (email closed before run, email closed mid-flight, empty Numbers readback).

## Results

Raw JSON outputs from each run are stored under `results/`. Screenshots and accessibility tree dumps are kept strictly local outside this repository.
