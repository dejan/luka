/**
 * The 3D picture of the simulator: an Arduino Uno, a breadboard and the parts
 * the program uses, drawn with three.js. Sizes are in centimetres.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { SimSnapshot } from './board';
import type { LedColor, Part } from './parts';

const PITCH = 0.254; // 0.1 inch, the spacing of header pins and breadboard holes
const BOARD_W = 6.86;
const BOARD_D = 5.34;
const PCB_T = 0.16;
const HEADER_H = 0.85;
const BB_X = 8.2; // breadboard starts here
const BB_D = 5.5;
const BB_H = 0.85;
const SLOT = 1.7; // breadboard space per part

export type SceneCallbacks = {
  /** A breadboard button was pushed or let go. */
  onPress: (pin: number, down: boolean) => void;
  /** A knob was turned (value 0–1023). */
  onTurn: (pin: number, value: number) => void;
  /** Current value of an analog pin, to start a knob drag from. */
  getAnalog: (pin: number) => number;
};

const LED_RGB: Record<LedColor, number> = {
  red: 0xff2a2a,
  yellow: 0xffc21a,
  green: 0x22e05a,
  blue: 0x2a7bff,
  white: 0xf4f6ff,
};
const WIRE_COLORS = [0xf97316, 0x22c55e, 0x3b82f6, 0xeab308, 0xa855f7, 0x06b6d4, 0xec4899, 0x84cc16];

// ── Where the Uno's header pins are (x along the board, z across) ─────
const digitalPinX = (pin: number) => (pin <= 7 ? 6.35 - pin * PITCH : 6.35 - 7 * PITCH - 0.406 - (pin - 8) * PITCH);
const analogPinX = (ch: number) => 5.08 + ch * PITCH;
const DIGITAL_Z = 0.25;
const POWER_Z = BOARD_D - 0.25;
const POWER_X = { GND: 4.32, '5V': 3.81 };
/** Top of the header socket for a pin, where a jumper wire goes in. */
function headerHole(pin: number, analogOffset = 14): THREE.Vector3 {
  if (pin >= analogOffset) return new THREE.Vector3(analogPinX(pin - analogOffset), PCB_T + HEADER_H, POWER_Z);
  return new THREE.Vector3(digitalPinX(pin), PCB_T + HEADER_H, DIGITAL_Z);
}

// ── Little helpers ───────────────────────────────────────────────────
function mat(color: number, extra: THREE.MeshStandardMaterialParameters = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.05, ...extra });
}
function box(w: number, h: number, d: number, material: THREE.Material) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}
function cyl(r: number, h: number, material: THREE.Material, segments = 24) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, segments), material);
  m.castShadow = true;
  return m;
}
function canvasTexture(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext('2d')!);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}
/** A flat text label that always faces the camera. */
function label(text: string, scale = 0.42) {
  const tex = canvasTexture(256, 96, (ctx) => {
    ctx.fillStyle = 'rgba(15,23,42,0.82)';
    ctx.beginPath();
    ctx.roundRect(4, 14, 248, 68, 34);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 44px Nunito Variable, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 128, 50);
  });
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  sprite.scale.set(scale * 2.67, scale, 1);
  sprite.renderOrder = 10;
  return sprite;
}
/** A jumper wire that arcs from a to b. */
function wire(a: THREE.Vector3, b: THREE.Vector3, color: number, lift = 1.4) {
  const mid = a.clone().lerp(b, 0.5);
  mid.y = Math.max(a.y, b.y) + lift;
  const curve = new THREE.CatmullRomCurve3([
    a.clone().add(new THREE.Vector3(0, -0.3, 0)),
    a.clone().add(new THREE.Vector3(0, 0.35, 0)),
    mid,
    b.clone().add(new THREE.Vector3(0, 0.35, 0)),
    b.clone().add(new THREE.Vector3(0, -0.2, 0)),
  ]);
  const m = new THREE.Mesh(new THREE.TubeGeometry(curve, 64, 0.045, 8, false), mat(color, { roughness: 0.4 }));
  m.castShadow = true;
  return m;
}

/** A short, flat jumper that hugs the breadboard. */
function jumper(a: THREE.Vector3, b: THREE.Vector3, color: number) {
  const up = new THREE.Vector3(0, 0.12, 0);
  const path = new THREE.CurvePath<THREE.Vector3>();
  path.add(new THREE.LineCurve3(a.clone().sub(up), a.clone().add(up)));
  path.add(new THREE.LineCurve3(a.clone().add(up), b.clone().add(up)));
  path.add(new THREE.LineCurve3(b.clone().add(up), b.clone().sub(up)));
  const m = new THREE.Mesh(new THREE.TubeGeometry(path, 24, 0.04, 6, false), mat(color, { roughness: 0.4 }));
  m.castShadow = true;
  return m;
}

