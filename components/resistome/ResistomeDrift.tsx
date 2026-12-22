"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createGame, type EndInfo, type Hud, type HudGene, type LogLine } from "@/lib/resistome/engine";
import { ColdOpen } from "./ColdOpen";
import s from "./ResistomeDrift.module.css";

type Api = ReturnType<typeof createGame>;

const STAGE_HELP = [
  {
    n: "Escape the courier",
    help: "You start inside a gut bacterium that has just been flushed into the sea. Salt shock will kill it in about two and a half minutes. Swim to a marine cell and hold Q to grow a pilus and move in. The orange cells are other gut bacteria, so pick a tan, green or violet one.",
  },
  {
    n: "Build redundancy",
    help: "Get two copies of yourself alive at the same time. Feed, then press 3 to speed up time so your host can divide. Each copy is a backup: if your host is eaten or burst by a virus, you carry on in a daughter cell nearby.",
  },
  {
    n: "Descend to the archive",
    help: "The water only sinks about a metre a day, so you need a ride. Find a sinking particle and press Space. Brown pellets drop 350 to 1400 m a day, pale snow only 15 to 90. Then press F to turn the pumps off, since there's no drug below the plume, and speed up time.",
  },
  {
    n: "Integrate into the record",
    help: "Once you're on the seafloor below 2000 m, press G to splice yourself into the host chromosome to win. Every resistance gene you've spliced in by then adds to your score, since each one will stay in the sediment for decades.",
  },
];

const DRUGNAME: Record<string, string> = { tet: "tetracycline", sul: "sulfonamide", bla: "β-lactam", mer: "mercury", qac: "biocide" };

const fmt = (v: number) =>
  v >= 1e6 ? (v / 1e6).toFixed(1) + "×10⁶" : v >= 1e3 ? (v / 1e3).toFixed(1) + "×10³" : v.toFixed(0);

