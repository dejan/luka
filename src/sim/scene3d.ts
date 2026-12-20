/**
 * The 3D view of the virtual Arduino, drawn with three.js: an Uno, a
 * breadboard, and the circuit on it. It shows and edits the same circuit as
 * the 2D view: parts drop into holes, wires run between holes, header pins
 * and pads, buttons press and knobs turn. Sizes are in centimetres.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { SimSnapshot } from './board';
import {
  analogPinX,
  BB_COLS,
  BB_D,
  BB_W,
  BB_X,
  BOARD_D,
  BOARD_W,
  canPlace,
  type Circuit,
  type CircuitPart,
  colX,
  DIGITAL_Z,
  digitalPinX,
  type Hole,
  holeExists,
  type PartKind,
  holeRef,
  isDeskPart,
  legHoles,
  PADS,
  padRef,
  parseHole,
  PITCH,
  pixelBar,
  PIXEL_COUNT,
  POWER_Z,
  ROW_COUNT,
  ROW_NAMES,
  ROW_Z,
  UNO_PINS,
} from './circuit';
import type { LedColor } from './parts';

const PCB_T = 0.16;
const HEADER_H = 0.85;
const BB_H = 0.85;
const HEADER_TOP = PCB_T + HEADER_H;

const LED_RGB: Record<LedColor, number> = {
  red: 0xff2a2a,
  yellow: 0xffc21a,
  green: 0x22e05a,
  blue: 0x2a7bff,
  white: 0xf4f6ff,
};

/** Where a wire end is in the world. */
function holePos(h: Hole) {
  return new THREE.Vector3(colX(h.c), BB_H, ROW_Z[h.r]);
}

import type { Tool } from './Board2D';

export type SceneCallbacks = {
  /** A breadboard button was pushed or let go (Play mode). */
  onPress: (partId: string, down: boolean) => void;
  /** A knob was turned, value 0–1023 (Play mode). */
  onTurn: (partId: string, value: number) => void;
  getValue: (partId: string) => number;
  /** Edit mode: the circuit changed. */
  onChange: (circuit: Circuit) => void;
  /** Edit mode: a part or wire was selected, or nothing (null). */
  onSelect: (id: string | null) => void;
  /** What the pointer is over, for the hint line ("row 5c", "pin 13"). */
  onHover: (text: string | null) => void;
  /** A wire or resistor's first end was placed (true) or finished/cancelled (false). */
  onPending: (pending: boolean) => void;
};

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
function buildBreadboard() {
  const S = 90;
  const W = BB_W;
  const tex = canvasTexture(Math.round(W * S), Math.round(BB_D * S), (ctx) => {
    const px = (x: number) => (x - BB_X) * S;
    ctx.fillStyle = '#f4f1ea';
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    // the rails' red (+) and blue (−) lines
    const line = (z: number, color: string) => {
      ctx.fillStyle = color;
      ctx.fillRect(0.3 * S, z * S - 1.5, (W - 0.6) * S, 3);
    };
    line(ROW_Z[0] - 0.17, '#e03b3b');
    line(ROW_Z[1] + 0.17, '#3b6fe0');
    line(ROW_Z[12] - 0.17, '#3b6fe0');
    line(ROW_Z[13] + 0.17, '#e03b3b');
    ctx.fillStyle = '#e2ddd2';
    ctx.fillRect(0, 2.55 * S, ctx.canvas.width, 0.22 * S);
    for (let c = 0; c < BB_COLS; c++) {
      for (let r = 0; r < ROW_COUNT; r++) {
        if (!holeExists(c, r)) continue;
        ctx.fillStyle = '#3b3b3b';
        ctx.fillRect(px(colX(c)) - 4, ROW_Z[r] * S - 4, 8, 8);
      }
    }
    // row numbers and letters, like the real thing
    ctx.fillStyle = '#9a9384';
    ctx.font = 'bold 13px Nunito Variable, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let c = 0; c < BB_COLS; c++) {
      if (c === 0 || (c + 1) % 5 === 0) {
        ctx.fillText(String(c + 1), px(colX(c)), (ROW_Z[2] - 0.2) * S);
        ctx.fillText(String(c + 1), px(colX(c)), (ROW_Z[11] + 0.2) * S);
      }
    }
    for (let r = 2; r <= 11; r++) ctx.fillText(ROW_NAMES[r], 0.17 * S, ROW_Z[r] * S);
    ctx.font = 'bold 16px Nunito Variable, system-ui, sans-serif';
    ctx.fillStyle = '#e03b3b';
    ctx.fillText('+', 0.15 * S, ROW_Z[0] * S);
    ctx.fillText('+', 0.15 * S, ROW_Z[13] * S);
    ctx.fillStyle = '#3b6fe0';
    ctx.fillText('−', 0.15 * S, ROW_Z[1] * S);
    ctx.fillText('−', 0.15 * S, ROW_Z[12] * S);
  });
  const mats = [mat(0xe9e5dc), mat(0xe9e5dc), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8 }), mat(0xd9d4c8), mat(0xe9e5dc), mat(0xe9e5dc)];
  const bb = new THREE.Mesh(new THREE.BoxGeometry(W, BB_H, BB_D), mats);
  bb.position.set(BB_X + W / 2, BB_H / 2, BB_D / 2);
  bb.receiveShadow = true;
  bb.castShadow = true;
  return bb;
}

/** A jumper wire that arcs from a to b, higher for longer wires. */
function wireMesh(a: THREE.Vector3, b: THREE.Vector3, color: number, bump = 0) {
  const dist = a.distanceTo(b);
  const lift = Math.min(2.4, Math.max(0.3, dist * 0.3)) + bump;
  const mid = a.clone().lerp(b, 0.5);
  mid.y = Math.max(a.y, b.y) + lift;
  const rise = Math.min(0.35, lift * 0.6);
  const curve = new THREE.CatmullRomCurve3([
    a.clone().add(new THREE.Vector3(0, -0.25, 0)),
    a.clone().add(new THREE.Vector3(0, rise, 0)),
    mid,
    b.clone().add(new THREE.Vector3(0, rise, 0)),
    b.clone().add(new THREE.Vector3(0, -0.25, 0)),
  ]);
  const m = new THREE.Mesh(new THREE.TubeGeometry(curve, 48, 0.045, 8, false), mat(color, { roughness: 0.4 }));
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

const legMat = () => mat(0xcfd3d8, { metalness: 0.9, roughness: 0.3 });
/** A straight leg from inside the hole up to a height above the breadboard. */
function leg(at: THREE.Vector3, height: number, material = legMat()) {
  const m = box(0.04, height + 0.2, 0.04, material);
  m.position.set(at.x, at.y + height / 2 - 0.1, at.z);
  return m;
}
/** A bent leg: up from the hole, then over to a point. */
function bentLeg(hole: THREE.Vector3, to: THREE.Vector3, material = legMat()) {
  const up = new THREE.Vector3(hole.x, to.y, hole.z);
  const path = new THREE.CurvePath<THREE.Vector3>();
  path.add(new THREE.LineCurve3(hole.clone().add(new THREE.Vector3(0, -0.15, 0)), up));
  if (up.distanceTo(to) > 0.01) path.add(new THREE.LineCurve3(up, to));
  return new THREE.Mesh(new THREE.TubeGeometry(path, 8, 0.022, 6, false), material);
}

/** Resistor colour bands for a value in ohms (two digits, multiplier, gold). */
function bands(ohms: number) {
  const colors = [0x111111, 0x8b4513, 0xff0000, 0xff8c00, 0xffd700, 0x2e8b57, 0x1e5eff, 0x8a2be2, 0x888888, 0xffffff];
  const digits = String(Math.round(ohms));
  const a = Number(digits[0] ?? 0);
  const b = Number(digits[1] ?? 0);
  const mult = Math.max(0, digits.length - 2);
  return [colors[a], colors[b], colors[Math.min(9, mult)], 0xd4af37];
}

/** Builds a part's body facing along +x, then places it at `center`, turned to `angle`. */
function placed(body: THREE.Object3D, center: THREE.Vector3, angle: number) {
  body.position.copy(center);
  body.rotation.y = angle;
  return body;
}
const centerOf = (points: THREE.Vector3[]) => points.reduce((s, p) => s.add(p), new THREE.Vector3()).divideScalar(points.length);
const angleOf = (a: THREE.Vector3, b: THREE.Vector3) => -Math.atan2(b.z - a.z, b.x - a.x);

type Built = {
  group: THREE.Group;
  pads?: Record<string, THREE.Vector3>;
  update?: (s: SimSnapshot, t: number) => void;
  /** An LED's light on its surroundings: where it shines from, its colour (which may change) and how bright (0–1) it is now. */
  glow?: { at: THREE.Vector3; color: number | THREE.Color; level: { v: number } };
};

function buildLed(part: CircuitPart): Built {
  const g = new THREE.Group();
  const [plus, minus] = legHoles(part).map((l) => holePos(l.hole));
  const center = centerOf([plus.clone(), minus.clone()]);
  const color = LED_RGB[part.color ?? 'red'];
  const lens = new THREE.MeshPhysicalMaterial({ color, emissive: color, emissiveIntensity: 0, transparent: true, opacity: 0.78, roughness: 0.15 });
  const body = new THREE.Group();
  const shell = cyl(0.25, 0.5, lens);
  shell.position.y = 0.25;
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.25, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), lens);
  dome.position.y = 0.5;
  const rim = cyl(0.29, 0.08, lens);
  // the flat side of the rim marks the − leg
  body.add(shell, dome, rim);
  body.position.set(center.x, BB_H + 0.7, center.z);
  const top = BB_H + 0.66;
  // the + leg is the long one, with a little kink
  g.add(bentLeg(plus, new THREE.Vector3(center.x + (plus.x - center.x) * 0.4, top, center.z + (plus.z - center.z) * 0.4)));
  g.add(bentLeg(minus, new THREE.Vector3(center.x + (minus.x - center.x) * 0.4, top, center.z + (minus.z - center.z) * 0.4)));
  // Its light comes from the scene's fixed set of LED lights (see LED_LIGHTS), not a light of its own.
  const halo = glowSprite(color);
  halo.position.set(center.x, BB_H + 1.05, center.z);
  g.add(body, halo);
  const level = { v: 0 };
  return {
    group: g,
    glow: { at: new THREE.Vector3(center.x, BB_H + 1.3, center.z), color, level },
    update: (s) => {
      const target = s.electrics.led.get(part.id) ?? 0;
      level.v += (target - level.v) * 0.5;
      lens.emissiveIntensity = level.v * 2.2;
      lens.opacity = 0.7 + level.v * 0.3;
      (halo.material as THREE.SpriteMaterial).opacity = level.v * 0.9;
    },
  };
}