/** A soft glow that sits around a lit LED. */
let glowTexture: THREE.Texture | null = null;
function glowSprite(color: number) {
  glowTexture ??= canvasTexture(128, 128, (ctx) => {
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.25, 'rgba(255,255,255,0.55)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  });
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: glowTexture, color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  sprite.scale.set(1.6, 1.6, 1);
  return sprite;
}

// ── The Arduino Uno ───────────────────────────────────────────────────
function pcbTexture() {
  const S = 140; // pixels per cm
  return canvasTexture(Math.round(BOARD_W * S), Math.round(BOARD_D * S), (ctx) => {
    ctx.fillStyle = '#00838a';
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    // faint copper traces
    ctx.strokeStyle = 'rgba(0,70,80,0.55)';
    ctx.lineWidth = 6;
    for (let i = 0; i < 14; i++) {
      ctx.beginPath();
      ctx.moveTo(digitalPinX(i) * S, DIGITAL_Z * S + 30);
      ctx.lineTo(digitalPinX(i) * S, 2.6 * S - i * 6);
      ctx.lineTo(3.8 * S, 3.3 * S + i * 5);
      ctx.stroke();
    }
    ctx.fillStyle = '#e8f6f6';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 34px Nunito Variable, system-ui, sans-serif';
    ctx.save();
    for (let i = 0; i < 14; i++) {
      ctx.save();
      ctx.translate(digitalPinX(i) * S, 0.72 * S);
      ctx.rotate(-Math.PI / 2);
      ctx.fillText((i === 3 || i === 5 || i === 6 || i === 9 || i === 10 || i === 11 ? '~' : '') + i, 0, 0);
      ctx.restore();
    }
    ctx.restore();
    ctx.font = 'bold 30px Nunito Variable, system-ui, sans-serif';
    ctx.fillText('DIGITAL (PWM ~)', 4.1 * S, 1.12 * S);
    for (let c = 0; c < 6; c++) {
      ctx.save();
      ctx.translate(analogPinX(c) * S, (BOARD_D - 0.68) * S);
      ctx.rotate(-Math.PI / 2);
      ctx.fillText('A' + c, 0, 0);
      ctx.restore();
    }
    ctx.fillText('ANALOG IN', 5.72 * S, (BOARD_D - 1.1) * S);
    const power = ['', 'IOREF', 'RESET', '3.3V', '5V', 'GND', 'GND', 'VIN'];
    power.forEach((t, i) => {
      ctx.save();
      ctx.translate((2.79 + i * PITCH) * S, (BOARD_D - 0.72) * S);
      ctx.rotate(-Math.PI / 2);
      ctx.font = 'bold 22px Nunito Variable, system-ui, sans-serif';
      ctx.fillText(t, 0, 0);
      ctx.restore();
    });
    ctx.save();
    ctx.translate((digitalPinX(13) - PITCH) * S, 0.72 * S);
    ctx.rotate(-Math.PI / 2);
    ctx.font = 'bold 22px Nunito Variable, system-ui, sans-serif';
    ctx.fillText('GND', 0, 0);
    ctx.restore();
    ctx.font = '900 96px Nunito Variable, system-ui, sans-serif';
    ctx.fillText('UNO', 2.55 * S, 2.45 * S);
    ctx.font = 'bold 28px Nunito Variable, system-ui, sans-serif';
    ctx.fillText('L', 1.9 * S, 1.35 * S);
    ctx.fillText('TX', 1.9 * S, 1.62 * S);
    ctx.fillText('RX', 1.9 * S, 1.89 * S);
    ctx.fillText('ON', 6.2 * S, 2.25 * S);
    // mounting holes
    ctx.fillStyle = '#d9d9d9';
    for (const [x, z] of [[1.4, 0.25], [6.6, 1.5], [6.6, 4.3], [1.5, 5.1]]) {
      ctx.beginPath();
      ctx.arc(x * S, z * S, 0.17 * S, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

function headerStrip(count: number) {
  const g = new THREE.Group();
  const body = box(count * PITCH, HEADER_H, PITCH, mat(0x111111, { roughness: 0.8 }));
  body.position.y = HEADER_H / 2;
  g.add(body);
  const holeMat = new THREE.MeshBasicMaterial({ color: 0x000000 });
  for (let i = 0; i < count; i++) {
    const hole = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.1), holeMat);
    hole.rotation.x = -Math.PI / 2;
    hole.position.set((i - (count - 1) / 2) * PITCH, HEADER_H + 0.002, 0);
    g.add(hole);
  }
  return g;
}

type BoardLeds = { L: THREE.Mesh; TX: THREE.Mesh; RX: THREE.Mesh; ON: THREE.Mesh };

function buildUno(): { group: THREE.Group; leds: BoardLeds } {
  const g = new THREE.Group();
  const pcbMats = [
    mat(0x006d73), mat(0x006d73),
    new THREE.MeshStandardMaterial({ map: pcbTexture(), roughness: 0.55 }),
    mat(0x005358), mat(0x006d73), mat(0x006d73),
  ];
  const pcb = new THREE.Mesh(new THREE.BoxGeometry(BOARD_W, PCB_T, BOARD_D), pcbMats);
  pcb.position.set(BOARD_W / 2, PCB_T / 2, BOARD_D / 2);
  pcb.receiveShadow = true;
  pcb.castShadow = true;
  g.add(pcb);

  const top = PCB_T;
  const place = (obj: THREE.Object3D, x: number, z: number, y = 0) => {
    obj.position.set(x, top + y, z);
    g.add(obj);
    return obj;
  };

  // Headers: two digital strips on the far edge, power and analog on the near edge.
  place(headerStrip(10), (digitalPinX(8) + digitalPinX(8) - 9 * PITCH) / 2, DIGITAL_Z);
  place(headerStrip(8), (digitalPinX(0) + digitalPinX(7)) / 2, DIGITAL_Z);
  place(headerStrip(8), 2.79 + 3.5 * PITCH, POWER_Z);
  place(headerStrip(6), analogPinX(0) + 2.5 * PITCH, POWER_Z);

  // USB-B socket and DC barrel jack hanging over the left edge.
  const metal = mat(0xc9ced6, { metalness: 0.85, roughness: 0.3 });
  const usb = box(1.6, 1.1, 1.2, metal);
  place(usb, 0.45, 1.55, 0.55);
  const usbHole = box(0.02, 0.6, 0.75, mat(0x222222));
  place(usbHole, -0.36, 1.55, 0.55);
  const jack = box(1.4, 1.1, 0.9, mat(0x1a1a1a, { roughness: 0.5 }));
  place(jack, 0.5, 4.3, 0.55);
  const jackHole = cyl(0.25, 0.04, mat(0x444444));
  jackHole.rotation.z = Math.PI / 2;
  place(jackHole, -0.21, 4.3, 0.55);

  // ATmega328P in its socket.
  const socket = box(3.65, 0.12, 0.85, mat(0x1d1d1d));
  place(socket, 4.15, 3.85, 0.06);
  const chip = box(3.5, 0.32, 0.72, mat(0x222222, { roughness: 0.45 }));
  place(chip, 4.15, 3.85, 0.28);
  const chipTex = canvasTexture(512, 104, (ctx) => {
    ctx.fillStyle = '#222';
    ctx.fillRect(0, 0, 512, 104);
    ctx.fillStyle = '#aaa';
    ctx.font = 'bold 30px JetBrains Mono Variable, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('ATMEGA328P-PU', 256, 62);
    ctx.beginPath();
    ctx.arc(20, 52, 14, -Math.PI / 2, Math.PI / 2, true);
    ctx.fillStyle = '#111';
    ctx.fill();
  });
  const chipTop = new THREE.Mesh(new THREE.PlaneGeometry(3.5, 0.72), new THREE.MeshStandardMaterial({ map: chipTex }));
  chipTop.rotation.x = -Math.PI / 2;
  place(chipTop, 4.15, 3.85, 0.441);
  const pinMat = mat(0xd0d0d0, { metalness: 0.9, roughness: 0.3 });
  for (let i = 0; i < 14; i++) {
    for (const side of [-1, 1]) {
      const leg = box(0.06, 0.18, 0.1, pinMat);
      place(leg, 4.15 - 1.65 + i * PITCH, 3.85 + side * 0.4, 0.18);
    }
  }

  // Crystal, capacitors, the USB chip and the reset button.
  place(box(0.95, 0.3, 0.4, metal), 3.0, 2.95, 0.15);
  const cap = mat(0x1c1c1c);
  place(cyl(0.3, 0.6, cap), 1.45, 3.4, 0.3);
  place(cyl(0.3, 0.6, cap), 2.15, 3.4, 0.3);
  place(box(0.7, 0.12, 0.7, mat(0x202020)), 2.75, 1.4, 0.06);
  place(box(0.6, 0.28, 0.6, metal), 0.75, 0.55, 0.14);
  const resetBtn = cyl(0.18, 0.18, mat(0xd63a3a));
  place(resetBtn, 0.75, 0.55, 0.36);

  // Board LEDs: L on pin 13, TX and RX, and the green ON light.
  const led = (color: number) => {
    const m = box(0.18, 0.1, 0.1, new THREE.MeshStandardMaterial({ color: 0x777777, emissive: color, emissiveIntensity: 0 }));
    m.userData.color = color;
    return m;
  };
  const leds: BoardLeds = { L: led(0xffa526), TX: led(0xffa526), RX: led(0xffa526), ON: led(0x2bff5a) };
  place(leds.L, 2.2, 1.35, 0.05);
  place(leds.TX, 2.2, 1.62, 0.05);
  place(leds.RX, 2.2, 1.89, 0.05);
  place(leds.ON, 5.85, 2.25, 0.05);
  return { group: g, leds };
}

// ── The breadboard ────────────────────────────────────────────────────
function buildBreadboard(width: number) {
  const S = 90;
  const tex = canvasTexture(Math.round(width * S), Math.round(BB_D * S), (ctx) => {
    const W = ctx.canvas.width;
    ctx.fillStyle = '#f4f1ea';
    ctx.fillRect(0, 0, W, ctx.canvas.height);
    const hole = (x: number, z: number) => {
      ctx.fillStyle = '#3b3b3b';
      ctx.fillRect(x * S - 4, z * S - 4, 8, 8);
    };
    const cols = Math.floor((width - 0.6) / PITCH);
    // power rails, top and bottom, with red (+) and blue (−) lines
    for (const [z0, flip] of [[0.35, false], [BB_D - 0.6, true]] as const) {
      ctx.fillStyle = flip ? '#3b6fe0' : '#e03b3b';
      ctx.fillRect(0.3 * S, (z0 - 0.17) * S, W - 0.6 * S, 3);
      ctx.fillStyle = flip ? '#e03b3b' : '#3b6fe0';
      ctx.fillRect(0.3 * S, (z0 + PITCH + 0.17) * S, W - 0.6 * S, 3);
      for (let c = 0; c < cols; c++) {
        if (c % 6 === 5) continue;
        hole(0.4 + c * PITCH, z0);
        hole(0.4 + c * PITCH, z0 + PITCH);
      }
    }
    // the two blocks of five-hole columns, with the gap in the middle
    for (let c = 0; c < cols; c++) {
      for (let r = 0; r < 5; r++) {
        hole(0.4 + c * PITCH, 1.25 + r * PITCH);
        hole(0.4 + c * PITCH, 3.0 + r * PITCH);
      }
    }
    ctx.fillStyle = '#e2ddd2';
    ctx.fillRect(0, 2.55 * S, W, 0.22 * S);
  });
  const mats = [mat(0xe9e5dc), mat(0xe9e5dc), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8 }), mat(0xd9d4c8), mat(0xe9e5dc), mat(0xe9e5dc)];
  const bb = new THREE.Mesh(new THREE.BoxGeometry(width, BB_H, BB_D), mats);
  bb.position.set(BB_X + width / 2, BB_H / 2, BB_D / 2);
  bb.receiveShadow = true;
  bb.castShadow = true;
  return bb;
}
const RAIL_PLUS_Z = 0.35; // top rail (+) row
const RAIL_GND_Z = 0.35 + PITCH;
const RAIL_GND_BOTTOM_Z = BB_D - 0.6; // the bottom rail has (−) on its upper row

// ── Parts ─────────────────────────────────────────────────────────────
type Built = {
  group: THREE.Group;
  /** Where the signal wire plugs in, in world space. */
  signal: THREE.Vector3;
  /** Where its ground jumper plugs in, if it has one on the breadboard. */
  ground?: THREE.Vector3;
  /** Called every frame with the board state. */
  update?: (s: SimSnapshot, t: number) => void;
};

function buildLed(part: Extract<Part, { kind: 'led' }>, x: number): Built {
  const g = new THREE.Group();
  const color = LED_RGB[part.color];
  const lens = new THREE.MeshPhysicalMaterial({
    color,
    emissive: color,
    emissiveIntensity: 0,
    transparent: true,
    opacity: 0.78,
    roughness: 0.15,
    transmission: 0.2,
  });
  const body = cyl(0.25, 0.5, lens);
  body.position.y = 0.95;
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.25, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), lens);
  dome.position.y = 1.2;
  const rim = cyl(0.29, 0.08, lens);
  rim.position.y = 0.72;
  const legMat = mat(0xcfd3d8, { metalness: 0.9, roughness: 0.3 });
  const legA = box(0.04, 0.7, 0.04, legMat);
  legA.position.set(-PITCH / 2, 0.35, 0);
  const legB = box(0.04, 0.55, 0.04, legMat);
  legB.position.set(PITCH / 2, 0.3, 0);
  // a 220 Ω resistor from the LED to the signal column
  const resistor = new THREE.Group();
  const rBody = cyl(0.09, 0.5, mat(0xd8c49a), 16);
  rBody.rotation.x = Math.PI / 2;
  resistor.add(rBody);
  [0xff0000, 0xff0000, 0x8b4513, 0xd4af37].forEach((c, i) => {
    const band = cyl(0.095, 0.05, mat(c), 16);
    band.rotation.x = Math.PI / 2;
    band.position.z = -0.16 + i * 0.1 + (i === 3 ? 0.04 : 0);
    resistor.add(band);
  });
  resistor.position.set(-PITCH / 2, 0.12, 0.62);
  const glow = new THREE.PointLight(color, 0, 4, 2);
  glow.position.y = 1.3;
  const halo = glowSprite(color);
  halo.position.y = 1.05;
  g.add(body, dome, rim, legA, legB, resistor, glow, halo);
  g.position.set(x, BB_H, 2.3);
  const level = { v: 0 };
  return {
    group: g,
    signal: new THREE.Vector3(x - PITCH / 2, BB_H, 1.25 + PITCH),
    ground: new THREE.Vector3(x + PITCH / 2, BB_H, 1.25),
    update: (s) => {
      const target = (s.levels[part.pin] ?? 0) / 255;
      level.v += (target - level.v) * 0.5; // a hint of softness, like a real LED
      lens.emissiveIntensity = level.v * 2.2;
      lens.opacity = 0.7 + level.v * 0.3;
      glow.intensity = level.v * 2.5;
      (halo.material as THREE.SpriteMaterial).opacity = level.v * 0.9;
    },
  };
}

function buildButton(part: Extract<Part, { kind: 'button' }>, x: number): Built {
  const g = new THREE.Group();
  const base = box(0.62, 0.35, 0.62, mat(0x2b2b2b));
  base.position.y = 0.18;
  const plate = box(0.62, 0.04, 0.62, mat(0xbfc4ca, { metalness: 0.8, roughness: 0.35 }));
  plate.position.y = 0.37;
  const cap = cyl(0.2, 0.28, mat(part.pullup ? 0x2f6fd8 : 0xd8432f, { roughness: 0.4 }));
  cap.position.y = 0.5;
  cap.userData.button = part.pin;
  base.userData.button = part.pin;
  // A big invisible target so little fingers can hit it.
  const hit = new THREE.Mesh(new THREE.BoxGeometry(1.0, 1.0, 1.0), new THREE.MeshBasicMaterial({ visible: false }));
  hit.position.y = 0.4;
  hit.userData.button = part.pin;
  g.add(base, plate, cap, hit);
  g.position.set(x, BB_H, 2.66);
  return {
    group: g,
    signal: new THREE.Vector3(x - PITCH, BB_H, 1.25 + PITCH * 2),
    ground: new THREE.Vector3(x + PITCH, BB_H, 1.25 + PITCH),
    update: (s) => {
      cap.position.y = s.pressed.has(part.pin) ? 0.4 : 0.5;
    },
  };
}

function buildSensor(part: Extract<Part, { kind: 'sensor' }>, x: number): Built {
  const g = new THREE.Group();
  let update: Built['update'];
  if (part.sensor === 'POT') {
    const body = box(0.95, 0.5, 0.95, mat(0x2c5fd6));
    body.position.y = 0.25;
    const knob = new THREE.Group();
    const shaft = cyl(0.3, 0.45, mat(0xf3f3f3, { roughness: 0.4 }));
    const notch = box(0.08, 0.06, 0.3, mat(0x333333));
    notch.position.set(0, 0.24, -0.15);
    knob.add(shaft, notch);
    knob.position.y = 0.72;
    for (const o of [body, shaft, notch]) o.userData.knob = part.pin;
    const hit = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.2, 1.2), new THREE.MeshBasicMaterial({ visible: false }));
    hit.position.y = 0.5;
    hit.userData.knob = part.pin;
    g.add(body, knob, hit);
    update = (s) => {
      const v = s.analog.get(part.pin) ?? 0;
      knob.rotation.y = -((v / 1023) * 270 - 135) * (Math.PI / 180);
    };
  } else if (part.sensor === 'LIGHT') {
    const disc = cyl(0.26, 0.12, mat(0xd94f2b, { roughness: 0.3 }));
    disc.position.y = 0.75;
    const face = new THREE.Mesh(
      new THREE.CircleGeometry(0.24, 24),
      new THREE.MeshStandardMaterial({
        map: canvasTexture(128, 128, (ctx) => {
          ctx.fillStyle = '#e8d9b0';
          ctx.fillRect(0, 0, 128, 128);
          ctx.strokeStyle = '#b4441f';
          ctx.lineWidth = 9;
          ctx.beginPath();
          for (let i = 0; i < 7; i++) {
            const y = 20 + i * 15;
            ctx.moveTo(i % 2 ? 30 : 98, y);
            ctx.lineTo(i % 2 ? 98 : 30, y);
          }
          ctx.stroke();
        }),
      }),
    );
    face.rotation.x = -Math.PI / 2;
    face.position.y = 0.815;
    const legMat = mat(0xcfd3d8, { metalness: 0.9 });
    for (const dx of [-PITCH / 2, PITCH / 2]) {
      const leg = box(0.04, 0.7, 0.04, legMat);
      leg.position.set(dx, 0.35, 0);
      g.add(leg);
    }
    g.add(disc, face);
    update = (s) => {
      const v = (s.analog.get(part.pin) ?? 0) / 1023;
      (disc.material as THREE.MeshStandardMaterial).emissive.setRGB(v * 0.35, v * 0.2, 0);
    };
  } else {
    // TMP36: a little black half-cylinder with three legs
    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.24, 0.5, 24, 1, false, 0, Math.PI),
      mat(0x1d1d1d),
    );
    body.rotation.y = Math.PI / 2;
    body.position.y = 0.8;
    body.castShadow = true;
    const flat = box(0.48, 0.5, 0.01, mat(0x1d1d1d));
    flat.position.set(0, 0.8, 0);
    const legMat = mat(0xcfd3d8, { metalness: 0.9 });
    for (const dx of [-PITCH, 0, PITCH]) {
      const leg = box(0.04, 0.6, 0.04, legMat);
      leg.position.set(dx, 0.3, 0);
      g.add(leg);
    }
    g.add(body, flat);
  }
  g.position.set(x, BB_H, 3.0 + PITCH * 2);
  const tag = label(part.label, 0.34);
  tag.position.set(0, 1.55, 0);
  g.add(tag);
  return { group: g, signal: new THREE.Vector3(x, BB_H, 3.0 + PITCH * 4), ground: new THREE.Vector3(x + PITCH, BB_H, 3.0), update };
}

