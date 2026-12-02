"use client";

import { useEffect, useState } from "react";
import s from "./ColdOpen.module.css";

/**
 * How the gene got into the ocean, before you ever take control.
 *
 * The cyan ring is you in every frame. It starts in a gut, rides a sewer,
 * survives a storm overflow and comes out of a diffuser at 26 m. The point of
 * the sequence is that nothing in it is evolution: the gene is assembled in a
 * human gut and then simply moved.
 */

const BEATS = [
  {
    t: "A prescription",
    c: "Someone takes tetracycline. Most of a tetracycline dose is never absorbed, so a large share of it travels straight through and reaches the gut.",
  },
  {
    t: "The gut",
    c: "Billions of bacteria live there, and resistance genes are already common among them. One cell is carrying a small ring of DNA separate from its chromosome. That ring is you.",
  },
  {
    t: "Out",
    c: "What leaves the body carries both the leftover drug and the bacteria that shrugged it off. Sewers collect it from a whole city.",
  },
  {
    t: "The treatment plant",
    c: "Treatment removes most of it on a dry day. When it rains hard, combined sewers overflow and the whole flow bypasses treatment untreated.",
  },
  {
    t: "The diffuser",
    c: "You come out of a pipe on the seabed at 26 metres, inside a gut bacterium that is already dying in the salt. The gene did not evolve in the sea. It was delivered.",
  },
];