/** An RGB LED: a clear dome on four legs that takes the color its three pins mix. */
function buildRgb(part: CircuitPart): Built {
  const g = new THREE.Group();
  const holes = legHoles(part).map((l) => holePos(l.hole));
  const center = centerOf(holes.map((v) => v.clone()));
  const lens = new THREE.MeshPhysicalMaterial({ color: 0xf1f1ec, emissive: 0x000000, emissiveIntensity: 0, transparent: true, opacity: 0.8, roughness: 0.25 });
  const body = new THREE.Group();
  const shell = cyl(0.25, 0.5, lens);
  shell.position.y = 0.25;
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.25, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), lens);
  dome.position.y = 0.5;
  body.add(shell, dome, cyl(0.29, 0.08, lens));
  body.position.set(center.x, BB_H + 0.7, center.z);
  const top = BB_H + 0.66;
  for (const h of holes) g.add(bentLeg(h, new THREE.Vector3(center.x + (h.x - center.x) * 0.25, top, center.z + (h.z - center.z) * 0.25)));
  const halo = glowSprite(0xffffff);
  halo.position.set(center.x, BB_H + 1.05, center.z);
  g.add(body, halo);
  const level = { v: 0 };
  const tint = new THREE.Color(0xffffff);
  return {
    group: g,
    glow: { at: new THREE.Vector3(center.x, BB_H + 1.3, center.z), color: tint, level },
    update: (s) => {
      const c = s.electrics.rgb.get(part.id) ?? 0;
      const peak = Math.max((c >> 16) & 0xff, (c >> 8) & 0xff, c & 0xff) / 255;
      // Like the color LEDs: the hue at full strength, and how bright it looks (a dim LED looks brighter than its share).
      if (peak > 0) tint.setRGB(((c >> 16) & 0xff) / 255 / peak, ((c >> 8) & 0xff) / 255 / peak, (c & 0xff) / 255 / peak, THREE.SRGBColorSpace);
      level.v += (Math.sqrt(peak) - level.v) * 0.5;
      lens.emissive.copy(tint);
      lens.emissiveIntensity = level.v * 2.2;
      lens.opacity = 0.75 + level.v * 0.25;
      const halo_ = halo.material as THREE.SpriteMaterial;
      halo_.color.copy(tint);
      halo_.opacity = level.v * 0.9;
    },
  };
}

function buildResistor(part: CircuitPart): Built {
  const g = new THREE.Group();
  const holes = legHoles(part).map((l) => holePos(l.hole));
  if (holes.length < 2) return { group: g };
  const [a, b] = holes;
  const body = new THREE.Group();
  const core = cyl(0.09, 0.5, mat(0xd8c49a), 16);
  core.rotation.z = Math.PI / 2;
  body.add(core);
  bands(part.ohms ?? 220).forEach((c, i) => {
    const band = cyl(0.095, 0.05, mat(c), 16);
    band.rotation.z = Math.PI / 2;
    band.position.x = -0.16 + i * 0.1 + (i === 3 ? 0.04 : 0);
    body.add(band);
  });
  const lm = legMat();
  const flat = new THREE.Vector2(b.x - a.x, b.z - a.z).length();
  if (flat >= 0.7) {
    // lying flat between its legs
    const center = centerOf([a.clone(), b.clone()]);
    center.y = BB_H + 0.22;
    g.add(placed(body, center, angleOf(a, b)));
    const dir = b.clone().sub(a).setY(0).normalize();
    g.add(bentLeg(a, center.clone().addScaledVector(dir, -0.25), lm));
    g.add(bentLeg(b, center.clone().addScaledVector(dir, 0.25), lm));
  } else {
    // standing up on one leg, the other bent over the top
    body.rotation.z = Math.PI / 2;
    body.position.set(a.x, BB_H + 0.45, a.z);
    g.add(body);
    g.add(leg(a, 0.2, lm));
    const topPt = new THREE.Vector3(a.x, BB_H + 0.8, a.z);
    g.add(bentLeg(b, new THREE.Vector3(b.x, BB_H + 0.8, b.z), lm));
    g.add(bentLeg(new THREE.Vector3(b.x, BB_H + 0.8, b.z), topPt, lm));
  }
  return { group: g };
}

function buildButton(part: CircuitPart): Built {
  const g = new THREE.Group();
  const legs = legHoles(part).map((l) => holePos(l.hole));
  const center = centerOf(legs.map((v) => v.clone()));
  const xs = legs.map((v) => v.x);
  const zs = legs.map((v) => v.z);
  const w = Math.max(...xs) - Math.min(...xs) + 0.12;
  const d = Math.max(...zs) - Math.min(...zs) + 0.05;
  for (const l of legs) g.add(leg(l, 0.12));
  const base = box(w, 0.35, d, mat(0x2b2b2b));
  base.position.set(center.x, BB_H + 0.18, center.z);
  const plate = box(w, 0.04, d, mat(0xbfc4ca, { metalness: 0.8, roughness: 0.35 }));
  plate.position.set(center.x, BB_H + 0.37, center.z);
  const cap = cyl(0.2, 0.28, mat(0xd8432f, { roughness: 0.4 }));
  cap.position.set(center.x, BB_H + 0.5, center.z);
  const hit = new THREE.Mesh(new THREE.BoxGeometry(Math.max(1, w), 1, Math.max(1, d)), new THREE.MeshBasicMaterial({ visible: false }));
  hit.position.set(center.x, BB_H + 0.4, center.z);
  for (const o of [base, plate, cap, hit]) o.userData.button = part.id;
  g.add(base, plate, cap, hit);
  return {
    group: g,
    update: (s) => {
      cap.position.y = BB_H + (s.pressed.has(part.id) ? 0.4 : 0.5);
    },
  };
}