function buildBuzzer(part: Extract<Part, { kind: 'buzzer' }>, x: number): Built {
  const g = new THREE.Group();
  const body = cyl(0.6, 0.45, mat(0x161616, { roughness: 0.5 }), 32);
  body.position.y = 0.45;
  const hole = cyl(0.12, 0.02, mat(0x000000));
  hole.position.y = 0.68;
  const rings = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.5 + i * 0.28, 0.025, 8, 48),
      new THREE.MeshBasicMaterial({ color: 0xcf63cf, transparent: true, opacity: 0 }),
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.75 + i * 0.12;
    rings.add(ring);
  }
  g.add(body, hole, rings);
  g.position.set(x, BB_H, 2.3);
  return {
    group: g,
    signal: new THREE.Vector3(x - PITCH * 2, BB_H, 1.25 + PITCH),
    ground: new THREE.Vector3(x + PITCH * 2, BB_H, 1.25),
    update: (s, t) => {
      const on = s.tone?.pin === part.pin;
      const wobble = on ? 1 + Math.sin(t * 0.06) * 0.03 : 1;
      body.scale.set(wobble, 1, wobble);
      rings.children.forEach((r, i) => {
        const m = (r as THREE.Mesh).material as THREE.MeshBasicMaterial;
        m.opacity = on ? 0.35 + 0.35 * Math.sin(t * 0.012 - i * 1.2) : 0;
      });
    },
  };
}

