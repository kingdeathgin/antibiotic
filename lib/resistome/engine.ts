/**
 * Resistome Drift — simulation engine.
 *
 * You are one motile marine bacterium in a 20 km coastal-to-abyssal ocean.
 *
 * REFERENCE FRAME (the thing that matters most here)
 * --------------------------------------------------
 * A 2 um cell swims at ~52 um/s. Ocean currents run at 1-25 cm/s, i.e. three to
 * four orders of magnitude faster. If you advect the player through a static
 * world the current swamps all steering and the scene becomes an unreadable
 * blur -- which is also physically wrong, because a bacterium drifts *with* its
 * surrounding water and swims *relative* to it.
 *
 * So the engine keeps two positions:
 *
 *   wx, wy   world position in metres (offshore, depth). Advected by the
 *            current and by swimming. Drives every field: DOM, antibiotics,
 *            oxygen, temperature, particle abundance, bathymetry.
 *
 *   local    every entity carries coordinates in metres *relative to the
 *            player*, who sits permanently at the local origin. The current
 *            never enters the local frame: you and your neighbours share a
 *            water parcel. Swimming slides the scene past you; particles sink
 *            through it; grazers chase you.
 *
 * Time compression is therefore the traversal tool. At x1 you are doing
 * microbiology. At x120-x1200 your 52 um/s becomes 6-62 mm/s of effective
 * ground speed, enough to pick a depth and ride a different current -- which is
 * how plankton actually get anywhere.
 */

export const UM = 1e-6;
const TAU = Math.PI * 2;
// The local pool radius TRACKS THE ZOOM. Seawater holds ~1e6 cells/mL, i.e. one
// cell per ~100 um, so a pool spread over a fixed 4 mm put 0.003 entities inside
// a 140 um view -- an empty screen, which is honest and unplayable. Sizing the
// pool to the view instead keeps on-screen density constant at every zoom.
const R_MIN = 2.7e-4;
const GRAB = 10e-6; // how far the pilus will reach for a recipient
const R_MAX = 0.0042;
const MESO_AT = 0.0075; // view width above which we stop drawing the pool
// On-screen sinking speed of a particle relative to the water. Real rates all
// outrun a 52 um/s swimmer, so they are compressed and capped to make encounter
// possible. The SAME function drives the water rising past a rider, so a cell on
// a particle falls exactly with it and with any snow sinking at the same rate.
const sinkVis = (sd = 0) => Math.max(-60 * UM, Math.min(sd * 0.14, 60 * UM));

/* ------------------------------------------------------------------ fields */

export function floorY(x: number): number {
  if (x < 5200) return 18 + x * 0.0246 + 6 * Math.sin(x / 430);
  if (x < 8600) return 146 + (x - 5200) * 0.492 + 40 * Math.sin(x / 700);
  return 1820 + (x - 8600) * 0.0706 + 70 * Math.sin(x / 1500) + 30 * Math.cos(x / 420);
}
export const tempAt = (y: number) => 4.1 + 17.4 / (1 + Math.pow(y / 85, 2.4));
export function o2At(x: number, y: number): number {
  let o = 250 - 110 / (1 + Math.pow(y / 70, 3));
  if (x > 4200 && y > 140 && y < 620)
    o *= Math.max(0.012, 1 - 2.2 * Math.exp(-Math.pow((y - 340) / 190, 2)) * Math.min(1, (x - 4200) / 1800));
  if (y > 900) o = Math.min(170, o + (y - 900) * 0.02);
  return Math.max(0.4, o);
}
export const lightAt = (y: number) => Math.exp(-y / 19.5);

type Feature = {
  n: string; x: number; y: number; r: number; ry?: number;
  dom?: number; abx?: Record<string, number>; donor?: number;
  hot?: number; bed?: number; plast?: number; sulf?: number;
  sewer?: number; farm?: number;
};

/* Human loading is EPISODIC, which is most of the story in the wastewater
 * literature. Dry-weather effluent is a baseline; the mass flux arrives in
 * pulses. Combined sewer overflows bypass treatment entirely during rain, so
 * both drug and whole resistant gut flora go out untreated. Aquaculture doses
 * in discrete medicated-feed courses, not continuously. A static world hides
 * the one thing that makes the resistome evolve. */
let NOW = 0;
export const setNow = (tt: number) => { NOW = tt; };
// Real overflows last hours and recur after storms; real feed courses run ~10 d
// every few months. Both are COMPRESSED here, or you would never see a cycle:
// at x10 an overflow comes round every ~3 min of real time.
export const CSO_PERIOD = 900, CSO_ON = 300, CSO_PHASE = 90;  // first overflow lands at t=90 s
export const DOSE_PERIOD = 172800, DOSE_ON = 57600;    // 2 d cycle, 16 h course
export const csoOn = (tt = NOW) => (tt + CSO_PERIOD - CSO_PHASE) % CSO_PERIOD < CSO_ON;
export const doseOn = (tt = NOW) => tt % DOSE_PERIOD < DOSE_ON;
function pulse(f: Feature): number {
  if (f.sewer) return csoOn() ? 7 : 1;
  if (f.farm) return doseOn() ? 6 : 0.28;
  return 1;
}
export const FEAT: Feature[] = [
  { n: 'River mouth', x: 260, y: 4, r: 340, dom: 0.42, abx: { sul: 5.2e4, mer: 9e3 } },
  { n: 'Outfall plume', x: 900, y: 26, r: 420, dom: 0.5, abx: { tet: 9e3, sul: 2.6e4, bla: 5e3 }, donor: 0.55, sewer: 1 },
  { n: 'Diffuser port', x: 900, y: 26, r: 7, dom: 1.5, abx: { tet: 2.9e6, sul: 1.1e7, bla: 1.6e6 }, donor: 0.9, hot: 1, sewer: 1 },
  { n: 'Harbour basin', x: 1560, y: 9, r: 260, dom: 0.4, abx: { qac: 7.4e5, mer: 2.6e5 }, donor: 0.25 },
  { n: 'Net-pen wake', x: 3240, y: 16, r: 300, dom: 0.55, abx: { tet: 3.1e4 }, donor: 0.3, farm: 1 },
  { n: 'Pellet cloud', x: 3240, y: 19, r: 5, dom: 1.7, abx: { tet: 6.4e6 }, donor: 0.7, hot: 1, farm: 1 },
  { n: 'Pen sediment', x: 3268, y: 0, r: 11, dom: 2.1, abx: { tet: 2.1e7, qac: 3e5 }, donor: 0.6, hot: 1, bed: 1, farm: 1 },
  { n: 'Deep chlorophyll max', x: 4600, y: 62, r: 3400, ry: 26, dom: 0.6 },
  { n: 'Plastisphere slick', x: 9100, y: 2, r: 900, ry: 7, dom: 0.22, abx: { qac: 4e4 }, donor: 0.4, plast: 1 },
  { n: 'Shelf-break nepheloid', x: 7000, y: 0, r: 900, dom: 0.5, bed: 1 },
  { n: 'Whale fall', x: 14200, y: 0, r: 26, dom: 2.6, bed: 1, sulf: 1 },
  { n: 'Cold seep', x: 17600, y: 0, r: 70, dom: 0.9, bed: 1, sulf: 1 },
];
function feat(x: number, y: number): [Feature, number][] {
  const o: [Feature, number][] = [];
  for (const f of FEAT) {
    const fy = f.bed ? floorY(f.x) : f.y;
    const ry = f.ry || f.r;
    const d = Math.pow((x - f.x) / f.r, 2) + Math.pow((y - fy) / ry, 2);
    if (d < 9) o.push([f, Math.exp(-d * 0.72)]);
  }
  return o;
}
export function domAt(x: number, y: number): number {
  let d = 0.3 * Math.exp(-y / 160) + 0.028 + 0.05 * Math.exp(-Math.pow((y - floorY(x)) / 40, 2));
  for (const [f, w] of feat(x, y)) if (f.dom) d += f.dom * w * (f.sewer && csoOn() ? 2.4 : 1);
  return Math.min(3.4, d);
}
export function abxAt(x: number, y: number): Record<string, number> {
  const a: Record<string, number> = { tet: 0, sul: 0, bla: 0, mer: 0, qac: 0 };
  for (const [f, w] of feat(x, y)) if (f.abx) for (const k in f.abx) a[k] += f.abx[k] * w * pulse(f);
  return a;
}
export function partAb(x: number, y: number): number {
  let p = Math.pow(Math.max(y, 60) / 60, -0.82) * 2.2;
  for (const [f, w] of feat(x, y)) if (f.dom) p += f.dom * w * 0.8;
  if (y > floorY(x) - 45) p += 1.1;
  return Math.min(4, p);
}
export function curAt(x: number, y: number, t: number) {
  const sh = Math.exp(-y / 90);
  // Horizontal flow is SHEARED with depth: the cos(y/280) term speeds and slows
  // the offshore drift layer by layer (1.4 to 6 km a day), so choosing a depth is
  // still how a passenger steers. It never reverses: a shoreward return flow
  // carried a cell riding a pellet several km back toward the coast on the way
  // down, which read as the game pushing you backwards.
  const u = 0.21 * sh * Math.cos(t / 190 + x / 3400) + 0.0275 * (1 + Math.cos(y / 280)) + 0.016;
  // Vertical advection in the open ocean is of order 1e-5 m/s — a metre a day.
  // Deliberately far weaker than particle sinking (1e-4 to 1e-2 m/s), so marine
  // snow, not the current, is what carries you down the water column. Getting
  // this wrong by two orders of magnitude removes all player agency.
  let v = 1.2e-5 * Math.sin(x / 1250) + 6e-6 * Math.cos(y / 160 + t / 120);
  if (x > 5000 && x < 8800) v += 6e-5 * Math.exp(-Math.pow((x - 6700) / 1300, 2)); // shelf-break downwelling
  if (x < 1500) v -= 4e-5 * Math.exp(-Math.pow(y / 300, 2)); // coastal upwelling
  if (y > floorY(x) - 30) v *= 0.2;
  return { u, v };
}
export function zoneName(x: number, y: number): string {
  const fl = floorY(x);
  if (y > fl - 2.5) return x < 5200 ? 'Shelf sediment' : x < 8600 ? 'Continental slope' : 'Abyssal sediment';
  let best: string | null = null, bw = 0;
  for (const [f, w] of feat(x, y)) if (w > 0.3 && w > bw && !f.bed) { bw = w; best = f.n; }
  if (best) return best;
  if (y < 12) return 'Surface mixed layer';
  if (y < 42) return 'Upper mixed layer';
  if (y < 110) return 'Thermocline';
  if (o2At(x, y) < 22) return 'Oxygen minimum zone';
  if (y < 220) return 'Upper mesopelagic';
  if (y < 950) return 'Mesopelagic twilight';
  if (y < 2100) return 'Bathypelagic';
  return 'Abyssopelagic';
}

/* ------------------------------------------------------------------- genes */

export type Gene = {
  n: string; d: string; c: number;
  mic?: Record<string, number>; pump?: number; slots?: number;
  cris?: number; anox?: number; ads?: number; upt?: number;
  pays: string; drop: string;   // when it earns its keep, and when to shed it
};
export const GENE: Record<string, Gene> = {
  tetA: {
    n: 'tetA', d: 'TetA antiporter. Pumps tetracycline back out across the membrane.', c: 0.95,
    mic: { tet: 34 }, pump: 1,
    pays: 'the outfall plume and both fish pen hotspots. This is the cassette you are, so it goes all the way.',
    drop: 'never. It is you. Press G on the seafloor to write it in and win.',
  },
  sul1: {
    n: 'sul1', d: 'A dihydropteroate synthase the drug cannot bind, so folate synthesis keeps running.', c: 0.35,
    mic: { sul: 70 },
    pays: 'the whole plume. Best value in the game at 70 times the protection for a third of what tetA costs. Sulfonamides stick around because they sorb weakly and break down slowly in light.',
    drop: 'below the thermocline, where no sulfonamide reaches.',
  },
  blaT: {
    n: 'blaTEM-1', d: 'Class A beta lactamase. Cuts the drug open in the periplasm before it reaches its target.', c: 0.62,
    mic: { bla: 86 },
    pays: 'the outfall only. The diffuser is the one beta lactam source in this whole ocean.',
    drop: 'the moment you leave the plume. Nothing out there is worth 0.62 a second.',
  },
  acr: {
    n: 'acrAB-tolC', d: 'A three part efflux pump spanning both membranes. Handles almost anything.', c: 1.55,
    mic: { tet: 6, sul: 5, bla: 6, qac: 7 }, pump: 2.1,
    pays: 'a run into a lethal core when you do not know what is being dosed. It is the only gene that covers all four drug classes at once.',
    drop: 'before you dive, always. At 1.55 a second plus pumping, this is the most likely thing to starve you on the way down.',
  },
  merA: {
    n: 'merA', d: 'Mercuric reductase. Turns mercury into a vapour that drifts off.', c: 0.42,
    mic: { mer: 40 },
    pays: 'the harbour and the river mouth, which carry metals instead of drugs. This is co-selection. Metals keep resistance cassettes in a population when there is no antibiotic there at all, and it is a big reason the resistome sticks around.',
    drop: 'once you are past the harbour.',
  },
  qac: {
    n: 'qacEΔ1', d: 'A small efflux protein for quaternary ammonium biocides.', c: 0.3,
    mic: { qac: 24 }, pump: 0.5,
    pays: 'harbour antifoulants and the plastic slick. Cheap, and it travels on the same integrons as the real determinants, which is exactly how disinfectant use drags antibiotic resistance along with it.',
    drop: 'in open water. Nothing out there to pump.',
  },
  intI: {
    n: 'intI1', d: 'Class 1 integron integrase. Captures and cuts out gene cassettes at a fixed site.', c: 0.5,
    slots: 2,
    pays: 'two extra cassette slots, plus the ability to pick up DNA at any depth rather than only where free DNA is thick. intI1 is the marker researchers actually measure to track human resistance, so carrying it is the signal itself.',
    drop: 'only if your slots are empty and you need the 0.5 a second to cross the deep.',
  },
  cris: {
    n: 'CRISPR-Cas', d: 'A spacer array and nuclease that recognise phage DNA and cut it on entry.', c: 0.55,
    cris: 0.28,
    pays: 'anywhere with phage, which is everywhere. It cuts your odds of being lysed from about 76 percent to 21 percent, or near 3 percent if you also go dormant. Virus particles outnumber cells roughly ten to one.',
    drop: 'if energy is tight and you already have copies beside you to carry the cassette on.',
  },
  nar: {
    n: 'narGHI', d: 'Nitrate reductase, bound in the membrane. Lets you breathe nitrate when the oxygen is gone.', c: 0.72,
    anox: 1,
    pays: 'the oxygen minimum zone, 170 to 510 m beyond 4.2 km out. Without it everything costs 1.6 times more in there and you cannot grow. With it the zone is just dark water.',
    drop: 'above 150 m, or once you are through the zone.',
  },
  ton: {
    n: 'tonB*', d: 'A broken phage receptor. The virus has nothing left to grab onto.', c: 0.2,
    ads: 0.38, upt: 0.73,
    pays: 'the virus rich upper water. It blocks 62 percent of attachments for almost no energy.',
    drop: 'before the deep. The receptor you broke was also a nutrient transporter, so it costs you 27 percent of your feeding, and down there feeding is the whole problem.',
  },
};
/* YOU ARE THE CASSETTE, NOT THE CELL.
 * A host is a vehicle with properties. Picking the right one is a real decision:
 * Vibrio swims and is naturally competent, Alteromonas is a particle specialist
 * that feeds far better once attached, Pseudoalteromonas is hard to kill but
 * sluggish, and an enteric courier out of a sewer is doomed within minutes.
 * SAR11 is a streamlined oligotroph and will not take a plasmid at all. */
