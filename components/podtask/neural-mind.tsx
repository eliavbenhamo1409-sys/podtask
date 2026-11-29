"use client";

import { useEffect, useRef, type CSSProperties } from "react";
import { cn } from "@/lib/utils";

/**
 * The neural mind: Podtask's brand signature (DESIGN.md §6). A slowly turning
 * sphere of ~530 connected nodes (an outer shell and a smaller inner core)
 * with sparks running along the edges.
 *
 *   listening  sparks flow inward, from the shell to the core
 *   thinking   nodes fire and the activity spreads to their neighbours
 *   speaking   sparks flow outward and the sphere breathes with `level`
 *   idle       a slow listening pulse
 *
 * `level` is the raw analyser level of Aria's voice (the same scale VoiceBars
 * gets, usually 0..0.25). It is read every frame from a ref, so a parent
 * re-rendering 60 times a second never restarts the animation.
 *
 * Ported from the "Podtask Dashboard 17d" mockup (the `_mind` canvas, ocean
 * palette); the mockup's fake 26 s state cycle survives only as `ambient`.
 */

export type MindState = "idle" | "listening" | "thinking" | "speaking";
export type MindTone = "night" | "day";

interface NeuralMindProps {
  /** CSS size of the square box. Defaults to filling the parent. */
  size?: number | string;
  state?: MindState;
  /** Raw voice level (0..~0.25). Omit to let `speaking` breathe on its own. */
  level?: number;
  /** "night" on navy panels (the intended look), "day" on cream. */
  tone?: MindTone;
  /** Cycle listening → thinking → speaking by itself (dashboard, login). */
  ambient?: boolean;
  /** Tilt towards the pointer and fire a node on click. */
  interactive?: boolean;
  /** Draw the floor glow and the voice line under the sphere. */
  stage?: boolean;
  className?: string;
  style?: CSSProperties;
  /** Accessible name; without it the canvas is decorative (aria-hidden). */
  label?: string;
}

type Palette = {
  front: string;
  back: string;
  core: string;
  glow: string;
  spark: string;
  line: string;
  dot: string;
  osc: string;
  /** Composite mode for glows and sparks: additive on navy, normal on cream. */
  blend: GlobalCompositeOperation;
  /** Scale for every glow/edge alpha (cream needs less). */
  glowK: number;
};

const PALETTES: Record<MindTone, Palette> = {
  night: {
    front: "246,245,241",
    back: "24,125,131",
    core: "38,158,164",
    glow: "24,125,131",
    spark: "226,184,128",
    line: "#ecd3ad",
    dot: "#fbfaf6",
    osc: "rgba(214,166,108,.85)",
    blend: "lighter",
    glowK: 1,
  },
  day: {
    front: "32,59,80",
    back: "150,190,194",
    core: "24,125,131",
    glow: "24,125,131",
    spark: "214,166,108",
    line: "#187D83",
    dot: "#203B50",
    osc: "rgba(24,125,131,.7)",
    blend: "source-over",
    glowK: 0.55,
  },
};

const STATE_INDEX: Record<MindState, 0 | 1 | 2> = {
  idle: 0,
  listening: 0,
  thinking: 1,
  speaking: 2,
};

type Node = {
  x: number;
  y: number;
  z: number;
  L: 0 | 1;
  ph: number;
  hub: boolean;
  nb: Array<[number, Edge]>;
};
type Edge = { a: number; b: number; L: 0 | 1 | 2; len: number };
type Sat = { th: number; y: number; r: number; f: number; sp: number; w: number };
type Spark = { e: Edge; s: number; d: number; t0: number; dur: number; str: number };

type Geometry = { nodes: Node[]; edges: Edge[]; cross: Edge[]; sat: Sat[] };

const SHELL = 420;
const CORE = 110;

/** Geometry is palette-free and deterministic: build it once per page. */
let geometryCache: Geometry | null = null;