function buildIr(x: number): Built {
  const g = new THREE.Group();
  const pcb = box(0.75, 0.06, 1.0, mat(0x1b3d9a));
  pcb.rotation.x = -Math.PI / 2;
  pcb.position.set(0, 0.85, -0.1);
  const eye = new THREE.Group();
  const block = box(0.5, 0.5, 0.25, mat(0x101010, { roughness: 0.35 }));
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.18, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), mat(0x151515, { roughness: 0.2 }));
  dome.rotation.x = Math.PI / 2;
  dome.position.z = 0.12;
  eye.add(block, dome);
  eye.position.set(0, 0.95, 0.15);
  const flash = new THREE.Mesh(
    new THREE.SphereGeometry(0.06, 12, 8),
    new THREE.MeshStandardMaterial({ color: 0x550000, emissive: 0xff2020, emissiveIntensity: 0 }),
  );
  flash.position.set(0.25, 0.55, 0.0);
  const legMat = mat(0xcfd3d8, { metalness: 0.9 });
  for (const dx of [-PITCH, 0, PITCH]) {
    const leg = box(0.04, 0.4, 0.04, legMat);
    leg.position.set(dx, 0.2, -0.1);
    g.add(leg);
  }
  g.add(pcb, eye, flash);
  g.position.set(x, BB_H, 3.6);
  let lastFlash = -1;
  let flashUntil = 0;
  return {
    group: g,
    signal: new THREE.Vector3(x - PITCH, BB_H, 3.0 + PITCH * 4),
    ground: new THREE.Vector3(x + PITCH, BB_H, 3.0),
    update: (s, t) => {
      if (lastFlash !== s.irFlash) {
        if (lastFlash !== -1) flashUntil = t + 250;
        lastFlash = s.irFlash;
      }
      (flash.material as THREE.MeshStandardMaterial).emissiveIntensity = t < flashUntil ? 3 : 0;
    },
  };
}