/** Pot, TMP36, IR module, light sensor and buzzer: a body over a row of legs. */
function buildInline(part: CircuitPart): Built {
  const g = new THREE.Group();
  const legs = legHoles(part).map((l) => holePos(l.hole));
  const center = centerOf(legs.map((v) => v.clone()));
  const angle = angleOf(legs[0], legs[legs.length - 1]);
  const body = new THREE.Group();
  let update: Built['update'];
  const legHeight = { pot: 0.1, tmp36: 0.55, ir: 0.35, ldr: 0.6, buzzer: 0.15, tilt: 0.25 }[part.kind as string] ?? 0.3;
  for (const l of legs) g.add(leg(l, legHeight));

  if (part.kind === 'pot') {
    const base = box(0.95, 0.5, 0.95, mat(0x2c5fd6));
    base.position.y = 0.35;
    const knob = new THREE.Group();
    const shaft = cyl(0.3, 0.45, mat(0xf3f3f3, { roughness: 0.4 }));
    const notch = box(0.08, 0.06, 0.3, mat(0x333333));
    notch.position.set(0, 0.24, -0.15);
    knob.add(shaft, notch);
    knob.position.y = 0.82;
    const hit = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.2, 1.2), new THREE.MeshBasicMaterial({ visible: false }));
    hit.position.y = 0.6;
    for (const o of [base, shaft, notch, hit]) o.userData.knob = part.id;
    body.add(base, knob, hit);
    update = (s) => {
      const v = s.values.get(part.id) ?? 0;
      knob.rotation.y = -((v / 1023) * 270 - 135) * (Math.PI / 180);
    };
  } else if (part.kind === 'ldr') {
    const disc = cyl(0.26, 0.12, mat(0xd94f2b, { roughness: 0.3 }));
    disc.position.y = 0.66;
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
    face.position.y = 0.725;
    body.add(disc, face);
    update = (s) => {
      const v = (s.values.get(part.id) ?? 0) / 1023;
      (disc.material as THREE.MeshStandardMaterial).emissive.setRGB(v * 0.35, v * 0.2, 0);
    };
  } else if (part.kind === 'tmp36') {
    const half = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.5, 24, 1, false, Math.PI / 2, Math.PI), mat(0x1d1d1d));
    half.position.y = 0.8;
    half.castShadow = true;
    const flat = box(0.48, 0.5, 0.01, mat(0x262626));
    flat.position.y = 0.8;
    body.add(half, flat);
  } else if (part.kind === 'ir') {
    const pcb = box(1.0, 0.06, 0.75, mat(0x1b3d9a));
    pcb.rotation.x = -Math.PI / 2;
    pcb.position.set(0, 0.75, -0.1);
    const eye = new THREE.Group();
    const block = box(0.5, 0.5, 0.25, mat(0x101010, { roughness: 0.35 }));
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.18, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), mat(0x151515, { roughness: 0.2 }));
    dome.rotation.x = Math.PI / 2;
    dome.position.z = 0.12;
    eye.add(block, dome);
    eye.position.set(0, 0.9, 0.12);
    const flash = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 8), new THREE.MeshStandardMaterial({ color: 0x550000, emissive: 0xff2020, emissiveIntensity: 0 }));
    flash.position.set(0.38, 0.5, -0.05);
    const pinLabels = label('S  +  −', 0.22);
    pinLabels.position.set(0, 0.25, 0.35);
    body.add(pcb, eye, flash, pinLabels);
    let lastFlash = -1;
    let flashUntil = 0;
    update = (s, t) => {
      if (lastFlash !== s.irFlash) {
        if (lastFlash !== -1) flashUntil = t + 250;
        lastFlash = s.irFlash;
      }
      (flash.material as THREE.MeshStandardMaterial).emissiveIntensity = t < flashUntil ? 3 : 0;
    };
  } else if (part.kind === 'tilt') {
    // A little brass can. It leans over on its legs when tipped; clicking it tips it and stands it up again.
    const can = new THREE.Group();
    const brass = mat(0xc9a03a, { metalness: 0.7, roughness: 0.35 });
    const tube = cyl(0.22, 0.75, brass);
    tube.position.y = 0.375;
    const cap = cyl(0.22, 0.06, mat(0xe2c877, { metalness: 0.7, roughness: 0.3 }));
    cap.position.y = 0.78;
    can.add(tube, cap);
    can.position.y = 0.25;
    const hit = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.3, 1.1), new THREE.MeshBasicMaterial({ visible: false }));
    hit.position.y = 0.6;
    for (const o of [tube, cap, hit]) o.userData.tilt = part.id;
    body.add(can, hit);
    const lean = { v: 0 };
    update = (s) => {
      lean.v += ((s.pressed.has(part.id) ? 1.15 : 0) - lean.v) * 0.35;
      can.rotation.x = lean.v;
    };
  } else if (part.kind === 'buzzer') {
    const shell = cyl(0.6, 0.45, mat(0x161616, { roughness: 0.5 }), 32);
    shell.position.y = 0.38;
    const hole = cyl(0.12, 0.02, mat(0x000000));
    hole.position.y = 0.61;
    const plus = label('+', 0.2);
    plus.position.set(-0.38, 0.75, 0);
    const rings = new THREE.Group();
    for (let i = 0; i < 3; i++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.5 + i * 0.28, 0.025, 8, 48), new THREE.MeshBasicMaterial({ color: 0xcf63cf, transparent: true, opacity: 0 }));
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.68 + i * 0.12;
      rings.add(ring);
    }
    body.add(shell, hole, plus, rings);
    update = (s, t) => {
      const on = s.electrics.buzzing.has(part.id);
      const wobble = on ? 1 + Math.sin(t * 0.06) * 0.03 : 1;
      shell.scale.set(wobble, 1, wobble);
      rings.children.forEach((r, i) => {
        ((r as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = on ? 0.35 + 0.35 * Math.sin(t * 0.012 - i * 1.2) : 0;
      });
    };
  }
  g.add(placed(body, new THREE.Vector3(center.x, BB_H, center.z), angle));
  return { group: g, update };
}

function padMesh(ref: string, at: THREE.Vector3, color = 0xd4af37) {
  const m = box(0.16, 0.08, 0.16, mat(color, { metalness: 0.8, roughness: 0.3 }));
  m.position.copy(at);
  m.userData.pad = ref;
  return m;
}

function buildServo(part: CircuitPart): Built {
  const g = new THREE.Group();
  const { x, z } = part.pos ?? { x: BB_X + 2, z: BB_D + 2.6 };
  const blue = mat(0x1f5fd1, { roughness: 0.45 });
  const body = box(2.3, 2.2, 1.2, blue);
  body.position.set(x, 1.1, z);
  const ears = box(3.2, 0.15, 1.2, blue);
  ears.position.set(x, 1.6, z);
  const top = cyl(0.55, 0.3, blue);
  top.position.set(x - 0.55, 2.35, z);
  const shaft = cyl(0.2, 0.2, mat(0xf2f2f2));
  shaft.position.set(x - 0.55, 2.55, z);
  const horn = new THREE.Group();
  const arm = box(2.0, 0.1, 0.35, mat(0xf7f7f7, { roughness: 0.4 }));
  arm.position.x = 0.7;
  horn.add(arm, cyl(0.3, 0.12, mat(0xf7f7f7)));
  horn.position.set(x - 0.55, 2.7, z);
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
  sticker.position.set(x, 1.0, z + 0.601);
  // the three-wire lead and its plug: brown (−), red (+), orange (signal)
  const plug = new THREE.Vector3(x + 2.4, 0.12, z - 0.9);
  const leads = [['−', 0x5b3a1a], ['+', 0xd62828], ['signal', 0xf97316]] as const;
  const pads: Record<string, THREE.Vector3> = {};
  const connector = box(0.3, 0.2, 0.85, mat(0x111111));
  connector.position.copy(plug);
  g.add(connector);
  leads.forEach(([name, color], i) => {
    const at = new THREE.Vector3(plug.x, plug.y + 0.12, plug.z - 0.26 + i * PITCH);
    pads[name] = at;
    g.add(padMesh(padRef(part.id, name), at, color));
    g.add(wireMesh(new THREE.Vector3(x + 1.15, 0.5, z - 0.1 + i * 0.1), at.clone().add(new THREE.Vector3(-0.15, 0, 0)), color, -0.2));
  });
  g.add(body, ears, top, shaft, horn, sticker);
  const angle = { v: 90 };
  return {
    group: g,
    pads,
    update: (s) => {
      const target = s.electrics.servo.get(part.id);
      if (target === null || target === undefined) return;
      angle.v += Math.max(-10, Math.min(10, target - angle.v)); // a real servo swings, it doesn't jump
      horn.rotation.y = (angle.v - 90) * (Math.PI / 180);
    },
  };
}

/** A row of pad names printed flat on a board, one under each pad. */
function padLegend(names: string[], step: number, ink: string) {
  const w = names.length * step;
  const plane = new THREE.Mesh(
    new THREE.PlaneGeometry(w, 0.3),
    new THREE.MeshBasicMaterial({
      transparent: true,
      map: canvasTexture(names.length * 96, 48, (ctx) => {
        ctx.fillStyle = ink;
        ctx.font = 'bold 26px Nunito Variable, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        names.forEach((n, i) => ctx.fillText(n, (i + 0.5) * 96, 24));
      }),
    }),
  );
  return plane;
}