function buildGeometry(): Geometry {
  if (geometryCache) return geometryCache;
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const fib = (n: number, r: number, jit: number) => {
    const a: Array<{ x: number; y: number; z: number }> = [];
    for (let i = 0; i < n; i++) {
      const y = 1 - ((i + 0.5) / n) * 2;
      const rr = Math.sqrt(1 - y * y);
      const th = i * 2.399963 + (rnd() - 0.5) * jit;
      const k = r * (0.94 + rnd() * 0.1);
      a.push({ x: Math.cos(th) * rr * k, y: y * k, z: Math.sin(th) * rr * k });
    }
    return a;
  };
  const nodes: Node[] = [
    ...fib(SHELL, 1, 0.35).map((p) => ({ ...p, L: 0 as const, ph: 0, hub: false, nb: [] })),
    ...fib(CORE, 0.44, 0.6).map((p) => ({ ...p, L: 1 as const, ph: 0, hub: false, nb: [] })),
  ];
  nodes.forEach((n) => {
    n.ph = rnd() * 6.283;
    n.hub = rnd() < 0.05;
  });
  const edges: Edge[] = [];
  const seen = new Set<string>();
  const add = (i: number, j: number, L: 0 | 1 | 2) => {
    const k = i < j ? `${i}:${j}` : `${j}:${i}`;
    if (seen.has(k)) return;
    seen.add(k);
    const a = nodes[i];
    const b = nodes[j];
    const e: Edge = { a: i, b: j, L, len: Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) };
    edges.push(e);
    a.nb.push([j, e]);
    b.nb.push([i, e]);
  };
  const knn = (from: number, to: number, k: number, L: 0 | 1) => {
    for (let i = from; i < to; i++) {
      const a = nodes[i];
      const ds: Array<[number, number]> = [];
      for (let j = from; j < to; j++) {
        if (j === i) continue;
        const b = nodes[j];
        ds.push([(a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2, j]);
      }
      ds.sort((p, q) => p[0] - q[0]);
      for (let q = 0; q < k; q++) add(i, ds[q][1], L);
    }
  };
  knn(0, SHELL, 3, 0);
  knn(SHELL, SHELL + CORE, 3, 1);
  // Every other core node reaches out to the shell node it faces.
  for (let i = SHELL; i < SHELL + CORE; i += 2) {
    const a = nodes[i];
    const l = Math.hypot(a.x, a.y, a.z) || 1;
    let best = 0;
    let bd = -2;
    for (let j = 0; j < SHELL; j++) {
      const b = nodes[j];
      const dd = (a.x * b.x + a.y * b.y + a.z * b.z) / l;
      if (dd > bd) {
        bd = dd;
        best = j;
      }
    }
    add(i, best, 2);
  }
  const sat: Sat[] = [];
  for (let i = 0; i < 90; i++) {
    sat.push({
      th: rnd() * 6.283,
      y: rnd() * 2 - 1,
      r: 1.18 + rnd() * 0.5,
      f: rnd(),
      sp: 0.04 + rnd() * 0.08,
      w: 0.5 + rnd(),
    });
  }
  geometryCache = { nodes, edges, cross: edges.filter((e) => e.L === 2), sat };
  return geometryCache;
}

function sprite(col: string): HTMLCanvasElement {
  const s = document.createElement("canvas");
  s.width = s.height = 64;
  const x = s.getContext("2d");
  if (x) {
    const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, `rgba(${col},1)`);
    gr.addColorStop(0.22, `rgba(${col},.6)`);
    gr.addColorStop(1, `rgba(${col},0)`);
    x.fillStyle = gr;
    x.fillRect(0, 0, 64, 64);
  }
  return s;
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