function buildServo(part: Extract<Part, { kind: 'servo' }>, x: number, z: number): Built {
  const g = new THREE.Group();
  const blue = mat(0x1f5fd1, { roughness: 0.45 });
  const body = box(2.3, 2.2, 1.2, blue);
  body.position.y = 1.1;
  const ears = box(3.2, 0.15, 1.2, blue);
  ears.position.y = 1.6;
  const top = cyl(0.55, 0.3, blue);
  top.position.set(-0.55, 2.35, 0);
  const shaft = cyl(0.2, 0.2, mat(0xf2f2f2));
  shaft.position.set(-0.55, 2.55, 0);
  const horn = new THREE.Group();
  const arm = box(2.0, 0.1, 0.35, mat(0xf7f7f7, { roughness: 0.4 }));
  arm.position.x = 0.7;
  const hub = cyl(0.3, 0.12, mat(0xf7f7f7));
  horn.add(arm, hub);
  horn.position.set(-0.55, 2.7, 0);
  const sticker = new THREE.Mesh(
    new THREE.PlaneGeometry(2.0, 1.0),
    new THREE.MeshStandardMaterial({
      map: canvasTexture(256, 128, (ctx) => {
        ctx.fillStyle = '#1f5fd1';
        ctx.fillRect(0, 0, 256, 128);
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 40px Nunito Variable, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('SERVO', 128, 60);
        ctx.font = 'bold 26px Nunito Variable, system-ui, sans-serif';
        ctx.fillText('SG90', 128, 100);
      }),
    }),
  );
  sticker.position.set(0, 1.0, 0.601);
  g.add(body, ears, top, shaft, horn, sticker);
  g.position.set(x, 0, z);
  const angle = { v: 90 };
  return {
    group: g,
    signal: new THREE.Vector3(x + 1.15, 0.6, z - 0.6),
    update: (s) => {
      const target = s.servos.get(part.pin) ?? 90;
      // A real servo swings over, it doesn't jump: about 0.1 s per 60°.
      const step = 10;
      angle.v += Math.max(-step, Math.min(step, target - angle.v));
      horn.rotation.y = (angle.v - 90) * (Math.PI / 180);
    },
  };
}

