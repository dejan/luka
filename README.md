<p align="center">
  <img src="src-tauri/icons/128x128.png" width="96" alt="Luka icon">
</p>

<h1 align="center">Luka</h1>

<p align="center">
  Program an Arduino with blocks. Made for kids, and for anyone starting out.<br>
  <a href="https://github.com/dejan/luka/releases/tag/latest"><b>Download for macOS or Windows</b></a>
</p>

![Luka with the Traffic light example running on the virtual Arduino](docs/screenshots/readme/blocks-and-virtual-arduino.png)

Snap blocks together, watch them run on a virtual Arduino right next to them,
then send them to a real board with one click. No account, no internet, and
nothing else to install.

## Highlights

- **Coding with blocks.** Lights, buttons, knobs, sensors, servos, an LCD
  screen, an IR remote and sound, each with its own colourful blocks. Peek at
  the real Arduino code the blocks make at any time.
- **A virtual Arduino.** Try a program without any hardware. Build the circuit
  on a breadboard with LEDs, resistors, buttons, a servo, an LCD and more, or
  press **Assemble it for me** and let Luka wire it up. The program runs live
  and starts again as you change it. Press buttons, turn knobs and point the
  remote from the **Controls** tab.
- **2D and 3D.** See your circuit from above, or turn it into a 3D model of
  the board on your desk. Both can be edited.
- **One Upload button.** Plug in your board and Luka finds it: Uno, Mega,
  Leonardo, Nano and the common clones. Press Upload and you're done.
- **Grow into C++.** When blocks aren't enough, **Clone as C++ project** turns
  your blocks and circuit into a C++ sketch to keep going by hand. The editor
  completes Arduino functions and underlines mistakes, and the virtual Arduino
  runs your C++ for real, classes, timers and interrupts included.
- **Play music.** The **play melody** block plays a whole tune from text like
  `E E E2 E E E2 E G C D E4`, and can flash lights along with every note.
- **Ready-made examples.** Blink, Traffic light, Fade an LED, Button and LED,
  Knob turns servo, LCD counter, Remote control LED and more. Each opens with
  its circuit already built, so it runs straight away.
- **Let Claude help.** Claude Desktop or Claude Code can build programs and
  circuits in Luka while you watch.
- **Light and dark.** Your projects save themselves, so there's nothing to lose.

![The LCD counter example in 3D, in dark mode](docs/screenshots/readme/3d-dark.png)

![A C++ project running on the virtual Arduino](docs/screenshots/readme/cpp-project.png)

## Get started

1. Download Luka from the [latest release](https://github.com/dejan/luka/releases/tag/latest)
   (`.dmg` for Apple Silicon or Intel Macs, `.exe` for Windows) and install it.
2. Open it and pick an example from the project menu at the top:
   **New from an example**.
3. Change a block and watch the virtual Arduino follow along.
4. To use a real board, plug it in with its USB cable, choose it in the device
   menu at the top right, and press **Upload**.

If Luka can't tell which board you have, pick it in **Settings → Board**.

## Writing a melody

| Write | Means |
| --- | --- |
| `C D E F G A B` | a note, from middle C up |
| `R` | a rest |
| `F#`, `Bb` | sharp, flat |
| `C+`, `G-` | an octave up, an octave down |
| `E2`, `E/2` | how many beats the note lasts (1 if left out) |

Put notes apart with spaces, for example `C D E F G2 G2`.

## Use it with Claude

Luka lets an AI assistant like Claude work the app for you: write the blocks,
open examples, build the circuit, upload, and check what the board is doing.
Everything it does shows up on screen. Turn it on or off in
**Settings → AI agents**, where you'll also find the lines to copy.

**Claude Code:**

```bash
claude mcp add --transport http luka http://127.0.0.1:7457/mcp
```

**Claude Desktop:** in Claude, open Settings → Developer → Edit Config, add the
lines below, then restart Claude. On Windows, use the path to `Luka.exe`
instead; Settings in Luka shows the right one for your computer.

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

Only programs on your own computer can connect.

## Build it yourself

You'll need [Bun](https://bun.sh) and [Rust](https://rustup.rs) (on Windows,
also the [Tauri prerequisites](https://tauri.app/start/prerequisites/)).

```bash
git clone https://github.com/dejan/luka.git
cd luka
bun install
bun run setup:arduino   # downloads the Arduino tools, once (~200 MB)
bun tauri dev           # runs the app
```

`bun test` runs the tests and `bun tauri build` makes an installer for your
computer.

## License

Luka is free software, licensed under the
[GNU Affero General Public License v3.0 or later](LICENSE). You may use,
study, share and change it, but if you distribute Luka or anything built from
it, or let people use a modified version over a network, you must release the
full source code under the same license.