const SONAR_W = 4.5;
const SONAR_H = 2.0;
/** The HC-SR04 distance sensor: a board standing on its edge with two round "eyes" looking out. */
function buildSonar(part: CircuitPart): Built {
  const g = new THREE.Group();
  const { x, z } = part.pos ?? { x: BB_X + 4, z: BB_D + 1.8 };
  const board = new THREE.Group();
  board.add(box(SONAR_W, SONAR_H, 0.16, mat(0x1f5fbf, { roughness: 0.5 })));
  const steel = mat(0xc9ccd0, { metalness: 0.8, roughness: 0.3 });
  for (const dx of [-1.35, 1.35]) {
    const can = cyl(0.8, 1.2, steel, 32);
    can.rotation.x = Math.PI / 2;
    can.position.set(dx, 0.1, 0.68);
    const mesh = cyl(0.62, 0.02, mat(0x2b2e33, { roughness: 0.8 }), 32);
    mesh.rotation.x = Math.PI / 2;
    mesh.position.set(dx, 0.1, 1.285);
    board.add(can, mesh);
  }
  const crystal = box(1.0, 0.35, 0.3, steel);
  crystal.position.set(0, 0.75, 0.2);
  board.add(crystal);
  // What it sees, printed between the eyes like the 2D view does.
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 96;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const readout = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.42), new THREE.MeshBasicMaterial({ map: tex, transparent: true }));
  readout.position.set(0, -0.55, 0.085);
  board.add(readout);
  // It stands on a little foot, leaning back a touch, with its pins along the bottom at the back.
  const stand = box(1.6, 0.3, 0.9, mat(0x9aa3ad));
  stand.position.set(0, -SONAR_H / 2 - 0.02, -0.25);
  board.add(stand);
  board.position.set(x, SONAR_H / 2 + 0.2, z);
  board.rotation.x = -0.12;
  g.add(board);
  board.updateMatrixWorld(true);
  const names = PADS.ultrasonic!;
  const pads: Record<string, THREE.Vector3> = {};
  const header = box(names.length * PITCH * 1.5 + 0.1, 0.25, 0.3, mat(0x111111));
  header.position.set(x, 0.125, z - 0.95);
  g.add(header);
  names.forEach((name, i) => {
    const at = new THREE.Vector3(x + (i - 1.5) * PITCH * 1.5, 0.28, z - 0.95);
    pads[name] = at;
    g.add(padMesh(padRef(part.id, name), at));
  });
  const legend = padLegend(names, PITCH * 1.5, '#5b6170');
  legend.rotation.x = -Math.PI / 2;
  legend.position.set(x, 0.006, z - 1.35);
  g.add(legend);

  let shown = -1;
  return {
    group: g,
    pads,
    update: (s) => {
      const cm = Math.round(s.values.get(part.id) ?? -1);
      if (cm === shown) return;
      shown = cm;
      const ctx = canvas.getContext('2d')!;
      ctx.clearRect(0, 0, 256, 96);
      if (cm >= 0) {
        ctx.fillStyle = '#dbe8ff';
        ctx.font = 'bold 54px Nunito Variable, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`${cm} cm`, 128, 50);
      }
      tex.needsUpdate = true;
    },
  };
}

/** A small motor standing on end beside its driver board, with a propeller on top so its spin shows. */
function buildMotor(part: CircuitPart): Built {
  const g = new THREE.Group();
  const { x, z } = part.pos ?? { x: BB_X + 10, z: BB_D + 1.8 };
  const names = PADS.motor!;
  const pads: Record<string, THREE.Vector3> = {};
  // the driver board, lying flat on little feet
  const bx = x - 1.2;
  const pcb = box(2.2, 0.12, 2.2, mat(0xb3262b, { roughness: 0.5 }));
  pcb.position.set(bx, 0.3, z);
  const chip = box(1.2, 0.3, 0.7, mat(0x1d1d1d, { roughness: 0.4 }));
  chip.position.set(bx, 0.5, z + 0.35);
  g.add(pcb, chip);
  for (const dx of [-0.9, 0.9]) {
    const foot = box(0.25, 0.24, 1.8, mat(0x111111));
    foot.position.set(bx + dx, 0.12, z);
    g.add(foot);
  }
  names.forEach((name, i) => {
    const at = new THREE.Vector3(bx + (i - 2) * PITCH * 1.5, 0.4, z - 0.85);
    pads[name] = at;
    g.add(padMesh(padRef(part.id, name), at));
  });
  const legend = padLegend(names, PITCH * 1.5, '#ffe3e3');
  legend.rotation.x = -Math.PI / 2;
  legend.position.set(bx, 0.366, z - 0.5);
  g.add(legend);
  // the motor: a metal can on a holder, its shaft pointing up
  const mx = x + 1.15;
  const holder = box(1.5, 0.3, 1.5, mat(0x9aa3ad));
  holder.position.set(mx, 0.15, z);
  const can = cyl(0.62, 1.5, mat(0xc9ccd0, { metalness: 0.8, roughness: 0.3 }), 32);
  can.position.set(mx, 1.05, z);
  const endCap = cyl(0.5, 0.12, mat(0xe9e4d4));
  endCap.position.set(mx, 1.86, z);
  const shaft = cyl(0.06, 0.45, mat(0xd8dbe0, { metalness: 0.9, roughness: 0.2 }), 12);
  shaft.position.set(mx, 2.1, z);
  g.add(holder, can, endCap, shaft);
  for (const [dz, color] of [[0.2, 0xd62828], [0.45, 0x1b1b1b]] as const) {
    g.add(wireMesh(new THREE.Vector3(bx + 0.9, 0.45, z + dz), new THREE.Vector3(mx - 0.5, 0.5, z + dz * 0.6), color, -0.25));
  }
  const prop = new THREE.Group();
  const yellow = mat(0xf2c230, { roughness: 0.45 });
  for (let i = 0; i < 3; i++) {
    const blade = box(1.0, 0.04, 0.42, yellow);
    blade.position.x = 0.55;
    blade.rotation.x = 0.35;
    const arm = new THREE.Group();
    arm.add(blade);
    arm.rotation.y = (i * 2 * Math.PI) / 3;
    prop.add(arm);
  }
  prop.add(cyl(0.16, 0.16, mat(0x5b6170)));
  prop.position.set(mx, 2.3, z);
  g.add(prop);

  let last = 0;
  return {
    group: g,
    pads,
    update: (s, t) => {
      const speed = s.electrics.motor.get(part.id) ?? 0;
      const dt = last ? Math.min(100, t - last) : 0;
      last = t;
      // Four turns a second at full speed, the same as the 2D view: fast enough to look busy, slow enough to see.
      prop.rotation.y -= speed * 4 * 2 * Math.PI * (dt / 1000);
    },
  };
}

const LCD_W = 8.0;
const LCD_H = 3.6;
function buildLcd(part: CircuitPart): Built {
  const g = new THREE.Group();
  const { x, z } = part.pos ?? { x: BB_X + BB_W / 2, z: -1.6 };
  const board = new THREE.Group();
  board.add(box(LCD_W, LCD_H, 0.16, mat(0x1e7a3a)));
  const bezel = box(7.1, 2.4, 0.5, mat(0x111111));
  bezel.position.z = 0.3;
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const screenMat = new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.55 });
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 1.6), screenMat);
  screen.position.z = 0.556;
  const stand = box(LCD_W * 0.6, 0.5, 0.6, mat(0x9aa3ad));
  stand.position.set(0, -LCD_H / 2 - 0.05, -0.2);
  board.add(bezel, screen, stand);
  board.position.set(x, LCD_H / 2 + 0.25, z);
  board.rotation.x = -0.28;
  g.add(board);
  board.updateMatrixWorld(true);
  const pads: Record<string, THREE.Vector3> = {};
  const names = PADS.lcd!;
  names.forEach((name, i) => {
    const local = new THREE.Vector3(-LCD_W / 2 + 0.5 + i * PITCH * 1.5, LCD_H / 2 - 0.22, 0.1);
    const at = board.localToWorld(local);
    pads[name] = at;
    const pad = padMesh(padRef(part.id, name), at);
    pad.rotation.x = -0.28;
    g.add(pad);
  });
  // pad names printed on the board
  const legend = new THREE.Mesh(
    new THREE.PlaneGeometry(16 * PITCH * 1.5 + 0.3, 0.35),
    new THREE.MeshBasicMaterial({
      transparent: true,
      map: canvasTexture(1024, 48, (ctx) => {
        ctx.fillStyle = '#e8f5ea';
        ctx.font = 'bold 26px Nunito Variable, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        names.forEach((n, i) => ctx.fillText(n, ((i + 0.5) / 16) * 1004 + 10, 24));
      }),
    }),
  );
  legend.position.set(-LCD_W / 2 + 0.5 + 7.5 * PITCH * 1.5, LCD_H / 2 - 0.52, 0.085);
  board.add(legend);

  let last = '';
  const draw = (s: SimSnapshot, blink: boolean) => {
    const view = s.electrics.lcd.get(part.id) ?? { power: false, backlight: false, text: 'off', faint: false };
    const { rows, col, row } = s.lcd;
    const key = rows.join('|') + col + row + blink + JSON.stringify(view);
    if (key === last) return;
    last = key;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = view.backlight ? '#2b55d9' : view.power ? '#1c2f66' : '#1a2238';
    ctx.fillRect(0, 0, 1024, 256);
    screenMat.emissiveIntensity = view.backlight ? 0.55 : 0.1;
    const cw = 1024 / 16;
    const ch = 256 / 2;
    const ink = view.faint ? 'rgba(238,243,255,0.25)' : '#eef3ff';
    for (let r = 0; r < 2; r++) {
      for (let c = 0; c < 16; c++) {
        const x0 = c * cw + 3;
        const y0 = r * ch + 8;
        ctx.fillStyle = 'rgba(255,255,255,0.06)';
        ctx.fillRect(x0, y0, cw - 6, ch - 16);
        if (view.text === 'garbage' && r === 0) {
          // what a real LCD shows when it's powered but not talking to the Arduino
          ctx.fillStyle = 'rgba(238,243,255,0.85)';
          ctx.fillRect(x0, y0, cw - 6, ch - 16);
          continue;
        }
        if (view.text !== 'ok') continue;
        const char = rows[r][c];
        if (char && char !== ' ') {
          ctx.fillStyle = ink;
          ctx.font = `bold ${Math.round(ch * 0.72)}px JetBrains Mono Variable, ui-monospace, monospace`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(char, x0 + (cw - 6) / 2, y0 + (ch - 16) / 2 + 4);
        }
      }
    }
    if (view.text === 'ok' && blink && col < 16) {
      ctx.fillStyle = ink;
      ctx.fillRect(col * cw + 6, row * ch + ch - 22, cw - 12, 6);
    }
    tex.needsUpdate = true;
  };
  return { group: g, pads, update: (s, t) => draw(s, Math.floor(t / 500) % 2 === 0) };
}