const LCD_W = 8.0;
const LCD_H = 3.6;
function buildLcd(x: number): Built {
  const g = new THREE.Group();
  const pcb = box(LCD_W, LCD_H, 0.16, mat(0x1e7a3a));
  const bezel = box(7.1, 2.4, 0.5, mat(0x111111));
  bezel.position.z = 0.3;
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const screen = new THREE.Mesh(
    new THREE.PlaneGeometry(6.4, 1.6),
    new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.55 }),
  );
  screen.position.z = 0.556;
  const pinMat = mat(0xd4af37, { metalness: 0.9, roughness: 0.3 });
  for (let i = 0; i < 16; i++) {
    const pad = box(0.14, 0.14, 0.02, pinMat);
    pad.position.set(-LCD_W / 2 + 0.6 + i * PITCH, LCD_H / 2 - 0.25, 0.09);
    g.add(pad);
  }
  g.add(pcb, bezel, screen);
  // Stand it up behind the breadboard, leaning back a little.
  g.position.set(x, LCD_H / 2 + 0.25, -1.4);
  g.rotation.x = -0.28;
  const legs = box(LCD_W * 0.6, 0.5, 0.6, mat(0x9aa3ad));
  legs.position.set(0, -LCD_H / 2 - 0.05, -0.2);
  g.add(legs);

  let last = '';
  const draw = (rows: [string, string], cursorCol: number, cursorRow: number, blink: boolean) => {
    const key = rows.join('|') + cursorCol + cursorRow + blink;
    if (key === last) return;
    last = key;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#2b55d9';
    ctx.fillRect(0, 0, 1024, 256);
    const cw = 1024 / 16;
    const ch = 256 / 2;
    for (let r = 0; r < 2; r++) {
      for (let c = 0; c < 16; c++) {
        const x0 = c * cw + 3;
        const y0 = r * ch + 8;
        ctx.fillStyle = 'rgba(255,255,255,0.06)';
        ctx.fillRect(x0, y0, cw - 6, ch - 16);
        const char = rows[r][c];
        if (char && char !== ' ') {
          ctx.fillStyle = '#eef3ff';
          ctx.font = `bold ${Math.round(ch * 0.72)}px JetBrains Mono Variable, ui-monospace, monospace`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(char, x0 + (cw - 6) / 2, y0 + (ch - 16) / 2 + 4);
        }
      }
    }
    if (blink && cursorCol < 16) {
      ctx.fillStyle = 'rgba(238,243,255,0.8)';
      ctx.fillRect(cursorCol * cw + 6, cursorRow * ch + ch - 22, cw - 12, 6);
    }
    tex.needsUpdate = true;
  };
  draw([' '.repeat(16), ' '.repeat(16)], 0, 0, false);
  const pinsAt = new THREE.Vector3(-LCD_W / 2 + 0.6 + 8 * PITCH, LCD_H / 2 - 0.25, 0.1);
  g.updateMatrixWorld(true);
  return {
    group: g,
    signal: g.localToWorld(pinsAt.clone()),
    update: (s, t) => draw(s.lcd.rows, s.lcd.col, s.lcd.row, Math.floor(t / 500) % 2 === 0),
  };
}

