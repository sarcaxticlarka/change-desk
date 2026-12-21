import type { CSSProperties } from "react";
import "../styles/sky.css";

/**
 * Illustrated sky, drawn entirely in code (no image download):
 * saturated blue gradient, painterly cumulus clouds built from lit "puffs",
 * pink brush-stroke streaks and a grain layer. Scales with its container (cqw units).
 */

type Puff = [x: number, y: number, size: number];
interface CloudDef {
  w: number; // em
  h: number; // em — bottom is cut flat here, like a painted cumulus
  puffs: Puff[];
}

const CLOUDS: Record<string, CloudDef> = {
  big: {
    w: 34, h: 14,
    puffs: [[0, 8, 7], [3, 5, 8], [7, 2.5, 9.5], [11.5, 0, 11], [17, 1.5, 10], [21.5, 4, 9], [25.5, 6, 7.5], [28.5, 8.5, 5.5], [5, 7.5, 8], [14, 6.5, 9], [22, 8, 8], [1, 10, 6], [26, 10, 6], [9, 9, 8], [17, 9, 8]],
  },
  mid: {
    w: 24, h: 10,
    puffs: [[0, 5, 5], [2.5, 3, 6.5], [6.5, 0.5, 8], [11, 1.5, 7.5], [15, 3.5, 6], [18.5, 5, 4.5], [4, 5, 6], [10, 5, 7], [15, 6, 5]],
  },
  small: {
    w: 15, h: 6.2,
    puffs: [[0, 3, 3.5], [2, 1.5, 5], [5.5, 0, 6], [9, 1, 5], [12, 3, 3], [4, 3, 4.5], [8, 3, 4.5]],
  },
};

function Cloud({ kind, className, style }: { kind: keyof typeof CLOUDS; className: string; style?: CSSProperties }) {
  const c = CLOUDS[kind];
  return (
    <div className={`ps-cloud ${className}`} style={{ width: `${c.w}em`, height: `${c.h}em`, ...style }} aria-hidden>
      {c.puffs.map(([x, y, sz], i) => (
        // One shared vertical gradient across the whole cloud (sized to the cloud, offset per puff)
        // so overlapping puffs read as a single mass instead of separate balls.
        <i key={i} style={{ left: `${x}em`, top: `${y}em`, width: `${sz}em`, height: `${sz}em`, backgroundSize: `${sz}em ${sz}em, ${c.w}em ${c.h}em`, backgroundPosition: `0 0, ${-x}em ${-y}em` }} />
      ))}
    </div>
  );
}

export function Sky({ variant = "hero" }: { variant?: "hero" | "panel" | "card" | "cta" }) {
  return (
    <div className={`ps ps-${variant}`} aria-hidden>
      <svg width="0" height="0" style={{ position: "absolute" }}>
        <filter id="ps-rough" x="-10%" y="-10%" width="120%" height="120%">
          <feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="7" />
          <feDisplacementMap in="SourceGraphic" scale="9" />
        </filter>
      </svg>
      <div className="ps-grad" />
      <svg className="ps-streaks" viewBox="0 0 1000 600" preserveAspectRatio="none">
        <defs>
          <linearGradient id="psStreak" x1="0" x2="1">
            <stop offset="0" stopColor="#ff9ec4" stopOpacity="0" />
            <stop offset=".45" stopColor="#ffb3cf" stopOpacity=".85" />
            <stop offset="1" stopColor="#c9a6ff" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path className="st s1" d="M40 300 C 220 220, 330 160, 520 60" />
        <path className="st s2" d="M300 260 C 470 200, 600 140, 760 40" />
        <path className="st s3" d="M620 330 C 760 250, 860 190, 990 110" />
        <path className="st s4" d="M120 170 C 240 120, 320 90, 420 30" />
      </svg>
      <div className="ps-stars">
        {Array.from({ length: 14 }, (_, i) => (
          <i key={i} style={{ left: `${(i * 37) % 100}%`, top: `${(i * 23) % 40}%`, animationDelay: `${(i % 5) * 0.8}s` }} />
        ))}
      </div>
      <div className="ps-layer back">
        <Cloud kind="small" className="c-s1" />
        <Cloud kind="small" className="c-s2" />
        <Cloud kind="mid" className="c-m1" />
      </div>
      <div className="ps-layer front">
        <Cloud kind="big" className="c-b1" />
        <Cloud kind="big" className="c-b2" />
        <Cloud kind="mid" className="c-m2" />
      </div>
      <div className="ps-fade" />
      <div className="ps-grain" />
    </div>
  );
}
