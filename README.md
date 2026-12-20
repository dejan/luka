<p align="center">
  <img src="src-tauri/icons/128x128.png" width="96" alt="Luka icon">
</p>

<h1 align="center">Luka</h1>

<p align="center">
  Desktop app for programming Arduino with blocks. Made for kids, and for anyone starting out.<br>
  <a href="https://github.com/dejan/luka/releases/tag/latest"><b>Download for macOS, Windows or Linux</b></a>
</p>

<img src="docs/screenshots/readme/demo-light.gif#gh-light-mode-only" width="768" alt="Starting a blank project, wiring two LEDs on the virtual Arduino, then adding blocks that blink them in turn">
<img src="docs/screenshots/readme/demo-dark.gif#gh-dark-mode-only" width="768" alt="Starting a blank project, wiring two LEDs on the virtual Arduino, then adding blocks that blink them in turn">

Snap blocks together, watch them run on a virtual Arduino right next to them,
then send them to a real board with one click.

## Highlights

- **Coding with blocks.** Lights, RGB LEDs, color LEDs (WS2812 sticks, rings and strips, chained on one pin),
  buttons, tilt switches, knobs, light, temperature and distance sensors, servos, motors, an LCD screen, an IR
  remote and sound, each with its own colourful blocks. Peek at the real Arduino code the blocks make at any time.
- **A virtual Arduino.** Try a program without any hardware. Build the circuit
  on a breadboard with LEDs, resistors, buttons, a distance sensor, a servo, a motor, an LCD and more, or
  press **Assemble it for me** and let Luka wire it up. The program runs live
  and starts again as you change it. Press buttons, turn knobs, tip the tilt
  switch, move your hand toward the distance sensor and point the remote from
  the **Controls** tab.
- **One Upload button.** Plug in your board and Luka finds it: Uno, Mega,
  Leonardo, Nano and the common clones. Press Upload and you're done.
- **Examples and help for every block.** Each example opens with its
  circuit already built, so it runs straight away. Right-click any block and
  pick **Help** to see what it does, how to use it, an example, and the
  Arduino code it turns into.
- **Grow into C++.** When blocks aren't enough, **Clone as C++ project** turns
  your blocks and circuit into a C++ sketch to keep going by hand. The editor
  completes Arduino functions and underlines mistakes, and the virtual Arduino
  runs your C++ for real, classes, timers and interrupts included.