const RING_R = 1.6;
const PIXELS_D = 1.0;
/** The WS2812 stick: 8 colour LEDs on a black strip of board, lying on the desk. */
function buildPixels(part: CircuitPart): Built {
  const g = new THREE.Group();
  const { x, z } = part.pos ?? { x: BB_X + BB_W - 1.6, z: BB_D + 3.6 };
  const top = 0.3;
  const ring = part.shape === 'ring';
  const names = PADS.pixels!;
  const pads: Record<string, THREE.Vector3> = {};
  /** Where each LED sits, LED 1 first. */
  const leds: THREE.Vector3[] = [];
  const legend = new THREE.Mesh(
    new THREE.PlaneGeometry(0.42, 0.9),
    new THREE.MeshBasicMaterial({
      transparent: true,
      map: canvasTexture(96, 192, (ctx) => {
        ctx.fillStyle = ring || part.shape === 'strip' ? '#5b6170' : '#e6e8ee';
        ctx.font = 'bold 26px Nunito Variable, system-ui, sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        names.filter((n) => n !== 'DOUT').forEach((n, i) => ctx.fillText(n, 6, 96 + (i - 1) * 61));
      }),
    }),
  );
  legend.rotation.x = -Math.PI / 2;
  if (ring) {
    // The ring (32 mm across) lies flat; its 3-wire lead ends in a plug at the left.
    const cx = x + 0.8;
    const shape = new THREE.Shape().absarc(0, 0, RING_R, 0, Math.PI * 2, false);
    shape.holes.push(new THREE.Path().absarc(0, 0, RING_R - 0.84, 0, Math.PI * 2, true));
    const body = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.12, bevelEnabled: false, curveSegments: 48 }), mat(0x1b1d22, { roughness: 0.5 }));
    body.rotation.x = -Math.PI / 2;
    body.position.set(cx, top - 0.12, z);
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);
    for (let i = 0; i < PIXEL_COUNT; i++) {
      const a = -Math.PI / 2 + (i * 2 * Math.PI) / PIXEL_COUNT;
      // LED 1 at the far end, then round the way it looks clockwise from above in 2D
      leds.push(new THREE.Vector3(cx + Math.cos(a) * (RING_R - 0.42), 0, z - Math.sin(a) * (RING_R - 0.42)));
    }
    // DOUT: a pad on the ring between LEDs 3 and 4, to chain more color LEDs after it
    const outA = -Math.PI / 2 + (2.5 * 2 * Math.PI) / PIXEL_COUNT;
    pads.DOUT = new THREE.Vector3(cx + Math.cos(outA) * (RING_R - 0.42), top + 0.02, z - Math.sin(outA) * (RING_R - 0.42));
    g.add(padMesh(padRef(part.id, 'DOUT'), pads.DOUT));
    const plugX = x - 2.3;
    const plug = box(0.4, 0.22, 0.84, mat(0xf2f2ee, { roughness: 0.5 }));
    plug.position.set(plugX, 0.11, z);
    g.add(plug);
    const leadColor: Record<string, number> = { GND: 0x1b1b1b, DIN: 0x22c55e, '5V': 0xd62828 };
    names.filter((n) => n !== 'DOUT').forEach((name, i) => {
      const at = new THREE.Vector3(plugX, 0.26, z + (i - 1) * PITCH);
      pads[name] = at;
      g.add(padMesh(padRef(part.id, name), at, 0x333333));
      const path = new THREE.CatmullRomCurve3([
        new THREE.Vector3(plugX + 0.2, 0.11, at.z),
        new THREE.Vector3(plugX + 0.9, 0.08, at.z),
        new THREE.Vector3(cx - RING_R - 0.2, 0.1, z + (i - 1) * 0.12),
        new THREE.Vector3(cx - RING_R + 0.3, top - 0.13, z + (i - 1) * 0.12),
      ]);
      g.add(new THREE.Mesh(new THREE.TubeGeometry(path, 16, 0.035, 6, false), mat(leadColor[name], { roughness: 0.4 })));
    });
    legend.position.set(plugX - 0.45, 0.005, z);
  } else {
    // a stick, or a strip of any length (see pixelBar in circuit.ts)
    const bar = pixelBar(part);
    const W = bar.w;
    const strip = part.shape === 'strip';
    const pcb = box(W, strip ? 0.06 : 0.12, PIXELS_D, mat(strip ? 0xf1f0ea : 0x1b1d22, { roughness: 0.5 }));
    pcb.position.set(x, top - (strip ? 0.03 : 0.06), z);
    // little feet, so it sits a bit off the desk like a stick with its pins soldered on
    for (const dx of [-W / 2 + 0.3, W / 2 - 0.3]) {
      const foot = box(0.3, top - 0.12, PIXELS_D * 0.8, mat(0x111111));
      foot.position.set(x + dx, (top - 0.12) / 2, z);
      g.add(foot);
    }
    g.add(pcb);
    names.forEach((name, i) => {
      const at = name === 'DOUT' ? new THREE.Vector3(x + W / 2 - 0.25, top + 0.02, z) : new THREE.Vector3(x - W / 2 + 0.25, top + 0.02, z + (i - 1) * 0.3);
      pads[name] = at;
      g.add(padMesh(padRef(part.id, name), at));
    });
    legend.position.set(x - W / 2 + 0.6, top + 0.005, z);
    for (let i = 0; i < bar.count; i++) leds.push(new THREE.Vector3(x + bar.x(i), 0, z));
  }
  g.add(legend);

  const lenses: THREE.MeshStandardMaterial[] = [];
  const halos: THREE.Sprite[] = [];
  for (const at of leds) {
    const chip = box(0.5, 0.14, 0.5, mat(0xeceae2, { roughness: 0.4 }));
    chip.position.set(at.x, top + 0.07, at.z);
    const lens = new THREE.MeshStandardMaterial({ color: 0xd8d4c6, emissive: 0x000000, emissiveIntensity: 1.6, roughness: 0.25, toneMapped: false });
    const disc = cyl(0.21, 0.03, lens);
    disc.position.set(at.x, top + 0.155, at.z);
    const halo = glowSprite(0xffffff);
    halo.scale.set(1.1, 1.1, 1);
    halo.position.set(at.x, top + 0.35, at.z);
    lenses.push(lens);
    halos.push(halo);
    g.add(chip, disc, halo);
  }
  const middle = centerOf(leds.map((p) => p.clone()));
  const level = { v: 0 };
  const tint = new THREE.Color(0xffffff);
  const hue = new THREE.Color();
  return {
    group: g,
    pads,
    glow: { at: new THREE.Vector3(middle.x, top + 1.2, middle.z), color: tint, level },
    update: (s) => {
      const colors = s.electrics.pixels.get(part.id) ?? null;
      let sum = 0;
      const mix = new THREE.Color(0, 0, 0);
      for (let i = 0; i < leds.length; i++) {
        const c = colors?.[i] ?? 0;
        const r = (c >> 16) & 0xff;
        const gr = (c >> 8) & 0xff;
        const b = c & 0xff;
        const top = Math.max(r, gr, b) / 255;
        // A dim LED looks brighter than its share of the light (see pixelLook in draw.tsx).
        const peak = Math.sqrt(top);
        sum += peak;
        if (top > 0) {
          hue.setRGB(r / 255 / top, gr / 255 / top, b / 255 / top, THREE.SRGBColorSpace);
          mix.add(hue.clone().multiplyScalar(peak));
          // Its own light, not the room's: the scene's lights would wash the colour out to white.
          lenses[i].color.copy(hue).multiplyScalar(0.15);
          lenses[i].emissive.copy(hue);
          lenses[i].emissiveIntensity = 0.35 + 0.65 * peak;
        } else {
          lenses[i].color.set(0xd8d4c6);
          lenses[i].emissive.set(0x000000);
        }
        const m = halos[i].material as THREE.SpriteMaterial;
        m.color.copy(peak > 0 ? hue : tint);
        m.opacity = peak * 0.9;
      }
      level.v = Math.min(1, sum / 3);
      if (sum > 0) tint.copy(mix.multiplyScalar(1 / sum));
    },
  };
}