/** Which taxa will accept a plasmid at all. SAR11 is streamlined and will not. */
export const PERM: Record<string, number> = { vib: 1, alt: 1, pse: 1, sar: 0, ent: 1 };
export type Host = { n: string; spd: number; upt: number; tough: number; ttl: number | null; note: string };
export const HOST: Record<string, Host> = {
  ent: { n: 'Escherichia-like courier', spd: 0.62, upt: 0.8, tough: 1, ttl: 150, note: 'dying of seawater shock' },
  vib: { n: 'Vibrio sp.', spd: 1.15, upt: 1, tough: 1, ttl: null, note: 'fast, competent, copiotroph' },
  alt: { n: 'Alteromonas sp.', spd: 0.8, upt: 1.35, tough: 1.1, ttl: null, note: 'particle specialist, biofilm former' },
  pse: { n: 'Pseudoalteromonas sp.', spd: 0.6, upt: 0.95, tough: 1.6, ttl: null, note: 'tough envelope, slow' },
};
const MIC: Record<string, number> = { tet: 2.1e6, sul: 1.6e7, bla: 4.2e6, mer: 2.2e5, qac: 5.4e5 };
const MSC = 2.2e4;
// Segregational loss: chance per plasmid-borne gene per DAY of losing it when
// nothing selects for it. Shared by the rule and the HUD risk readout.
const SHED_PER_DAY = 0.14;
// Envelope damage per second while a grazer is engulfing you: about 1.8 s of
// unbroken contact from a clean envelope (2.9 s on a particle), enough time to
// see the bar climb and sprint clear. A particle's biofilm and a tough
// envelope both slow it. It lands on the same bar as drug damage, so there is
// one bar that means death when it fills.
const GRAZE_BITE = 55, GRAZE_BITE_ATT = 1.6;
export const DRUGC: Record<string, string> = { tet: '#ff7a43', sul: '#ffa23d', bla: '#ff5d7a', mer: '#ffc24d', qac: '#9ad84f' };
const SPN: Record<string, string> = { vib: 'Vibrio', alt: 'Alteromonas', pse: 'Pseudoalteromonas', sar: 'SAR11', ent: 'enteric donor' };
const SPC: Record<string, string> = { vib: '#e8c37a', alt: '#7fd4a0', pse: '#b79bff', sar: '#8fa3ad', ent: '#f4805c' };

/* ------------------------------------------------------------------ public */

export const CORE = 'tetA';   // the cassette you ARE; carried for the whole run
export type HudGene = { key: string; n: string; d: string; cost: number; chr: boolean; core: boolean;
  pays: string; drop: string; mic: [string, number][]; pump: number; slots: number; active: boolean };
export type Hud = {
  zone: string; depth: number; offshore: number; floor: number; tscale: number;
  atp: number; bio: number; div: number; dmg: number;
  dom: number; uptake: number; burden: number; o2: number; temp: number; attached: boolean;
  ratio: number; drug: string | null; drugConc: number; micEff: number; drugColor: string;
  genes: HudGene[]; slots: number; slotMax: number;
  objs: { n: string; done: boolean; prog: string }[];
  eff: boolean; comp: boolean; dorm: boolean; inf: number;
  current: number; swimming: boolean; timeCap: number;
  cso: boolean; dose: boolean; conj: number; tethered: boolean; chart: boolean;
  anoxic: boolean; hasNar: boolean;
  donors: number; enteric: number; kin: number;
  host: string; hostNote: string; hostTtl: number | null;
  stage: number; stageName: string; progress: number; target: number; vehicles: number; copies: number;
  det: number; detChr: number;
  sink: number; dense: boolean; ride: string; crowd: number; crowdK: number; comp2: number;
  /** Nearest grazer hunting you: what it is, gap in um, and whether it is engulfing you (raising envelope damage). */
  graze: { who: string; um: number; biting: boolean } | null;
  /** Seconds until an injected virus finishes, 0 if none; chance it bursts you. */
  virus: { left: number; burst: number } | null;
  /** Chance per ocean day that a plasmid-borne gene drains out; coreAtRisk if tetA can go with no copy beside you. */
  shed: { perDay: number; genes: number; coreAtRisk: boolean } | null;
  bud: { in: number; maint: number; cass: number; pump: number; swim: number; comp: number; net: number };
};
export type LogLine = { s: string; c: string };
export type EndInfo = { how: string; title: string; body: string; score: number; div: number; genes: string[]; far: number; deep: number; done: number;
  vehicles: number; transfers: number; copies: number; stage: number; archived: boolean;
  archivedDet: number; archivedOther: number; comp2: number };

export type Hooks = {
  onHud: (h: Hud) => void;
  onLog: (l: LogLine[]) => void;
  onEnd: (e: EndInfo) => void;
};

type Ent = {
  t: string; x: number; y: number; r: number; a: number;
  sp?: string; g?: string[]; gene?: string;
  mot?: number; ph?: number; lys?: number; sd?: number; sk?: number; bio?: number; n?: number; lock?: number; bit?: number; dense?: number;
  ttl?: number; kin?: number;
};