export function NeuralMind({
  size,
  state = "idle",
  level,
  tone = "night",
  ambient = false,
  interactive = true,
  stage = false,
  className,
  style,
  label,
}: NeuralMindProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // Live inputs, read by the frame loop without restarting it.
  const live = useRef({ state, level, ambient, interactive, stage });
  useEffect(() => {
    live.current = { state, level, ambient, interactive, stage };
  }, [state, level, ambient, interactive, stage]);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const g = c.getContext("2d");
    if (!g) return;

    const P = PALETTES[tone];
    const G = buildGeometry();
    const N = G.nodes.length;
    const px = new Float32Array(N);
    const py = new Float32Array(N);
    const pz = new Float32Array(N);
    const act = new Float32Array(N);
    const last = new Float32Array(N).fill(-9);
    const ord = Array.from({ length: N }, (_, i) => i);
    // Satellites drift per instance (the geometry itself is shared).
    const sat = G.sat.map((s) => ({ ...s }));
    const hist = new Float32Array(180);
    const SI = sprite(P.front);
    const SC = sprite(P.core);
    const SW = sprite(P.spark);
    const bk = P.back.split(",").map(Number);
    const fr = P.front.split(",").map(Number);
    const mix = (w: number) => bk.map((v, i) => Math.round(v + (fr[i] - v) * w)).join(",");

    const M = {
      sparks: [] as Spark[],
      hi: 0,
      ht: 0,
      env: 0.2,
      tx: 0,
      ty: 0,
      rot: 0,
      spd: 0.05,
      dir: 0,
      acc: 0,
      flash: 0,
      lt: -1,
    };

    const still =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let W = 0;
    let H = 0;
    let dpr = 1;
    const resize = () => {
      W = c.clientWidth;
      H = c.clientHeight;
      dpr = Math.min(1.5, window.devicePixelRatio || 1);
      const pw = Math.round(W * dpr);
      const ph = Math.round(H * dpr);
      if (c.width !== pw || c.height !== ph) {
        c.width = pw;
        c.height = ph;
      }
    };

    let pointer: { x: number; y: number } | null = null;
    let click: { x: number; y: number } | null = null;
    const onMove = (ev: PointerEvent) => {
      pointer = { x: ev.clientX, y: ev.clientY };
    };
    const onLeave = () => {
      pointer = null;
    };
    const onDown = (ev: PointerEvent) => {
      click = { x: ev.clientX, y: ev.clientY };
    };

    const frame = (ms: number) => {
      if (!W || !H) return;
      const { state: st0, level: lvl, ambient: amb, interactive: inter, stage: stg } = live.current;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, W, H);
      const t = ms / 1000;
      const dt = Math.min(0.05, Math.max(0.001, M.lt < 0 ? 0.016 : t - M.lt));
      M.lt = t;

      const st: 0 | 1 | 2 = amb
        ? (() => {
            const cyc = t % 26;
            return cyc < 10 ? 0 : cyc < 15 ? 1 : 2;
          })()
        : STATE_INDEX[st0];
      const idle = !amb && st0 === "idle";
      const voice = typeof lvl === "number" ? clamp01(lvl * 4) : null;

      let envT: number;
      if (st === 0) envT = (idle ? 0.12 : 0.16) + 0.05 * Math.sin(t * 1.3);
      else if (st === 1) envT = 0.28 + 0.05 * Math.sin(t * 1.6);
      else if (voice !== null) envT = 0.18 + 0.62 * voice;
      else
        envT =
          0.24 +
          0.34 *
            Math.pow(Math.abs(Math.sin(t * 2.6 + Math.sin(t * 0.9) * 1.1)), 1.5) *
            (0.6 + 0.4 * Math.sin(t * 0.5));
      // Speech moves fast; the rest drifts.
      M.env += (envT - M.env) * Math.min(1, dt * (st === 2 && voice !== null ? 9 : 2.5));
      const E = M.env;
      M.ht += dt;
      while (M.ht > 1 / 45) {
        M.ht -= 1 / 45;
        hist[M.hi] = E;
        M.hi = (M.hi + 1) % hist.length;
      }

      const r0 = c.getBoundingClientRect();
      const inside =
        inter &&
        pointer !== null &&
        pointer.x > r0.left &&
        pointer.x < r0.right &&
        pointer.y > r0.top &&
        pointer.y < r0.bottom;
      const mx = inside && pointer ? (pointer.x - r0.left) / r0.width - 0.5 : 0;
      const my = inside && pointer ? (pointer.y - r0.top) / r0.height - 0.5 : 0;
      const ea = Math.min(1, dt * 1.2);
      M.tx += (mx - M.tx) * ea;
      M.ty += (my - M.ty) * ea;
      M.spd += ([0.045, 0.08, 0.06][st] - M.spd) * Math.min(1, dt * 0.6);
      M.rot += dt * M.spd;
      M.dir += ([-1, 0, 1][st] - M.dir) * Math.min(1, dt * 0.5);

      const cx = W / 2 + M.tx * (W * 0.065);
      const cy = H * (stg ? 0.44 : 0.5) + M.ty * (H * 0.04);
      const R = H * (stg ? 0.29 : 0.3) * (1 + E * 0.035);
      // Glows and dots were tuned for a ~400px box (R ≈ 120). Scale them with
      // the sphere so a small mind stays crisp instead of a white blob.
      const SZ = Math.min(1.35, Math.max(0.38, R / 120));
      const ry = M.rot + M.tx * 0.8;
      const rx = 0.3 + M.ty * 0.5 + Math.sin(t * 0.19) * 0.05;
      const ryc = -M.rot * 1.7 + M.tx * 0.4;
      const cY = Math.cos(ry);
      const sY = Math.sin(ry);
      const cX = Math.cos(rx);
      const sX = Math.sin(rx);
      const cC = Math.cos(ryc);
      const sC = Math.sin(ryc);
      const proj = (x: number, y: number, z: number, core: boolean): [number, number, number] => {
        const a = core ? cC : cY;
        const b = core ? sC : sY;
        const x1 = x * a + z * b;
        const z1 = -x * b + z * a;
        const y2 = y * cX - z1 * sX;
        const z2 = y * sX + z1 * cX;
        const p = 3.2 / (3.2 - z2);
        return [cx + x1 * R * p, cy + y2 * R * p, z2];
      };

      const { nodes, edges } = G;
      const dec = Math.pow(0.45, dt);
      for (let i = 0; i < N; i++) {
        const n = nodes[i];
        const wob =
          1 +
          0.035 * Math.sin(n.x * 2.3 + t * 0.32 + n.ph * 0.3) * Math.sin(n.y * 2.9 - t * 0.24) +
          0.02 * E * Math.sin(t * 1.2 + n.ph) +
          (st === 2 ? 0.03 * E * Math.sin(t * 7 + n.ph * 2) : 0);
        const q = proj(n.x * wob, n.y * wob, n.z * wob, n.L === 1);
        px[i] = q[0];
        py[i] = q[1];
        pz[i] = q[2];
        act[i] *= dec;
      }

      const fire = (i: number, str: number, from: number) => {
        act[i] = Math.max(act[i], str);
        if (t - last[i] < 1.4 || str < 0.3 || M.sparks.length > 160) return;
        last[i] = t;
        for (const [j, e] of nodes[i].nb) {
          if (j === from || Math.random() > 0.42) continue;
          M.sparks.push({ e, s: i, d: j, t0: t, dur: 0.5 + e.len * 1.6, str: str * 0.74 });
        }
      };

      M.acc += dt * [idle ? 0.25 : 0.45, 1.1, 0.6 + E * 0.9][st] * (inside ? 1.25 : 1);
      while (M.acc > 1) {
        M.acc -= 1;
        if (st === 1) {
          let i = Math.floor(Math.random() * SHELL);
          if (pz[i] < -0.2) i = Math.floor(Math.random() * SHELL);
          fire(i, 1, -1);
        } else {
          const e = G.cross[Math.floor(Math.random() * G.cross.length)];
          const inward = st === 0;
          const s = inward ? e.b : e.a;
          const dn = inward ? e.a : e.b;
          act[s] = Math.max(act[s], 0.8);
          M.sparks.push({ e, s, d: dn, t0: t, dur: 1.4 + e.len * 1.2, str: inward ? 0.6 : 0.8 });
        }
      }

      if (click) {
        const k0 = click;
        click = null;
        if (inter && k0.x > r0.left && k0.x < r0.right && k0.y > r0.top && k0.y < r0.bottom) {
          const lx = k0.x - r0.left;
          const ly = k0.y - r0.top;
          let best = -1;
          let bd = 1e9;
          for (let i = 0; i < SHELL; i++) {
            if (pz[i] < 0) continue;
            const dd = (px[i] - lx) ** 2 + (py[i] - ly) ** 2;
            if (dd < bd) {
              bd = dd;
              best = i;
            }
          }
          if (best >= 0) {
            last[best] = -9;
            fire(best, 1, -1);
            M.flash = 1;
          }
        }
      }
      M.flash *= Math.pow(0.25, dt);

      const K = P.glowK;
      const at = g.createRadialGradient(cx, cy, R * 0.3, cx, cy, R * 1.75);
      at.addColorStop(0, `rgba(${P.glow},${((0.1 + E * 0.08) * K).toFixed(3)})`);
      at.addColorStop(1, `rgba(${P.glow},0)`);
      g.fillStyle = at;
      g.fillRect(0, 0, W, H);

      if (stg) {
        g.save();
        g.translate(cx, cy + R * 1.34);
        g.scale(1, 0.12);
        const fl = g.createRadialGradient(0, 0, 0, 0, 0, R);
        fl.addColorStop(0, `rgba(${P.core},${((0.2 + E * 0.18) * K).toFixed(3)})`);
        fl.addColorStop(1, `rgba(${P.core},0)`);
        g.fillStyle = fl;
        g.beginPath();
        g.arc(0, 0, R, 0, 6.283);
        g.fill();
        g.restore();
      }

      const sq: Array<[number, number, number, number, number]> = [];
      for (const s of sat) {
        s.f += dt * s.sp * M.dir * 0.7;
        s.f -= Math.floor(s.f);
        s.th += dt * s.sp * 0.25;
        const rr = s.r + (s.f - 0.5) * 0.55;
        const rh = Math.sqrt(Math.max(0, 1 - s.y * s.y)) * rr;
        const q = proj(Math.cos(s.th) * rh, s.y * rr, Math.sin(s.th) * rh, false);
        sq.push([q[0], q[1], clamp01((q[2] / rr + 1) / 2), s.w, Math.sin(Math.PI * s.f)]);
      }
      const drawSat = (front: boolean) => {
        for (const q of sq) {
          if (q[2] >= 0.5 !== front) continue;
          const sz = (2.2 + 3.4 * q[2]) * q[3] * SZ;
          g.globalAlpha = (0.08 + 0.42 * q[2]) * (0.3 + 0.7 * q[4]) * (K < 1 ? 0.8 : 1);
          g.drawImage(SI, q[0] - sz / 2, q[1] - sz / 2, sz, sz);
        }
        g.globalAlpha = 1;
      };
      drawSat(false);

      g.globalCompositeOperation = P.blend;
      const cl = g.createRadialGradient(cx, cy, 0, cx, cy, R * 0.7);
      cl.addColorStop(
        0,
        `rgba(${P.core},${(Math.min(0.6, 0.14 + E * 0.2 + M.flash * 0.25) * K).toFixed(3)})`,
      );
      cl.addColorStop(1, `rgba(${P.core},0)`);
      g.fillStyle = cl;
      g.fillRect(cx - R, cy - R, R * 2, R * 2);
      g.globalCompositeOperation = "source-over";

      // Edges in 8 depth buckets: far ones faint and teal, near ones bright.
      const B = 8;
      const paths: Edge[][] = Array.from({ length: B }, () => []);
      for (const e of edges) {
        const w = clamp01(((pz[e.a] + pz[e.b]) / 2 + 1.05) / 2.1);
        paths[Math.min(B - 1, Math.floor(w * B))].push(e);
      }
      g.lineCap = "round";
      for (let b = 0; b < B; b++) {
        const w = (b + 0.5) / B;
        g.strokeStyle = `rgba(${mix(w)},${(0.04 + 0.34 * Math.pow(w, 1.6)).toFixed(3)})`;
        g.lineWidth = (0.45 + 0.7 * w) * Math.max(0.6, SZ);
        g.beginPath();
        for (const e of paths[b]) {
          const ax = px[e.a];
          const ay = py[e.a];
          const bx = px[e.b];
          const by = py[e.b];
          const m1 = (ax + bx) / 2;
          const m2 = (ay + by) / 2;
          const k = e.L === 1 ? 0.02 : 0.07;
          g.moveTo(ax, ay);
          g.quadraticCurveTo(m1 + (m1 - cx) * k, m2 + (m2 - cy) * k, bx, by);
        }
        g.stroke();
      }

      g.globalCompositeOperation = P.blend;
      const keep: Spark[] = [];
      for (const s of M.sparks) {
        const u = (t - s.t0) / s.dur;
        if (u >= 1) {
          fire(s.d, s.str, s.s);
          continue;
        }
        keep.push(s);
        const e = s.e;
        const ax = px[s.s];
        const ay = py[s.s];
        const bx = px[s.d];
        const by = py[s.d];
        const k = e.L === 1 ? 0.02 : 0.07;
        const m1 = (ax + bx) / 2;
        const m2 = (ay + by) / 2;
        const qx = m1 + (m1 - cx) * k;
        const qy = m2 + (m2 - cy) * k;
        const w = clamp01(((pz[s.s] + pz[s.d]) / 2 + 1.05) / 2.1);
        const life = Math.sin(Math.PI * Math.max(0, u));
        g.globalAlpha = s.str * 0.32 * life * (0.25 + 0.75 * w);
        g.strokeStyle = P.line;
        g.lineWidth = (0.9 + w * 0.6) * Math.max(0.6, SZ);
        g.beginPath();
        g.moveTo(ax, ay);
        g.quadraticCurveTo(qx, qy, bx, by);
        g.stroke();
        for (let m = 0; m < 4; m++) {
          const uu = u - m * 0.045;
          if (uu < 0) break;
          const o = 1 - uu;
          const x = o * o * ax + 2 * o * uu * qx + uu * uu * bx;
          const y = o * o * ay + 2 * o * uu * qy + uu * uu * by;
          const sz = (5 + 6 * s.str) * (0.55 + 0.6 * w) * (1 - m * 0.2) * SZ;
          g.globalAlpha =
            (0.2 + 0.6 * w) * (1 - m * 0.28) * Math.min(1, s.str * 1.1) * life;
          g.drawImage(SW, x - sz / 2, y - sz / 2, sz, sz);
        }
      }
      M.sparks = keep;
      g.globalCompositeOperation = "source-over";

      ord.sort((a, b) => pz[a] - pz[b]);
      for (const i of ord) {
        const n = nodes[i];
        const w = clamp01((pz[i] + 1.05) / 2.1);
        const core = n.L === 1;
        const blur = Math.min(1, Math.abs(w - 0.78) * 1.6);
        const base = (core ? 0.7 : 1) * (0.7 + 1.7 * w) * (n.hub ? 1.7 : 1) * SZ;
        const sz = base * (3.2 + blur * 7);
        g.globalAlpha = (core ? 0.26 : 0.38) * (0.25 + 0.75 * w) * (1 - blur * 0.55);
        g.drawImage(core ? SC : SI, px[i] - sz / 2, py[i] - sz / 2, sz, sz);
        if (blur < 0.35) {
          g.globalAlpha = (0.5 + 0.5 * w) * (1 - blur * 2);
          g.fillStyle = P.dot;
          g.beginPath();
          g.arc(px[i], py[i], base * 0.62, 0, 6.283);
          g.fill();
        }
        const a = act[i];
        if (a > 0.02) {
          g.globalCompositeOperation = P.blend;
          const s2 = base * (6 + a * 10);
          g.globalAlpha = a * (0.25 + 0.45 * w);
          g.drawImage(SW, px[i] - s2 / 2, py[i] - s2 / 2, s2, s2);
          g.globalCompositeOperation = "source-over";
        }
      }
      g.globalAlpha = 1;
      drawSat(true);

      if (!stg) return;
      // The voice line: the recent envelope, mirrored around the centre.
      g.lineWidth = 1.1;
      g.strokeStyle = P.osc;
      g.beginPath();
      const HL = hist.length;
      const oy = Math.min(H - 12, cy + R * 1.62);
      const ow = R * 0.95;
      const ox = W / 2;
      for (let k = 0; k <= 140; k++) {
        const u = k / 140;
        const back = Math.floor(Math.abs(u - 0.5) * 2 * (HL - 1));
        const h = hist[(M.hi - 1 - back + HL * 2) % HL];
        const win = Math.pow(Math.sin(Math.PI * u), 1.4);
        const y = oy + Math.sin(k * 0.6 - t * 3.2) * h * 11 * win;
        const x = ox - ow + u * ow * 2;
        if (k) g.lineTo(x, y);
        else g.moveTo(x, y);
      }
      g.stroke();
    };

    let raf = 0;
    let onScreen = true;
    let running = false;
    const loop = (ms: number) => {
      frame(ms);
      raf = requestAnimationFrame(loop);
    };
    const start = () => {
      if (running || still) return;
      if (!onScreen || document.hidden) return;
      running = true;
      raf = requestAnimationFrame(loop);
    };
    const stop = () => {
      running = false;
      cancelAnimationFrame(raf);
    };
    // Reduced motion: one settled frame (a few seconds in, so sparks exist).
    const drawStill = () => {
      resize();
      M.lt = -1;
      for (let k = 0; k < 90; k++) frame(24000 + k * 33);
    };

    resize();
    const ro = new ResizeObserver(() => {
      resize();
      if (still) drawStill();
    });
    ro.observe(c);
    const io = new IntersectionObserver(
      ([entry]) => {
        onScreen = entry?.isIntersecting ?? true;
        if (onScreen) start();
        else stop();
      },
      { rootMargin: "80px" },
    );
    io.observe(c);
    const onVis = () => {
      if (document.hidden) stop();
      else start();
    };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("pointerleave", onLeave);
    c.addEventListener("pointerdown", onDown);

    if (still) drawStill();
    else start();

    return () => {
      stop();
      ro.disconnect();
      io.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerleave", onLeave);
      c.removeEventListener("pointerdown", onDown);
    };
  }, [tone]);

  // A canvas is a replaced element: without an explicit CSS size it takes
  // its bitmap size, which the resize observer would then keep doubling.
  const box: CSSProperties =
    size === undefined
      ? { position: "absolute", inset: 0, width: "100%", height: "100%" }
      : { width: size, height: size, aspectRatio: "1 / 1" };

  return (
    <canvas
      ref={canvasRef}
      className={cn("neural-mind", className)}
      data-tone={tone}
      style={{ display: "block", ...box, ...style }}
      aria-hidden={label ? undefined : true}
      role={label ? "img" : undefined}
      aria-label={label}
    />
  );
}