function buildPart(part: CircuitPart): Built {
  switch (part.kind) {
    case 'led':
      return buildLed(part);
    case 'rgb':
      return buildRgb(part);
    case 'ultrasonic':
      return buildSonar(part);
    case 'motor':
      return buildMotor(part);
    case 'resistor':
      return buildResistor(part);
    case 'button':
      return buildButton(part);
    case 'servo':
      return buildServo(part);
    case 'lcd':
      return buildLcd(part);
    case 'pixels':
      return buildPixels(part);
    default:
      return buildInline(part);
  }
}

function forEachMaterial(root: THREE.Object3D, fn: (m: THREE.Material) => void) {
  root.traverse((o) => {
    const m = (o as THREE.Mesh).material;
    if (!m) return;
    for (const x of Array.isArray(m) ? m : [m]) fn(x);
  });
}
function disposeTree(root: THREE.Object3D) {
  root.traverse((o) => {
    (o as THREE.Mesh).geometry?.dispose();
  });
  forEachMaterial(root, (m) => {
    const map = (m as THREE.MeshStandardMaterial).map;
    if (map && map !== glowTexture) map.dispose();
    m.dispose();
  });
}

/** One of every kind of part, plain and as a see-through ghost, to compile their shaders ahead of time. */
function warmParts(): THREE.Object3D[] {
  const kinds: PartKind[] = ['led', 'rgb', 'resistor', 'button', 'tilt', 'pot', 'ldr', 'tmp36', 'buzzer', 'ir', 'servo', 'lcd', 'pixels', 'ultrasonic', 'motor'];
  const at = { c: 10, r: 3 };
  const groups: THREE.Object3D[] = [];
  for (const kind of kinds) {
    const part: CircuitPart = { id: `warm-${kind}`, kind, at, to: { c: 14, r: 3 }, pos: { x: 0, z: -6 }, color: 'red' };
    for (const ghost of [false, true]) {
      const { group } = buildPart(part);
      if (ghost) forEachMaterial(group, (m) => Object.assign(m, { transparent: true, opacity: 0.55, depthWrite: false }));
      groups.push(group);
    }
  }
  const wire = wireMesh(holePos(at), holePos({ c: 14, r: 5 }), 0x2a7bff);
  const ghostWire = wireMesh(holePos(at), holePos({ c: 14, r: 5 }), 0x888888);
  forEachMaterial(ghostWire, (m) => Object.assign(m, { transparent: true, opacity: 0.55, depthWrite: false }));
  groups.push(wire, ghostWire);
  return groups;
}

/** Waits for the browser to get on with other things (paint, input) before going on. */
const nextTask = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

// ── The whole scene ───────────────────────────────────────────────────
/**
 * How many LEDs light up what's around them. three.js builds every lit shader for a set
 * number of lights, so a light per LED meant that opening a project with another number of
 * LEDs (or adding one) recompiled every shader in the scene and froze the app for seconds.
 * The scene has this many lights from the start instead, and the LEDs borrow them; any
 * LEDs past these still glow, they just don't light up their neighbours.
 */
const LED_LIGHTS = 8;

/** Half the height of the camera's view, in cm, at zoom 1. */
const VIEW_HALF = 10;
/** The camera looks along this: the classic isometric corner. The Uno ends up top left, the breadboard runs to the bottom right. */
const ISO = new THREE.Vector3(1, 1, 1).normalize();
/** How far back the camera sits. Without perspective this only has to clear the scene. */
const CAMERA_BACK = 120;
type Target =
  | { kind: 'button'; id: string }
  | { kind: 'knob'; id: string; startY: number; startValue: number }
  | { kind: 'move'; part: CircuitPart; from: Hole | null; fromDesk: THREE.Vector3 | null; moved: CircuitPart | null };