export function ResistomeDrift() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const apiRef = useRef<Api | null>(null);
  const [hud, setHud] = useState<Hud | null>(null);
  const [log, setLog] = useState<LogLine[]>([]);
  const [over, setOver] = useState<EndInfo | null>(null);
  const [cold, setCold] = useState(true);
  const [intro, setIntro] = useState(true);
  const [paused, setPaused] = useState(false);
  // The key handler is bound once, so it reads screen state through a ref.
  const screen = useRef({ intro: true, over: false, paused: false });
  useEffect(() => { screen.current = { intro, over: !!over, paused }; }, [intro, over, paused]);
  // The rail scrolls, which clips anything positioned outside it, so the gene
  // tooltip is rendered once at the root with fixed coordinates instead.
  const [tip, setTip] = useState<{ g: HudGene; x: number; y: number } | null>(null);
  const [mtip, setMtip] = useState<{ title: string; body: string; x: number; y: number } | null>(null);

  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    const api = createGame(cv, {
      onHud: setHud,
      onLog: (l) => setLog([...l]),
      onEnd: setOver,
    });
    apiRef.current = api;
    // Exposed so an automated driver can record a clean run, and so tests can
    // introspect state. Harmless in normal play.
    (window as unknown as { __resistome?: unknown }).__resistome = api;
    return () => {
      api.destroy();
      apiRef.current = null;
    };
  }, []);

  // H opens the briefing; Escape dismisses it. Dismissing ALWAYS starts the game
  // -- closing the briefing without starting it left the page looking live while
  // nothing stepped, so every key appeared dead. During play Escape pauses and
  // resumes instead.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === "h") { setCold(false); setIntro(true); }
      if (k === "escape") {
        const sc = screen.current;
        if (sc.intro) {
          setIntro(false);
          setPaused(false);
          apiRef.current?.start();
        } else if (!sc.over) {
          if (sc.paused) {
            setPaused(false);
            apiRef.current?.start();
          } else {
            apiRef.current?.pause();
            apiRef.current?.clearKeys();
            setPaused(true);
          }
        }
      }
    };
    const drop = () => apiRef.current?.stickTo(0, 0, false);
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerup", drop);
    window.addEventListener("pointercancel", drop);
    window.addEventListener("blur", drop);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerup", drop);
      window.removeEventListener("pointercancel", drop);
      window.removeEventListener("blur", drop);
    };
  }, []);

  const finishCold = useCallback(() => setCold(false), []);

  const begin = useCallback(() => {
    setIntro(false);
    setPaused(false);
    apiRef.current?.start();
    canvasRef.current?.focus();
  }, []);

  const again = useCallback(() => {
    setOver(null);
    setPaused(false);
    apiRef.current?.restart();
    canvasRef.current?.focus();
  }, []);

  // Drag anywhere on the canvas to swim in that direction (touch and trackpad).
  const stick = useRef<{ x: number; y: number } | null>(null);
  const down = (e: React.PointerEvent) => {
    stick.current = { x: e.clientX, y: e.clientY };
    canvasRef.current?.focus();
    // Capture, so a drag that ends outside the canvas still delivers pointerup.
    try { (e.target as Element).setPointerCapture?.(e.pointerId); } catch { /* not critical */ }
  };
  const move = (e: React.PointerEvent) => {
    apiRef.current?.hover(e.clientX, e.clientY);
    if (!stick.current) return;
    const dx = e.clientX - stick.current.x;
    const dy = e.clientY - stick.current.y;
    const m = Math.hypot(dx, dy);
    if (m < 8) {
      apiRef.current?.stickTo(0, 0, false);
      return;
    }
    apiRef.current?.stickTo(dx / m, dy / m, true);
  };
  const up = () => {
    stick.current = null;
    apiRef.current?.stickTo(0, 0, false);
  };

  const bar = (v: number, color: string) => (
    <div className={s.bar}>
      <i style={{ width: Math.max(0, Math.min(100, v)) + "%", background: color }} />
    </div>
  );

  const keys: [string, string, boolean][] = [
    ["WASD", "swim", !!hud?.swimming],
    ["Shift", "burst", false],
    ["Space", hud?.attached ? "release" : "attach", !!hud?.attached],
    ["Q", "conjugate", false],
    ["C", "competence", !!hud?.comp],
    ["F", "efflux", !!hud?.eff],
    ["X", "dormancy", !!hud?.dorm],
    ["G", "integrate", false],
    ["R", "shed costliest gene", false],
    ["M", "chart", false],
    ["H", "briefing", false],
    ["Esc", paused ? "resume" : "pause", paused],
  ];

  return (
    <div className={s.root}>
      <canvas
        ref={canvasRef}
        className={s.canvas}
        tabIndex={0}
        onPointerDown={down}
        onPointerMove={move}
        onPointerLeave={() => apiRef.current?.hover(-1, -1)}
        onPointerUp={up}
        onPointerCancel={up}
      />

      {hud && (
        <div className={`${s.hud} ${hud.chart ? s.charting : ""}`}>
          {/* Fast forward is when the chart matters: say so, loudly, until it is opened. */}
          {hud.tscale >= 300 && !hud.chart && !paused && !over && (
            <button className={s.mapCall} onClick={() => apiRef.current?.toggle("m")}>
              Time is running ×{hud.tscale}. <b>Open the map</b> <kbd>M</kbd>
            </button>
          )}
          <div className={`${s.p} ${s.loc}`}>
            <div className={s.goal}>
              MISSION: get this cassette into sediment below 2000 m
              <b>{(hud.progress * 100).toFixed(0)}%</b>
            </div>
            <div className={s.z}>{hud.zone}</div>
            <div className={s.d}>
              {Math.round(hud.depth)} m depth · {(hud.offshore / 1000).toFixed(2)} km offshore · seabed{" "}
              {Math.round(hud.floor)} m · drift {(hud.current * 100).toFixed(0)} cm/s · time ×{hud.tscale}
            </div>
            {(hud.cso || hud.dose) && (
              <div className={s.pulse}>
                {hud.cso ? "STORM OVERFLOW. Gut bacteria arriving with genes already built" : ""}
                {hud.cso && hud.dose ? " · " : ""}
                {hud.dose ? "FEED COURSE AT THE PENS. Drug up six times" : ""}
              </div>
            )}
            <div className={s.counts}>
              donors nearby <b>{hud.donors}</b>
              {hud.enteric > 0 && (
                <>
                  {" · "}
                  <b className={s.ent}>{hud.enteric} enteric</b> (dying off)
                </>
              )}
              {hud.kin > 0 ? ` · ${hud.kin} of your lineage` : ""}
            </div>
          </div>

          <div className={`${s.p} ${s.vit}`}>
            <div className={s.ph}>Cell state</div>
            <div className={s.pb}>
              <div className={s.lab}>
                <span>ATP</span>
                <b>{hud.atp.toFixed(0)} / 100</b>
              </div>
              {bar(hud.atp, hud.atp < 18 ? "var(--rbad)" : "var(--rcy)")}
              <div className={s.lab}>
                <span>Division</span>
                <b>
                  {(hud.bio * 100).toFixed(0)}% · {hud.div} div
                </b>
              </div>
              {bar(hud.bio * 100, "var(--rhg)")}
              <div className={s.lab}>
                <span>Envelope damage{hud.graze?.biting ? ", being eaten" : ""}</span>
                <b>{hud.dmg.toFixed(0)}%</b>
              </div>
              {bar(hud.dmg, "var(--rbad)")}
              {hud.graze && (
                <div className={s.dying}>
                  {hud.graze.biting
                    ? `${hud.graze.who} engulfing you. Hold Shift to sprint out of contact. At 100% you die.`
                    : `${hud.graze.who} hunting you, ${hud.graze.um.toFixed(0)} µm away. Hold Shift to sprint, or Space onto a particle.`}
                </div>
              )}
              {hud.virus && (
                <>
                  <div className={s.lab}>
                    <span>Virus inside, bursts in</span>
                    <b style={{ color: "var(--rbad)" }}>
                      {hud.virus.left.toFixed(1)} s · {Math.round(hud.virus.burst * 100)}% chance
                    </b>
                  </div>
                  {bar((1 - hud.virus.left / 7) * 100, "var(--rbad)")}
                  {!hud.dorm && <div className={s.dying}>Press X to go dormant. That cuts the burst chance to a fifth.</div>}
                </>
              )}
              {hud.shed && (
                <>
                  <div className={s.lab}>
                    <span>Gene loss risk</span>
                    <b style={hud.shed.coreAtRisk ? { color: "var(--rbad)" } : undefined}>
                      {Math.round(hud.shed.perDay * 100)}% a day
                    </b>
                  </div>
                  {bar(hud.shed.perDay * 100, hud.shed.coreAtRisk ? "var(--rbad)" : "var(--rhg)")}
                  {hud.shed.coreAtRisk && (
                    <div className={s.dying}>
                      No drug here, so nothing keeps your plasmid. If tetA drops with no copy beside you, the run ends. Press G.
                    </div>
                  )}
                </>
              )}
              <div className={s.budget}>
                <div className={s.budNet}>
                  <span>Energy balance</span>
                  <b style={{ color: hud.bud.net >= 0 ? "var(--rcy)" : "var(--rbad)" }}>
                    {hud.bud.net >= 0 ? "+" : ""}
                    {hud.bud.net.toFixed(2)}/s
                  </b>
                </div>
                <div className={s.budRow}>
                  <span className={s.budIn}>in {hud.bud.in.toFixed(2)}</span>
                  {([
                    ["upkeep", hud.bud.maint],
                    ["pumps", hud.bud.pump],
                    ["genes", hud.bud.cass],
                    ["swim", hud.bud.swim],
                    ["competence", hud.bud.comp],
                  ] as [string, number][])
                    .filter(([, v]) => v > 0.004)
                    .sort((x, y) => y[1] - x[1])
                    .map(([n, v]) => (
                      <span key={n} className={s.budOut}>
                        {n} {v.toFixed(2)}
                      </span>
                    ))}
                </div>
              </div>
              <div className={s.grid2}>
                <span>
                  DOM
                  <b>
                    {hud.dom.toFixed(2)}
                    {hud.attached ? " ×8" : ""}
                  </b>
                </span>
                <span>
                  Uptake<b>{hud.uptake.toFixed(1)}/s</b>
                </span>
                <span>
                  Cheapened
                  <b style={hud.comp2 > 0 ? { color: "var(--rcy)" } : undefined}>
                    {hud.comp2 > 0 ? Math.round(hud.comp2 * 100) + "%" : "none"}
                  </b>
                </span>
                <span>
                  Crowding
                  <b style={hud.crowdK < 0.6 ? { color: "var(--rhg)" } : undefined}>
                    ×{hud.crowdK.toFixed(2)}
                  </b>
                </span>
                <span>
                  Burden<b>{hud.burden.toFixed(2)}</b>
                </span>
                <span>
                  O₂<b>{Math.round(hud.o2)} µM</b>
                </span>
                <span>
                  Temp<b>{hud.temp.toFixed(1)}°C</b>
                </span>
                <span>
                  Drug load
                  <b style={hud.ratio > 1 ? { color: "var(--rbad)" } : undefined}>
                    {hud.ratio < 0.0005 ? "none" : hud.ratio.toFixed(2) + "x"}
                  </b>
                </span>
                <span className={s.wide} style={{ color: hud.drug ? hud.drugColor : "var(--rdim)" }}>
                  {hud.drug
                    ? `${hud.drug} ${fmt(hud.drugConc)} ng/L · effective MIC ${fmt(hud.micEff)}`
                    : "no selective agent above detection"}
                </span>
              </div>
              <div className={s.times}>
                {[1, 10, 300, 6000].map((n) => (
                  <button
                    key={n}
                    className={`${hud.tscale === n ? s.on : ""} ${n > hud.timeCap ? s.capped : ""}`}
                    title={n > hud.timeCap ? "locked, deal with what is happening first" : `time x${n}`}
                    onClick={() => apiRef.current?.setTime(n)}
                  >
                    ×{n}
                  </button>
                ))}
                <button
                  className={`${s.mapBtn} ${hud.tscale >= 300 && !hud.chart ? s.pulse : ""}`}
                  title="Open the chart (M)"
                  onClick={() => apiRef.current?.toggle("m")}
                >
                  Map · M
                </button>
              </div>
            </div>
          </div>

          <div className={s.rail}>
          <div className={`${s.p} ${s.host}`}>
            <div className={s.ph}>
              Current vehicle<span>{hud.vehicles} used</span>
            </div>
            <div className={s.pb}>
              <div className={s.hostName}>{hud.host}</div>
              <div className={s.hostNote}>{hud.hostNote}</div>
              {hud.hostTtl !== null && (
                <div className={s.dying}>HOST DYING. {Math.max(0, hud.hostTtl).toFixed(0)} s left. Hold Q on a marine cell.</div>
              )}
              {hud.dorm && <div className={s.dying}>DORMANT. Taking up nothing at all. Press X to wake.</div>}
              {hud.anoxic && !hud.hasNar && (
                <div className={s.dying}>
                  NO OXYGEN and no narGHI. Everything costs 1.6 times more. Stay on a particle, or hold Q on any cell
                  here since the locals all carry it.
                </div>
              )}
              {hud.anoxic && hud.hasNar && <div className={s.riding}>No oxygen. Breathing nitrate on narGHI</div>}
              {hud.sink > 0 && (
                <div className={hud.sink < 220 ? s.dying : s.riding}>
                  On {hud.ride}, {hud.sink.toFixed(0)} m a day
                  {hud.sink < 220 ? ". Too slow, look for a brown pellet" : ""}
                </div>
              )}
              <div className={s.counts} style={{ marginTop: 5 }}>
                copies beside you <b>{hud.copies}</b>, {hud.crowd} cells competing
                {hud.donors > 0 ? ` · ${hud.donors} cells in reach` : ""}
              </div>
            </div>
          </div>

          <div className={`${s.p} ${s.cas}`}>
            <div className={s.ph}>
              Cassette
              <span>
                {hud.slots}/{hud.slotMax}
              </span>
            </div>
            <div className={s.pb}>
              {hud.genes.length ? (
                <>
                  {hud.genes.map((g, i) => (
                    <div
                      key={i}
                      className={`${s.gene} ${g.chr ? s.chrGene : ""}`}
                      onMouseEnter={(e) => {
                        const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                        setTip({ g, x: r.left, y: r.top });
                      }}
                      onMouseLeave={() => setTip(null)}
                      onClick={(e) => {
                        const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                        setTip((cur) => (cur && cur.g.key === g.key ? null : { g, x: r.left, y: r.top }));
                      }}
                    >
                      <em>{g.n}</em>
                      <i>{g.d}</i>
                      <s>{g.cost.toFixed(2)}</s>
                      {g.core ? (
                        <span className={s.core} title="this is the cassette you are, it cannot be dropped">
                          you
                        </span>
                      ) : g.chr ? (
                        <span className={s.locked} title="spliced into the chromosome, cannot be dropped">
                          fixed
                        </span>
                      ) : (
                        <button
                          className={s.shed}
                          title={`Drop ${g.n} and stop paying its energy cost`}
                          onClick={() => apiRef.current?.shed(g.key)}
                        >
                          ×
                        </button>
                      )}
                    </div>
                  ))}
                  <div className={s.casHint}>
                    <b>×</b> drops cargo you no longer need, or <b>R</b> drops the costliest. Every gene burns energy
                    every second, so watch <b>Burden</b>. <b>G</b> splices one into the chromosome.
                  </div>
                </>
              ) : (
                <div className={s.empty}>
Nothing loose. Find a cell with a cyan ring and hold Q, or switch on competence next to free DNA.
                </div>
              )}
            </div>
          </div>

          <div className={`${s.p} ${s.obj}`}>
            <div className={s.ph}>
              Mission<span>{(hud.progress * 100).toFixed(0)}% to the archive</span>
            </div>
            <div className={s.pb}>
              <div className={s.depth}>
                <i style={{ height: hud.progress * 100 + "%" }} />
                <u style={{ top: hud.progress * 100 + "%" }} />
                <span className={s.d0}>sewer · 0 m</span>
                <span className={s.d1}>sediment · {Math.round(hud.target)} m</span>
              </div>
              {STAGE_HELP.map((st, i) => (
                <div
                  key={i}
                  className={`${s.ob} ${i < hud.stage ? s.obDone : ""} ${i === hud.stage ? s.obNow : ""}`}
                  onMouseEnter={(e) => {
                    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                    setMtip({ title: st.n, body: st.help, x: r.left, y: r.top });
                  }}
                  onMouseLeave={() => setMtip(null)}
                >
                  <u>{i < hud.stage ? "✓" : i === hud.stage ? "▸" : "○"}</u>
                  <span>{st.n}</span>
                </div>
              ))}
            </div>
          </div>
          </div>

          <div className={`${s.p} ${s.ctl}`}>
            <div className={s.ph}>Controls</div>
            <div className={s.pb}>
              <div className={s.k}>
                {keys.map(([k, d, on]) => (
                  <div key={k} style={{ display: "contents" }}>
                    <b className={on ? s.on : undefined}>{k}</b>
                    <span>{d}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className={`${s.p} ${s.tick}`}>
            <ul className={s.log}>
              {log.map((l, i) => (
                <li key={i} className={l.c ? s[l.c] : undefined}>
                  <b>·</b> {l.s}
                </li>
              ))}
            </ul>
          </div>

          <div className={s.touch}>
            {/* Q has to be held, so it is a press-and-hold button. The rest are taps. */}
            <button
              className={s.holdBtn}
              onPointerDown={(e) => {
                e.preventDefault();
                apiRef.current?.press("q");
              }}
              onPointerUp={() => apiRef.current?.lift("q")}
              onPointerLeave={() => apiRef.current?.lift("q")}
              onPointerCancel={() => apiRef.current?.lift("q")}
            >
              HOLD Q
            </button>
            {(
              [
                [hud.attached ? "Release" : "Attach", " "],
                ["Pumps", "f"],
                ["DNA", "c"],
                ["Sleep", "x"],
                ["Splice", "g"],
                ["Drop", "r"],
                ["Map", "m"],
              ] as [string, string][]
            ).map(([label, k]) => (
              <button
                key={k}
                className={
                  (k === "f" && hud.eff) || (k === "c" && hud.comp) || (k === "x" && hud.dorm) ? s.on : undefined
                }
                onClick={() => apiRef.current?.toggle(k)}
              >
                {label}
              </button>
            ))}
            <div className={s.zoomRow}>
              <button onClick={() => apiRef.current?.zoom(0.45)}>zoom in</button>
              <button onClick={() => apiRef.current?.zoom(2.2)}>zoom out</button>
            </div>
          </div>

        </div>
      )}

      {tip && (
        <div
          className={s.tipFixed}
          style={{
            left: Math.max(10, tip.x - 312),
            top: Math.min(Math.max(10, tip.y - 8), (typeof window !== "undefined" ? window.innerHeight : 900) - 290),
          }}
        >
          <div className={s.tipHead}>
            {tip.g.n}
            <span className={tip.g.active ? s.onNow : s.offNow}>
              {tip.g.active ? "WORTH CARRYING HERE" : "DEAD WEIGHT HERE"}
            </span>
          </div>
          <p className={s.tipWhat}>{tip.g.d}</p>
          <div className={s.tipRow}>
            {tip.g.mic.map(([k, m]) => (
              <span key={k} className={s.tipGood}>
                {m}x {DRUGNAME[k] || k} tolerance
              </span>
            ))}
            {tip.g.slots > 0 && <span className={s.tipGood}>{tip.g.slots} extra slots</span>}
            <span className={s.tipBad}>
              {tip.g.cost.toFixed(2)} energy a second{tip.g.pump > 0 ? ` plus ${tip.g.pump.toFixed(1)} when pumping` : ""}
            </span>
            {tip.g.chr && <span className={s.tipNote}>in the chromosome, 55% cheaper, counts for score</span>}
          </div>
          <p className={s.tipPays}>
            <b>Worth it for</b> {tip.g.pays}
          </p>
          <p className={s.tipDrop}>
            <b>Drop it</b> {tip.g.drop}
          </p>
        </div>
      )}

      {mtip && (
        <div
          className={s.tipFixed}
          style={{
            left: Math.max(10, mtip.x - 312),
            top: Math.min(Math.max(10, mtip.y - 8), (typeof window !== "undefined" ? window.innerHeight : 900) - 200),
          }}
        >
          <div className={s.tipHead}>{mtip.title}</div>
          <p className={s.tipWhat}>{mtip.body}</p>
        </div>
      )}

      <div className={s.rotate}>
        <b>Turn your phone sideways</b>
        <span>
          This is a section through three kilometres of ocean, so it needs the width. Landscape also puts the controls
          under your thumbs.
        </span>
      </div>

      {cold && <ColdOpen onDone={finishCold} />}

      {!cold && intro && (
        <div className={s.modal} onClick={(e) => { if (e.target === e.currentTarget) begin(); }}>
          <div className={s.card}>
            <h1>
              Resistome <i>Drift</i>
            </h1>
            <p className={s.objective}>
              <b>MISSION</b>. Go from the top layer of the ocean, where the sewage emptied out, and make your way down
              to the sea sediment. You can switch between bacterial hosts on your journey. There are four overall
              stages and the game takes around ten minutes.
            </p>
            <p className={s.lede}>
              You are playing as <b>tetA</b>, which is a tetracycline resistance gene. The gene is about 1,200 base
              pairs. You are not playing as a bacterium, meaning your goal is to keep the tetA gene alive. You start
              having been flushed to the sea starting inside a gut bacterium. The bacterium is already dying from the
              high salt concentration.
            </p>
            <p className={s.lede2}>
              Your overall goal is to reach the deep sediment, where resistance genes last for decades. The bacteria
              in the sea is what will help you get there.
            </p>
            <div className={s.cols}>
              <div>
                <h3>The four stages</h3>
                <ol className={s.stages}>
                  <li>
                    <b>Escape the courier.</b> The host starts with 2.5 minutes left. You must touch and hold{" "}
                    <b>Q</b> to use your pilus in order to move your genetic information to another cell.
                  </li>
                  <li>
                    <b>Build redundancy.</b> You can feed and divide until there are multiple copies of yourself. If
                    your host dies, and you have another copy, you can carry on the game in one of your other copies.
                  </li>
                  <li>
                    <b>Descend.</b> The water sinks about a meter a day, so it is important for you to latch on to
                    sinking particles by pressing <b>Space</b>. The brown fecal pellets drop fastest, about 350 to 1400
                    m a day, whereas the pale snow drops only around 15 to 90 m a day. You can also press <b>F</b> to
                    turn off your efflux pumps. This allows you to gain energy at any depth. Efflux pumps are costly.
                  </li>
                  <li>
                    <b>Integrate.</b> On the seafloor, which is located below 2000 m, press <b>G</b> to splice
                    yourself into the host chromosome. This is how you win the game.
                  </li>
                </ol>
              </div>
              <div>
                <h3>The question behind it</h3>
                <p>
                  People make the assumption that antibiotics in the ocean are responsible for killing a lot of the
                  bacteria. This is not true. Drugs are in nanograms per liter, meaning they are way too dilute to
                  deliver a lethal dose. The only places where drug concentrations are high enough to kill the
                  bacteria are near the surface of the sea, the mouth of a sewage diffuser, or the feed cloud under the
                  fish pens.
                </p>
                <p>
                  So if the drug isn't killing anything and resistance isn't evolving out here, where does it come
                  from? A few minutes of play should answer that. <b>The genes arrive from human guts already formed,
                  and some of them end up stored in deep sediment.</b>
                </p>
                <h3>Controls</h3>
                <div className={s.kk}>
                  <b>W A S D</b>
                  <span>swim. You stop as soon as you let go</span>
                  <b>Q</b>
                  <span>move into the cell you are touching</span>
                  <b>Space</b>
                  <span>grab or let go of a particle</span>
                  <b>G</b>
                  <span>splice into the chromosome</span>
                  <b>R</b>
                  <span>drop your most expensive gene. Keep an eye on Burden</span>
                  <b>C</b>
                  <span>competence, for taking up free DNA</span>
                  <b>F</b> <span>efflux pumps on or off</span>
                  <b>X</b> <span>dormancy. Drugs and viruses barely affect you, but you can't feed</span>
                  <b>Shift</b> <span>sprint, fast enough to get away from a flagellate</span>
                  <b>1 2 3 4</b> <span>time ×1, ×10, ×300, ×6000</span>
                  <b>Wheel / M</b> <span>zoom · map</span>
                  <b>Esc</b> <span>pause</span>
                </div>
              </div>
            </div>
            <p className={s.fine}>
              Some things are simplified to make it playable. Viruses are drawn bigger than they really are, particles
              drift past you more slowly than they really sink, and the overflow and dosing cycles are sped up so you
              can see them. Concentrations, currents, sinking speeds and grazing rates are within published ranges but
              adjusted for play rather than taken from one study.
            </p>
            <div className={s.fine}>
              <b>Project information</b><br />
              Elgin Tawiah<br />
              <a href="mailto:elgin@sas.upenn.edu">elgin@sas.upenn.edu</a><br />
              BIOL 4782: Microbial Biogeochemistry in the Ocean: Principles and Methods, University of Pennsylvania.<br />
              <b>Acknowledgments.</b> I would like to acknowledge the BIOL 4782 course teaching team for providing the
              course background in marine microbial biogeochemistry. Thank you, Professor, for your guidance last
              semester and this semester.<br />
              <b>AI statement.</b> I used AI tools to assist with grammar of the written materials, as well as to help
              identify and fix bugs in the game code.
            </div>
            <button className={s.go} onClick={begin}>
              Begin drifting
            </button>
          </div>
        </div>
      )}

      {paused && !intro && !over && (
        <div
          className={s.paused}
          onClick={() => { setPaused(false); apiRef.current?.start(); }}
        >
          <div>
            <b>Paused</b>
            <span>Press Esc or click to resume</span>
          </div>
        </div>
      )}

      {over && (
        <div className={s.modal}>
          <div className={s.card}>
            <h2 className={over.archived ? s.winTitle : undefined}>{over.title}</h2>
            <div className={s.sc}>{over.score}</div>
            <p>{over.body}</p>
            <p className={s.runstats}>
              The cassette rode <b>{over.vehicles}</b> vehicle{over.vehicles === 1 ? "" : "s"} and made{" "}
              <b>{over.transfers}</b> host transfer{over.transfers === 1 ? "" : "s"}. It reached <b>{over.deep} m</b>{" "}
              depth and <b>{over.far} m</b> offshore, spawned <b>{over.div}</b> division
              {over.div === 1 ? "" : "s"}, and ended carrying <b>{over.genes.join(", ") || "nothing"}</b>.
              {!over.archived && ` Stage reached: ${over.stage + 1} of 4.`}
            </p>
            {over.archived && (
              <div className={s.epilogue}>
                <h3>Why does this matter?</h3>
                <p>
                  Once a resistance gene reaches the sea, it is very hard to get back. Deep sediment holds these genes
                  for decades, so the ocean turns into a <b>long-term store of resistance</b> that outlasts the
                  antibiotic use that created it. Stopping the dosing tomorrow would not empty it.
                </p>
                <p>
                  The ocean is also a <b>route back to us</b>. Marine bacteria such as <i>Vibrio</i>, which include
                  species that cause human infections, can pick up these genes. Shellfish filter and concentrate the
                  bacteria that carry them. Aquaculture puts antibiotics and the human food supply in the same water,
                  swimmers and surfers are exposed near outfalls, and ballast water carries genes between ocean basins.
                  An infection that picks up one of these genes is harder to treat.
                </p>
                <p>
                  The drugs themselves affect the ecosystem as well. Nitrifying microbes are unusually sensitive to
                  antibiotics, and they control a key step of the nitrogen cycle, including how much nitrous oxide, a
                  greenhouse gas, is produced. Carrying resistance also costs energy, which can shift which microbes
                  win out in polluted water.
                </p>
                <p>
                  This is why better wastewater treatment, fewer storm overflows and less antibiotic use in fish farming
                  matter. They cut off the supply of these genes at the source.
                </p>
              </div>
            )}
            <button className={s.go} onClick={again}>
              New cell
            </button>
            <button
              className={`${s.go} ${s.alt}`}
              onClick={() => {
                setOver(null);
                setIntro(true);
              }}
            >
              Briefing
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