// ── The whole scene ───────────────────────────────────────────────────
export class SimScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(38, 1, 0.1, 400);
  private controls: OrbitControls;
  private desk: THREE.Mesh;
  private boardLeds: BoardLeds;
  private partsGroup = new THREE.Group();
  private updates: NonNullable<Built['update']>[] = [];
  private snapshot: SimSnapshot | null = null;
  private frame = 0;
  private resize: ResizeObserver;
  private raycaster = new THREE.Raycaster();
  private drag: { kind: 'button'; pin: number } | { kind: 'knob'; pin: number; startY: number; startValue: number } | null = null;
  private bounds = new THREE.Box3();
  /** Once the user turns the camera, resizing the panel leaves it alone. */
  private userMoved = false;

  constructor(
    private host: HTMLElement,
    private callbacks: SceneCallbacks,
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.touchAction = 'none';
    host.appendChild(this.renderer.domElement);

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8090a0, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 2.2);
    sun.position.set(-6, 18, 12);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.left = -20;
    sc.right = 20;
    sc.top = 20;
    sc.bottom = -20;
    sun.shadow.bias = -0.0005;
    sun.shadow.radius = 4;
    this.scene.add(sun);

    this.desk = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), mat(0xdfe5ee, { roughness: 0.95 }));
    this.desk.rotation.x = -Math.PI / 2;
    this.desk.position.y = -0.001;
    this.desk.receiveShadow = true;
    this.scene.add(this.desk);

    const uno = buildUno();
    this.boardLeds = uno.leds;
    this.scene.add(uno.group);
    this.scene.add(this.partsGroup);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.05;
    this.controls.minDistance = 4;
    this.controls.maxDistance = 80;
    this.controls.addEventListener('start', () => (this.userMoved = true));

    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', this.onPointerDown);
    el.addEventListener('pointermove', this.onPointerMove);
    el.addEventListener('pointerup', this.onPointerUp);
    el.addEventListener('pointercancel', this.onPointerUp);

    this.resize = new ResizeObserver(() => this.fitSize());
    this.resize.observe(host);
    this.fitSize();
    this.setParts([]);
    this.resetView();
    this.loop();
  }

  setDark(dark: boolean) {
    this.scene.background = new THREE.Color(dark ? 0x1a2030 : 0xeef2f7);
    (this.desk.material as THREE.MeshStandardMaterial).color.set(dark ? 0x262e40 : 0xdfe5ee);
  }

  update(snapshot: SimSnapshot) {
    this.snapshot = snapshot;
  }

  /** Lays out the breadboard, the parts and their wires. */
  setParts(parts: Part[]) {
    this.disposeGroup(this.partsGroup);
    this.updates = [];
    const g = this.partsGroup;

    const onBreadboard = parts.filter((p) => p.kind !== 'servo' && p.kind !== 'lcd');
    const servos = parts.filter((p) => p.kind === 'servo');
    const lcd = parts.find((p) => p.kind === 'lcd');
    const width = Math.max(8.2, onBreadboard.length * SLOT + 1.4, lcd ? LCD_W + 1 : 0, servos.length * 4);
    g.add(buildBreadboard(width));

    const wires: THREE.Object3D[] = [];
    let colorIndex = 0;
    const nextColor = () => WIRE_COLORS[colorIndex++ % WIRE_COLORS.length];
    const add = (built: Built, pin: number | null, tag?: string, tagHeight = 2.1) => {
      g.add(built.group);
      if (built.update) this.updates.push(built.update);
      if (pin !== null) {
        wires.push(wire(headerHole(pin), built.signal, nextColor(), 1.2 + (colorIndex % 4) * 0.35));
      }
      if (built.ground) {
        // to whichever ground rail is nearer: the top one, or the bottom one
        const railZ = built.ground.z < BB_D / 2 ? RAIL_GND_Z : RAIL_GND_BOTTOM_Z;
        wires.push(jumper(new THREE.Vector3(built.ground.x, BB_H, railZ), built.ground, 0x1b1b1b));
      }
      if (tag) {
        const t = label(tag);
        t.position.copy(built.group.position).add(new THREE.Vector3(0, tagHeight, 0));
        g.add(t);
      }
    };

    onBreadboard.forEach((part, i) => {
      const x = BB_X + 0.9 + SLOT / 2 + i * SLOT;
      switch (part.kind) {
        case 'led':
          return add(buildLed(part, x), part.pin, `pin ${part.pin}`);
        case 'button':
          return add(buildButton(part, x), part.pin, `pin ${part.pin}`);
        case 'sensor':
          return add(buildSensor(part, x), part.pin);
        case 'buzzer':
          return add(buildBuzzer(part, x), part.pin, `pin ${part.pin}`);
        case 'ir':
          return add(buildIr(x), part.pin, `pin ${part.pin}`);
      }
    });
    servos.forEach((part, i) => {
      const built = buildServo(part, BB_X + 2 + i * 4, BB_D + 2.6);
      add(built, part.pin, `pin ${part.pin}`, 3.5);
      // servo power: red to 5V, brown to GND, straight from the Uno
      wires.push(wire(new THREE.Vector3(POWER_X['5V'], PCB_T + HEADER_H, POWER_Z), built.signal.clone().add(new THREE.Vector3(-0.15, 0, 0)), 0xd62828, 0.8 + i * 0.3));
      wires.push(wire(new THREE.Vector3(POWER_X.GND, PCB_T + HEADER_H, POWER_Z), built.signal.clone().add(new THREE.Vector3(-0.3, 0, 0)), 0x5b3a1a, 1.0 + i * 0.3));
    });
    if (lcd && lcd.kind === 'lcd') {
      const built = buildLcd(BB_X + width / 2);
      g.add(built.group);
      if (built.update) this.updates.push(built.update);
      // the six data wires, as one colourful bundle
      const { RS, EN, D4, D5, D6, D7 } = lcd.pins;
      [RS, EN, D4, D5, D6, D7].forEach((pin, i) => {
        const end = built.signal.clone().add(new THREE.Vector3((i - 2.5) * PITCH * 1.2, 0, 0));
        wires.push(wire(headerHole(pin), end, nextColor(), 2.2 + i * 0.12));
      });
    }

    // 5V and GND from the Uno to the breadboard rails whenever anything is plugged in.
    if (parts.length > 0) {
      const railStart = BB_X + 0.4;
      wires.push(wire(new THREE.Vector3(POWER_X.GND - PITCH, PCB_T + HEADER_H, POWER_Z), new THREE.Vector3(railStart, BB_H, RAIL_GND_Z), 0x1b1b1b, 0.9));
      if (parts.some((p) => p.kind === 'button' || p.kind === 'sensor' || p.kind === 'ir' || p.kind === 'lcd')) {
        wires.push(wire(new THREE.Vector3(POWER_X['5V'], PCB_T + HEADER_H, POWER_Z), new THREE.Vector3(railStart + PITCH, BB_H, RAIL_PLUS_Z), 0xd62828, 1.1));
      }
    }
    if (wires.length) g.add(...wires);

    // Frame everything that's there.
    this.bounds = new THREE.Box3()
      .setFromObject(g)
      .union(new THREE.Box3(new THREE.Vector3(-0.6, 0, 0), new THREE.Vector3(BOARD_W, 1, BOARD_D)));
    this.userMoved = false;
  }

  /** Puts the camera back to the starting angle, with everything in view. */
  resetView() {
    const center = this.bounds.getCenter(new THREE.Vector3());
    const size = this.bounds.getSize(new THREE.Vector3());
    const vfov = (this.camera.fov * Math.PI) / 180;
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * this.camera.aspect);
    // Looking down at about 50°, the scene's depth shows up foreshortened.
    const halfW = size.x / 2 + 0.8;
    const halfH = (size.z * 0.75 + size.y * 0.6) / 2 + 0.8;
    const d = Math.max(halfW / Math.tan(hfov / 2), halfH / Math.tan(vfov / 2));
    const dir = new THREE.Vector3(0, 0.78, 0.62).normalize();
    this.camera.position.copy(center).addScaledVector(dir, d);
    this.controls.target.copy(center);
    this.controls.update();
    this.userMoved = false;
  }

  dispose() {
    cancelAnimationFrame(this.frame);
    this.resize.disconnect();
    this.controls.dispose();
    this.disposeGroup(this.scene);
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  // ── internals ──────────────────────────────────────────────────────
  private fitSize() {
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (!this.userMoved && !this.bounds.isEmpty()) this.resetView();
  }

  private loop = () => {
    this.frame = requestAnimationFrame(this.loop);
    const t = performance.now();
    const s = this.snapshot;
    if (s) {
      for (const u of this.updates) u(s, t);
      const l = this.boardLeds;
      const set = (m: THREE.Mesh, on: number) => ((m.material as THREE.MeshStandardMaterial).emissiveIntensity = on * 2.5);
      set(l.ON, 1);
      set(l.L, (s.levels[13] ?? 0) / 255);
    }
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  };

  private pick(e: PointerEvent) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    for (const hit of this.raycaster.intersectObjects(this.partsGroup.children, true)) {
      const d = hit.object.userData;
      if (d.button !== undefined) return { kind: 'button' as const, pin: d.button as number };
      if (d.knob !== undefined) return { kind: 'knob' as const, pin: d.knob as number };
    }
    return null;
  }

  private onPointerDown = (e: PointerEvent) => {
    const target = this.pick(e);
    if (!target) return;
    this.controls.enabled = false;
    this.renderer.domElement.setPointerCapture(e.pointerId);
    if (target.kind === 'button') {
      this.drag = target;
      this.callbacks.onPress(target.pin, true);
    } else {
      this.drag = { ...target, startY: e.clientY, startValue: this.callbacks.getAnalog(target.pin) };
    }
  };

  private onPointerMove = (e: PointerEvent) => {
    if (this.drag?.kind === 'knob') {
      const v = this.drag.startValue + (this.drag.startY - e.clientY) * 6;
      this.callbacks.onTurn(this.drag.pin, Math.max(0, Math.min(1023, v)));
      return;
    }
    if (!this.drag) this.renderer.domElement.style.cursor = this.pick(e) ? 'pointer' : 'grab';
  };

  private onPointerUp = (e: PointerEvent) => {
    if (!this.drag) return;
    if (this.drag.kind === 'button') this.callbacks.onPress(this.drag.pin, false);
    this.drag = null;
    this.controls.enabled = true;
    if (this.renderer.domElement.hasPointerCapture(e.pointerId)) this.renderer.domElement.releasePointerCapture(e.pointerId);
  };

  private disposeGroup(root: THREE.Object3D) {
    const doomed = root === this.partsGroup ? [...root.children] : [root];
    for (const child of doomed) {
      child.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
        for (const material of mats) {
          (material as THREE.MeshStandardMaterial).map?.dispose();
          material.dispose();
        }
      });
      if (root === this.partsGroup) root.remove(child);
    }
  }
}
