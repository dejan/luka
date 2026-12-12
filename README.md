# Diagrammatic

Program an Arduino with blocks. Diagrammatic is a desktop app for kids: snap
blocks together, see the Arduino C++ they make, and upload to the board over USB.
It works fully offline, because arduino-cli, the AVR core and the libraries are
bundled with the app.

- **Blocks** (Google Blockly), with the **real Arduino code** in a drawer underneath.
- **Device panel** on the right: the board you're sending to (the virtual Arduino, or your USB board with its cable plugged in or not), and below it the messages it sends, with a box to send it a message (read them with the "message from computer" blocks; this works on the virtual Arduino too).
- **One Upload button**: it checks the program and puts it on the board in one
  click. The board and USB port are found automatically when you plug in
  (Uno, Nano, Mega and Leonardo are recognised); you can still pick them by
  hand from the menu at the top of the device panel. With nothing plugged in, Upload just
  checks the program.
- **Virtual Arduino**: pick "Virtual Arduino Uno" in the device menu and a 2D
  Uno with a breadboard opens next to the blocks. Build the circuit yourself
  (parts, resistors and wires) or press "Wire it for me", then Upload runs the
  program on it. Under the board, the **Parts** tab has the tools and the
  parts in groups, **Controls** is where you press buttons, turn knobs and
  use the remote, and **Serial** shows what the board sends; hints explain
  wiring mistakes. The circuit is saved in the project file. The same circuit
  can be shown three ways: from above (2D, the board standing upright), in
  isometric 3D, or as a **schematic** drawn from the circuit, where pointing at
  a wire, pin or power symbol lights up everything joined to it. The schematic
  is read-only.
- The **block sidebar** can be dragged wider, or narrower: its blocks then
  shrink to fit. Double-click its edge to go back to the usual size.
- **Save and open** projects as `.diagram` files (JSON). The current project is
  also autosaved.
- **Examples** for the starter kit: Blink, Traffic light, Fade an LED, Button and LED,
  Knob turns servo, LCD counter, Remote control LED, Find my remote's codes.

## Blocks

| Category | Blocks |
| --- | --- |
| Start | when Arduino starts, forever |
| Lights | turn LED on/off, LED brightness |
| Wait | wait seconds/milliseconds, milliseconds since start |
| Buttons & Sensors | button pressed (wired to 5V or GND), knob, light sensor, TMP36 temperature |
| Servo | turn servo to angle |
| LCD Screen | write, go to column/row, clear, wiring (defaults to the kit's 12, 11, 5, 4, 3, 2) |
| IR Remote | 17-button mini remote button pressed (HX1838 / KY-022 kits: 1–9, *, 0, #, arrows, OK), 21-button kit remote button pressed, any button pressed, last remote code, button with code (any remote), receiver pin (defaults to 11) |
| Sound | play note, stop sound |
| Pins | digital write/read, PWM write, analog read |
| Loops, Logic, Math, Text, Variables | the usual Blockly blocks, plus map and send to computer |

## Stack

Tauri 2 (Rust) · React 19 · shadcn/ui · Tailwind 4 · Motion · Blockly · Bun · arduino-cli

## Develop

### macOS, step by step

```bash
# 1. One-time tools
xcode-select --install                                           # Apple's compilers (skip if already installed)
curl -fsSL https://bun.sh/install | bash                         # Bun
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh   # Rust
# open a new terminal so bun and cargo are on your PATH

# 2. Get the code
git clone https://github.com/dejan/diagrammatic.git
cd diagrammatic
bun install

# 3. Download arduino-cli, the AVR core, Servo and LiquidCrystal (~200 MB, once)
bun run setup:arduino

# 4. Run the app (hot-reloads when you edit files in src/)
bun tauri dev
```

The first `bun tauri dev` compiles the Rust side and takes a few minutes;
after that it starts in seconds. Changes in `src/` reload instantly, and changes
in `src-tauri/` rebuild and restart the app.

### Windows

Install the [Tauri prerequisites](https://tauri.app/start/prerequisites/)
(Microsoft C++ Build Tools and WebView2), [Bun](https://bun.sh) and
[Rust](https://rustup.rs), then run steps 2 to 4 above.

`bun run dev` runs only the web UI in a browser, which is handy for working on
blocks and layout; uploading and the Serial Monitor need the desktop app.

```bash
bun test                       # code generator tests
bun run setup:arduino --verify # also compiles every example and every block with arduino-cli
bun tauri build                # build the installer for this OS (.dmg on macOS, .exe on Windows)
```

The Arduino toolchain is platform specific, so build each installer on its own
OS. GitHub Actions does this for Windows, Apple Silicon Macs and Intel Macs on
every push; the installers are attached to each workflow run.

## How it fits together

```
src/blockly/blocks.ts      custom block definitions
src/blockly/generator.ts   Blockly → Arduino C++
src/blockly/toolbox.ts     toolbox categories
src/blockly/examples.ts    starter projects
src/App.tsx                main screen
src/lib/backend.ts         calls into Rust (falls back gracefully in a browser)
src-tauri/src/arduino.rs   port detection, compile + upload via the arduino-cli sidecar
src-tauri/src/serial.rs    serial monitor
scripts/setup-arduino.ts   fetches and installs the bundled Arduino tools
```
