import { Link } from "react-router-dom";

export function Brand({ to = "/", dark = false }: { to?: string; dark?: boolean }) {
  return (
    <Link to={to} className="brand" style={{ color: dark ? "var(--ink)" : "#fff" }} aria-label="changedesk home">
      <span className="brand-mark">
        <span className="o" style={dark ? { background: "var(--ink)" } : undefined} />
        <span className="x" style={dark ? { background: "#3983f7" } : undefined} />
      </span>
      <span className="brand-name">changedesk</span>
    </Link>
  );
}

/** Faceted 3D four-point star (pure SVG). `tone` picks the palette; light comes from the top-left. */
const TONES = {
  lime: ["#fbffef", "#eefcc9", "#d7f29a", "#b4d96a", "#8fb849"],
  blue: ["#cfe0ff", "#8db4ff", "#4f86f7", "#2d5fd6", "#1d3fa3"],
} as const;

export function Star({ tone = "lime", className }: { tone?: keyof typeof TONES; className?: string }) {
  const [l0, l1, l2, l3, l4] = TONES[tone];
  const C = "100,100";
  const facets: [string, string][] = [
    [`100,4 ${C} 82,82`, l0], [`100,4 ${C} 118,82`, l1],
    [`196,100 ${C} 118,82`, l1], [`196,100 ${C} 118,118`, l3],
    [`100,196 ${C} 118,118`, l4], [`100,196 ${C} 82,118`, l3],
    [`4,100 ${C} 82,118`, l2], [`4,100 ${C} 82,82`, l0],
  ];
  return (
    <svg viewBox="0 0 200 200" className={className} aria-hidden>
      {facets.map(([pts, fill], i) => <polygon key={i} points={pts} fill={fill} />)}
    </svg>
  );
}
