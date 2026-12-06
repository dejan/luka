# Diagrammatic

Program an Arduino with blocks. Diagrammatic is a desktop app for kids: snap
blocks together, see the Arduino C++ they make, and upload to the board over USB.
It works fully offline, because arduino-cli, the AVR core and the libraries are
bundled with the app.

- **Blocks** on the left (Google Blockly), **real Arduino code** on the right.
- **Upload** button with board and USB port pickers. Uno, Nano, Mega and
  Leonardo boards are recognised automatically.
- **Serial Monitor** to read what the Arduino sends back.
- **Save and open** projects as `.diagram` files (JSON). The current project is
  also autosaved.
- **Examples** for the starter kit: Blink, Traffic light, Button and LED,
  Knob turns servo, LCD counter.

## Blocks

| Category | Blocks |
| --- | --- |
| Start | when Arduino starts, forever |
| Lights | turn LED on/off, LED brightness |
| Wait | wait seconds/milliseconds, milliseconds since start |
| Buttons & Sensors | button pressed (wired to 5V or GND), knob, light sensor, TMP36 temperature |
| Servo | turn servo to angle |
| LCD Screen | write, go to column/row, clear, wiring (defaults to the kit's 12, 11, 5, 4, 3, 2) |
| Sound | play note, stop sound |
| Pins | digital write/read, PWM write, analog read |
| Loops, Logic, Math, Text, Variables | the usual Blockly blocks, plus map and send to computer |

## Stack

Tauri 2 (Rust) · React 19 · shadcn/ui · Tailwind 4 · Motion · Blockly · Bun · arduino-cli

## Develop

You need [Bun](https://bun.sh), [Rust](https://rustup.rs) and the
[Tauri prerequisites](https://tauri.app/start/prerequisites/) for your OS.

```bash
bun install
bun run setup:arduino      # downloads arduino-cli + AVR core + libraries (~200 MB) into src-tauri/
bun tauri dev              # run the desktop app
```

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