export function ColdOpen({ onDone }: { onDone: () => void }) {
  const [i, setI] = useState(0);

  useEffect(() => {
    const id = setTimeout(() => {
      if (i < BEATS.length - 1) setI(i + 1);
      else onDone();
    }, i === BEATS.length - 1 ? 5200 : 4200);
    return () => clearTimeout(id);
  }, [i, onDone]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key === "Enter" || e.key === " ") onDone();
      if (e.key === "ArrowRight") setI((v) => Math.min(v + 1, BEATS.length - 1));
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onDone]);

  const b = BEATS[i];

  return (
    <div className={s.wrap}>
      <div className={s.stage}>
        <svg viewBox="0 0 640 360" className={s.art} key={i}>
          <defs>
            <linearGradient id="co-sea" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#1d6c86" />
              <stop offset="1" stopColor="#04121c" />
            </linearGradient>
            <linearGradient id="co-gut" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor="#8d4a4f" />
              <stop offset="1" stopColor="#5e2f36" />
            </linearGradient>
          </defs>

          {i === 0 && (
            <g>
              <rect x="0" y="0" width="640" height="360" fill="#141c24" />
              <circle cx="320" cy="150" r="54" fill="#2b3b47" />
              <path d="M266 212 q54 -26 108 0 l16 148 h-140 z" fill="#2b3b47" />
              <g className={s.drop}>
                <rect x="306" y="60" width="28" height="48" rx="14" fill="#e8c37a" />
                <rect x="306" y="60" width="28" height="24" rx="12" fill="#f4e0b4" />
              </g>
              <text x="320" y="330" className={s.labelMid}>
                tetracycline, 500 mg
              </text>
            </g>
          )}

          {i === 1 && (
            <g>
              <rect x="0" y="0" width="640" height="360" fill="#2a1b1e" />
              <path d="M40 180 q90 -110 180 0 q90 110 180 0 q90 -110 180 0 v120 h-540 z" fill="url(#co-gut)" opacity=".9" />
              {Array.from({ length: 46 }, (_, k) => {
                const x = 60 + ((k * 97) % 520);
                const y = 150 + ((k * 61) % 150);
                const r = 4 + ((k * 13) % 4);
                return <ellipse key={k} cx={x} cy={y} rx={r * 1.8} ry={r} fill="#d9a98a" opacity=".55" />;
              })}
              <g className={s.pulse}>
                <ellipse cx="318" cy="214" rx="17" ry="9" fill="#e8c37a" />
                <circle cx="318" cy="214" r="26" fill="none" stroke="#2fe3c0" strokeWidth="3" />
                <ellipse cx="326" cy="214" rx="6" ry="4.4" fill="none" stroke="#0a6b5c" strokeWidth="2" />
              </g>
              <text x="320" y="330" className={s.labelMid}>
                the plasmid, carrying tetA
              </text>
            </g>
          )}

          {i === 2 && (
            <g>
              <rect x="0" y="0" width="640" height="360" fill="#111820" />
              <rect x="0" y="150" width="640" height="56" fill="#243540" />
              <rect x="0" y="150" width="640" height="6" fill="#36505e" />
              <rect x="0" y="200" width="640" height="6" fill="#1a2832" />
              {Array.from({ length: 7 }, (_, k) => (
                <g key={k} className={s.flow} style={{ animationDelay: `${k * 0.42}s` }}>
                  <ellipse cx={-60 + k * 20} cy={178} rx="9" ry="5" fill="#6f8a72" opacity=".75" />
                </g>
              ))}
              <g className={s.flow} style={{ animationDelay: "1.1s" }}>
                <circle cx="-40" cy="178" r="13" fill="none" stroke="#2fe3c0" strokeWidth="3" />
              </g>
              <text x="320" y="300" className={s.labelMid}>
                combined sewer, carrying drug and bacteria together
              </text>
            </g>
          )}

          {i === 3 && (
            <g>
              <rect x="0" y="0" width="640" height="360" fill="#101820" />
              {[120, 250, 380].map((x, k) => (
                <g key={k}>
                  <circle cx={x} cy="150" r="54" fill="#1d2c35" />
                  <circle cx={x} cy="150" r="40" fill="#24404c" />
                  <circle cx={x} cy="150" r="13" fill="#152027" />
                </g>
              ))}
              <text x="250" y="238" className={s.labelMid}>
                settling tanks
              </text>
              <rect x="430" y="132" width="210" height="34" fill="#243540" />
              <path d="M470 132 l0 -58 l170 0 l0 34 l-136 0 l0 24 z" fill="#3a2630" />
              <g className={s.flow} style={{ animationDelay: "0.3s" }}>
                <circle cx="-30" cy="90" r="12" fill="none" stroke="#2fe3c0" strokeWidth="3" />
              </g>
              <text x="556" y="62" className={s.labelRed}>
                STORM OVERFLOW
              </text>
              <text x="556" y="196" className={s.labelSm}>
                bypasses everything
              </text>
            </g>
          )}

          {i === 4 && (
            <g>
              <rect x="0" y="0" width="640" height="360" fill="url(#co-sea)" />
              {Array.from({ length: 40 }, (_, k) => (
                <circle
                  key={k}
                  cx={30 + ((k * 137) % 590)}
                  cy={20 + ((k * 83) % 330)}
                  r={0.9 + ((k * 7) % 3) * 0.6}
                  fill="#bfe4ef"
                  opacity=".4"
                />
              ))}
              <rect x="0" y="300" width="640" height="60" fill="#0a1d26" />
              <rect x="0" y="236" width="300" height="26" fill="#2b3f49" />
              <circle cx="306" cy="249" r="17" fill="#36505e" />
              <g className={s.plume}>
                <ellipse cx="400" cy="249" rx="120" ry="52" fill="#9ad0c4" opacity=".16" />
                <ellipse cx="360" cy="249" rx="70" ry="32" fill="#9ad0c4" opacity=".2" />
              </g>
              <g className={s.arrive}>
                <ellipse cx="352" cy="249" rx="16" ry="8" fill="#f4805c" />
                <circle cx="352" cy="249" r="25" fill="none" stroke="#2fe3c0" strokeWidth="3" />
              </g>
              <text x="320" y="338" className={s.labelMid}>
                26 metres down, 0.9 km offshore
              </text>
            </g>
          )}
        </svg>

        <div className={s.caption}>
          <div className={s.step}>
            {i + 1} of {BEATS.length}
          </div>
          <h2>{b.t}</h2>
          <p>{b.c}</p>
        </div>

        <div className={s.foot}>
          <div className={s.dots}>
            {BEATS.map((_, k) => (
              <i key={k} className={k === i ? s.dotOn : undefined} />
            ))}
          </div>
          <button className={s.skip} onClick={onDone}>
            Skip
          </button>
        </div>
      </div>
    </div>
  );
}