export function createGame(canvas: HTMLCanvasElement, hooks: Hooks) {
  const ctx = canvas.getContext('2d')!;
  let W = 0, H = 0, DPR = 1, scale = 1;
  let raf = 0, last = 0, running = false, destroyed = false;

  const K: Record<string, boolean> = {};
  let stick = { x: 0, y: 0, on: false };

  type P = {
    wx: number; wy: number; hd: number; ph: number;
    atp: number; bio: number; dmg: number; div: number;
    gen: string[]; chr: string[];
    eff: boolean; comp: boolean; dorm: boolean;
    att: Ent | null; conj: number; compT: number; inf: number; infg: string | null;
    routes: { c: number; t: number; d: number }; hot: number;
    visited: Record<string, number>; far: number; deep: number;
    touch: Ent | null; edna: Ent | null; agg: Ent | null; dx: number; dy: number;
    svx: number; svy: number; spin: number; chartHint: boolean;
    conjE: Ent | null; cso: boolean; dose: boolean; trail: number[][]; trailT: number; crowd: number;
    bud: { in: number; maint: number; cass: number; pump: number; swim: number; comp: number };
    warned: number; warnOmz: number; comp2: number; hotWarn: number; fallbacks: number;
    host: string; hostTtl: number | null; vehicles: number; transfers: number;
    copies: number; stage: number; archived: boolean;
  };
  let P: P;
  let pool: Ent[] = [];
  let cam = { vw: 3.2e-4, tvw: 3.2e-4, micro: 3.2e-4 };
  let t = 0, tscale = 1, dead: string | null = null, log: LogLine[] = [];
  let objs: { k: string; n: string; f: () => boolean; prog: () => string }[] = [];

  /* ----------------------------------------------------------- lifecycle */

  function reset() {
    P = {
      // You begin as tetA inside a courier that is already dying, in the plume
      // it was discharged into. The clock starts immediately: this is the point.
      wx: 940, wy: 26, hd: -0.3, ph: 0,
      atp: 85, bio: 0.22, dmg: 0, div: 0,
      gen: ['tetA'], chr: [],
      host: 'ent', hostTtl: HOST.ent.ttl, vehicles: 1, transfers: 0,
      copies: 1, stage: 0, archived: false,
      eff: true, comp: false, dorm: false,
      att: null, conj: 0, compT: 0, inf: 0, infg: null,
      routes: { c: 0, t: 0, d: 0 }, hot: 0,
      visited: {}, far: 420, deep: 17,
      touch: null, edna: null, agg: null, dx: 0, dy: 0, svx: 0, svy: 0, spin: 6, chartHint: false,
      conjE: null, cso: csoOn(0), dose: doseOn(0), trail: [[940, 26]], trailT: 0, crowd: 0,
      bud: { in: 0, maint: 0, cass: 0, pump: 0, swim: 0, comp: 0 }, warned: 0, warnOmz: 0, comp2: 0, hotWarn: 0, fallbacks: 0,
    };
    pool = [];
    cam = { vw: 3.2e-4, tvw: 3.2e-4, micro: 3.2e-4 };
    t = 0; tscale = 1; dead = null; log = [];
    objs = [];
    fill(true);
    say('You are tetA, a tetracycline resistance cassette. A sewer just discharged you into the sea inside a gut bacterium that is dying of salt shock. You have about two and a half minutes of host left. Touch a marine cell and hold Q to move in.', 'k');
  }
  function say(s: string, c = '') {
    log = [{ s, c }, ...log].slice(0, 7);
    hooks.onLog(log);
  }

  /* ------------------------------------------------- local entity pool
   * Entities live in metres relative to the player at the origin. We keep
   * population densities honest to the local water: counts are derived from
   * partAb() and the feature field, new entities enter on a ring just past
   * the view and anything past R_CULL is dropped. No chunk grid, so there is
   * never a seam and never a popped-in neighbour inside the view.
   */
  /** Pool radius for the current zoom, and how much it scales entity counts. */
  function poolR() {
    const vh = cam.vw * (H || 900) / (W || 1400);
    return Math.min(R_MAX, Math.max(R_MIN, 0.78 * Math.hypot(cam.vw, vh)));
  }
  const areaK = () => Math.min(10, Math.pow(poolR() / R_MIN, 2));

  const sewerHere = () => feat(P.wx, P.wy).some(([f, w]) => !!f.sewer && w > 0.2);

  function targets() {
    const pa = partAb(P.wx, P.wy);
    const k = areaK();
    let don = 0, pl = 0;
    for (const [f, w] of feat(P.wx, P.wy)) {
      if (f.donor) don = Math.max(don, Math.min(0.95, f.donor * w * (f.sewer && csoOn() ? 1.7 : f.farm && !doseOn() ? 0.6 : 1)));
      if (f.plast) pl = Math.max(pl, w);
    }
    return {
      cell: Math.min(170, Math.round((9 + pa * 13) * k)),
      ent: sewerHere() && csoOn() ? Math.min(30, Math.round(13 * Math.sqrt(k))) : 0,
      phage: Math.min(160, Math.round((8 + pa * 9) * k)),
      edna: Math.min(26, Math.round((1.6 + pa * 2.2) * k)),
      agg: Math.min(6, Math.round((0.5 + pa * 0.65) * k)),
      graz: Math.min(4, 1 + Math.round(pa * 0.5 * Math.sqrt(k))),
      diat: Math.min(12, Math.round(pa * 0.8 * k)),
      plast: pl > 0.3 ? Math.min(6, Math.round(2 * k)) : 0,
      don, pl,
    };
  }
  function spawn(type: string, anywhere: boolean) {
    const R = poolR();
    const th = Math.random() * TAU;
    let rad = anywhere ? Math.sqrt(Math.random()) * R * 0.88 : R * (0.9 + Math.random() * 0.1);
    // A predator must never materialise on top of you: it swims faster than you
    // do, so a close spawn would be an unavoidable death. It always walks in
    // from the rim, which also gives the detection warning time to land.
    if (type === 'graz') rad = R * (0.7 + Math.random() * 0.28);
    const x = Math.cos(th) * rad, y = Math.sin(th) * rad;
    const T = targets();
    if (type === 'agg') {
      // Two populations. Loose marine snow sinks 15-90 m/day; dense faecal
      // pellets from copepods and salps are smaller but sink 350-1400 m/day.
      // The pellets are your express lift to the mesopelagic and below.
      const dense = Math.random() < 0.5;
      pool.push({
        t: 'agg', x, y, a: 0, sk: Math.random(), bio: 0, dense: dense ? 1 : 0,
        r: (dense ? 38 + Math.random() * 82 : 28 + Math.random() * 130) * UM,
        sd: dense ? 0.004 + Math.random() * 0.012 : 0.00018 + Math.random() * 0.0009,
      });
    }
    else if (type === 'plast')
      pool.push({ t: 'plast', x, y, r: (40 + Math.random() * 300) * UM, a: Math.random() * TAU, sk: Math.random(), sd: -0.00004 }); // buoyant
    else if (type === 'diat')
      // Chain-forming diatoms sink slowly, about 1-8 m a day. Their phycosphere
      // is a real bacterial habitat, so you can ride one: rich, but no way down.
      pool.push({ t: 'diat', x, y, r: (9 + Math.random() * 26) * UM, a: Math.random() * TAU, n: 2 + Math.floor(Math.random() * 5), sd: (1 + Math.random() * 7) / 86400 });
    else if (type === 'phage')
      pool.push({ t: 'phage', x, y, r: 0.09 * UM, a: Math.random() * TAU });
    else if (type === 'graz')
      pool.push({ t: 'graz', x, y, r: (2.4 + Math.random() * 5) * UM, a: Math.random() * TAU, ph: Math.random() * TAU, sp: Math.random() < 0.3 ? 'cil' : 'hnf' });
    else if (type === 'edna') {
      const anoxHere = o2At(P.wx, P.wy) < 26;
      const pooled = anoxHere ? ['nar', 'nar', 'nar', 'cris', 'merA']
        : T.don > 0.35 ? ['tetA', 'sul1', 'blaT', 'intI'] : ['merA', 'cris', 'nar', 'ton', 'acr', 'qac'];
      pool.push({ t: 'edna', x, y, r: (2 + Math.random() * 7) * UM, a: Math.random() * TAU, gene: pooled[Math.floor(Math.random() * pooled.length)] });
    } else if (type === 'ent') {
      const src = ['tetA', 'sul1', 'blaT', 'intI', 'qac', 'acr'];
      const g: string[] = [src[Math.floor(Math.random() * src.length)]];
      if (Math.random() < 0.6) g.push(src[Math.floor(Math.random() * src.length)]);
      if (Math.random() < 0.25) g.push(src[Math.floor(Math.random() * src.length)]);
      pool.push({
        t: 'cell', sp: 'ent', x, y, r: (0.7 + Math.random() * 0.45) * UM, a: Math.random() * TAU,
        g: Array.from(new Set(g)), mot: (8 + Math.random() * 20) * UM,
        ph: Math.random() * TAU, lys: 0, ttl: 150 + Math.random() * 260,
      });
    } else if (type === 'cell') {
      const k = Math.random();
      const sp = k < 0.2 + T.don * 0.4 ? 'vib' : k < 0.5 ? 'alt' : k < 0.72 ? 'pse' : 'sar';
      const g: string[] = [];
      const anoxHere = o2At(P.wx, P.wy) < 26;
      if (anoxHere || Math.random() < T.don * 0.9 + 0.04) {
        const src = anoxHere ? ['nar', 'nar', 'nar', 'nar', 'cris', 'merA']
          : T.don > 0.4 ? ['tetA', 'sul1', 'blaT', 'intI', 'qac'] : ['merA', 'acr', 'qac', 'sul1', 'cris', 'nar', 'ton'];
        g.push(src[Math.floor(Math.random() * src.length)]);
        if (Math.random() < 0.4) g.push(src[Math.floor(Math.random() * src.length)]);
      }
      pool.push({
        t: 'cell', x, y, sp, r: (sp === 'sar' ? 0.32 : 0.55 + Math.random() * 0.5) * UM,
        a: Math.random() * TAU, g, mot: sp === 'sar' ? 0 : (14 + Math.random() * 38) * UM, ph: Math.random() * TAU, lys: 0,
      });
    }
  }
  /* What a sewage pulse ACTUALLY does.
   *
   * Not evolution, and mostly not killing. An overflow is a DELIVERY: it
   * discharges human gut organisms that already carry the resistance genes,
   * fully assembled, along with the carbon to grow on. The genes are not
   * invented in the sea; they arrive from a gut.
   *
   * And the couriers do not last. Enteric bacteria are badly adapted to
   * seawater -- salinity, sunlight, oligotrophy and grazing kill them off over
   * hours (the classic faecal-indicator die-off). So a pulse is a WINDOW: for a
   * little while there are abundant donors standing next to you, then they lyse
   * and leave their DNA behind as free fragments. Conjugate while they live,
   * transform from what is left after they die.
   */
  function fill(anywhere: boolean) {
    const T = targets();
    const have: Record<string, number> = {};
    for (const e of pool) have[e.t === 'cell' && e.sp === 'ent' ? 'ent' : e.t] = (have[e.t === 'cell' && e.sp === 'ent' ? 'ent' : e.t] || 0) + 1;
    const want: Record<string, number> = { cell: T.cell, phage: T.phage, edna: T.edna, agg: T.agg, graz: T.graz, diat: T.diat, plast: T.plast, ent: T.ent };
    for (const k in want) {
      let n = want[k] - (have[k] || 0);
      while (n-- > 0) spawn(k, anywhere);
    }
  }

  /* --------------------------------------------------------- derived state */

  const STAGES = [
    'Escape the courier',
    'Build redundancy',
    'Descend to the archive',
    'Integrate into the record',
  ];
  function stageNow() {
    if (P.host === 'ent') return 0;
    if (copiesNow() < 2) return 1;
    if (!atArchive()) return 2;
    return 3;
  }
  /** Progress along the only axis that matters: depth toward the sediment.
   *  Measured against the LOCAL seafloor, which deepens offshore. */
  const archiveTarget = () => Math.max(2000, floorY(P.wx));
  const archiveProgress = () => Math.max(0, Math.min(1, P.wy / archiveTarget()));
  const atArchive = () => P.wy > 2000 && P.wy > floorY(P.wx) - 8;

  const copiesNow = () => 1 + pool.filter(e => e.kin && e.t === 'cell' && !e.lys).length;
  const all = () => P.gen.concat(P.chr);
  function burden() {
    let b = 0;
    for (const g of P.gen) b += GENE[g].c;
    for (const g of P.chr) b += GENE[g].c * 0.45;
    // Compensatory mutations accumulated over generations make the same
    // cassette cheaper to carry. Mutation never gave you the gene; it made
    // the gene cheap, which is a big part of why plasmids persist.
    return b * (1 - P.comp2);
  }
  function slotMax() {
    let n = 4;
    for (const g of all()) if (GENE[g].slots) n += GENE[g].slots!;
    return n;
  }
  function micEff(k: string) {
    let m = MIC[k];
    for (const g of all()) { const mm = GENE[g].mic; if (mm && mm[k]) m *= mm[k]; }
    if (P.eff) m *= 1.7;
    if (P.att) m *= 2.2;
    if (P.dorm) m *= 400;
    return m * HOST[P.host].tough;
  }
  function stress() {
    const a = abxAt(P.wx, P.wy);
    let worst = 0, wk: string | null = null, tot = 0;
    for (const k in a) {
      if (a[k] < 1) continue;
      tot += a[k];
      const r = a[k] / micEff(k);
      if (r > worst) { worst = r; wk = k; }
    }
    return { r: worst, k: wk, a, tot };
  }
  /** Overlapping uptake spheres: your own clones are your competitors. */
  const crowdK = () => 1 / (1 + 0.085 * P.crowd);
  function uptakeV() {
    let up = HOST[P.host].upt;
    for (const g of all()) if (GENE[g].upt) up *= GENE[g].upt!;
    // Alteromonas is where attachment really pays: a particle specialist.
    const attK = P.att ? (P.host === 'alt' ? 7 : 5.5) : 1;
    const d = domAt(P.wx, P.wy) * attK;
    return 9.2 * up * d / (0.34 + d) * crowdK();
  }
  const key = (k: string) => !!K[k];

  /* ---------------------------------------------------------------- update */

  function step(dt: number) {
    if (dead) return;
    t += dt;
    setNow(t);
    if (csoOn(t) !== P.cso) {
      P.cso = csoOn(t);
      if (tscale < 300) {
        if (P.cso) {
          say('Storm overflow. The treatment plant has been bypassed. Nothing here is mutating. Gut bacteria are arriving with resistance genes already built, along with the carbon to grow on.', 'k');
          if (sewerHere()) say('Orange gut bacteria are arriving. This is what the outfall is for. It is the only place in this ocean to pick up extra resistance genes, and your score is how many of them you get into the sediment. Hold Q on one.', 'g');
          else say('An overflow has started back at the outfall, about 0.9 km out. That is the only place to pick up new genes.', '');
        } else say('The overflow has stopped. The outfall is back to treated water and the gut bacteria are dying off.', '');
      }
    }
    if (doseOn(t) !== P.dose) {
      P.dose = doseOn(t);
      say(P.dose
        ? 'A medicated feed course has started at the fish farm. Oxytetracycline is up six times for about ten days.'
        : 'The feed course has ended. Residues at the pens fall to a quarter.', P.dose ? 'k' : '');
    }
    const S = stress();
    const o2 = o2At(P.wx, P.wy);
    const anox = o2 < 18;
    const hasNar = all().some(g => GENE[g].anox);

    /* --- swim input -------------------------------------------------- */
    let sx = 0, sy = 0;
    if (!P.dorm && !P.att) {
      // The keyboard is authoritative. A pointer drag that ended off-window used
      // to leave the stick engaged, which overrode WASD completely and silently.
      const kx = (key('d') ? 1 : 0) - (key('a') ? 1 : 0);
      const ky = (key('s') ? 1 : 0) - (key('w') ? 1 : 0);
      if (kx || ky) { sx = kx; sy = ky; }
      else if (stick.on) { sx = stick.x; sy = stick.y; }
      const m = Math.hypot(sx, sy);
      if (m > 1) { sx /= m; sy /= m; }
    }
    const moving = Math.hypot(sx, sy);
    const burst = key('shift') && P.atp > 12 ? 2.9 : 1;
    let spd = 52 * UM * burst * HOST[P.host].spd;
    if (anox && !hasNar) spd *= 0.5;
    if (P.atp < 10) spd *= 0.3;

    /* --- world position: current + swimming ------------------------- */
    const c = curAt(P.wx, P.wy, t);
    P.wx += (c.u + sx * spd) * dt;
    P.wy += (c.v + sy * spd) * dt;
    if (P.att) P.wy += (P.att.sd ?? 0) * dt; // riding a sinking aggregate: its rate, no faster
    P.wy = Math.max(0.3, Math.min(floorY(P.wx) - 0.02, P.wy));
    P.wx = Math.max(20, Math.min(19800, P.wx));
    P.trailT += dt;
    if (P.trailT > 120) {               // a breadcrumb every 2 min of ocean time
      P.trailT = 0;
      P.trail.push([P.wx, P.wy]);
      if (P.trail.length > 500) P.trail.shift();
    }
    P.far = Math.max(P.far, P.wx);
    P.deep = Math.max(P.deep, P.wy);
    if (moving) P.hd = Math.atan2(sy, sx);
    P.svx = sx * spd; P.svy = sy * spd; P.spin = 6 + moving * burst * 26;
    if (tscale < 300) P.ph += dt * P.spin;

    /* --- local frame: the current is absent by construction ---------
     * Swimming slides the scene past you. Riding a particle makes the
     * surrounding water rise past you at the particle's sinking rate.    */
    const slideX = -sx * spd * dt;
    const slideY = -sy * spd * dt;
    const ride = P.att ? sinkVis(P.att.sd) * dt : 0;
    // The colloid field IS the water, so it has to rise past you at exactly the
    // same rate the cells and aggregates do. Leaving ride out of this
    // accumulator froze the 1350 background motes while everything else drifted
    // up, which reads as the particle falling faster than the debris.
    // At x300 and above the local scene is animated in real time by drift().
    if (tscale < 300) {
      P.dx += slideX;
      P.dy += slideY - ride;
    }
    const jit = 1.6 * UM * Math.sqrt(dt);

    /* --- energy budget ---------------------------------------------- */
    const gain = P.dorm ? 0 : uptakeV();
    const B = P.bud;
    B.in = gain;
    B.maint = P.dorm ? 0.003 : 1.1;
    B.cass = P.dorm ? 0 : burden() * 0.26;
    B.swim = P.dorm ? 0 : 0.12 * Math.pow(moving * burst, 2);
    B.pump = 0;
    B.comp = P.dorm ? 0 : (P.comp ? 0.9 : 0);
    if (!P.dorm && P.eff) {
      let pk = 0;
      for (const g of all()) if (GENE[g].pump) pk += GENE[g].pump!;
      B.pump = 0.5 + pk * (S.tot > MSC ? 1.05 : 0.3);
    }
    let cost = B.maint + B.cass + B.swim + B.pump + B.comp;
    if (!P.dorm && anox) {
      const k = hasNar ? 1.15 : 2.2;
      cost *= k; B.maint *= k; B.cass *= k; B.swim *= k; B.pump *= k; B.comp *= k;
    }
    P.atp = Math.max(0, Math.min(100, P.atp + (gain - cost) * dt));

    /* --- growth, sub-MIC penalty, fission --------------------------- */
    if (!P.dorm) {
      // Real marine bacteria double in ~1-6 h in a rich coastal plume and
      // 1-10 days in the oligotrophic open ocean. This coefficient puts a
      // full-surplus cell at roughly one division an hour of GAME time, so
      // growth is something you fast-forward for, not something that runs away.
      let g = (gain - cost) * 6.5e-5;
      if (S.tot > MSC && S.r < 1 && S.r > 0.004) g *= 0.45;
      if (S.r >= 1) g = Math.min(g, 0);
      if (anox && !hasNar) g = Math.min(g, -0.004);
      P.bio = Math.max(0, P.bio + g * dt);
      if (P.bio >= 1) {
        P.bio = 0.08;
        P.div++;
        if (P.div === 1 && S.tot < MSC && !P.chr.length) {
          say('First division out of the plume. Every division from here is a chance that a daughter just does not inherit you, because nothing here is selecting for your carriage. Press G to splice into the chromosome and that stops.', 'k');
        }
        // A daughter beside you, carrying your cassette. Free-living daughters
        // drift apart; on a particle they stay and build a microcolony. Each can
        // carry the cassette on if your host is lost, so the cap is deliberately
        // small: copy number is a thin buffer, not a health bar.
        if (pool.filter(e => e.kin).length < (P.att ? 5 : 3)) {
          const th = Math.random() * TAU, rad = (P.att ? 2.6 : 5.5) * UM;
          pool.push({
            t: 'cell', sp: 'vib', kin: 1, x: Math.cos(th) * rad, y: Math.sin(th) * rad,
            r: 1.0 * UM, a: Math.random() * TAU, g: all().slice(),
            mot: P.att ? 0 : (14 + Math.random() * 26) * UM, ph: Math.random() * TAU, lys: 0,
          });
        }
        if (P.div % 5 === 0) say('Divided. ' + P.div + ' so far, and the lineage is holding.', 'g');
        if (P.comp2 < 0.5 && Math.random() < 0.15) {
          P.comp2 = Math.min(0.5, P.comp2 + 0.085);
          say('Compensatory mutation. The host has adjusted and the same cassette now costs ' +
            Math.round(P.comp2 * 100) + ' percent less to carry. Mutation did not hand you the gene, it made the gene cheap.', 'g');
        }
      }
    }

    /* --- drug damage above effective MIC ---------------------------- */
    if (S.r > 1) {
      P.dmg = Math.min(100, P.dmg + 1.6 * Math.min(14, S.r - 1) * dt);
      if (!P.dorm) P.hot += dt;
    } else if (S.r < 0.75 && P.atp > 24) {
      P.dmg = Math.max(0, P.dmg - 1.2 * dt);
    }
    // Say what to DO about it, with the biggest lever first.
    if (P.atp < 34 && P.warned < 1 && gain < cost) {
      P.warned = 1;
      const worst = B.pump > B.cass ? 'Your efflux pumps are the biggest drain, so press F to shut them off if there is no drug here'
        : B.cass > 0.3 ? 'Your cassette is the biggest drain, so click the x on a gene you do not need here'
        : 'Nothing here to eat';
      say('Energy falling. ' + worst + '. Getting onto a particle with Space feeds you about eight times faster.', 'k');
    }
    if (P.atp < 15 && P.warned < 2) {
      P.warned = 2;
      say('Energy critical. Do these two things: press Space to get onto a particle, then F to shut the pumps off. That is positive at every depth in this ocean.', 'k');
    }
    if (P.atp > 55) P.warned = 0;
    if (P.atp <= 0.01) P.dmg = Math.min(100, P.dmg + 4 * dt);
    if (P.dmg >= 100) {
      const how = P.atp <= 0.02 ? 'starve' : 'drug';
      hostLost(how, how === 'starve' ? 'Host starved.' : 'Host envelope breached by the drug.');
      return;
    }

    // Fast-forward hands control back the instant something can actually kill
    // you. At x6000 a starving cell dies in 3 ms of real time, which is not a
    // decision -- it is a dice roll.
    // Only yank control back when something is genuinely going wrong. A cell at
    // low but STABLE energy -- riding a pellet through the carbon desert with the
    // pumps switched off, which is the intended way to cross the deep -- has to
    // be allowed to keep fast-forwarding, or stage 3 is unreachable.
    const cap = timeCap();
    if (tscale > cap) {
      setTime(cap);
    }
    if (!P.hotWarn && dangerAhead()) {
      P.hotWarn = 1;
      say('Slowing down. The drug below you is strong enough to matter. Watch Drug load, and note that the pen sediment is mostly biocide, so qacEDelta1 is what protects you there.', 'k');
    }
    if (P.hotWarn && !dangerAhead()) P.hotWarn = 0;
    if (tscale >= 300 && ((P.atp < 16 && gain < cost) || P.dmg > 4 || S.r > 0.85)) {
      const why = P.dmg > 4 ? 'envelope damage' : S.r > 0.9 ? 'local drug above your MIC' : 'ATP running out with nothing to eat';
      // Riding a particle is a committed descent: throttle to x300, not x10,
      // or a 340 m anoxic crossing takes half an hour of real time.
      setTime(P.att ? 300 : 10);
      say('Dropped out of fast forward because of ' + why + '. You have control again.', 'k');
    }

    /* --- phage latent period ---------------------------------------- */
    if (P.inf > 0) {
      P.inf -= dt;
      if (P.inf <= 0) {
        // A lytic cycle runs on YOUR transcription and translation machinery, so
        // a metabolically shut-down cell is a dead end for the phage -- this is
        // why persisters survive phage. Dormancy is the active counter-play;
        // CRISPR and receptor loss are the pre-emptive ones.
        if (Math.random() < burstChance()) { hostLost('lyse', 'The phage completed its cycle and lysed the host.'); return; }
        if (P.infg && all().length < slotMax() && !all().includes(P.infg)) {
          P.gen.push(P.infg); P.routes.d = 1;
          say('The virus failed to burst you and left ' + GENE[P.infg].n + ' behind in the process.', 'v');
        } else say('The virus injected its DNA and your cell chewed it up. You survived.', 'v');
        P.infg = null;
      }
    }

    // The courier is dying from the first second. This is the opening stakes.
    if (P.hostTtl !== null) {
      P.hostTtl -= dt;
      if (P.hostTtl <= 18 && P.hostTtl + dt > 18) say('Your host is failing, about 18 seconds left. Touch a marine cell and hold Q.', 'k');
      if (P.hostTtl <= 0) { hostLost('timeout', 'The enteric courier has died of seawater shock.'); return; }
    }
    /* SEGREGATIONAL LOSS. The usual end of a resistance plasmid is not that its
     * host dies, it is that it simply stops being inherited. With nothing
     * selecting for the carriage there is no force keeping it, so it drains away
     * at a rate per unit time. Splicing into the chromosome (G) stops it dead,
     * which is exactly why chromosomal determinants are the ones that last. */
    if (!P.dorm && P.gen.length && S.tot < MSC &&
        Math.random() < dt * SHED_PER_DAY * PER_DAY * P.gen.length) {
      const spare = P.gen.filter(g => g !== CORE);
      const drop = spare.length && Math.random() < 0.8
        ? spare[Math.floor(Math.random() * spare.length)]
        : P.gen[Math.floor(Math.random() * P.gen.length)];
      P.gen = P.gen.filter(g => g !== drop);
      if (drop === CORE && !P.chr.includes(CORE)) {
        const kin = pool.filter(e => e.kin && e.t === 'cell' && !e.lys);
        if (!kin.length) { end('shed'); return; }
        say('You stopped being inherited. The cassette survives only in the cells beside you.', 'k');
      } else {
        say('Segregational loss: ' + GENE[drop].n + ' has drained out of the lineage. Nothing here was selecting ' +
          'for it, so nothing was keeping it.', 'k');
      }
    }

    if (P.dorm && P.inf <= 0 && S.r < 0.9 && (P.atp < 10 || P.atp > 35)) {
      P.dorm = false;
      say('Woke up. The virus is gone, so there is no reason to stay shut down.', 'g');
    }
    P.copies = copiesNow();
    const st = Math.max(P.stage, stageNow());
    if (st !== P.stage) {
      P.stage = st;
      if (st === 1) say('Stage 2, build redundancy. A gene survives on copy number, not on any one cell staying alive. Feed, then press 3 to let ocean time run, because division takes hours.', 'g');
      if (st === 2) {
        say('Stage 3, descend. Water sinks about a metre a day, which is no use to you. Find a sinking particle and press Space. Brown pellets drop fastest.', 'g');
        if (!all().some(g => GENE[g].anox)) say('Before you dive, know that the route crosses an oxygen minimum zone at 170 to 510 m. narGHI makes that easy and nearly every cell down there carries it, so take one off a local with Q if you arrive without it.', 'k');
      }
      if (st === 3) say('Stage 4, you are in deep sediment. Press G to splice into the chromosome and put the cassette in the record.', 'g');
    }

    // THE WIN. Chromosomally integrated, in deep sediment: the archive.
    if (!P.archived && P.chr.length > 0 && atArchive()) {
      P.archived = true;
      end('archived');
      return;
    }
    if (!hasNar && P.wy > 130 && P.wy < 178 && P.wx > 4000 && P.warnOmz < 1) {
      P.warnOmz = 1;
      say('Oxygen is about to collapse. Without narGHI everything costs 1.6 times more and you cannot grow. Hold Q on any cell down here, because almost all of them carry it.', 'k');
    }
    if (anox && !hasNar && P.warnOmz < 2) {
      P.warnOmz = 2;
      say('No oxygen. Stay attached to a particle and keep the pumps off and you will be fine. Want it easier? Hold Q on the nearest cell, because the locals here breathe nitrate and carry narGHI.', 'k');
    }
    if (hasNar) P.warnOmz = 0;
    if (anox && o2 < 16 && hasNar && P.wx > 4600) P.visited.omz = 1;
    if (P.wy > floorY(P.wx) - 1.5 && P.wx > 9000 && all().length >= 3) P.visited.abyss = 1;

    if (tscale < 300) fine(dt, S, slideX, slideY, ride, jit);
    else coarse(dt);
  }

  /** At x300 and above nothing local is simulated (coarse mode handles the
   *  risks statistically), but the scene must not freeze. Animate it at REAL
   *  time, as if at x1, with no interactions: swimming slides it, particles
   *  sink, cells swim, virions jitter, grazers wander. */
  function drift(dt: number) {
    const sX = -P.svx * dt, sY = -P.svy * dt;
    const ride = P.att ? sinkVis(P.att.sd) * dt : 0;
    P.dx += sX; P.dy += sY - ride;
    P.ph += dt * P.spin;
    const keep: Ent[] = [];
    for (const e of pool) {
      if (e !== P.att && e !== P.conjE) { e.x += sX; e.y += sY - ride; }
      if (e.sd !== undefined && e !== P.att) e.y += sinkVis(e.sd) * dt;
      if (e.t === 'cell' && !e.lys) {
        e.ph = (e.ph || 0) + dt * 8;
        if (e.mot) {
          e.a += (Math.random() - 0.5) * dt * 3.4;
          e.x += Math.cos(e.a) * e.mot * dt;
          e.y += Math.sin(e.a) * e.mot * dt;
        }
      } else if (e.t === 'graz') {
        e.ph = (e.ph || 0) + dt * 9;
        e.a += (Math.random() - 0.5) * dt * 2;
        e.x += Math.cos(e.a) * 40 * UM * dt;
        e.y += Math.sin(e.a) * 40 * UM * dt;
      } else if (e.t === 'phage') {
        e.x += (Math.random() - 0.5) * 1.6 * UM * Math.sqrt(dt) * 5;
        e.y += (Math.random() - 0.5) * 1.6 * UM * Math.sqrt(dt) * 5;
      }
      if (e.t !== 'spent' && (e === P.conjE || Math.hypot(e.x, e.y) < poolR() * 1.18 + e.r)) keep.push(e);
    }
    pool = keep;
    fill(false);
    // Particles stay grabbable while time runs fast.
    let near: Ent | null = null;
    for (const e of pool) {
      if ((e.t === 'agg' || e.t === 'plast' || e.t === 'diat') && e !== P.att && onSurface(e) &&
        (!near || Math.hypot(e.x, e.y) < Math.hypot(near.x, near.y))) near = e;
    }
    P.agg = near;
  }

  /** Per-entity interactions. Only runs at x1 and x10. */
  function fine(dt: number, S: ReturnType<typeof stress>, slideX: number, slideY: number, ride: number, jit: number) {
    let touchDonor: Ent | null = null, inEdna: Ent | null = null, nearAgg: Ent | null = null;
    const keep: Ent[] = [];
    for (const e of pool) {
      // A conjugative pilus is a physical tether: once contact is made the pair
      // is held together. Without this you had to chase a swimming donor for
      // three seconds, which is not a skill, just friction.
      const tethered = e === P.conjE;
      // The particle you are holding onto does not move relative to you.
      const pinned = e === P.att;
      if (!tethered && !pinned) {
        e.x += slideX;
        e.y += slideY - ride;
      }

      if (e.t === 'agg' || e.t === 'plast' || e.t === 'diat') {
        // Aggregates sink through the water. True rates (180 um/s to 1.6 cm/s)
        // all outrun a 52 um/s swimmer, so relative drift in the LOCAL frame is
        // capped at 60 um/s to make encounter possible at all. The world-frame
        // rate you inherit on attaching is the real one, which is why a pellet
        // feels the same to catch but drops you far faster once you are on it.
        // The particle you ride never moves relative to you: you fall with it.
        if (!pinned) e.y += sinkVis(e.sd) * dt;
        const d = Math.hypot(e.x, e.y);
        if (onSurface(e) && (!nearAgg || d < Math.hypot(nearAgg.x, nearAgg.y))) nearAgg = e;
      } else if (e.t === 'cell') {
        e.ph! += dt * 8;
        if (e.sp === 'ent' && e.ttl !== undefined) {
          e.ttl -= dt;
          if (e.ttl <= 0 && !e.lys) e.lys = 1.4; // seawater die-off, then lysis
        }
        if (e.lys! > 0) {
          e.lys! -= dt;
          if (e.lys! <= 0) { e.t = 'edna'; e.r = 4 * UM; e.gene = e.g![0] || 'sul1'; }
        } else {
          if (e.mot && !tethered) {
            e.a += (Math.random() - 0.5) * dt * 3.4;
            e.x += Math.cos(e.a) * e.mot * dt;
            e.y += Math.sin(e.a) * e.mot * dt;
          }
          // Susceptible neighbours lyse in a hotspot; the lysate is yours.
          if (S.tot > MSC * 4 && !e.g!.length && Math.random() < dt * 0.12) e.lys = 1.2;
          const d = Math.hypot(e.x, e.y);
          const useless = e.sp === 'ent' && P.host !== 'ent' && !(e.g && e.g.length);
      if ((tethered || d < GRAB + e.r) && PERM[e.sp!] && !e.kin && !useless) {
        if (!touchDonor || tethered || d < Math.hypot(touchDonor.x, touchDonor.y)) touchDonor = e;
      }
        }
      } else if (e.t === 'edna') {
        if (Math.hypot(e.x, e.y) < e.r * 1.7) inEdna = e;
      } else if (e.t === 'phage') {
        e.x += (Math.random() - 0.5) * jit * 5;
        e.y += (Math.random() - 0.5) * jit * 5;
        // Touching a virus is an infection, every time, so it is something you
        // can see coming and steer around rather than a hidden dice roll. Two
        // shields: riding a particle you sit in its biofilm matrix, which keeps
        // virions off you entirely, and receptor loss leaves most of them
        // nothing to bind. The background mortality is still applied in coarse mode.
        if (P.inf <= 0 && !P.att && Math.hypot(e.x, e.y) < 1.9 * UM) {
          let ad = 1;
          for (const g of all()) if (GENE[g].ads) ad *= GENE[g].ads!;
          e.t = 'spent';
          if (Math.random() < ad) {
            P.inf = 7;
            const src = ['tetA', 'sul1', 'merA', 'qac', 'cris', 'nar'];
            P.infg = src[Math.floor(Math.random() * src.length)];
            say('A virus touched you and injected its DNA. It bursts you in about 7 seconds unless it fails. Press X to go dormant, because it can only copy itself using your own machinery.', 'v');
          } else say('A virus touched you but your altered receptor gave it nothing to bind. No infection.', 'v');
        }
      } else if (e.t === 'graz') {
        e.ph! += dt * 9;
        const d = Math.hypot(e.x, e.y);
        // Flagellates are interception feeders, not homing missiles: pursuit is
        // noisy, and a burst (151 um/s) outruns an HNF outright and a ciliate
        // narrowly. Sitting in a particle's biofilm halves the detection range.
        let rng = (e.sp === 'cil' ? 110 : 60) * UM;
        if (P.att) rng *= 0.5;
        if (d < rng && !P.dorm) {
          if (!e.lock) { e.lock = 0.0001; say((e.sp === 'cil' ? 'A ciliate' : 'A flagellate') + ' has picked up your scent. Hold Shift to sprint, or get onto a particle.', 'k'); }
          const want = Math.atan2(-e.y, -e.x);
          e.a += Math.max(-dt * 5, Math.min(dt * 5, Math.atan2(Math.sin(want - e.a), Math.cos(want - e.a)))) + (Math.random() - 0.5) * dt * 2.2;
          const sp = (e.sp === 'cil' ? 132 : 78) * UM;
          e.x += Math.cos(e.a) * sp * dt;
          e.y += Math.sin(e.a) * sp * dt;
          // Engulfment is envelope damage: it climbs only while the grazer has
          // hold of you and stays when you break free, like any other wound.
          if (d < e.r * 1.1 + 1.6 * UM) {
            if (!e.bit) {
              e.bit = 1;
              say((e.sp === 'cil' ? 'The ciliate' : 'The flagellate') + ' is engulfing you and your envelope damage is climbing. Hold Shift and sprint out of contact.', 'k');
            }
            P.dmg = Math.min(100, P.dmg + GRAZE_BITE * dt / ((P.att ? GRAZE_BITE_ATT : 1) * HOST[P.host].tough));
            if (P.dmg >= 100) { hostLost('graze', 'The host was grazed.'); return; }
          }
        } else {
          e.lock = 0; e.bit = 0;
          e.a += (Math.random() - 0.5) * dt * 2;
          e.x += Math.cos(e.a) * 40 * UM * dt;
          e.y += Math.sin(e.a) * 40 * UM * dt;
        }
      }
      if (e.t !== 'spent' && (tethered || Math.hypot(e.x, e.y) < poolR() * 1.18 + e.r)) keep.push(e);
    }
    pool = keep;
    fill(false);

    let crowd = 0;
    for (const e of pool) {
      if (e.t !== 'cell' || e.lys) continue;
      if (Math.hypot(e.x, e.y) < 25 * UM) crowd += e.kin ? 0.35 : 1;
    }
    P.crowd = crowd;
    P.touch = touchDonor; P.edna = inEdna; P.agg = nearAgg;

    /* conjugation — needs sustained contact, faster on a particle surface */
    /* Conjugation from the gene's point of view is RELOCATION. You extend a
     * pilus into a recipient and move in; if that cell already carried a
     * cassette, yours merges with it. One verb, and it covers both escaping a
     * dying courier and picking up extra determinants on the way down. */
    if (key('q') && (P.conjE || touchDonor)) {
      if (!P.conjE) {
        P.conjE = touchDonor;
        const tgt = P.conjE!;
        const harvestable = tgt.sp === 'ent' && P.host !== 'ent';
        say('Pilus out to ' + (HOST[tgt.sp!]?.n || SPN[tgt.sp!]) + '. Keep holding Q to ' +
          (harvestable ? 'pull its genes across.' : 'move in.'), 'g');
      }
      const e = P.conjE!;
      P.conj += dt;
      const need = P.att ? 1.4 : 2.6;
      if (P.conj > need) {
        P.conj = 0;
        P.conjE = null;
        const picked: string[] = [];
        for (const g of e.g || []) {
          if (all().length >= slotMax()) break;
          if (!all().includes(g)) { P.gen.push(g); picked.push(GENE[g].n); }
        }
        const harvest = e.sp === 'ent' && P.host !== 'ent';
        if (harvest) {
          // You are the recipient: the courier conjugates into you and you stay
          // in your own host. Taking a dying cell's cargo, not its seat.
          e.g = [];
          P.routes.c = 1;
          say(picked.length
            ? 'The courier pushed ' + picked.join(' and ') + ' across into you. You kept your own host.'
            : 'That courier carries nothing you lack.', picked.length ? 'g' : '');
        } else {
          const newSp = e.sp && HOST[e.sp] ? e.sp : 'vib';
          pool = pool.filter(x => x !== e);
          const from = HOST[P.host]?.n || SPN[P.host];
          P.host = newSp;
          P.hostTtl = HOST[newSp].ttl;
          P.dmg = Math.max(0, P.dmg - 55);   // a fresh envelope
          P.att = null; P.vehicles++; P.transfers++; P.routes.c = 1;
          say('Moved out of ' + from + ' and into ' + HOST[newSp].n + ', ' + HOST[newSp].note +
            (picked.length ? '. Picked up ' + picked.join(' and ') : '') + '.', 'g');
        }
      }
    } else if (!key('q')) { P.conj = Math.max(0, P.conj - dt * 2); P.conjE = null; }

    /* transformation — competence plus a free-DNA fragment */
    if (P.comp && inEdna) {
      P.compT += dt;
      if (P.compT > 2.6) {
        P.compT = 0;
        if (all().includes(inEdna.gene!)) say('That fragment is a copy of something you already have.');
        else if (all().length >= slotMax()) say('No free slot for that fragment.', 'k');
        else {
          P.gen.push(inEdna.gene!); P.routes.t = 1;
          inEdna.t = 'spent';
          say('Took up ' + GENE[inEdna.gene!].n + ' straight out of the water as free DNA.', 'g');
        }
      }
    } else P.compT = 0;
  }

  /** Statistical hazards while time is compressed.
   *
   * Rates are per *game* second and sized from real marine bacterial mortality
   * (grazing plus viral lysis together remove on the order of 0.5-1 of the
   * standing stock per day), not from per-frame dice. A fast-forwarding player
   * has no agency, so a hit here does not end the run outright: it kills the
   * focal cell and the lineage carries on in a daughter, spending one division.
   * Your division count is literally your buffer against stochastic mortality,
   * which is the central balance of microbial ecology. Deaths you could have
   * seen coming, in fine mode, stay real.
   */
  const PER_DAY = 1 / 86400;
  function coarse(dt: number) {
    P.touch = null; P.edna = null; P.agg = null;
    P.crowd = Math.min(18, pool.filter(e => e.kin).length * 0.35 + 3);
    const pa = partAb(P.wx, P.wy) / 2;
    const graze = P.dorm ? 0 : 0.4 * PER_DAY * pa * (P.att ? 0.5 : 1);
    // Kill the winner again: a dense clonal patch is a target.
    const lysis = 0.28 * PER_DAY * pa * (1 + 0.14 * pool.filter(q => q.kin).length);
    if (Math.random() < dt * graze) { hostLost('graze', 'Host grazed while drifting.'); return; }
    if (Math.random() < dt * lysis) {
      let ad = 1;
      for (const g of all()) if (GENE[g].ads) ad *= GENE[g].ads!;
      if (Math.random() < ad) { hostLost('lyse', 'Host lysed by a virion while drifting.'); return; }
    }
  }

  /* A host dying is NOT the end of a gene. If a copy of the cassette exists in a
   * nearby cell, the cassette continues there and only the vehicle is lost. This
   * is the whole thesis expressed as a rule: resistance persists by copy number,
   * not by the survival of any individual cell. */
  function hostLost(how: string, why: string) {
    const kin = pool.filter(e => e.kin && e.t === 'cell' && !e.lys);
    if (kin.length) {
      kin.sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y));
      const k = kin[0];
      const dist = Math.hypot(k.x, k.y) / UM;
      pool = pool.filter(e => e !== k);
      P.host = k.sp && HOST[k.sp] ? k.sp! : 'vib';
      P.hostTtl = HOST[P.host].ttl;
      P.dmg = 0; P.atp = Math.max(34, P.atp); P.bio = 0.1; P.inf = 0; P.infg = null;
      P.att = null; P.conjE = null; P.dorm = false;
      P.vehicles++;
      say(why + ' The cassette carries on in a daughter cell ' + dist.toFixed(0) + ' um away. ' +
        copiesNow() + ' cop' + (copiesNow() === 1 ? 'y' : 'ies') + ' beside you.', 'k');
      return;
    }
    // Falling back on a distant descendant is a last resort, not a health bar.
    // Twice per run, and only for a lineage that genuinely spread.
    if (P.div >= 8 && P.fallbacks < 2) {
      P.fallbacks++;
      P.div -= 8;
      P.host = 'vib';
      P.hostTtl = null;
      P.dmg = 0; P.atp = Math.max(40, P.atp); P.bio = 0.1; P.inf = 0; P.infg = null;
      P.att = null; P.conjE = null; P.dorm = false;
      P.vehicles++;
      say(why + ' No daughter was in reach, but the lineage had spread far enough that the cassette picks up in a ' +
        'distant descendant. Eight divisions gone, and you can only do this ' + (2 - P.fallbacks) + ' more time' +
        (2 - P.fallbacks === 1 ? '' : 's') + '.', 'k');
      return;
    }
    end(how);
  }

  function end(how: string) {
    if (dead) return;
    dead = how;
    const done = objs.filter(o => o.f()).length;
    // THE SCORE IS WHAT YOU ARCHIVED. Every determinant written into a
    // chromosome in deep sediment is one more gene in the record for decades,
    // and the outfall is the only place to get them -- which is exactly why
    // the wastewater plume is in this game.
    const archivedDet = P.chr.filter(g => GENE[g].mic).length;
    const archivedOther = P.chr.length - archivedDet;
    const score = how === 'archived'
      ? Math.round(120 + archivedDet * 130 + archivedOther * 45 + P.div * 2 + P.deep / 20 + P.transfers * 10)
      : Math.round(P.div * 2 + all().length * 14 + P.far / 200 + P.deep / 30);
    const txt: Record<string, [string, string]> = {
      starve: ['Cassette lost, host starved', 'The last cell carrying you ran out of energy. Upkeep, pumps and copying the plasmid cost more than it could take in, and with no copy left anywhere the cassette went with it.'],
      drug: ['Cassette lost, envelope breached', 'Your last host sat above the dose it could handle until it burst. The gene was killed by the drug it resists, because inside a hotspot core the concentration is thousands of times what the open shelf ever sees.'],
      lyse: ['Cassette lost, host burst', 'The last copy went down with its host. Going dormant would have stalled the virus, and a CRISPR array would have cut the odds to about one in five.'],
      graze: ['Cassette lost, host eaten', 'A flagellate ate your last vehicle. Grazing by protists, not antibiotics, is what kills most bacteria in the sea.'],
      timeout: ['Cassette lost, courier died', 'Your gut bacterium finished dying of salt shock before you moved out of it. Sewage delivers the genes, but the couriers do not last. Without a marine host within a couple of minutes the delivery fails.'],
      shed: ['Cassette lost, never inherited', 'No cell killed you. A division simply failed to pass you on, and with no drug anywhere nearby there was nothing selecting for your carriage. This is the ordinary fate of a resistance plasmid, and it is why the ones that last are the ones that get spliced into a chromosome. Press G next time.'],
      archived: ['ARCHIVED', ''],
    };
    const det = P.chr.filter(g => GENE[g].mic).map(g => GENE[g].n);
    const body = how === 'archived'
      ? det.length + ' resistance determinant' + (det.length === 1 ? '' : 's') + ' (' + det.join(', ') +
        ') now sit chromosomally in a cell at ' + Math.round(P.wy) + ' m, in sediment where organic matter piles up and turnover takes decades. Every one of them came out of a human gut by way of a sewer. None of them evolved here. The dosing that created them could stop tomorrow and they would still be down there in 2070. That is what makes the ocean a reservoir for resistance rather than a battleground.'
      : txt[how][1];
    hooks.onEnd({
      how, title: txt[how][0], body, score,
      div: P.div, genes: all().map(g => GENE[g].n), far: Math.round(P.far), deep: Math.round(P.deep), done,
      vehicles: P.vehicles, transfers: P.transfers, copies: P.copies, stage: stageNow(),
      archivedDet, archivedOther, comp2: P.comp2,
      archived: how === 'archived',
    });
  }

  /* -------------------------------------------------------------- controls */

  function onKeyDown(ev: KeyboardEvent) {
    const k = ev.key.toLowerCase();
    const map: Record<string, string> = { arrowup: 'w', arrowdown: 's', arrowleft: 'a', arrowright: 'd' };
    const kk = map[k] || k;
    if (['w', 'a', 's', 'd', ' ', 'shift'].includes(kk)) ev.preventDefault();
    K[kk] = true;
    if (!running || dead) return;
    if (k === 'f') { P.eff = !P.eff; say('Efflux pumps ' + (P.eff ? 'running.' : 'off. Energy saved, but your drug tolerance drops.')); }
    if (k === 'c') { P.comp = !P.comp; say('Competence ' + (P.comp ? 'switched on. The DNA uptake machinery costs 0.9 a second.' : 'switched off.')); }
    if (k === 'x') { P.dorm = !P.dorm; say(P.dorm ? 'Dormant. Metabolism near zero, so no drug and no virus can touch you, but you cannot feed or move.' : 'Resuscitated.'); }
    if (k === ' ') {
      if (P.att) { P.att = null; say('Let go of the particle.'); }
      else if (P.agg) {
        P.att = P.agg;
        const mpd = (P.att.sd ?? 0) * 86400;
        say('On ' + rideName(P.att) +
          '. Feeding is up ' + (P.host === 'alt' ? '10' : '8') + ' times, drug tolerance is up 2.2 times, transfer is faster, and you are sinking at ' +
          mpd.toFixed(0) + ' m a day. Cells on a particle sit in a biofilm, so swapping hosts with Q is quicker here.', 'g');
        if (mpd < 220) say('At ' + mpd.toFixed(0) + ' m a day the seafloor is weeks off. Press Space to let go and look for a dense brown pellet, which sinks about ten times faster.', 'k');
        else say('Good ride. Press F to shut the pumps off, since there is no drug down here, and you will feed faster than you spend all the way to the bottom.', '');
      } else say('Nothing close enough to grab.');
    }
    if (k === 'g') {
      if (!P.gen.length) say('No plasmid-borne cassette to integrate.');
      else {
        const g = P.wy > 2000 ? (P.gen.includes(CORE) ? CORE : P.gen[0])
          : (P.gen.find(x => x !== CORE && GENE[x].mic) || P.gen.find(x => x !== CORE) || P.gen[0]);
        P.gen = P.gen.filter(x => x !== g);
        P.chr.push(g);
        say(GENE[g].n + ' spliced into the chromosome. It is 55 percent cheaper to carry now, a slot is free, and it can no longer be passed on.' +
          (P.wy > 2000 ? '' : ' At the seafloor below 2000 m this is what archives the cassette.'), 'g');
      }
    }
    // Plasmid curing: drop the most expensive plasmid-borne determinant. Without
    // this, acquiring a gene is irreversible and carriage cost becomes a trap
    // rather than a decision. Losing a costly plasmid in the absence of the drug
    // is also the single most common thing that actually happens to these genes.
    if (k === 'r') shed();
    if (k === '1') setTime(1);
    if (k === '2') setTime(10);
    if (k === '3') setTime(300);
    if (k === '4') setTime(6000);
    if (k === 'm') cam.tvw = cam.tvw > 5 ? cam.micro : 2.1e4;
  }
  function onKeyUp(ev: KeyboardEvent) {
    const k = ev.key.toLowerCase();
    const map: Record<string, string> = { arrowup: 'w', arrowdown: 's', arrowleft: 'a', arrowright: 'd' };
    K[map[k] || k] = false;
  }
  /** Losing window focus must not latch keys down. */
  function clearKeys() {
    for (const k in K) K[k] = false;
    stick = { x: 0, y: 0, on: false };
  }
  /** Plasmid curing. With no argument it drops the costliest one. */
  function shed(key?: string) {
    if (dead) return;
    const order = P.gen.slice().sort((a, b) => GENE[b].c - GENE[a].c);
    const cand = key ? order.filter(x => x === key) : order;
    // The core cassette is you. Everything else is cargo you picked up.
    const ok = cand.filter(x => x !== CORE);
    if (!P.gen.length) { say('Nothing loose to drop. Anything spliced into the chromosome stays.'); return; }
    if (key && !cand.length) { say('That copy is in the chromosome now. It cannot be dropped, only carried.'); return; }
    if (key && key === CORE) { say(GENE[CORE].n + ' is you. Drop it and there is nothing left to follow.', 'k'); return; }
    if (!ok.length) { say('Only ' + GENE[CORE].n + ' left, and that is you. Nothing else to drop.', 'k'); return; }
    const g = ok[0];
    P.gen = P.gen.filter(x => x !== g);
    say('Dropped ' + GENE[g].n + '. Burden is now ' + burden().toFixed(2) + '.' +
      (stress().tot < 2.2e4 ? ' No drug here to pay for it.' : ''), 'g');
  }

  function onWheel(ev: WheelEvent) {
    ev.preventDefault();
    cam.tvw = Math.max(4e-5, Math.min(2.1e4, cam.tvw * Math.exp(ev.deltaY * 0.0014)));
    if (cam.tvw < 5) cam.micro = cam.tvw;
  }
  function setTime(n: number) {
    const cap = timeCap();
    if (n > cap) {
      if (P.host === 'ent') say('No fast forward while your host is dying. At ' + n + ' times speed its last minutes are gone in an instant. Find a marine cell and hold Q first. Capped at ' + cap + ' times.', 'k');
      else if (P.inf > 0) say('Not while a virus is inside you. Press X to go dormant. Capped at ' + cap + ' times.', 'k');
      else if (P.dorm) say('A dormant cell takes up nothing, so running time forward just burns reserves. Press X to wake up first.', 'k');
      n = cap;
    }
    // Fast forward no longer throws the chart up on its own: it is offered, and
    // M opens it. Dropping back below x300 still closes it, because that is
    // usually the game handing control back for something you must react to.
    if (n >= 300 && tscale < 300 && cam.tvw < 5 && !P.chartHint) {
      P.chartHint = true;
      say('Time is running fast. Press M to open the chart and watch where the current takes you.', '');
    }
    if (n < 300 && tscale >= 300 && cam.tvw > 5) cam.tvw = cam.micro;
    tscale = n;
  }
  /* Braking on DISTANCE to a core was wrong: you start 40 m from the diffuser,
   * so it pinned the game at x10 from the first second. Brake on actual
   * exposure, plus a look at the water you are about to sink into. */
  function dangerAhead() {
    if (stress().r > 0.8) return true;
    if (P.att) {
      const a = abxAt(P.wx, P.wy + 90);
      for (const k in a) if (a[k] > 1 && a[k] / micEff(k) > 0.5) return true;
    }
    return false;
  }

  /** How far time may be compressed right now. */
  function timeCap() {
    if (!P || dead) return 6000;
    if (P.host === 'ent') return 10;     // the courier clock is in seconds
    if (P.inf > 0) return 10;            // a latent period you must respond to
    if (P.dorm && !P.att) return 300;    // drifting asleep gets you nowhere
    if (dangerAhead()) return 10;        // the drug here, or just below, can kill you
    return 6000;
  }

  /* --------------------------------------------------------------- render */

  function resize() {
    DPR = Math.min(2, window.devicePixelRatio || 1);
    W = canvas.clientWidth; H = canvas.clientHeight;
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  }
  const SX = (x: number) => W / 2 + x * scale;
  const SY = (y: number) => H / 2 + y * scale;
  function waterCol(y: number) {
    const l = lightAt(y);
    return 'rgb(' + Math.round(4 + l * 22) + ',' + Math.round(18 + l * 72) + ',' + Math.round(30 + l * 96) + ')';
  }

  function render() {
    scale = W / cam.vw;
    const g = ctx.createLinearGradient(0, 0, 0, H);
    const vh = H / scale;
    for (let i = 0; i <= 6; i++) g.addColorStop(i / 6, waterCol(Math.max(0, P.wy - vh / 2 + vh * i / 6)));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    if (cam.vw > 5) chart();
    else {
      haze();
      motes();
      if (cam.vw < MESO_AT) micro(); else meso();
      pilus();
      playerSprite();
    }
    const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.33, W / 2, H / 2, Math.max(W, H) * 0.78);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(1,8,13,.62)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, W, H);
  }

  /** Colloidal detritus: ~1e7-1e8 particles/mL, far denser than cells, so this
   *  field is physically reasonable AND it is the only thing that makes your own
   *  swimming legible -- your cell is pinned to screen centre, so without a
   *  dense field sliding past, pressing a key looks like it does nothing. */
  const h2 = (a: number, b: number) => {
    let n = Math.imul(a * 374761393 + b * 668265263, 1274126177);
    n ^= n >>> 15;
    return ((n >>> 0) % 100000) / 100000;
  };
  function motes() {
    const l = lightAt(P.wy), deep = l < 0.02;
    // Three parallax layers. Near debris slides faster than far debris, which is
    // what actually reads as depth, and it makes your own swimming unmistakable.
    const layers: [number, number, number, number][] = [
      [0.42, 46, 0.55, 0.05], // [parallax, lattice px, size, alpha]
      [1.0, 30, 1.0, 0.1],
      [1.85, 21, 1.5, 0.14],
    ];
    for (let li = 0; li < 3; li++) {
      const [par, stepPx, sizeK, alphaK] = layers[li];
      const ox = P.dx * scale * par, oy = P.dy * scale * par;
      const i0 = Math.floor((-ox - stepPx) / stepPx), j0 = Math.floor((-oy - stepPx) / stepPx);
      const i1 = Math.ceil((W - ox + stepPx) / stepPx), j1 = Math.ceil((H - oy + stepPx) / stepPx);
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
        const a = h2(i, j + li * 1313), b = h2(i + 7919, j - 104729 + li * 77);
        if (a > 0.9) continue;
        const x = i * stepPx + ox + a * stepPx, y = j * stepPx + oy + b * stepPx;
        if (x < -4 || x > W + 4 || y < -4 || y > H + 4) continue;
        const big = b > 0.955;
        // In the aphotic zone a few flecks glow: bioluminescent bacteria and
        // dinoflagellates on sinking aggregates are genuinely what you would see.
        if (deep && b > 0.986) {
          const g = ctx.createRadialGradient(x, y, 0, x, y, 7 * sizeK);
          g.addColorStop(0, 'rgba(120,255,226,.82)');
          g.addColorStop(1, 'rgba(120,255,226,0)');
          ctx.fillStyle = g;
          ctx.beginPath(); ctx.arc(x, y, 7 * sizeK, 0, TAU); ctx.fill();
          continue;
        }
        ctx.fillStyle = big
          ? 'rgba(' + Math.round(150 + l * 80) + ',' + Math.round(196 + l * 40) + ',210,' + (alphaK + a * 0.2).toFixed(2) + ')'
          : 'rgba(186,224,236,' + (alphaK * 0.6 + a * 0.13).toFixed(2) + ')';
        const rr = (big ? 1.5 + b * 2.4 : 0.5 + a * 1.0) * sizeK;
        ctx.beginPath(); ctx.arc(x, y, rr, 0, TAU); ctx.fill();
      }
    }
  }

  function haze() {
    const a = abxAt(P.wx, P.wy);
    let tot = 0, col = '#ff7a43';
    for (const k in a) if (a[k] > tot) { tot = a[k]; col = DRUGC[k]; }
    if (tot > 400) {
      ctx.globalAlpha = Math.min(0.34, Math.log10(tot / 400) * 0.12);
      ctx.fillStyle = col;
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;
    }
    const l = lightAt(P.wy);
    if (l > 0.04) {
      ctx.globalAlpha = l * 0.28;
      for (let i = 0; i < 5; i++) {
        const x = i * W / 5 + ((t * 7) % (W / 5));
        const g2 = ctx.createLinearGradient(x, 0, x + 60, H);
        g2.addColorStop(0, 'rgba(190,244,255,.5)');
        g2.addColorStop(1, 'rgba(190,244,255,0)');
        ctx.fillStyle = g2;
        ctx.beginPath();
        ctx.moveTo(x, 0); ctx.lineTo(x + 54, 0); ctx.lineTo(x + 150, H); ctx.lineTo(x + 40, H);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    seabed();
  }
  function seabed() {
    const sy = SY(floorY(P.wx) - P.wy);
    if (sy > H + 4) return;
    ctx.fillStyle = '#0b2430';
    ctx.beginPath();
    ctx.moveTo(0, sy);
    ctx.lineTo(W, sy); ctx.lineTo(W, H); ctx.lineTo(0, H);
    ctx.fill();
    ctx.strokeStyle = '#19485c';
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(0, sy); ctx.lineTo(W, sy); ctx.stroke();
  }

  function micro() {
    for (const e of pool) {
      const x = SX(e.x), y = SY(e.y);
      if (x < -320 || x > W + 320 || y < -320 || y > H + 320) continue;
      const r = e.r * scale;
      if (e.t === 'agg') {
        ctx.save(); ctx.translate(x, y);
        const gr = ctx.createRadialGradient(0, 0, r * 0.1, 0, 0, r);
        if (e.dense) {
          gr.addColorStop(0, 'rgba(96,74,44,.98)');
          gr.addColorStop(0.72, 'rgba(66,50,30,.92)');
          gr.addColorStop(1, 'rgba(46,36,22,.5)');
        } else {
          gr.addColorStop(0, 'rgba(34,96,118,.95)');
          gr.addColorStop(0.6, 'rgba(22,72,94,.72)');
          gr.addColorStop(1, 'rgba(16,56,74,.08)');
        }
        ctx.fillStyle = gr;
        ctx.beginPath();
        for (let i = 0; i <= 22; i++) {
          const th = i / 22 * TAU;
          const w = e.dense ? 0.12 : 1;
          const rr = r * (0.9 - 0.18 * w + 0.3 * w * Math.sin(th * 3 + e.sk! * 9) + 0.12 * w * Math.sin(th * 7 + e.sk! * 3));
          if (i) ctx.lineTo(Math.cos(th) * rr, Math.sin(th) * rr);
          else ctx.moveTo(Math.cos(th) * rr, Math.sin(th) * rr);
        }
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = 'rgba(150,208,220,.3)';
        for (let i = 0; i < 26; i++) {
          const th = e.sk! * 31 + i * 2.4, rr = r * 0.78 * Math.sqrt((i * 37 % 100) / 100);
          ctx.beginPath(); ctx.arc(Math.cos(th) * rr, Math.sin(th) * rr, Math.max(0.7, r * 0.025), 0, TAU); ctx.fill();
        }
        if (P.att === e) {
          ctx.strokeStyle = 'rgba(47,227,192,.5)'; ctx.lineWidth = 1.6;
          ctx.beginPath(); ctx.arc(0, 0, r * 1.02, 0, TAU); ctx.stroke();
        }
        ctx.restore();
      } else if (e.t === 'plast') {
        ctx.save(); ctx.translate(x, y); ctx.rotate(e.a);
        ctx.fillStyle = 'rgba(222,232,236,.82)';
        ctx.beginPath();
        ctx.moveTo(-r, -r * 0.5); ctx.lineTo(r * 0.7, -r * 0.75); ctx.lineTo(r, r * 0.42); ctx.lineTo(-r * 0.55, r * 0.7);
        ctx.closePath(); ctx.fill();
        ctx.strokeStyle = 'rgba(127,212,160,.72)'; ctx.lineWidth = Math.max(1, r * 0.05);
        for (let i = 0; i < 14; i++) {
          const px = -r + i * (r * 2 / 14);
          ctx.beginPath(); ctx.moveTo(px, r * 0.5); ctx.lineTo(px + r * 0.06, r * 0.5 + r * 0.22); ctx.stroke();
        }
        ctx.restore();
      } else if (e.t === 'diat') {
        ctx.save(); ctx.translate(x, y); ctx.rotate(e.a);
        ctx.strokeStyle = 'rgba(122,214,196,.68)';
        ctx.fillStyle = 'rgba(60,150,140,.3)';
        ctx.lineWidth = Math.max(0.8, r * 0.05);
        for (let i = 0; i < e.n!; i++) {
          ctx.beginPath(); ctx.rect(i * r * 0.9 - r * e.n! * 0.45, -r * 0.3, r * 0.82, r * 0.6);
          ctx.fill(); ctx.stroke();
        }
        if (P.att === e) {
          ctx.strokeStyle = 'rgba(47,227,192,.6)'; ctx.lineWidth = 1.6;
          ctx.strokeRect(-r * e.n! * 0.45 - 3, -r * 0.3 - 3, r * e.n! * 0.9 + 6, r * 0.6 + 6);
        }
        ctx.restore();
      } else if (e.t === 'cell') {
        const rr = Math.max(1.4, r);
        ctx.save(); ctx.translate(x, y); ctx.rotate(e.a);
        if (e.lys! > 0) ctx.globalAlpha = Math.max(0, e.lys! / 1.2);
        ctx.fillStyle = SPC[e.sp!];
        if (e.sp === 'sar') { ctx.beginPath(); ctx.arc(0, 0, rr * 0.8, 0, TAU); ctx.fill(); }
        else if (e.sp === 'pse') {
          ctx.beginPath(); ctx.arc(0, 0, rr, 0, TAU); ctx.fill();
          ctx.strokeStyle = SPC[e.sp]; ctx.globalAlpha *= 0.55; ctx.lineWidth = Math.max(0.7, rr * 0.1);
          ctx.setLineDash([rr * 0.2, rr * 0.5]);
          ctx.beginPath(); ctx.arc(0, 0, rr * 1.5, 0, TAU); ctx.stroke();
          ctx.setLineDash([]); ctx.globalAlpha = 1;
        } else {
          // Rods are capsules, not ellipses: straight sides, hemispherical caps,
          // with a light edge along the top and a shadow plane beneath.
          const L = rr * (e.sp === 'ent' ? 1.6 : 1.9), Rc = rr * 0.9;
          ctx.beginPath();
          ctx.moveTo(-L + Rc, -Rc);
          ctx.lineTo(L - Rc, -Rc);
          ctx.arc(L - Rc, 0, Rc, -Math.PI / 2, Math.PI / 2);
          ctx.lineTo(-L + Rc, Rc);
          ctx.arc(-L + Rc, 0, Rc, Math.PI / 2, -Math.PI / 2);
          ctx.closePath(); ctx.fill();
          if (rr > 3) {
            ctx.save(); ctx.clip();
            ctx.fillStyle = 'rgba(255,255,255,.26)';
            ctx.beginPath(); ctx.ellipse(0, -Rc * 0.45, L * 0.74, Rc * 0.33, 0, 0, TAU); ctx.fill();
            ctx.fillStyle = 'rgba(0,0,0,.22)';
            ctx.beginPath(); ctx.ellipse(0, Rc * 0.62, L * 0.8, Rc * 0.4, 0, 0, TAU); ctx.fill();
            ctx.restore();
          }
          if (e.mot) {
            ctx.strokeStyle = SPC[e.sp!]; ctx.globalAlpha *= 0.6; ctx.lineWidth = Math.max(0.6, rr * 0.12);
            ctx.beginPath();
            for (let i = 0; i <= 8; i++) {
              const px = -rr * 1.9 - i * rr * 0.42, py = Math.sin(e.ph! + i * 0.9) * rr * 0.5;
              if (i) ctx.lineTo(px, py);
              else ctx.moveTo(px, py);
            }
            ctx.stroke(); ctx.globalAlpha = 1;
          }
        }
        if (e.g!.length) {
          ctx.strokeStyle = e.kin ? 'rgba(47,227,192,.45)' : e.sp === 'ent' ? '#ffb38a' : '#2fe3c0';
          ctx.lineWidth = Math.max(1, rr * 0.16);
          if (e.kin) ctx.setLineDash([rr * 0.5, rr * 0.5]);
          ctx.beginPath(); ctx.arc(0, 0, rr * 2.5, 0, TAU); ctx.stroke();
          ctx.setLineDash([]);
        }
        ctx.restore(); ctx.globalAlpha = 1;
        if (e === P.touch) {
          ctx.strokeStyle = 'rgba(47,227,192,.85)'; ctx.lineWidth = 1.4; ctx.setLineDash([4, 4]);
          ctx.beginPath(); ctx.arc(x, y, Math.max(11, r * 3.4), 0, TAU); ctx.stroke(); ctx.setLineDash([]);
          ctx.fillStyle = '#2fe3c0'; ctx.font = '600 11px Archivo,system-ui,sans-serif'; ctx.textAlign = 'center';
          const lbl = P.conjE === e
            ? 'conjugating ' + Math.round(P.conj / (P.att ? 1.4 : 2.6) * 100) + '%'
            : (e.sp === 'ent' && P.host !== 'ent') ? 'Q to take its genes' : 'Q to move in';
          ctx.fillText(lbl, x, y - Math.max(15, r * 3.4) - 6);
        }
      } else if (e.t === 'edna') {
        ctx.save(); ctx.translate(x, y); ctx.rotate(e.a);
        ctx.strokeStyle = e === P.edna ? 'rgba(47,227,192,.9)' : 'rgba(146,206,222,.5)';
        ctx.lineWidth = Math.max(0.9, r * 0.09);
        ctx.beginPath();
        for (let i = 0; i <= 16; i++) {
          const px = (i / 16 - 0.5) * r * 2, py = Math.sin(i * 0.8 + e.a * 3) * r * 0.22;
          if (i) ctx.lineTo(px, py);
          else ctx.moveTo(px, py);
        }
        ctx.stroke(); ctx.restore();
        if (e === P.edna) {
          ctx.textAlign = 'center';
          if (P.comp) {
            ctx.fillStyle = '#2fe3c0'; ctx.font = '600 11px Archivo,system-ui,sans-serif';
            ctx.fillText('taking up ' + GENE[e.gene!].n + ' ' + Math.round(P.compT / 2.6 * 100) + '%', x, y - Math.max(13, r) - 7);
          } else {
            ctx.fillStyle = 'rgba(146,206,222,.85)'; ctx.font = '600 10px Archivo,system-ui,sans-serif';
            ctx.fillText('free DNA, press C', x, y - Math.max(13, r) - 7);
          }
        }
      } else if (e.t === 'phage') {
        const sz = Math.max(2.3, r * 4);
        ctx.save(); ctx.translate(x, y); ctx.rotate(e.a);
        ctx.fillStyle = 'rgba(192,139,255,.88)';
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const th = -Math.PI / 2 + i * TAU / 6;
          i ? ctx.lineTo(Math.cos(th) * sz, Math.sin(th) * sz) : ctx.moveTo(Math.cos(th) * sz, Math.sin(th) * sz);
        }
        ctx.closePath(); ctx.fill();
        if (sz > 4) {
          ctx.fillStyle = 'rgba(255,255,255,.3)';
          ctx.beginPath(); ctx.arc(-sz * 0.26, -sz * 0.3, sz * 0.26, 0, TAU); ctx.fill();
        }
        ctx.strokeStyle = 'rgba(192,139,255,.8)'; ctx.lineWidth = Math.max(1, sz * 0.2);
        ctx.beginPath(); ctx.moveTo(0, sz * 0.82); ctx.lineTo(0, sz * 2.2); ctx.stroke();
        ctx.lineWidth = Math.max(0.7, sz * 0.1);
        for (const f of [-1, 0, 1]) {
          ctx.beginPath(); ctx.moveTo(0, sz * 2.1);
          ctx.lineTo(f * sz * 0.8, sz * 2.9); ctx.stroke();
        }
        ctx.restore();
      } else if (e.t === 'graz') {
        const rr = Math.max(4, r);
        ctx.save(); ctx.translate(x, y); ctx.rotate(e.a);
        ctx.fillStyle = e.sp === 'cil' ? 'rgba(255,150,120,.66)' : 'rgba(255,196,120,.6)';
        ctx.beginPath(); ctx.ellipse(0, 0, rr * 1.4, rr, 0, 0, TAU); ctx.fill();
        ctx.strokeStyle = e.sp === 'cil' ? 'rgba(255,170,140,.75)' : 'rgba(255,210,150,.7)';
        ctx.lineWidth = Math.max(0.8, rr * 0.07);
        const nc = e.sp === 'cil' ? 18 : 3;
        for (let i = 0; i < nc; i++) {
          const th = i / nc * TAU, px = Math.cos(th) * rr * 1.4, py = Math.sin(th) * rr;
          ctx.beginPath(); ctx.moveTo(px, py);
          ctx.lineTo(px + Math.cos(th + Math.sin(e.ph! + i) * 0.5) * rr * 0.6, py + Math.sin(th + Math.sin(e.ph! + i) * 0.5) * rr * 0.6);
          ctx.stroke();
        }
        // Cytostome and food vacuoles: bacteria it has already eaten.
        ctx.fillStyle = 'rgba(40,14,8,.62)';
        ctx.beginPath(); ctx.arc(rr * 1.1, 0, rr * 0.3, 0, TAU); ctx.fill();
        ctx.fillStyle = 'rgba(70,40,18,.5)';
        for (let v = 0; v < 3; v++) {
          const vx = -rr * 0.5 + v * rr * 0.42, vy = Math.sin(e.ph! * 0.4 + v * 2) * rr * 0.3;
          ctx.beginPath(); ctx.arc(vx, vy, rr * 0.22, 0, TAU); ctx.fill();
        }
        ctx.restore();
        if (Math.hypot(e.x, e.y) < 180 * UM) {
          ctx.strokeStyle = 'rgba(255,77,106,.6)'; ctx.lineWidth = 1.3; ctx.setLineDash([3, 5]);
          ctx.beginPath(); ctx.arc(x, y, Math.max(17, rr * 2.6), 0, TAU); ctx.stroke(); ctx.setLineDash([]);
        }
      }
    }
  }

  /** Beyond the pool radius: procedural snow, no visible edge. */
  function meso() {
    for (const e of pool) {
      if (e.t !== 'agg' && e.t !== 'plast' && e.t !== 'diat') continue;
      const x = SX(e.x), y = SY(e.y), r = Math.max(1.2, e.r * scale);
      ctx.fillStyle = e.t === 'plast' ? 'rgba(226,236,240,.8)' : 'rgba(140,204,218,.52)';
      ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
    }
    const n = Math.round(Math.min(110, partAb(P.wx, P.wy) * 30));
    ctx.fillStyle = 'rgba(176,220,232,.4)';
    for (let i = 0; i < n; i++) {
      const x = (i * 277 + ((t * 4) % W)) % W, y = (i * 181 + (t * 9) % H) % H;
      ctx.beginPath(); ctx.arc(x, y, 0.8 + ((i * 13) % 3) * 0.5, 0, TAU); ctx.fill();
    }
  }

  /* THE CHART. A labelled section through the whole transect: water-column
   * zones, the oxygen minimum zone, the drug plumes, the bathymetry, the
   * archive you are trying to reach, and an unmistakable marker for you. */
  function chart() {
    const pw = 20000, phh = 3100;
    const narrow = W < 620;
    const mL = narrow ? 40 : 58, mR = narrow ? 8 : 14, mT = narrow ? 34 : 44, mB = narrow ? 26 : 34;
    const cw = W - mL - mR, ch = H - mT - mB;
    const px = (x: number) => mL + x / pw * cw;
    const py = (y: number) => mT + y / phh * ch;
    ctx.fillStyle = '#02090f';
    ctx.fillRect(0, 0, W, H);

    // water, shaded by light with depth
    for (let i = 0; i < cw; i += 3) {
      const wx = i / cw * pw;
      const g = ctx.createLinearGradient(0, mT, 0, mT + ch);
      g.addColorStop(0, waterCol(0));
      g.addColorStop(0.08, waterCol(180));
      g.addColorStop(0.35, waterCol(900));
      g.addColorStop(1, waterCol(2800));
      ctx.fillStyle = g;
      ctx.fillRect(mL + i, mT, 3, py(floorY(wx)) - mT);
    }

    // water-column zones
    const zones: [number, number, string][] = [
      [0, 200, 'SUNLIT SURFACE, where particles form and the drug is'],
      [200, 1000, 'TWILIGHT ZONE, almost nothing to eat'],
      [1000, 3100, 'DEEP WATER, cold and dark and slow'],
    ];
    ctx.textAlign = 'left';
    for (const [a, b, label] of zones) {
      ctx.strokeStyle = 'rgba(180,220,235,.17)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(mL, py(a)); ctx.lineTo(mL + cw, py(a)); ctx.stroke();
      if (!narrow && py(b) - py(a) > 16) {
        ctx.fillStyle = 'rgba(190,226,238,.5)';
        ctx.font = '600 9.5px Archivo,system-ui,sans-serif';
        ctx.fillText(label, mL + 6, py(a) + 12);
      }
    }
    // thermocline and the deep chlorophyll maximum
    ctx.strokeStyle = 'rgba(255,210,120,.3)';
    ctx.setLineDash([5, 4]); ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(mL, py(62)); ctx.lineTo(mL + cw, py(62)); ctx.stroke();
    ctx.setLineDash([]);
    if (!narrow) {
      ctx.fillStyle = 'rgba(255,214,130,.62)';
      ctx.font = '600 9px Archivo,system-ui,sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText('deep chlorophyll max, 62 m', mL + cw - 6, py(62) - 4);
    }

    // OXYGEN MINIMUM ZONE, drawn from the real field
    ctx.textAlign = 'left';
    let omzL = -1, omzR = -1;
    for (let i = 0; i < cw; i += 4) {
      const wx = i / cw * pw;
      let top = -1, bot = -1;
      for (let yy = 80; yy < 900; yy += 10) {
        if (o2At(wx, yy) < 20) { if (top < 0) top = yy; bot = yy; }
      }
      if (top > 0) {
        if (omzL < 0) omzL = mL + i;
        omzR = mL + i;
        ctx.fillStyle = 'rgba(138,96,196,.34)';
        ctx.fillRect(mL + i, py(top), 4, py(bot) - py(top));
      }
    }
    if (omzL > 0 && !narrow) {
      ctx.strokeStyle = 'rgba(185,150,245,.75)';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(omzL, py(150), omzR - omzL, py(600) - py(150));
      ctx.fillStyle = '#c9a8ff';
      ctx.font = '700 10px Archivo,system-ui,sans-serif';
      ctx.fillText('OXYGEN MINIMUM ZONE, under 20 uM, narGHI helps', omzL + 7, py(150) + 14);
      ctx.fillStyle = 'rgba(201,168,255,.68)';
      ctx.font = '9px Inter,system-ui,sans-serif';
      ctx.fillText('you need narGHI to breathe nitrate in here', omzL + 7, py(150) + 26);
    }

    // drug plumes over dissolved organic carbon
    for (let i = 0; i < cw; i += 5) for (let j = 0; j < ch; j += 5) {
      const wx = i / cw * pw, wy = j / ch * phh;
      if (wy > floorY(wx)) continue;
      const a = abxAt(wx, wy);
      let tot = 0, col = '#ff7a43';
      for (const k in a) if (a[k] > tot) { tot = a[k]; col = DRUGC[k]; }
      if (tot > 500) {
        ctx.globalAlpha = Math.min(0.62, Math.log10(tot / 500) * 0.15);
        ctx.fillStyle = col; ctx.fillRect(mL + i, mT + j, 5, 5);
      } else {
        const d = domAt(wx, wy);
        if (d > 0.5) { ctx.globalAlpha = Math.min(0.26, (d - 0.5) * 0.18); ctx.fillStyle = '#2fe3c0'; ctx.fillRect(mL + i, mT + j, 5, 5); }
      }
    }
    ctx.globalAlpha = 1;

    // seafloor
    ctx.fillStyle = '#0a2028';
    ctx.beginPath(); ctx.moveTo(mL, mT + ch);
    for (let i = 0; i <= cw; i += 3) ctx.lineTo(mL + i, py(floorY(i / cw * pw)));
    ctx.lineTo(mL + cw, mT + ch); ctx.fill();
    // THE ARCHIVE: deep sediment, which is the goal
    ctx.strokeStyle = 'rgba(47,227,192,.95)';
    ctx.lineWidth = 2.4; ctx.beginPath();
    let started = false;
    for (let i = 0; i <= cw; i += 3) {
      const wx = i / cw * pw, fl = floorY(wx);
      if (fl < 2000) { started = false; continue; }
      const yy = py(fl);
      if (!started) { ctx.moveTo(mL + i, yy); started = true; } else ctx.lineTo(mL + i, yy);
    }
    ctx.stroke();
    ctx.strokeStyle = '#2a4a56'; ctx.lineWidth = 1.2; ctx.beginPath();
    for (let i = 0; i <= cw; i += 3) {
      const v = py(floorY(i / cw * pw));
      if (i) ctx.lineTo(mL + i, v);
      else ctx.moveTo(mL + i, v);
    }
    ctx.stroke();
    if (!narrow) {
      ctx.fillStyle = '#2fe3c0';
      ctx.font = '700 10.5px Archivo,system-ui,sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText('THE ARCHIVE. Deep sediment below 2000 m. Get here.', mL + cw - 6, py(floorY(19000)) - 9);
      ctx.fillStyle = 'rgba(160,196,206,.6)';
      ctx.font = '600 9px Archivo,system-ui,sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('CONTINENTAL SHELF', px(1400), py(floorY(2600)) + 15);
      ctx.fillText('SLOPE', px(6500), py(floorY(7000)) + 15);
      ctx.fillText('ABYSSAL PLAIN', px(12500), py(floorY(13000)) + 16);
    }

    // sources of resistance, labelled
    ctx.font = '600 9.5px Archivo,system-ui,sans-serif';
    for (const f of FEAT) {
      if (f.hot) {
        const hx = px(f.x), hy = py(f.bed ? floorY(f.x) : f.y);
        ctx.fillStyle = '#ff3f5e';
        ctx.beginPath();
        ctx.moveTo(hx, hy - 5); ctx.lineTo(hx + 4.2, hy); ctx.lineTo(hx, hy + 5); ctx.lineTo(hx - 4.2, hy);
        ctx.closePath(); ctx.fill();
        continue;
      }
      if (f.r < 20) continue;
      const fy = f.bed ? floorY(f.x) : f.y;
      const x = px(f.x), y = py(fy);
      const human = !!(f.sewer || f.farm);
      ctx.fillStyle = human ? '#ff9c6b' : 'rgba(226,240,243,.62)';
      ctx.beginPath(); ctx.arc(x, y + 4, human ? 3.2 : 2.3, 0, TAU); ctx.fill();
      if (narrow) continue;
      ctx.textAlign = x > mL + cw - 150 ? 'right' : 'left';
      ctx.fillText(f.n, x + (x > mL + cw - 150 ? -7 : 7), y + 7.5);
    }

    // where you have been
    if (P.trail.length > 1) {
      ctx.strokeStyle = 'rgba(47,227,192,.4)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      P.trail.forEach(([tx, ty], i) => (i ? ctx.lineTo(px(tx), py(ty)) : ctx.moveTo(px(tx), py(ty))));
      ctx.stroke();
    }

    // axes
    ctx.fillStyle = 'rgba(150,180,192,.8)';
    ctx.font = '600 9.5px Archivo,system-ui,sans-serif';
    ctx.textAlign = 'right';
    for (const d of [0, 200, 600, 1000, 1500, 2000, 2500, 3000]) {
      if (py(d) > mT + ch) continue;
      ctx.fillText(d + (d ? '' : ' m'), mL - 6, py(d) + 3.5);
      ctx.strokeStyle = 'rgba(150,180,192,.22)';
      ctx.lineWidth = 1; ctx.beginPath();
      ctx.moveTo(mL - 3, py(d)); ctx.lineTo(mL, py(d)); ctx.stroke();
    }
    ctx.textAlign = 'center';
    for (const k of [0, 5000, 10000, 15000, 20000]) ctx.fillText(k / 1000 + ' km', px(k), mT + ch + 15);
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(150,180,192,.6)';
    ctx.fillText('depth', 4, mT - 10);
    ctx.textAlign = 'right';
    ctx.fillText('distance offshore →', mL + cw, mT - 10);

    // YOU
    const x = px(P.wx), y = py(P.wy);
    ctx.strokeStyle = 'rgba(47,227,192,.4)';
    ctx.lineWidth = 1; ctx.setLineDash([3, 4]);
    ctx.beginPath();
    ctx.moveTo(mL, y); ctx.lineTo(mL + cw, y);
    ctx.moveTo(x, mT); ctx.lineTo(x, mT + ch);
    ctx.stroke(); ctx.setLineDash([]);
    const pulse = 10 + Math.sin(t * 3.2) * 3.5;
    ctx.strokeStyle = '#2fe3c0'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(x, y, pulse, 0, TAU); ctx.stroke();
    ctx.fillStyle = '#eafffb';
    ctx.beginPath(); ctx.arc(x, y, 4, 0, TAU); ctx.fill();
    const lbl = 'YOU, ' + Math.round(P.wy) + ' m down, ' + (P.wx / 1000).toFixed(1) + ' km out';
    ctx.font = '700 11px Archivo,system-ui,sans-serif';
    const tw = ctx.measureText(lbl).width;
    const lx = Math.min(mL + cw - tw - 12, x + 15), ly = Math.max(mT + 16, y - 16);
    ctx.fillStyle = 'rgba(4,20,28,.9)';
    ctx.fillRect(lx - 5, ly - 11, tw + 10, 16);
    ctx.strokeStyle = 'rgba(47,227,192,.6)'; ctx.lineWidth = 1;
    ctx.strokeRect(lx - 5, ly - 11, tw + 10, 16);
    ctx.fillStyle = '#2fe3c0'; ctx.textAlign = 'left';
    ctx.fillText(lbl, lx, ly + 1);

    // legend
    if (!narrow) {
      const items: [string, string][] = [
        ['#2fe3c0', 'you, your track, the archive'],
        ['#ff7a43', 'antibiotic you can measure'],
        ['#8a60c4', 'oxygen minimum zone'],
        ['#ff9c6b', 'human source'],
        ['#ff3f5e', 'lethal core, only metres across'],
      ];
      const lw = 206, lh = items.length * 14 + 12;
      const bx = mL + 8, by = mT + ch - lh - 8;
      ctx.fillStyle = 'rgba(4,18,26,.86)';
      ctx.fillRect(bx, by, lw, lh);
      ctx.strokeStyle = 'rgba(29,66,88,.9)'; ctx.lineWidth = 1;
      ctx.strokeRect(bx, by, lw, lh);
      ctx.font = '9.5px Inter,system-ui,sans-serif';
      items.forEach(([c, label], i) => {
        ctx.fillStyle = c;
        ctx.fillRect(bx + 8, by + 10 + i * 14, 9, 9);
        ctx.fillStyle = 'rgba(214,232,238,.9)';
        ctx.fillText(label, bx + 23, by + 18 + i * 14);
      });
    }
    ctx.fillStyle = 'rgba(139,167,179,.75)';
    ctx.font = '600 9.5px Archivo,system-ui,sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('press M or scroll to go back', mL + cw - 112, mT + ch + 15);

    // Hover anywhere on the section for a plain description of that water.
    if (ptr.x > mL && ptr.x < mL + cw && ptr.y > mT && ptr.y < mT + ch) {
      const wx = (ptr.x - mL) / cw * pw, wy = (ptr.y - mT) / ch * phh;
      const info = waterInfo(wx, wy);
      const bw = 268, bh = 34 + info.lines.length * 14;
      const bx = Math.min(ptr.x + 16, mL + cw - bw - 4);
      const by = Math.min(ptr.y + 14, mT + ch - bh - 4);
      ctx.fillStyle = '#0b2230';
      ctx.fillRect(bx, by, bw, bh);
      ctx.fillStyle = '#2fe3c0';
      ctx.fillRect(bx, by, bw, 2);
      ctx.font = '700 11.5px Archivo,system-ui,sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(info.title, bx + 10, by + 19);
      ctx.font = '10.5px Inter,system-ui,sans-serif';
      ctx.fillStyle = 'rgba(205,226,232,.92)';
      info.lines.forEach((ln, i) => ctx.fillText(ln, bx + 10, by + 34 + i * 14));
      ctx.strokeStyle = 'rgba(47,227,192,.55)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(ptr.x, ptr.y, 4, 0, TAU); ctx.stroke();
    }
  }

  /** Plain-language description of any point in the section. */
  function waterInfo(wx: number, wy: number) {
    const fl = floorY(wx), o2 = o2At(wx, wy), d = domAt(wx, wy), pa = partAb(wx, wy);
    const a = abxAt(wx, wy);
    let worst = 0, wk = '';
    for (const k in a) if (a[k] > worst) { worst = a[k]; wk = k; }
    const lines: string[] = [];
    let title = '';
    if (wy > fl) {
      title = wx < 5200 ? 'Continental shelf sediment' : wx < 8600 ? 'Slope sediment' : 'Abyssal sediment';
      if (fl > 2000) {
        title = 'THE ARCHIVE: abyssal sediment';
        lines.push('Your goal. Organic matter piles up here and');
        lines.push('turnover runs in decades, so a gene written');
        lines.push('into a chromosome at this depth stays put.');
      } else {
        lines.push('Too shallow to count as the archive.');
        lines.push('You need sediment deeper than 2000 m.');
      }
    } else if (o2 < 20) {
      title = 'Oxygen minimum zone';
      lines.push('Oxygen is gone. Respiration here needs');
      lines.push('narGHI to run on nitrate instead. Without it');
      lines.push('everything you do costs 1.6 times as much.');
      lines.push('Nearly every cell down here carries it.');
    } else if (wy < 200) {
      title = wy < 70 ? 'Sunlit surface layer' : 'Thermocline';
      lines.push('Where particles form and where the drug is.');
      lines.push('Richest water in the game, and the only place');
      lines.push('you can pick up new resistance genes.');
    } else if (wy < 1000) {
      title = 'Mesopelagic twilight zone';
      lines.push('No light, no drug, very little carbon.');
      lines.push('Nothing to eat unless you are riding');
      lines.push('a particle. Pumps off down here.');
    } else {
      title = 'Bathypelagic';
      lines.push('Cold, dark and slow. Carbon arrives only');
      lines.push('as sinking particles, so stay attached.');
    }
    for (const [f, w] of feat(wx, wy)) {
      if (w > 0.35 && (f.sewer || f.farm || f.hot)) {
        lines.push(f.hot ? 'LETHAL CORE: ' + f.n + ', only metres across.' : 'Inside the ' + f.n + '.');
        break;
      }
    }
    lines.push(Math.round(wy) + ' m, ' + (wx / 1000).toFixed(1) + ' km out. O2 ' + Math.round(o2) +
      ' uM, ' + tempAt(wy).toFixed(1) + ' C');
    lines.push('Food ' + d.toFixed(2) + ', particles ' + pa.toFixed(1) +
      (worst > 500 ? ', ' + wk + ' ' + (worst / 1000).toFixed(0) + 'k ng/L' : ', no drug'));
    return { title, lines };
  }

  function playerSprite() {
    const x = W / 2, y = H / 2;
    const r = Math.max(2.2, 1.05 * UM * scale);
    ctx.save(); ctx.translate(x, y); ctx.rotate(P.hd);
    if (P.dorm) {
      ctx.fillStyle = 'rgba(139,167,179,.9)';
      ctx.beginPath(); ctx.ellipse(0, 0, r * 1.5, r * 1.3, 0, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(232,242,243,.5)'; ctx.lineWidth = Math.max(1, r * 0.14);
      ctx.beginPath(); ctx.arc(0, 0, r * 1.8, 0, TAU); ctx.stroke();
    } else {
      ctx.strokeStyle = 'rgba(47,227,192,.78)'; ctx.lineWidth = Math.max(1, r * 0.15);
      for (const s of [-1, 1]) {
        ctx.beginPath();
        for (let i = 0; i <= 10; i++) {
          const px = -r * 2.1 - i * r * 0.5, py = s * Math.sin(P.ph * 1.6 + i * 0.78) * r * 0.62;
          if (i) ctx.lineTo(px, py);
          else ctx.moveTo(px, py);
        }
        ctx.stroke();
      }
      const g = ctx.createLinearGradient(0, -r, 0, r);
      g.addColorStop(0, '#e4fbf5'); g.addColorStop(0.45, '#8cebd6'); g.addColorStop(1, '#2ea890');
      ctx.fillStyle = g;
      const L = r * 2.1, Rc = r;
      ctx.beginPath();
      ctx.moveTo(-L + Rc, -Rc);
      ctx.lineTo(L - Rc, -Rc);
      ctx.arc(L - Rc, 0, Rc, -Math.PI / 2, Math.PI / 2);
      ctx.lineTo(-L + Rc, Rc);
      ctx.arc(-L + Rc, 0, Rc, Math.PI / 2, -Math.PI / 2);
      ctx.closePath(); ctx.fill();
      // A cell about to divide visibly constricts at mid-length.
      if (P.bio > 0.78) {
        const pinch = (P.bio - 0.78) / 0.22;
        ctx.strokeStyle = 'rgba(8,60,52,.75)';
        ctx.lineWidth = Math.max(1, r * 0.18);
        ctx.beginPath();
        ctx.moveTo(0, -Rc * (1 - pinch * 0.72));
        ctx.lineTo(0, -Rc * 0.1);
        ctx.moveTo(0, Rc * 0.1);
        ctx.lineTo(0, Rc * (1 - pinch * 0.72));
        ctx.stroke();
      }
      if (P.gen.length) {
        ctx.strokeStyle = '#0a6b5c'; ctx.lineWidth = Math.max(1, r * 0.17);
        ctx.beginPath(); ctx.ellipse(r * 0.55, 0, r * 0.52, r * 0.4, 0.5, 0, TAU); ctx.stroke();
      }
      if (P.chr.length) {
        ctx.strokeStyle = '#b5832a'; ctx.lineWidth = Math.max(1, r * 0.19);
        ctx.beginPath(); ctx.moveTo(-r * 1.1, 0); ctx.lineTo(r * 0.05, 0); ctx.stroke();
      }
      if (P.eff) {
        ctx.fillStyle = '#ffc24d';
        for (let i = 0; i < 7; i++) {
          const th = i / 7 * TAU;
          ctx.beginPath(); ctx.arc(Math.cos(th) * r * 2, Math.sin(th) * r * 0.95, Math.max(0.8, r * 0.15), 0, TAU); ctx.fill();
        }
      }
    }
    ctx.restore();
    if (P.comp) {
      ctx.strokeStyle = 'rgba(47,227,192,.4)'; ctx.lineWidth = 1.2; ctx.setLineDash([3, 5]);
      ctx.beginPath(); ctx.arc(x, y, r * 5 + Math.sin(t * 4) * 3, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
    }
    if (P.inf > 0) {
      ctx.strokeStyle = 'rgba(192,139,255,.9)'; ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.arc(x, y, r * 4.2, -Math.PI / 2, -Math.PI / 2 + TAU * (1 - P.inf / 7)); ctx.stroke();
      ctx.fillStyle = '#c08bff'; ctx.font = '600 11px Archivo,system-ui,sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('infected ' + P.inf.toFixed(1) + ' s' + (P.dorm ? ', dormant, probably safe' : ', press X'), x, y - r * 4.2 - 8);
    }
    // Where the nearest fast-sinking pellet is, while you need one.
    if (!P.att && P.host !== 'ent') {
      let best: Ent | null = null, bd = Infinity;
      for (const e of pool) {
        if (e.t !== 'agg' || !e.dense) continue;
        const dd = Math.hypot(e.x, e.y);
        if (dd < bd) { bd = dd; best = e; }
      }
      if (best && best !== P.agg) {
        const ang = Math.atan2(best.y, best.x);
        const rad = Math.min(W, H) * 0.36;
        const ax = x + Math.cos(ang) * rad, ay = y + Math.sin(ang) * rad;
        ctx.save();
        ctx.translate(ax, ay); ctx.rotate(ang);
        ctx.fillStyle = 'rgba(232,195,122,.9)';
        ctx.beginPath();
        ctx.moveTo(12, 0); ctx.lineTo(-7, -8); ctx.lineTo(-7, 8);
        ctx.closePath(); ctx.fill();
        ctx.restore();
        ctx.fillStyle = 'rgba(232,195,122,.95)';
        ctx.font = '600 10.5px Archivo,system-ui,sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('fast pellet ' + (bd / UM).toFixed(0) + ' um', ax, ay + 22);
      }
    }
    if (P.agg && !P.att) {
      ctx.fillStyle = 'rgba(47,227,192,.85)'; ctx.font = '600 11px Archivo,system-ui,sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('Space to attach', x, y + r * 4 + 15);
    }
  }

  /** The conjugative pilus, drawn. It was only ever a line of text before. */
  function pilus() {
    if (!P.conjE) return;
    const e = P.conjE;
    const x2 = SX(e.x), y2 = SY(e.y), x1 = W / 2, y1 = H / 2;
    const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
    const nx = -(y2 - y1), ny = x2 - x1, nl = Math.hypot(nx, ny) || 1;
    const sag = 5 + Math.sin(t * 4) * 2.5;
    ctx.strokeStyle = 'rgba(47,227,192,.9)';
    ctx.lineWidth = 2.1;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.quadraticCurveTo(mx + nx / nl * sag, my + ny / nl * sag, x2, y2);
    ctx.stroke();
    // DNA travelling down the pilus.
    const frac = (t * 0.7) % 1;
    const px2 = x1 + (x2 - x1) * frac, py2 = y1 + (y2 - y1) * frac;
    ctx.fillStyle = '#d9fff6';
    ctx.beginPath(); ctx.arc(px2, py2, 2.6, 0, TAU); ctx.fill();
  }

  /* ------------------------------------------------------------------ hud */

  function burstChance() {
    let lys = 0.78 * (0.5 + P.atp / 190);
    for (const g of all()) if (GENE[g].cris) lys *= GENE[g].cris!;
    if (P.dorm) lys *= 0.18;
    return Math.max(0.02, Math.min(0.95, lys));
  }
  /** Close enough to grab with Space. A diatom chain is a long thin box, so it
   *  is tested in its own frame; round particles use their radius. */
  function onSurface(e: Ent) {
    if (e.t !== 'diat') return Math.hypot(e.x, e.y) < e.r * 1.3;
    const c = Math.cos(e.a), sn = Math.sin(e.a);
    const lx = -e.x * c - e.y * sn, ly = e.x * sn - e.y * c;
    const pad = 2.5 * UM;
    return Math.abs(lx) < e.r * e.n! * 0.45 + pad && Math.abs(ly) < e.r * 0.3 + pad;
  }
  function rideName(e: Ent) {
    return e.t === 'diat' ? 'a diatom chain' : e.t === 'plast' ? 'a plastic fragment' : e.dense ? 'a dense faecal pellet' : 'loose marine snow';
  }
  /** The nearest grazer that is hunting you, if any. */
  function grazeThreat(): Hud['graze'] {
    let best: Hud['graze'] = null;
    for (const e of pool) {
      if (e.t !== 'graz' || !e.lock) continue;
      const gap = Math.max(0, (Math.hypot(e.x, e.y) - (e.r * 1.1 + 1.6 * UM)) / UM);
      if (!best || gap < best.um) best = { who: e.sp === 'cil' ? 'Ciliate' : 'Flagellate', um: gap, biting: gap <= 0 };
    }
    return best;
  }

  function emitHud() {
    const S = stress();
    const atRisk = !P.dorm && P.gen.length > 0 && S.tot < MSC;
    hooks.onHud({
      zone: zoneName(P.wx, P.wy), depth: P.wy, offshore: P.wx, floor: floorY(P.wx), tscale,
      atp: P.atp, bio: P.bio, div: P.div, dmg: P.dmg,
      dom: domAt(P.wx, P.wy), uptake: uptakeV(), burden: burden(),
      o2: o2At(P.wx, P.wy), temp: tempAt(P.wy), attached: !!P.att,
      ratio: S.r, drug: S.k, drugConc: S.k ? S.a[S.k] : 0, micEff: S.k ? micEff(S.k) : 0,
      drugColor: S.k ? DRUGC[S.k] : '#8ba7b3',
      genes: all().map(g => {
        const G = GENE[g], chr = P.chr.includes(g);
        const a = abxAt(P.wx, P.wy);
        return {
          key: g, n: G.n, d: G.d, cost: G.c * (chr ? 0.45 : 1), chr, core: g === CORE,
          pays: G.pays, drop: G.drop,
          mic: G.mic ? (Object.entries(G.mic) as [string, number][]) : [],
          pump: G.pump || 0, slots: G.slots || 0,
          // is this gene earning its keep right here, right now?
          active: G.mic ? Object.keys(G.mic).some(k => a[k] > MSC)
            : G.anox ? o2At(P.wx, P.wy) < 20 : true,
        };
      }),
      slots: all().length, slotMax: slotMax(),
      objs: objs.map(o => ({ n: o.n, done: o.f(), prog: o.prog() })),
      eff: P.eff, comp: P.comp, dorm: P.dorm, inf: P.inf,
      current: Math.hypot(curAt(P.wx, P.wy, t).u, curAt(P.wx, P.wy, t).v),
      swimming: !!(K['w'] || K['a'] || K['s'] || K['d'] || stick.on), timeCap: timeCap(),
      cso: P.cso, dose: P.dose, chart: cam.vw > 5,
      anoxic: o2At(P.wx, P.wy) < 18, hasNar: all().some(g => GENE[g].anox),
      conj: P.conjE ? Math.min(1, P.conj / (P.att ? 1.4 : 2.6)) : 0, tethered: !!P.conjE,
      donors: pool.filter(e => e.t === 'cell' && e.g && e.g.length && !e.kin).length,
      enteric: pool.filter(e => e.t === 'cell' && e.sp === 'ent').length,
      kin: pool.filter(e => e.kin).length,
      host: HOST[P.host]?.n || P.host, hostNote: HOST[P.host]?.note || '', hostTtl: P.hostTtl,
      stage: stageNow(), stageName: STAGES[stageNow()], progress: archiveProgress(), target: archiveTarget(),
      vehicles: P.vehicles, copies: copiesNow(),
      det: all().filter(g => GENE[g].mic).length,
      detChr: P.chr.filter(g => GENE[g].mic).length,
      sink: P.att ? (P.att.sd ?? 0) * 86400 : 0, dense: !!(P.att && P.att.dense), ride: P.att ? rideName(P.att) : '',
      crowd: P.crowd, crowdK: crowdK(), comp2: P.comp2,
      graze: tscale < 300 ? grazeThreat() : null,
      virus: P.inf > 0 ? { left: P.inf, burst: burstChance() } : null,
      shed: atRisk ? {
        perDay: 1 - Math.exp(-SHED_PER_DAY * P.gen.length), genes: P.gen.length,
        coreAtRisk: P.gen.includes(CORE) && !P.chr.includes(CORE) && !pool.some(e => e.kin && e.t === 'cell' && !e.lys),
      } : null,
      bud: {
        ...P.bud,
        net: P.bud.in - (P.bud.maint + P.bud.cass + P.bud.pump + P.bud.swim + P.bud.comp),
      },
    });
  }

  /* ----------------------------------------------------------------- loop */

  let ptr = { x: -1, y: -1 };
  let hudT = 0;
  function frame(ts: number) {
    if (destroyed) return;
    const rdt = Math.min(0.05, (ts - last) / 1000 || 0.016);
    last = ts;
    if (running && !dead) {
      const g = rdt * tscale;
      const sub = Math.min(10, Math.max(1, Math.ceil(g / 0.4)));
      for (let i = 0; i < sub && !dead; i++) step(g / sub);
      if (!dead && tscale >= 300) drift(rdt);
    }
    cam.vw += (cam.tvw - cam.vw) * Math.min(1, rdt * 7);
    render();
    hudT += rdt;
    if (hudT > 0.1) { hudT = 0; emitHud(); }
    raf = requestAnimationFrame(frame);
  }

  /* ---------------------------------------------------------------- mount */

  const ro = new ResizeObserver(() => resize());
  ro.observe(canvas);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', clearKeys);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  resize();
  reset();
  emitHud();
  hooks.onLog(log);
  raf = requestAnimationFrame(frame);

  return {
    start() { running = true; canvas.focus(); },
    pause() { running = false; },
    restart() { reset(); emitHud(); running = true; },
    setTime,
    shed,
    /** A tap: down then up, so nothing is left latched. */
    toggle(k: string) {
      onKeyDown({ key: k, preventDefault() {} } as KeyboardEvent);
      onKeyUp({ key: k } as KeyboardEvent);
    },
    /** Press and hold from a touch button, for keys that must be held (Q). */
    press(k: string) { onKeyDown({ key: k, preventDefault() {} } as KeyboardEvent); },
    lift(k: string) { onKeyUp({ key: k } as KeyboardEvent); },
    stickTo(x: number, y: number, on: boolean) { stick = { x, y, on }; },
    hover(x: number, y: number) { ptr = { x, y }; },
    clearKeys,
    isRunning: () => running,
    /** Dev helper: jump to a location and regenerate the local scene. */
    warp(wx: number, wy: number) { P.wx = wx; P.wy = wy; pool = []; fill(true); },
    /** Introspection for tests: accumulated local slide and world position. */
    debug: () => ({ dx: P.dx, dy: P.dy, wx: P.wx, wy: P.wy, keys: { ...K }, pool: pool.length, vw: cam.vw, tscale,
      stage: stageNow(), host: P.host, cso: P.cso, att: !!P.att, atp: P.atp, floor: floorY(P.wx),
      ratio: stress().r, sink: P.att ? (P.att.sd ?? 0) * 86400 : 0, copies: copiesNow(), dorm: P.dorm, inf: P.inf, genes: all().length, donors: pool.filter(e => e.t === 'cell' && e.g && e.g.length).length,
      touch: P.touch ? { x: P.touch.x, y: P.touch.y } : null,
      nearest: (() => {
        let b: Ent | null = null, bd = Infinity;
        for (const e of pool) {
          if (e.t !== 'cell' || !PERM[e.sp!] || e.kin || e.lys) continue;
          const d = Math.hypot(e.x, e.y);
          if (d < bd) { bd = d; b = e; }
        }
        return b ? { x: b.x, y: b.y, d: bd, sp: b.sp } : null;
      })(),
      nearGraz: (() => {
        let b: Ent | null = null, bd = Infinity;
        for (const e of pool) {
          if (e.t !== 'graz') continue;
          const d = Math.hypot(e.x, e.y);
          if (d < bd) { bd = d; b = e; }
        }
        return b ? { x: b.x, y: b.y, d: bd } : null;
      })(),
      nearAgg: (() => {
        let b: Ent | null = null, bd = Infinity;
        for (const e of pool) {
          if (e.t !== 'agg') continue;
          const d = Math.hypot(e.x, e.y) - e.r;
          if (d < bd) { bd = d; b = e; }
        }
        return b ? { x: b.x, y: b.y, d: bd, sd: b.sd, dense: b.dense } : null;
      })(),
      nearDiat: (() => {
        let b: Ent | null = null, bd = Infinity;
        for (const e of pool) {
          if (e.t !== 'diat') continue;
          const d = Math.hypot(e.x, e.y);
          if (d < bd) { bd = d; b = e; }
        }
        return b ? { x: b.x, y: b.y, d: bd, on: onSurface(b) } : null;
      })(),
      attKind: P.att ? P.att.t : null,
    }),
    zoom(f: number) {
      cam.tvw = Math.max(4e-5, Math.min(2.1e4, cam.tvw * f));
      if (cam.tvw < 5) cam.micro = cam.tvw;
    },
    destroy() {
      destroyed = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearKeys);
      canvas.removeEventListener('wheel', onWheel);
    },
  };
}