export class SimScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  // Isometric: no perspective, so parts keep their size wherever they are. The
  // frustum is VIEW_HALF world units up and down; `zoom` does the framing.
  private camera = new THREE.OrthographicCamera(-VIEW_HALF, VIEW_HALF, VIEW_HALF, -VIEW_HALF, 0.1, 400);
  private controls: OrbitControls;
  private desk: THREE.Mesh;
  private deskShadow: THREE.Mesh;
  private boardLeds: BoardLeds;
  private circuitGroup = new THREE.Group();
  private overlay = new THREE.Group();
  private updates: NonNullable<Built['update']>[] = [];
  private pads = new Map<string, THREE.Vector3>();
  private snapshot: SimSnapshot | null = null;
  private frame = 0;
  private resize: ResizeObserver;
  private raycaster = new THREE.Raycaster();
  private drag: Target | null = null;
  private bounds = new THREE.Box3();
  private userMoved = false;

  private circuit: Circuit = { parts: [], wires: [] };
  private mode: 'play' | 'edit' = 'play';
  private tool: Tool = { kind: 'select' };
  private selected: string | null = null;
  private pending: string | null = null; // first end of a wire or resistor
  private hoverEnd: string | null = null;
  private hoverDesk: THREE.Vector3 | null = null;
  private marker: THREE.Mesh;
  private ledLights: THREE.PointLight[] = [];
  /** Nothing is drawn until every shader is ready: compiling one mid-draw holds the whole app up. */
  private started = false;
  /** On screen: hidden, the scene stops drawing. */
  private active = true;
  private disposed = false;
  /** One of every part, never shown: their materials keep the shaders parts need compiled, so building a circuit never waits on a compile. */
  private warm = new THREE.Group();
  /** Settles once the scene has been drawn for the first time. */
  readonly ready: Promise<void>;

  constructor(
    private host: HTMLElement,
    private callbacks: SceneCallbacks,
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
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
    Object.assign(sun.shadow.camera, { left: -22, right: 22, top: 22, bottom: -22 });
    sun.shadow.bias = -0.0005;
    sun.target.position.set(9, 0, 3);
    this.scene.add(sun, sun.target);

    // The desk is unlit, so it comes out exactly the sky's colour whatever the
    // lights do. Shadows fall on a see-through plane just above it.
    for (let i = 0; i < LED_LIGHTS; i++) {
      const light = new THREE.PointLight(0xffffff, 0, 4, 2);
      this.ledLights.push(light);
      this.scene.add(light);
    }

    this.desk = new THREE.Mesh(new THREE.PlaneGeometry(2000, 2000), new THREE.MeshBasicMaterial({ toneMapped: false }));
    this.desk.rotation.x = -Math.PI / 2;
    this.desk.position.y = -0.002;
    this.deskShadow = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.ShadowMaterial({ opacity: 0.2 }));
    this.deskShadow.rotation.x = -Math.PI / 2;
    this.deskShadow.position.y = -0.001;
    this.deskShadow.receiveShadow = true;
    this.scene.add(this.desk, this.deskShadow);

    const uno = buildUno();
    this.boardLeds = uno.leds;
    this.scene.add(uno.group, buildBreadboard(), this.circuitGroup, this.overlay);
    this.warm.add(...warmParts());

    this.marker = new THREE.Mesh(
      new THREE.TorusGeometry(0.13, 0.035, 8, 24),
      new THREE.MeshBasicMaterial({ color: 0x14b8a6, depthTest: false }),
    );
    this.marker.rotation.x = -Math.PI / 2;
    this.marker.renderOrder = 20;
    this.marker.visible = false;
    this.scene.add(this.marker);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.05;
    this.controls.minZoom = 0.25;
    this.controls.maxZoom = 12;
    this.controls.zoomToCursor = true;
    this.controls.addEventListener('start', () => (this.userMoved = true));

    const el = this.renderer.domElement;
    // capture, so a click on a part is ours before the camera starts turning
    el.addEventListener('pointerdown', this.onPointerDown, { capture: true });
    el.addEventListener('pointermove', this.onPointerMove);
    el.addEventListener('pointerup', this.onPointerUp);
    el.addEventListener('pointercancel', this.onPointerUp);
    el.addEventListener('pointerleave', () => this.setHover(null, null));
    el.addEventListener('contextmenu', (e) => {
      if (this.pending) {
        e.preventDefault();
        this.cancelPending();
      }
    });

    this.resize = new ResizeObserver(() => this.fitSize());
    this.resize.observe(host);
    this.setCircuit(this.circuit);
    this.fitSize();
    this.resetView();
    this.ready = this.start();
  }

  /**
   * Compiles the shaders a piece at a time, letting the app breathe in between, then
   * starts drawing. Done all at once, in the first draw, it can stall the window for
   * seconds on some machines.
   */
  private async start() {
    const pieces = [...this.scene.children.filter((o) => o !== this.circuitGroup && o !== this.overlay), ...this.warm.children];
    for (const piece of pieces) {
      if (this.disposed) return;
      await this.renderer.compileAsync(piece, this.camera, this.scene);
      await nextTask();
    }
    if (this.disposed) return;
    // What was built before the shaders were ready: its parts' shaders are compiled by now.
    this.started = true;
    this.fitSize();
    if (this.active) this.loop();
  }

  /** Shown (draws every frame) or hidden (draws nothing, costs nothing but its memory). */
  setActive(active: boolean) {
    if (active === this.active) return;
    this.active = active;
    cancelAnimationFrame(this.frame);
    if (!active) {
      this.cancelPending();
      this.setHover(null, null);
    } else if (this.started) {
      this.fitSize();
      this.loop();
    }
  }

  setDark(dark: boolean) {
    // The sky and the desk are both the app's canvas colour: Graphite (#1f1f1f)
    // in dark mode, light grey (#f9f9f9) in light mode. Both are drawn as-is,
    // with no lighting or tone mapping, so they always match.
    const canvas = dark ? 0x1f1f1f : 0xf9f9f9;
    this.scene.background = new THREE.Color(canvas);
    (this.desk.material as THREE.MeshBasicMaterial).color.set(canvas);
    (this.deskShadow.material as THREE.ShadowMaterial).opacity = dark ? 0.45 : 0.18;
  }

  update(snapshot: SimSnapshot) {
    this.snapshot = snapshot;
  }

  setMode(mode: 'play' | 'edit') {
    this.mode = mode;
    this.cancelPending();
    this.setHover(null, null);
    this.render();
  }

  setTool(tool: Tool) {
    this.tool = tool;
    this.cancelPending();
    this.renderOverlay();
  }

  setSelected(id: string | null) {
    if (id === this.selected) return;
    this.selected = id;
    this.render();
  }

  cancelPending() {
    if (!this.pending) return;
    this.pending = null;
    this.callbacks.onPending(false);
    this.renderOverlay();
  }

  setCircuit(circuit: Circuit) {
    this.circuit = circuit;
    this.render();
    // Frame the whole device (the Uno and the breadboard) and whatever is built around it.
    const box = new THREE.Box3(new THREE.Vector3(-0.8, 0, -0.3), new THREE.Vector3(BB_X + BB_W + 0.3, 1.5, BB_D + 0.3));
    if (this.circuitGroup.children.length) box.union(new THREE.Box3().setFromObject(this.circuitGroup));
    const changed = !box.equals(this.bounds);
    this.bounds = box;
    if (changed && !this.userMoved) this.resetView();
  }

  /**
   * Puts the camera back to the isometric corner, zoomed so everything is in
   * view. From there the device lies along the view's diagonal.
   */
  resetView() {
    const center = this.bounds.getCenter(new THREE.Vector3());
    this.camera.position.copy(center).addScaledVector(ISO, CAMERA_BACK);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(center);
    this.camera.updateMatrixWorld();

    // How much room the box takes on screen: its corners along the camera's right and up.
    const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 1);
    let halfW = 0;
    let halfH = 0;
    const corner = new THREE.Vector3();
    for (const x of [this.bounds.min.x, this.bounds.max.x])
      for (const y of [this.bounds.min.y, this.bounds.max.y])
        for (const z of [this.bounds.min.z, this.bounds.max.z]) {
          corner.set(x, y, z).sub(center);
          halfW = Math.max(halfW, Math.abs(corner.dot(right)));
          halfH = Math.max(halfH, Math.abs(corner.dot(up)));
        }
    const margin = 0.8;
    const aspect = this.camera.right / this.camera.top;
    this.camera.zoom = Math.min((VIEW_HALF * aspect) / (halfW + margin), VIEW_HALF / (halfH + margin));
    this.camera.updateProjectionMatrix();

    this.controls.target.copy(center);
    this.controls.update();
    this.userMoved = false;
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    this.resize.disconnect();
    this.controls.dispose();
    disposeTree(this.scene);
    disposeTree(this.warm);
    this.renderer.dispose();
    // Give the WebGL context back now: the webview only allows a few, and turning 3D
    // on and off again would otherwise pile them up until old ones are lost.
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }

  // ── Drawing the circuit ────────────────────────────────────────────
  private endPos(ref: string): THREE.Vector3 | null {
    const hole = parseHole(ref);
    if (hole) return holePos(hole);
    if (ref.startsWith('uno:')) {
      const p = UNO_PINS[ref.slice(4)];
      return p ? new THREE.Vector3(p.x, HEADER_TOP, p.z) : null;
    }
    return this.pads.get(ref)?.clone() ?? null;
  }

  private render() {
    for (const child of [...this.circuitGroup.children]) {
      disposeTree(child);
      this.circuitGroup.remove(child);
    }
    this.updates = [];
    this.pads.clear();
    const draft = this.drag?.kind === 'move' && this.drag.moved ? this.drag.moved : null;
    let lit = 0;
    for (const l of this.ledLights) l.intensity = 0;
    for (const original of this.circuit.parts) {
      const part = draft && draft.id === original.id ? draft : original;
      const built = buildPart(part);
      built.group.traverse((o) => (o.userData.partId ??= part.id));
      if (part.id === this.selected) {
        forEachMaterial(built.group, (m) => {
          const s = m as THREE.MeshStandardMaterial;
          if (s.emissive && s.emissiveIntensity === 1) {
            s.emissive.set(0x3b6cff);
            s.emissiveIntensity = 0.45;
          }
        });
      }
      this.circuitGroup.add(built.group);
      if (built.update) this.updates.push(built.update);
      const light = built.glow && this.ledLights[lit++];
      if (built.glow && light) {
        const { at, color, level } = built.glow;
        light.position.copy(at);
        light.color.set(color);
        // After the LED's own update, which works out its level (and, for an LED stick, its colour).
        this.updates.push(() => {
          light.intensity = level.v * 2.5;
          if (typeof color !== 'number') light.color.copy(color);
        });
      }
      for (const [name, at] of Object.entries(built.pads ?? {})) this.pads.set(padRef(part.id, name), at);
    }
    this.circuit.wires.forEach((w, i) => {
      const a = this.endPos(w.a);
      const b = this.endPos(w.b);
      if (!a || !b) return;
      const m = wireMesh(a, b, w.color, (i % 3) * 0.12);
      m.userData.wireId = w.id;
      if (w.id === this.selected) {
        const s = m.material as THREE.MeshStandardMaterial;
        s.emissive.set(0x3b6cff);
        s.emissiveIntensity = 0.6;
      }
      this.circuitGroup.add(m);
    });
    this.renderOverlay();
  }

  /** The things that follow the pointer in Edit mode: a ghost part, or a wire being drawn. */
  private renderOverlay() {
    for (const child of [...this.overlay.children]) {
      disposeTree(child);
      this.overlay.remove(child);
    }
    this.marker.visible = false;
    if (this.mode !== 'edit') return;
    const endAt = this.hoverEnd ? this.endPos(this.hoverEnd) : null;
    if (endAt && (this.tool.kind === 'wire' || this.tool.kind === 'resistor')) {
      this.marker.visible = true;
      this.marker.position.copy(endAt).add(new THREE.Vector3(0, 0.02, 0));
    }
    if (this.pending) {
      const a = this.endPos(this.pending);
      const b = endAt ?? (this.hoverDesk ? this.hoverDesk.clone().setY(BB_H) : null);
      if (a && b && a.distanceTo(b) > 0.05) {
        if (this.tool.kind === 'resistor') {
          const ha = parseHole(this.pending);
          const hb = this.hoverEnd ? parseHole(this.hoverEnd) : null;
          if (ha && hb) this.addGhost(buildResistor({ id: 'ghost', kind: 'resistor', at: ha, to: hb, ohms: this.tool.ohms }).group, true);
        } else {
          this.addGhost(wireMesh(a, b, this.tool.kind === 'wire' ? this.tool.color : 0x888888), true);
        }
      }
    }
    if (this.tool.kind === 'place') {
      const part = this.placement();
      if (part) {
        this.addGhost(buildPart(part).group, this.canDrop(part));
      }
    }
  }

  private addGhost(obj: THREE.Object3D, ok: boolean) {
    forEachMaterial(obj, (m) => {
      m.transparent = true;
      m.opacity = 0.55;
      m.depthWrite = false;
      if (!ok && (m as THREE.MeshStandardMaterial).color) (m as THREE.MeshStandardMaterial).color.set(0xff4d4d);
    });
    obj.traverse((o) => (o.castShadow = false));
    this.overlay.add(obj);
  }

  /** The part the Place tool would drop at the pointer. */
  private placement(): CircuitPart | null {
    if (this.tool.kind !== 'place') return null;
    const p = this.tool.part;
    if (isDeskPart(p.kind)) {
      return this.hoverDesk ? { ...p, id: 'ghost', pos: { x: this.hoverDesk.x, z: this.hoverDesk.z } } : null;
    }
    const hole = this.hoverEnd ? parseHole(this.hoverEnd) : null;
    return hole ? { ...p, id: 'ghost', at: hole } : null;
  }

  private canDrop(part: CircuitPart, ignoreId?: string) {
    return isDeskPart(part.kind) || canPlace(this.circuit, part, ignoreId);
  }

  // ── Pointer ────────────────────────────────────────────────────────
  private ray(e: PointerEvent) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    return this.raycaster.ray;
  }

  private planeHit(y: number) {
    return this.raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -y), new THREE.Vector3());
  }

  /** The hole, header socket or pad under the pointer. */
  private endUnder(): string | null {
    const padMeshes: THREE.Object3D[] = [];
    this.circuitGroup.traverse((o) => o.userData.pad && padMeshes.push(o));
    const padHit = this.raycaster.intersectObjects(padMeshes, false)[0];
    if (padHit) return padHit.object.userData.pad as string;
    const top = this.planeHit(HEADER_TOP);
    if (top) {
      let best: string | null = null;
      let bestD = Infinity;
      for (const [name, p] of Object.entries(UNO_PINS)) {
        if (Math.abs(p.x - top.x) > PITCH / 2 + 0.02 || Math.abs(p.z - top.z) > 0.35) continue;
        const d = Math.hypot(p.x - top.x, p.z - top.z);
        if (d < bestD) {
          bestD = d;
          best = `uno:${name}`;
        }
      }
      if (best) return best;
    }
    const bb = this.planeHit(BB_H);
    if (bb) {
      const c = Math.round((bb.x - BB_X - 0.4) / PITCH);
      let r = -1;
      let bestD = 0.14;
      ROW_Z.forEach((z, i) => {
        if (Math.abs(z - bb.z) < bestD) {
          bestD = Math.abs(z - bb.z);
          r = i;
        }
      });
      if (r >= 0 && Math.abs(colX(c) - bb.x) < 0.14 && holeExists(c, r)) return holeRef({ c, r });
    }
    return null;
  }

  private objectUnder(): { partId?: string; wireId?: string; button?: string; knob?: string; tilt?: string } | null {
    for (const hit of this.raycaster.intersectObjects(this.circuitGroup.children, true)) {
      const d = hit.object.userData;
      if (d.button || d.knob || d.tilt || d.partId || d.wireId) return d;
    }
    return null;
  }

  private setHover(end: string | null, desk: THREE.Vector3 | null) {
    const changed = end !== this.hoverEnd || (desk && !this.hoverDesk) || (!desk && this.hoverDesk) || (desk && this.hoverDesk && desk.distanceTo(this.hoverDesk) > 0.05);
    this.hoverEnd = end;
    this.hoverDesk = desk;
    if (changed) {
      this.callbacks.onHover(end);
      this.renderOverlay();
    }
  }

  private onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    this.ray(e);
    const el = this.renderer.domElement;
    const capture = () => {
      this.controls.enabled = false;
      el.setPointerCapture(e.pointerId);
    };

    // With the Pick tool, buttons press and knobs turn (drag up and down), as in the 2D view.
    if (this.mode === 'play' || this.tool.kind === 'select') {
      const hit = this.objectUnder();
      if (hit?.button) {
        capture();
        e.stopPropagation();
        this.drag = { kind: 'button', id: hit.button };
        this.callbacks.onPress(hit.button, true);
        if (this.mode === 'edit') this.callbacks.onSelect(hit.button);
        return;
      } else if (hit?.knob) {
        capture();
        e.stopPropagation();
        this.drag = { kind: 'knob', id: hit.knob, startY: e.clientY, startValue: this.callbacks.getValue(hit.knob) };
        if (this.mode === 'edit') this.callbacks.onSelect(hit.knob);
        return;
      } else if (hit?.tilt) {
        // A click tips a tilt switch over; another stands it up again.
        e.stopPropagation();
        this.callbacks.onPress(hit.tilt, !this.snapshot?.pressed.has(hit.tilt));
        if (this.mode === 'edit') this.callbacks.onSelect(hit.tilt);
        return;
      }
      if (this.mode === 'play') return;
    }

    const tool = this.tool;
    if (tool.kind === 'place') {
      const part = this.placement();
      if (part && this.canDrop(part)) {
        const id = `${part.kind}-${Date.now().toString(36)}`;
        this.callbacks.onChange({ ...this.circuit, parts: [...this.circuit.parts, { ...part, id }] });
        this.callbacks.onSelect(id);
      }
      e.stopPropagation();
      return;
    }
    if (tool.kind === 'wire' || tool.kind === 'resistor') {
      const end = this.endUnder();
      if (!end) return; // let the camera turn
      e.stopPropagation();
      if (tool.kind === 'resistor' && !parseHole(end)) return; // resistor legs go in breadboard holes
      if (!this.pending) {
        this.pending = end;
        this.callbacks.onPending(true);
        this.renderOverlay();
        return;
      }
      if (end === this.pending) return this.cancelPending();
      const id = `${tool.kind}-${Date.now().toString(36)}`;
      const next =
        tool.kind === 'wire'
          ? { ...this.circuit, wires: [...this.circuit.wires, { id, a: this.pending, b: end, color: tool.color }] }
          : { ...this.circuit, parts: [...this.circuit.parts, { id, kind: 'resistor' as const, ohms: tool.ohms, at: parseHole(this.pending)!, to: parseHole(end)! }] };
      this.pending = null;
      this.callbacks.onPending(false);
      this.callbacks.onChange(next);
      return;
    }
    // Select tool: pick a part or wire, and start dragging a part.
    const hit = this.objectUnder();
    const id = hit?.partId ?? hit?.wireId ?? null;
    this.callbacks.onSelect(id);
    const part = hit?.partId ? this.circuit.parts.find((p) => p.id === hit.partId) : undefined;
    if (part) {
      capture();
      e.stopPropagation();
      const end = this.endUnder();
      this.drag = {
        kind: 'move',
        part,
        from: end ? parseHole(end) : null,
        fromDesk: this.planeHit(0),
        moved: null,
      };
    }
  };

  private onPointerMove = (e: PointerEvent) => {
    this.ray(e);
    const drag = this.drag;
    if (drag?.kind === 'knob') {
      const v = drag.startValue + (drag.startY - e.clientY) * 6;
      this.callbacks.onTurn(drag.id, Math.max(0, Math.min(1023, v)));
      return;
    }
    if (drag?.kind === 'move') {
      const part = drag.part;
      let moved: CircuitPart | null = null;
      if (part.pos && drag.fromDesk) {
        const p = this.planeHit(0);
        if (p) moved = { ...part, pos: { x: part.pos.x + p.x - drag.fromDesk.x, z: part.pos.z + p.z - drag.fromDesk.z } };
      } else if (part.at && drag.from) {
        const end = this.endUnder();
        const h = end ? parseHole(end) : null;
        if (h) {
          const dc = h.c - drag.from.c;
          const dr = h.r - drag.from.r;
          const shift = (x: Hole | undefined) => (x ? { c: x.c + dc, r: x.r + dr } : x);
          const candidate = { ...part, at: shift(part.at), to: shift(part.to) };
          if (this.canDrop(candidate, part.id)) moved = candidate;
        }
      }
      if (moved && JSON.stringify(moved) !== JSON.stringify(drag.moved)) {
        drag.moved = moved;
        this.render();
      }
      return;
    }
    if (this.mode === 'play') {
      const hit = this.objectUnder();
      this.renderer.domElement.style.cursor = hit?.button || hit?.knob || hit?.tilt ? 'pointer' : 'grab';
      return;
    }
    const end = this.endUnder();
    const desk = this.tool.kind === 'place' ? this.planeHit(0) : null;
    this.setHover(end, desk);
    const hit = this.tool.kind === 'select' ? this.objectUnder() : null;
    this.renderer.domElement.style.cursor = this.tool.kind === 'select' ? (hit?.partId ? 'move' : hit?.wireId ? 'pointer' : 'grab') : end || desk ? 'crosshair' : 'grab';
  };

  private onPointerUp = (e: PointerEvent) => {
    const drag = this.drag;
    if (!drag) return;
    this.drag = null;
    this.controls.enabled = true;
    const el = this.renderer.domElement;
    if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
    if (drag.kind === 'button') this.callbacks.onPress(drag.id, false);
    if (drag.kind === 'move' && drag.moved) {
      const moved = drag.moved;
      this.callbacks.onChange({ ...this.circuit, parts: this.circuit.parts.map((p) => (p.id === moved.id ? moved : p)) });
    }
  };

  // ── internals ──────────────────────────────────────────────────────
  private fitSize() {
    // Hidden, the host has no size: keep the last one until it's back.
    if (!this.active) return;
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(w, h);
    this.camera.left = (-VIEW_HALF * w) / h;
    this.camera.right = (VIEW_HALF * w) / h;
    this.camera.updateProjectionMatrix();
    if (!this.userMoved && !this.bounds.isEmpty()) this.resetView();
    // Changing the canvas's size wipes it, and the next turn of the loop comes a frame
    // later: draw now, or the view blinks empty while the window is being resized.
    this.draw();
  }

  private draw() {
    if (!this.started || !this.active) return;
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  private loop = () => {
    this.frame = requestAnimationFrame(this.loop);
    const t = performance.now();
    const s = this.snapshot;
    if (s) {
      for (const u of this.updates) u(s, t);
      const l = this.boardLeds;
      const set = (m: THREE.Mesh, on: number) => ((m.material as THREE.MeshStandardMaterial).emissiveIntensity = on * 2.5);
      set(l.ON, s.power ? 1 : 0);
      // the L LED is wired to pin 13 on the board itself
      set(l.L, s.modes[13] === 'output' || s.modes[13] === 'pwm' ? (s.levels[13] ?? 0) / 255 : 0);
    }
    this.draw();
  };
}
