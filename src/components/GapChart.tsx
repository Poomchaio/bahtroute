"use client";

import type { Translate } from "@/lib/i18n";

export interface GapPoint {
  t: string;
  gapPct: number;
  usdtGapPct: number | null;
}

interface Props {
  symbol: string;
  points: GapPoint[];
  t: Translate;
}

/** Tiny SVG sparkline of recorded exchange gaps. No chart library. */
export function GapChart({ symbol, points, t }: Props) {
  if (points.length < 2) {
    return <div className="chart__empty">{t("chartEmpty")}</div>;
  }

  const w = 720;
  const h = 180;
  const pad = 16;
  const gaps = points.map((p) => p.gapPct);
  const usdt = points.map((p) => p.usdtGapPct).filter((v): v is number => v !== null);
  const all = [...gaps, ...usdt];
  const min = Math.min(...all, -0.5);
  const max = Math.max(...all, 0.5);
  const span = max - min || 1;

  const x = (i: number) => pad + (i / (points.length - 1)) * (w - pad * 2);
  const y = (v: number) => pad + ((max - v) / span) * (h - pad * 2);

  const line = (vals: number[]) =>
    vals.map((v, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");

  const zeroY = y(0);

  return (
    <div>
      <svg className="chart" viewBox={`0 0 ${w} ${h}`} role="img" aria-label={t("chartTitle", { symbol })}>
        <line x1={pad} y1={zeroY} x2={w - pad} y2={zeroY} stroke="currentColor" strokeOpacity="0.2" />
        {usdt.length === points.length ? (
          <path d={line(usdt)} fill="none" stroke="var(--color-accent)" strokeWidth="1.5" />
        ) : null}
        <path d={line(gaps)} fill="none" stroke="var(--color-ink)" strokeWidth="2" />
      </svg>
      <div className="legend">
        <span>
          <i />
          {t("chartToken", { symbol })}
        </span>
        {usdt.length ? (
          <span>
            <i className="usdt" />
            {t("chartUsdt")}
          </span>
        ) : null}
      </div>
    </div>
  );
}
