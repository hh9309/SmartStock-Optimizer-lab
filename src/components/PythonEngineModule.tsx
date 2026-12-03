import React, { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Download, Play, RotateCcw, Terminal, BarChart2, AlertTriangle } from 'lucide-react';
import type { AnalyzedSku, ClassificationThresholds } from '../types/inventory';
import { executePythonInBrowser } from '../engine/browserPythonRunner';

interface PythonEngineModuleProps {
  skus: AnalyzedSku[];
  thresholds: ClassificationThresholds;
  caseTitle: string;
}

type ScriptTab = 'rop' | 'abc' | 'sim';

interface PythonRunResult {
  exitCode: number;
  durationMs: number;
  stdout: string;
  stderr: string;
  runtimeLabel?: string;
  structured?: {
    chartSvg?: string;
    tableHeaders?: string[];
    tableRows?: (string | number)[][];
    summary?: { label: string; value: string }[];
  } | null;
}

export const PythonEngineModule: React.FC<PythonEngineModuleProps> = ({
  skus,
  thresholds,
  caseTitle,
}) => {
  const [activeScript, setActiveScript] = useState<ScriptTab>('rop');
  const [overrideService, setOverrideService] = useState(0.96);
  const [editedCode, setEditedCode] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [runResult, setRunResult] = useState<PythonRunResult | null>(null);
  const [outputTab, setOutputTab] = useState<'visual' | 'console'>('visual');

  const sampleSkus = useMemo(() => skus.slice(0, 6), [skus]);

  const generatedScripts = useMemo(() => {
    const skuLiterals = sampleSkus
      .map(
        (s) =>
          `    {"sku": "${s.skuCode}", "on_hand": ${s.onHand}, "in_transit": ${s.inTransit}, "d_mean": ${s.dailyDemandMean}, "d_std": ${s.dailyDemandStd}, "trend": ${s.trendPct}, "l_mean": ${s.leadTimeMean}, "l_std": ${s.leadTimeStd}, "moq": ${s.moq}, "age": ${s.ageDays}, "price": ${s.unitPrice}, "cost": ${s.unitCost}}`
      )
      .join(',\n');

    const ropCode = `# SmartStock Optimizer | Dynamic Safety Stock & ROP Engine
# Standalone Python 3 script (zero external dependencies; auto-uses matplotlib if installed)
import json, math, os

SERVICE_LEVEL = ${overrideService.toFixed(2)}
SKUS = [
${skuLiterals}
]

def norm_ppf(p: float) -> float:
    p = min(0.999, max(0.5, p))
    t = math.sqrt(-2.0 * math.log(1.0 - p))
    c0, c1, c2 = 2.515517, 0.802853, 0.010328
    d1, d2, d3 = 1.432788, 0.189269, 0.001308
    return t - (c0 + c1 * t + c2 * t * t) / (1.0 + d1 * t + d2 * t * t + d3 * t ** 3)

def run_rop_engine():
    z = norm_ppf(SERVICE_LEVEL)
    rows = []
    for item in SKUS:
        d_adj = max(0.2, item["d_mean"] * (1.0 + item["trend"] * 0.45))
        var = item["l_mean"] * (item["d_std"] ** 2) + (d_adj ** 2) * (item["l_std"] ** 2)
        ss = max(1, math.ceil(z * math.sqrt(max(0.0, var))))
        rop = math.ceil(d_adj * item["l_mean"] + ss)
        pos = item["on_hand"] + item["in_transit"]
        order_qty = 0
        if pos <= rop and item["age"] < 75:
            target = rop + d_adj * min(21, max(7, item["l_mean"] * 0.8))
            raw = max(item["moq"], target - pos)
            order_qty = int(math.ceil(raw / item["moq"]) * item["moq"])
        rows.append({
            "sku": item["sku"], "pos": pos, "d_adj": round(d_adj, 1),
            "ss": ss, "rop": rop, "order_qty": order_qty,
            "order_cost": round(order_qty * item["cost"], 0)
        })
    return z, rows

def build_svg_chart(rows):
    w, h, pad_l, pad_b, pad_t, pad_r = 640, 250, 56, 48, 36, 20
    max_v = max([max(r["pos"], r["rop"], r["ss"]) for r in rows] + [100]) * 1.15
    plot_w, plot_h = w - pad_l - pad_r, h - pad_t - pad_b
    n = max(1, len(rows))
    grp_w = plot_w / n
    bars = []
    for i, r in enumerate(rows):
        gx = pad_l + i * grp_w + grp_w * 0.14
        bw = max(8, grp_w * 0.22)
        for j, (val, color) in enumerate([(r["pos"], "#64748B"), (r["ss"], "#D97706"), (r["rop"], "#2563EB")]):
            bh = (val / max_v) * plot_h
            bx = gx + j * (bw + 2)
            by = pad_t + plot_h - bh
            bars.append(f'<rect x="{bx:.1f}" y="{by:.1f}" width="{bw:.1f}" height="{bh:.1f}" rx="2" fill="{color}"/>')
        bars.append(f'<text x="{gx + bw * 1.5:.1f}" y="{h - 28}" text-anchor="middle" font-size="9" fill="#475569" font-family="monospace">{r["sku"]}</text>')
    y_ticks = "".join(
        f'<line x1="{pad_l}" y1="{pad_t + plot_h * (1 - f):.1f}" x2="{w - pad_r}" y2="{pad_t + plot_h * (1 - f):.1f}" stroke="#E2E8F0"/>'
        f'<text x="{pad_l - 6}" y="{pad_t + plot_h * (1 - f) + 3:.1f}" text-anchor="end" font-size="9" fill="#64748B" font-family="monospace">{int(max_v * f)}</text>'
        for f in (0.0, 0.5, 1.0)
    )
    return f"""<svg viewBox="0 0 {w} {h}" xmlns="http://www.w3.org/2000/svg" style="width:100%;height:auto;background:#fff">
  <text x="{pad_l}" y="18" font-size="12" font-weight="600" fill="#0F172A">Dynamic Safety Stock vs. Reorder Point (ROP) by SKU</text>
  <g font-size="9" fill="#475569">
    <rect x="360" y="10" width="8" height="8" fill="#64748B"/><text x="372" y="17">Available</text>
    <rect x="425" y="10" width="8" height="8" fill="#D97706"/><text x="437" y="17">Safety Stock (SS)</text>
    <rect x="528" y="10" width="8" height="8" fill="#2563EB"/><text x="540" y="17">ROP</text>
  </g>
  {y_ticks}
  <line x1="{pad_l}" y1="{pad_t}" x2="{pad_l}" y2="{pad_t + plot_h}" stroke="#94A3B8"/>
  <line x1="{pad_l}" y1="{pad_t + plot_h}" x2="{w - pad_r}" y2="{pad_t + plot_h}" stroke="#94A3B8"/>
  {"".join(bars)}
  <text x="{w / 2}" y="{h - 8}" text-anchor="middle" font-size="10" fill="#475569">SKU Code</text>
  <text x="14" y="{pad_t + plot_h / 2}" text-anchor="middle" transform="rotate(-90 14 {pad_t + plot_h / 2})" font-size="10" fill="#475569">Inventory Units (pcs)</text>
</svg>"""

if __name__ == "__main__":
    z_val, results = run_rop_engine()
    print(f"Service Level = {SERVICE_LEVEL:.0%} (Z = {z_val:.2f}) | SKUs Evaluated = {len(results)}")
    print(f"{'SKU':<14} {'Pos':>7} {'D_adj':>7} {'SS':>7} {'ROP':>7} {'OrderQty':>9}")
    for r in results:
        print(f"{r['sku']:<14} {r['pos']:>7} {r['d_adj']:>7.1f} {r['ss']:>7} {r['rop']:>7} {r['order_qty']:>9}")

    svg = build_svg_chart(results)
    if os.environ.get("SMARTSTOCK_OUTPUT_JSON") == "1":
        payload = {
            "chartSvg": svg,
            "summary": [
                {"label": "Z-Score (alpha)", "value": f"{z_val:.2f}"},
                {"label": "Replenish SKUs", "value": str(sum(1 for r in results if r["order_qty"] > 0))},
                {"label": "Total Order Qty", "value": f"{sum(r['order_qty'] for r in results):,} pcs"},
            ],
            "tableHeaders": ["SKU", "Available", "D_adj/d", "Safety Stock", "ROP", "Order Qty", "Est. Cost"],
            "tableRows": [[r["sku"], r["pos"], r["d_adj"], r["ss"], r["rop"], r["order_qty"], f"¥{int(r['order_cost']):,}"] for r in results],
        }
        print("__SMARTSTOCK_JSON_START__")
        print(json.dumps(payload))
        print("__SMARTSTOCK_JSON_END__")
    else:
        try:
            import matplotlib.pyplot as plt
            skus_x = [r["sku"] for r in results]
            x_idx = list(range(len(skus_x)))
            plt.figure(figsize=(9, 4.5))
            plt.bar([i - 0.25 for i in x_idx], [r["pos"] for r in results], width=0.25, label="On-Hand + In-Transit", color="#64748B")
            plt.bar(x_idx, [r["ss"] for r in results], width=0.25, label="Safety Stock (SS)", color="#D97706")
            plt.bar([i + 0.25 for i in x_idx], [r["rop"] for r in results], width=0.25, label="Reorder Point (ROP)", color="#2563EB")
            plt.title("Dynamic Safety Stock vs. Reorder Point (ROP) by SKU")
            plt.xlabel("SKU Code")
            plt.ylabel("Inventory Units (pcs)")
            plt.xticks(x_idx, skus_x, rotation=15)
            plt.legend()
            plt.tight_layout()
            plt.show()
        except ImportError:
            with open("rop_chart.svg", "w", encoding="utf-8") as f:
                f.write(svg)
            print("Saved chart to rop_chart.svg (install matplotlib for interactive GUI window).")
`;

    const abcCode = `# SmartStock Optimizer | ABC-XYZ Matrix Classifier
# Standalone Python 3 script (zero external dependencies; auto-uses matplotlib if installed)
import json, os

ABC_A_CUTOFF = ${thresholds.abcACutoff.toFixed(1)}
ABC_B_CUTOFF = ${thresholds.abcBCutoff.toFixed(1)}
XYZ_X_CUTOFF = ${thresholds.xyzXCutoff.toFixed(2)}
XYZ_Y_CUTOFF = ${thresholds.xyzYCutoff.toFixed(2)}

SKUS = [
${skuLiterals}
]

def run_abc_xyz():
    items = []
    for s in SKUS:
        rev = s["d_mean"] * 365.0 * s["price"]
        cv = s["d_std"] / max(0.1, s["d_mean"])
        items.append({**s, "annual_rev": rev, "cv": cv})
    items.sort(key=lambda x: x["annual_rev"], reverse=True)
    total_rev = max(sum(x["annual_rev"] for x in items), 1.0)
    cum = 0.0
    for x in items:
        share = x["annual_rev"] / total_rev * 100.0
        cum += share
        mid = cum - share * 0.5
        abc = "A" if mid <= ABC_A_CUTOFF else ("B" if mid <= ABC_B_CUTOFF else "C")
        xyz = "X" if x["cv"] <= XYZ_X_CUTOFF else ("Y" if x["cv"] <= XYZ_Y_CUTOFF else "Z")
        x["share_pct"] = round(share, 1)
        x["cum_pct"] = round(min(100.0, cum), 1)
        x["tag"] = f"{abc}{xyz}"
    return items

def build_svg_chart(rows):
    w, h, pad_l, pad_b, pad_t, pad_r = 640, 250, 52, 48, 36, 20
    plot_w, plot_h = w - pad_l - pad_r, h - pad_t - pad_b
    n = max(1, len(rows))
    step = plot_w / n
    bars, pts = [], []
    for i, r in enumerate(rows):
        bw = max(14, step * 0.45)
        bx = pad_l + i * step + (step - bw) / 2
        bh = (r["share_pct"] / 100.0) * plot_h
        by = pad_t + plot_h - bh
        color = "#2563EB" if r["tag"].startswith("A") else ("#64748B" if r["tag"].startswith("B") else "#CBD5E1")
        bars.append(f'<rect x="{bx:.1f}" y="{by:.1f}" width="{bw:.1f}" height="{bh:.1f}" rx="2" fill="{color}"/>')
        cx = bx + bw / 2
        cy = pad_t + plot_h - (r["cum_pct"] / 100.0) * plot_h
        pts.append(f"{cx:.1f},{cy:.1f}")
        bars.append(f'<text x="{cx:.1f}" y="{h - 28}" text-anchor="middle" font-size="9" fill="#475569" font-family="monospace">{r["sku"]}</text>')
    cut_y = pad_t + plot_h * (1.0 - ABC_A_CUTOFF / 100.0)
    return f"""<svg viewBox="0 0 {w} {h}" xmlns="http://www.w3.org/2000/svg" style="width:100%;height:auto;background:#fff">
  <text x="{pad_l}" y="18" font-size="12" font-weight="600" fill="#0F172A">ABC-XYZ Pareto Revenue Contribution Curve</text>
  <g font-size="9" fill="#475569">
    <rect x="375" y="10" width="8" height="8" fill="#2563EB"/><text x="387" y="17">Revenue Share (%)</text>
    <line x1="485" y1="14" x2="500" y2="14" stroke="#0F172A" stroke-width="2"/><text x="505" y="17">Cumulative (%)</text>
  </g>
  <line x1="{pad_l}" y1="{cut_y:.1f}" x2="{w - pad_r}" y2="{cut_y:.1f}" stroke="#D97706" stroke-dasharray="4 3"/>
  <text x="{w - pad_r}" y="{cut_y - 4:.1f}" text-anchor="end" font-size="9" fill="#B45309">Class A Cutoff ({ABC_A_CUTOFF:.0f}%)</text>
  <line x1="{pad_l}" y1="{pad_t}" x2="{pad_l}" y2="{pad_t + plot_h}" stroke="#94A3B8"/>
  <line x1="{pad_l}" y1="{pad_t + plot_h}" x2="{w - pad_r}" y2="{pad_t + plot_h}" stroke="#94A3B8"/>
  {"".join(bars)}
  <polyline fill="none" stroke="#0F172A" stroke-width="2" points="{" ".join(pts)}"/>
  <text x="{w / 2}" y="{h - 8}" text-anchor="middle" font-size="10" fill="#475569">SKU Ranked by Annual Revenue</text>
  <text x="14" y="{pad_t + plot_h / 2}" text-anchor="middle" transform="rotate(-90 14 {pad_t + plot_h / 2})" font-size="10" fill="#475569">Revenue Share / Cumulative (%)</text>
</svg>"""

if __name__ == "__main__":
    classified = run_abc_xyz()
    print(f"ABC Cutoff: A<={ABC_A_CUTOFF}%, B<={ABC_B_CUTOFF}% | XYZ CV: X<={XYZ_X_CUTOFF}, Y<={XYZ_Y_CUTOFF}")
    print(f"{'SKU':<14} {'AnnualRev':>11} {'Share%':>7} {'Cum%':>7} {'CV':>6} {'Class':>6}")
    for r in classified:
        print(f"{r['sku']:<14} {r['annual_rev']:>11,.0f} {r['share_pct']:>7.1f} {r['cum_pct']:>7.1f} {r['cv']:>6.2f} {r['tag']:>6}")

    svg = build_svg_chart(classified)
    if os.environ.get("SMARTSTOCK_OUTPUT_JSON") == "1":
        payload = {
            "chartSvg": svg,
            "summary": [
                {"label": "Class A SKUs", "value": str(sum(1 for r in classified if r["tag"].startswith("A")))},
                {"label": "Stable (X) SKUs", "value": str(sum(1 for r in classified if r["tag"].endswith("X")))},
                {"label": "Total Annual Rev", "value": f"¥{int(sum(r['annual_rev'] for r in classified)):,}"},
            ],
            "tableHeaders": ["SKU", "Annual Revenue", "Share (%)", "Cum (%)", "CV", "ABC-XYZ"],
            "tableRows": [[r["sku"], f"¥{int(r['annual_rev']):,}", f"{r['share_pct']}%", f"{r['cum_pct']}%", round(r["cv"], 2), r["tag"]] for r in classified],
        }
        print("__SMARTSTOCK_JSON_START__")
        print(json.dumps(payload))
        print("__SMARTSTOCK_JSON_END__")
    else:
        try:
            import matplotlib.pyplot as plt
            labels = [r["sku"] for r in classified]
            plt.figure(figsize=(9, 4.5))
            plt.bar(labels, [r["share_pct"] for r in classified], color="#2563EB", label="Revenue Share (%)")
            plt.plot(labels, [r["cum_pct"] for r in classified], color="#0F172A", marker="o", label="Cumulative Share (%)")
            plt.axhline(ABC_A_CUTOFF, color="#D97706", linestyle="--", label="Class A Cutoff")
            plt.title("ABC-XYZ Pareto Revenue Contribution Curve")
            plt.xlabel("SKU Ranked by Annual Revenue")
            plt.ylabel("Revenue Share / Cumulative (%)")
            plt.legend()
            plt.tight_layout()
            plt.show()
        except ImportError:
            with open("abc_pareto_chart.svg", "w", encoding="utf-8") as f:
                f.write(svg)
            print("Saved chart to abc_pareto_chart.svg.")
`;

    const target = sampleSkus[0];
    const simCode = `# SmartStock Optimizer | Monte Carlo Lead-Time & Demand Simulator
# Standalone Python 3 script (zero external dependencies; auto-uses matplotlib if installed)
import json, math, os, random

SKU_CODE = "${target?.skuCode || 'SKU-001'}"
ON_HAND = ${target?.onHand || 300}
IN_TRANSIT = ${target?.inTransit || 150}
D_MEAN = ${target?.dailyDemandMean || 35}
D_STD = ${target?.dailyDemandStd || 7}
L_MEAN = ${target?.leadTimeMean || 16}
L_STD = ${target?.leadTimeStd || 3.5}
ROP = ${target?.rop || 700}
SS = ${target?.safetyStock || 160}
ORDER_QTY = ${Math.max(target?.moq || 200, Math.round((target?.dailyDemandMean || 35) * 14))}
N_TRIALS = 400
HORIZON_DAYS = 60

def run_monte_carlo():
    rng = random.Random(42)
    daily_paths = [[] for _ in range(HORIZON_DAYS + 1)]
    stockout_trials = 0

    for _ in range(N_TRIALS):
        inv = float(ON_HAND)
        orders = [{"day": max(2, int(L_MEAN * 0.4)), "qty": IN_TRANSIT}] if IN_TRANSIT > 0 else []
        hit_zero = False
        daily_paths[0].append(inv)
        for day in range(1, HORIZON_DAYS + 1):
            inv += sum(o["qty"] for o in orders if o["day"] == day)
            orders = [o for o in orders if o["day"] > day]
            inv -= max(0.0, rng.gauss(D_MEAN, D_STD))
            if inv <= 0:
                hit_zero = True
                inv = 0.0
            if inv + sum(o["qty"] for o in orders) <= ROP:
                lead = max(1, int(round(rng.gauss(L_MEAN, L_STD))))
                orders.append({"day": day + lead, "qty": ORDER_QTY})
            daily_paths[day].append(inv)
        if hit_zero:
            stockout_trials += 1

    series = []
    for d in range(HORIZON_DAYS + 1):
        vals = sorted(daily_paths[d])
        series.append({
            "day": d,
            "p10": round(vals[int(0.10 * (len(vals) - 1))]),
            "p50": round(vals[int(0.50 * (len(vals) - 1))]),
            "p90": round(vals[int(0.90 * (len(vals) - 1))]),
            "zero_pct": round(sum(1 for v in vals if v <= 0) / len(vals) * 100, 1),
        })
    return round(stockout_trials / N_TRIALS * 100, 2), series

def build_svg_chart(series):
    w, h, pad_l, pad_b, pad_t, pad_r = 640, 250, 52, 48, 36, 20
    max_v = max([s["p90"] for s in series] + [ROP * 1.2, 100])
    plot_w, plot_h = w - pad_l - pad_r, h - pad_t - pad_b
    xy = lambda d, v: (pad_l + (d / HORIZON_DAYS) * plot_w, pad_t + plot_h - (v / max_v) * plot_h)
    upper = " ".join(f"{xy(s['day'], s['p90'])[0]:.1f},{xy(s['day'], s['p90'])[1]:.1f}" for s in series)
    lower = " ".join(f"{xy(s['day'], s['p10'])[0]:.1f},{xy(s['day'], s['p10'])[1]:.1f}" for s in reversed(series))
    p50_pts = " ".join(f"{xy(s['day'], s['p50'])[0]:.1f},{xy(s['day'], s['p50'])[1]:.1f}" for s in series)
    rop_y = xy(0, ROP)[1]
    ss_y = xy(0, SS)[1]
    return f"""<svg viewBox="0 0 {w} {h}" xmlns="http://www.w3.org/2000/svg" style="width:100%;height:auto;background:#fff">
  <text x="{pad_l}" y="18" font-size="12" font-weight="600" fill="#0F172A">Monte Carlo 60-Day Inventory Trajectory (P10 / P50 / P90)</text>
  <g font-size="9" fill="#475569">
    <rect x="355" y="10" width="8" height="8" fill="#2563EB" fill-opacity="0.25"/><text x="367" y="17">P10-P90 Band</text>
    <line x1="445" y1="14" x2="460" y2="14" stroke="#1D4ED8" stroke-width="2"/><text x="464" y="17">P50 Median</text>
    <line x1="530" y1="14" x2="545" y2="14" stroke="#D97706" stroke-dasharray="3 2"/><text x="549" y="17">ROP / SS</text>
  </g>
  <polygon points="{upper} {lower}" fill="#2563EB" fill-opacity="0.16"/>
  <line x1="{pad_l}" y1="{rop_y:.1f}" x2="{w - pad_r}" y2="{rop_y:.1f}" stroke="#2563EB" stroke-dasharray="4 3"/>
  <line x1="{pad_l}" y1="{ss_y:.1f}" x2="{w - pad_r}" y2="{ss_y:.1f}" stroke="#D97706" stroke-dasharray="3 3"/>
  <polyline fill="none" stroke="#1D4ED8" stroke-width="2.2" points="{p50_pts}"/>
  <line x1="{pad_l}" y1="{pad_t}" x2="{pad_l}" y2="{pad_t + plot_h}" stroke="#94A3B8"/>
  <line x1="{pad_l}" y1="{pad_t + plot_h}" x2="{w - pad_r}" y2="{pad_t + plot_h}" stroke="#94A3B8"/>
  <text x="{w / 2}" y="{h - 8}" text-anchor="middle" font-size="10" fill="#475569">Simulation Day (t)</text>
  <text x="14" y="{pad_t + plot_h / 2}" text-anchor="middle" transform="rotate(-90 14 {pad_t + plot_h / 2})" font-size="10" fill="#475569">Projected Stock Level (pcs)</text>
</svg>"""

if __name__ == "__main__":
    risk_pct, traj = run_monte_carlo()
    print(f"Target SKU: {SKU_CODE} | Trials: {N_TRIALS} | 60-Day Stockout Risk: {risk_pct}%")
    sample_days = [0, 10, 20, 30, 45, 60]
    print(f"{'Day':>5} {'P10':>8} {'P50':>8} {'P90':>8} {'ZeroRisk%':>10}")
    for d in sample_days:
        s = traj[d]
        print(f"{s['day']:>5} {s['p10']:>8} {s['p50']:>8} {s['p90']:>8} {s['zero_pct']:>9.1f}%")

    svg = build_svg_chart(traj)
    if os.environ.get("SMARTSTOCK_OUTPUT_JSON") == "1":
        payload = {
            "chartSvg": svg,
            "summary": [
                {"label": "Target SKU", "value": SKU_CODE},
                {"label": "60d Stockout Prob", "value": f"{risk_pct}%"},
                {"label": "Ending P50 Stock", "value": f"{traj[-1]['p50']} pcs"},
            ],
            "tableHeaders": ["Day", "P10 Stock", "P50 Median", "P90 Stock", "Stockout Risk (%)"],
            "tableRows": [[f"Day {traj[d]['day']}", traj[d]["p10"], traj[d]["p50"], traj[d]["p90"], f"{traj[d]['zero_pct']}%"] for d in sample_days],
        }
        print("__SMARTSTOCK_JSON_START__")
        print(json.dumps(payload))
        print("__SMARTSTOCK_JSON_END__")
    else:
        try:
            import matplotlib.pyplot as plt
            days = [s["day"] for s in traj]
            plt.figure(figsize=(9, 4.5))
            plt.fill_between(days, [s["p10"] for s in traj], [s["p90"] for s in traj], alpha=0.2, color="#2563EB", label="P10-P90 Confidence Band")
            plt.plot(days, [s["p50"] for s in traj], color="#1D4ED8", linewidth=2, label="P50 Median Stock")
            plt.axhline(ROP, color="#2563EB", linestyle="--", label="Reorder Point (ROP)")
            plt.axhline(SS, color="#D97706", linestyle=":", label="Safety Stock (SS)")
            plt.title("Monte Carlo 60-Day Inventory Trajectory (P10 / P50 / P90)")
            plt.xlabel("Simulation Day (t)")
            plt.ylabel("Projected Stock Level (pcs)")
            plt.legend()
            plt.tight_layout()
            plt.show()
        except ImportError:
            with open("monte_carlo_chart.svg", "w", encoding="utf-8") as f:
                f.write(svg)
            print("Saved chart to monte_carlo_chart.svg.")
`;

    return { rop: ropCode, abc: abcCode, sim: simCode };
  }, [sampleSkus, overrideService, thresholds]);

  // Sync editor content when script tab, scenario, or service slider changes
  useEffect(() => {
    setEditedCode(generatedScripts[activeScript]);
  }, [generatedScripts, activeScript]);

  const executePython = async (codeToRun: string) => {
    setRunning(true);
    setRunError(null);
    const isKnownStaticHost =
      typeof window !== 'undefined' &&
      (window.location.hostname.endsWith('.github.io') ||
        window.location.protocol === 'file:');

    if (isKnownStaticHost) {
      const localResult = executePythonInBrowser(codeToRun, activeScript);
      setRunResult(localResult);
      setRunning(false);
      return;
    }

    try {
      const res = await fetch('/api/run-python', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: codeToRun }),
      });

      const contentType = res.headers.get('content-type') || '';
      const rawText = await res.text();
      const looksLikeHtml = rawText.trim().startsWith('<');

      if (!looksLikeHtml && contentType.includes('application/json')) {
        const data = JSON.parse(rawText);
        if (res.ok) {
          setRunResult({ ...data, runtimeLabel: '服务端 Python 3' });
          if (data.exitCode !== 0 && !data.structured) {
            setOutputTab('console');
          }
          return;
        }
        // Only surface genuine Python syntax/runtime errors from backend
        if (res.status === 400 || res.status === 408) {
          setRunError(data.error || `执行失败 (${res.status})`);
          return;
        }
      }

      // Seamless browser runtime fallback when deployed statically (e.g. GitHub Pages) or backend returns HTML
      const localResult = executePythonInBrowser(codeToRun, activeScript);
      setRunResult(localResult);
    } catch {
      const localResult = executePythonInBrowser(codeToRun, activeScript);
      setRunResult(localResult);
    } finally {
      setRunning(false);
    }
  };

  // Auto-run once on script switch / load so Output Window is immediately populated
  useEffect(() => {
    const code = generatedScripts[activeScript];
    executePython(code);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeScript, caseTitle, overrideService, thresholds]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(editedCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleDownloadPy = () => {
    const filenames: Record<ScriptTab, string> = {
      rop: 'dynamic_rop_engine.py',
      abc: 'abc_xyz_classifier.py',
      sim: 'monte_carlo_sim.py',
    };
    const blob = new Blob([editedCode], { type: 'text/x-python;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filenames[activeScript];
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Top Toolbar */}
      <div className="bg-white border border-slate-200/90 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Python 补货仿真脚本引擎与批量参数校验
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            纯 Python 3 标准库内核，支持在线编辑运行输出英文图表与数据表，亦可直接复制源码至项目外独立运行
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {([
            { id: 'rop', label: 'dynamic_rop_engine.py' },
            { id: 'abc', label: 'abc_xyz_classifier.py' },
            { id: 'sim', label: 'monte_carlo_sim.py' },
          ] as const).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveScript(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeScript === tab.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Main Workspace: Editable Code Editor Left + Live Output Window Right */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Left: Python Code Editor */}
        <div className="xl:col-span-6 bg-[#0F172A] text-slate-100 rounded-xl overflow-hidden border border-slate-800 flex flex-col">
          <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              <span className="font-mono text-xs text-slate-300">
                {activeScript === 'rop'
                  ? 'dynamic_rop_engine.py'
                  : activeScript === 'abc'
                  ? 'abc_xyz_classifier.py'
                  : 'monte_carlo_sim.py'}
              </span>
              {activeScript === 'rop' && (
                <label className="flex items-center gap-2 text-[11px] text-slate-400">
                  <span>α:</span>
                  <input
                    type="range"
                    min={0.85}
                    max={0.99}
                    step={0.01}
                    value={overrideService}
                    onChange={(e) => setOverrideService(Number(e.target.value))}
                    className="w-20 accent-blue-500 cursor-pointer"
                  />
                  <span className="font-mono text-slate-200 tabular-nums">
                    {(overrideService * 100).toFixed(0)}%
                  </span>
                </label>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setEditedCode(generatedScripts[activeScript])}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
                title="还原为场景默认源码"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>重置</span>
              </button>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-100 rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? '已复制' : '复制代码'}</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadPy}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-100 rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                <span>下载</span>
              </button>
              <button
                type="button"
                onClick={() => executePython(editedCode)}
                disabled={running}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium bg-blue-600 hover:bg-blue-700 text-white rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <Play className="w-3.5 h-3.5" />
                <span>{running ? '运行中...' : '运行代码'}</span>
              </button>
            </div>
          </div>

          <textarea
            value={editedCode}
            onChange={(e) => setEditedCode(e.target.value)}
            spellCheck={false}
            aria-label="Python 脚本源码编辑器"
            className="w-full min-h-[540px] flex-1 p-4 bg-[#0F172A] text-slate-200 font-mono text-xs leading-relaxed focus:outline-none resize-none"
          />
        </div>

        {/* Right: Output Window (Chart + Data Table + Stdout Console) */}
        <div className="xl:col-span-6 bg-white border border-slate-200/90 rounded-xl overflow-hidden flex flex-col">
          <div className="px-5 py-3 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70">
            <div className="flex items-center gap-3">
              <span className="text-sm font-semibold text-slate-900">输出窗口</span>
              {runResult && (
                <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                  {runResult.runtimeLabel ? `${runResult.runtimeLabel} · ` : ''}退出码 {runResult.exitCode} · 耗时 {runResult.durationMs}ms
                </span>
              )}
            </div>

            <div className="flex items-center gap-1 p-0.5 bg-slate-200/70 rounded-lg">
              <button
                type="button"
                onClick={() => setOutputTab('visual')}
                className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  outputTab === 'visual' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                <BarChart2 className="w-3.5 h-3.5" />
                <span>图表与明细</span>
              </button>
              <button
                type="button"
                onClick={() => setOutputTab('console')}
                className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  outputTab === 'console' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                <Terminal className="w-3.5 h-3.5" />
                <span>终端输出</span>
              </button>
            </div>
          </div>

          <div className="p-5 flex-1 overflow-y-auto space-y-5">
            {runError && (
              <div className="p-4 bg-red-50 border border-red-200 rounded-lg flex items-start gap-2.5 text-xs text-red-800">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                <div>
                  <div className="font-semibold">运行异常</div>
                  <p className="mt-1 text-red-700">{runError}</p>
                </div>
              </div>
            )}

            {running && !runResult && (
              <div className="space-y-3 animate-pulse py-6">
                <div className="h-44 bg-slate-100 rounded-lg" />
                <div className="h-28 bg-slate-100 rounded-lg" />
              </div>
            )}

            {runResult && outputTab === 'visual' && (
              <>
                {runResult.stderr && (
                  <pre className="p-3.5 bg-red-50 border border-red-200 rounded-lg text-[11px] font-mono text-red-800 overflow-x-auto whitespace-pre-wrap">
                    {runResult.stderr}
                  </pre>
                )}

                {runResult.structured?.summary && runResult.structured.summary.length > 0 && (
                  <div className="grid grid-cols-3 gap-3">
                    {runResult.structured.summary.map((item) => (
                      <div
                        key={item.label}
                        className="p-3 rounded-lg bg-slate-50 border border-slate-200/70"
                      >
                        <div className="text-[11px] text-slate-500">{item.label}</div>
                        <div className="mt-1 text-sm font-semibold font-mono text-slate-900 tabular-nums">
                          {item.value}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {runResult.structured?.chartSvg && (
                  <div
                    className="border border-slate-200/80 rounded-lg p-3 bg-white"
                    dangerouslySetInnerHTML={{ __html: runResult.structured.chartSvg }}
                  />
                )}

                {runResult.structured?.tableHeaders && runResult.structured?.tableRows && (
                  <div className="overflow-x-auto border border-slate-200/80 rounded-lg">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200/80 text-[11px] text-slate-600 font-mono">
                          {runResult.structured.tableHeaders.map((h) => (
                            <th key={h} className="py-2.5 px-3 whitespace-nowrap">
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                        {runResult.structured.tableRows.map((row, idx) => (
                          <tr key={idx} className="hover:bg-slate-50">
                            {row.map((cell, cIdx) => (
                              <td
                                key={cIdx}
                                className={`py-2 px-3 whitespace-nowrap ${
                                  cIdx === 0 ? 'font-medium text-slate-900' : 'text-slate-700'
                                }`}
                              >
                                {cell}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {!runResult.structured && !runResult.stderr && (
                  <pre className="p-4 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono text-slate-800 whitespace-pre-wrap">
                    {runResult.stdout || '(脚本无输出)'}
                  </pre>
                )}
              </>
            )}

            {runResult && outputTab === 'console' && (
              <div className="space-y-3">
                <pre className="p-4 bg-[#0F172A] text-slate-100 rounded-lg text-xs font-mono leading-relaxed overflow-x-auto whitespace-pre-wrap min-h-[340px]">
                  {runResult.stdout || '(stdout 为空)'}
                  {runResult.stderr ? `\n\n[stderr]\n${runResult.stderr}` : ''}
                </pre>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