- **Let Claude help.** Luka has a built-in MCP server, so Claude, Codex,
  Cursor, VS Code, Gemini CLI or any other MCP client can build programs and
  circuits in Luka while you watch. See [Use it with an AI app](#use-it-with-an-ai-app).

![Jingle Bells cloned as a C++ project, running on the virtual Arduino](docs/screenshots/readme/cpp-project.png)

![The LCD counter example in 3D, in dark mode](docs/screenshots/readme/3d-dark.png)

## Install

Download the file for your computer from the
[latest release](https://github.com/dejan/luka/releases/tag/latest):

| Computer | File |
| --- | --- |
| Mac with Apple Silicon (M1 or newer) | `Luka_<version>_aarch64.dmg` |
| Mac with an Intel chip | `Luka_<version>_x64.dmg` |
| Windows 10 or 11 (64-bit) | `Luka_<version>_x64-setup.exe` |
| Ubuntu, Debian, Mint, Pop!_OS | `Luka_<version>_amd64.deb` |
| Any other 64-bit Linux | `Luka_<version>_amd64.AppImage` |

Once installed, Luka keeps itself up to date: it downloads new versions in the
background and starts the new one the next time it opens (or right away, with
**Restart to update** in the top bar). **Settings → About** has the switch.

The Mac app is signed and notarized by Apple. The Windows installer isn't
signed yet, so Windows warns you the first time you open it; the steps below
get you past that once.

### macOS

1. Open the `.dmg` and drag **Luka** into **Applications**.
2. Open Luka from Applications or Launchpad.

Luka needs macOS 11 (Big Sur) or newer.

### Windows

1. Run `Luka_<version>_x64-setup.exe`.
2. If **Windows protected your PC** (SmartScreen) shows up, click
   **More info**, then **Run anyway**. Your browser may also ask whether to
   keep the download; choose **Keep**.
3. The installer puts Luka in your own user folder, so it doesn't need an
   administrator password. Open it from the Start menu.

If Windows doesn't see a cheap Uno or Nano clone, it probably has a CH340 USB
chip; install the
[CH340 driver](https://www.wch-ic.com/downloads/CH341SER_EXE.html) and plug it
in again. Genuine Arduino boards work without it.

### Linux: .deb (Ubuntu, Debian and friends)

Install it from a terminal in the folder you downloaded it to, which also
pulls in anything that's missing:

```bash
sudo apt install ./Luka_<version>_amd64.deb
```

Keep the `./` and use the file's real name. You can also right-click the file
and choose **Open With → App Center** (or Software Install). Luka then shows
up in your app grid, and it lives in `/usr/bin/Luka`. To remove it later, run
`sudo apt remove luka`.

### Linux: AppImage (any distro)

An AppImage is the whole app in one file; there's nothing to install.

1. Put it somewhere it will stay, such as `~/Applications` (make the folder if
   it isn't there). Keeping it out of Downloads means it won't get cleaned up
   by accident, and the path stays the same if you connect an AI app to it.
2. Make it runnable, then open it:

   ```bash
   mkdir -p ~/Applications
   mv ~/Downloads/Luka_*_amd64.AppImage ~/Applications/
   chmod +x ~/Applications/Luka_*_amd64.AppImage
   ~/Applications/Luka_*_amd64.AppImage
   ```

   Or right-click it, open **Properties → Permissions**, and tick
   **Allow executing file as program**.

The first time it runs, Luka adds itself to your app menu, with its icon, so
you can start it from there afterwards. If you move the AppImage, open it once
from its new place and the menu entry follows. If you'd rather have
[Gear Lever](https://flathub.org/apps/it.mijorus.gearlever) or
[AppImageLauncher](https://github.com/TheAssassin/AppImageLauncher) manage it,
Luka uses their menu entry instead of adding its own.

### Linux: USB access

To upload to a real board, your user has to be in the group that owns USB
ports (`dialout`, or `uucp` on Arch). When you aren't, Luka says so as soon as
the board is plugged in, and its **Allow** button adds you after asking for
your password. By hand, that is:

```bash
sudo usermod -aG dialout $USER
```

Either way, restart (or log out and back in) once afterwards.

## Get started

1. [Install Luka](#install) and open it.
2. Pick an example from the project menu at the top:
   **New from an example**.
3. Change a block and watch the virtual Arduino follow along.
4. To use a real board, plug it in with its USB cable, choose it in the device
   menu at the top right, and press **Upload**.

If Luka can't tell which board you have, pick it in **Settings → Board**.

## Use it with an AI app

Luka has a built-in [MCP](https://modelcontextprotocol.io) server that lets an AI
assistant like Claude work the app for you: write the blocks,
open examples, build the circuit, upload, and check what the board is doing.
Everything it does shows up on screen. Turn it on or off in
**Settings → AI agents**, where you can pick your AI app and copy the lines for it.

**Claude Code:**

```bash
claude mcp add --transport http luka http://127.0.0.1:7457/mcp
```

**Claude Desktop:** in Claude, open Settings → Developer → Edit Config, add the
lines below, then restart Claude. On Windows or Linux, use the path to
`Luka.exe` or to the Luka AppImage instead (`/usr/bin/Luka` for the `.deb`);
Settings in Luka shows the right one for your computer.

```json
{
  "mcpServers": {
    "luka": {
      "command": "/Applications/Luka.app/Contents/MacOS/Luka",
      "args": ["--mcp"]
    }
  }
}
```

**Codex:** run this once. The Codex app and IDE extension share the setting,
which lives in `~/.codex/config.toml`.

```bash
codex mcp add luka --url http://127.0.0.1:7457/mcp
```

**Cursor:** add this to `~/.cursor/mcp.json` in your home folder (make the
file if it isn't there), then restart Cursor.

```json
{
  "mcpServers": {
    "luka": {
      "url": "http://127.0.0.1:7457/mcp"
    }
  }
}
```

**VS Code (GitHub Copilot):** run **MCP: Open User Configuration** from the
Command Palette and add this to `mcp.json`.

```json
{
  "servers": {
    "luka": {
      "type": "http",
      "url": "http://127.0.0.1:7457/mcp"
    }
  }
}
```

**Gemini CLI:**

```bash
gemini mcp add --transport http luka http://127.0.0.1:7457/mcp
```

**Anything else:** give it `http://127.0.0.1:7457/mcp` as a Streamable HTTP
server. If it can only start programs, have it run Luka with `--mcp`, the way
Claude Desktop does above.

Only programs on your own computer can connect.

## Build it yourself

You'll need [Bun](https://bun.sh) and [Rust](https://rustup.rs) (on Windows
and Linux, also the [Tauri prerequisites](https://tauri.app/start/prerequisites/);
on Linux, add `libudev-dev` for the USB ports).

```bash
git clone https://github.com/dejan/luka.git
cd luka
bun install
bun run setup:arduino   # downloads the Arduino tools, once (~200 MB)
bun tauri dev           # runs the app
```

When Luka starts needing a new Arduino library, `bun run dev` (and so
`bun tauri dev`) installs it into the tools `setup:arduino` set up, so you
don't have to run that again.

`bun test` runs the tests and `bun tauri build` makes an installer for your
computer (the `.deb` on Linux; `bun run build:appimage` makes the AppImage).
On a Mac, `bun run reset` wipes Luka's settings, projects and caches (for both
the installed app and `bun tauri dev`) so the next launch is a first start.

The Build workflow signs and notarizes the Mac app when the Apple secrets are
set; [docs/macos-signing.md](docs/macos-signing.md) explains how to set them up.
With the updater key set as well, it signs the updates and publishes the
`latest.json` installed copies look for; see [docs/updates.md](docs/updates.md).

## Credits

Luka stands on the shoulders of these projects:

- [Blockly](https://github.com/google/blockly) for the blocks (Apache-2.0),
  including the images and sounds in `public/blockly-media`.
- [arduino-cli](https://github.com/arduino/arduino-cli) (GPL-3.0), which the
  installers bundle along with the
  [Arduino AVR core](https://github.com/arduino/ArduinoCore-avr) and its
  avr-gcc toolchain (GPL / LGPL), and the
  [Servo](https://github.com/arduino-libraries/Servo),
  [LiquidCrystal](https://github.com/arduino-libraries/LiquidCrystal),
  [IRremote](https://github.com/Arduino-IRremote/Arduino-IRremote) and
  [Adafruit NeoPixel](https://github.com/adafruit/Adafruit_NeoPixel) (LGPL-3.0) libraries.
- [avr8js](https://github.com/wokwi/avr8js) (MIT), the chip emulator behind
  the virtual Arduino.
- [three.js](https://threejs.org) (MIT) for the 3D view,
  [CodeMirror](https://codemirror.net) (MIT) for the C++ editor and
  [Tauri](https://tauri.app) (MIT / Apache-2.0) for the desktop app.

Each is used under its own license.

## License

Copyright © 2026 [Dejan Simic](https://github.com/dejan).

Luka is free software, licensed under the
[GNU Affero General Public License v3.0 or later](LICENSE). You may use,
study, share and change it, but if you distribute Luka or anything built from
it, or let people use a modified version over a network, you must release the
full source code under the same license.
