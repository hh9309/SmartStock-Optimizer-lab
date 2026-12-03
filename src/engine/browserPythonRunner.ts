export interface BrowserPythonResult {
  exitCode: number;
  durationMs: number;
  stdout: string;
  stderr: string;
  runtimeLabel: string;
  structured?: {
    chartSvg?: string;
    tableHeaders?: string[];
    tableRows?: (string | number)[][];
    summary?: { label: string; value: string }[];
  } | null;
}

interface ParsedSkuRow {
  sku: string;
  on_hand: number;
  in_transit: number;
  d_mean: number;
  d_std: number;
  trend: number;
  l_mean: number;
  l_std: number;
  moq: number;
  age: number;
  price: number;
  cost: number;
}

function parseNumberVar(code: string, name: string, fallback: number): number {
  const re = new RegExp(`^\\s*${name}\\s*=\\s*([-+]?\\d+(?:\\.\\d+)?)`, 'm');
  const m = code.match(re);
  if (!m) return fallback;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : fallback;
}

function parseStringVar(code: string, name: string, fallback: string): string {
  const re = new RegExp(`^\\s*${name}\\s*=\\s*["']([^"']+)["']`, 'm');
  const m = code.match(re);
  return m ? m[1] : fallback;
}

function parseSkusArray(code: string): ParsedSkuRow[] {
  const blockMatch = code.match(/SKUS\s*=\s*\[([\s\S]*?)\n\]/);
  if (!blockMatch) return [];
  const block = blockMatch[1];
  const rows: ParsedSkuRow[] = [];
  const objMatches = block.match(/\{[^}]+\}/g) || [];
  for (const objStr of objMatches) {
    try {
      const normalized = objStr.replace(/'/g, '"');
      const parsed = JSON.parse(normalized) as Partial<ParsedSkuRow>;
      if (parsed.sku) {
        rows.push({
          sku: String(parsed.sku),
          on_hand: Number(parsed.on_hand ?? 0),
          in_transit: Number(parsed.in_transit ?? 0),
          d_mean: Number(parsed.d_mean ?? 10),
          d_std: Number(parsed.d_std ?? 2),
          trend: Number(parsed.trend ?? 0),
          l_mean: Number(parsed.l_mean ?? 14),
          l_std: Number(parsed.l_std ?? 2),
          moq: Number(parsed.moq ?? 50),
          age: Number(parsed.age ?? 20),
          price: Number(parsed.price ?? 100),
          cost: Number(parsed.cost ?? 50),
        });
      }
    } catch {
      // skip malformed literal
    }
  }
  return rows;
}

function normPpf(p: number): number {
  const clamped = Math.min(0.999, Math.max(0.5, p));
  const t = Math.sqrt(-2.0 * Math.log(1.0 - clamped));
  const c0 = 2.515517;
  const c1 = 0.802853;
  const c2 = 0.010328;
  const d1 = 1.432788;
  const d2 = 0.189269;
  const d3 = 0.001308;
  return (
    t -
    (c0 + c1 * t + c2 * t * t) /
      (1.0 + d1 * t + d2 * t * t + d3 * t * t * t)
  );
}

// Deterministic Mersenne-like PRNG for reproducible browser Monte Carlo
function createSeededRng(seed = 42) {
  let state = seed >>> 0;
  const nextUniform = () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return (state + 0.5) / 4294967296;
  };
  const gauss = (mean: number, std: number) => {
    const u1 = Math.max(1e-7, nextUniform());
    const u2 = nextUniform();
    const z0 = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
    return mean + z0 * std;
  };
  return { gauss };
}

function runRopInBrowser(code: string, start: number): BrowserPythonResult {
  const serviceLevel = parseNumberVar(code, 'SERVICE_LEVEL', 0.96);
  const skus = parseSkusArray(code);
  const z = normPpf(serviceLevel);

  const results = skus.map((item) => {
    const dAdj = Math.max(0.2, item.d_mean * (1.0 + item.trend * 0.45));
    const variance =
      item.l_mean * Math.pow(item.d_std, 2) +
      Math.pow(dAdj, 2) * Math.pow(item.l_std, 2);
    const ss = Math.max(1, Math.ceil(z * Math.sqrt(Math.max(0.0, variance))));
    const rop = Math.ceil(dAdj * item.l_mean + ss);
    const pos = item.on_hand + item.in_transit;
    let orderQty = 0;
    if (pos <= rop && item.age < 75) {
      const target = rop + dAdj * Math.min(21, Math.max(7, item.l_mean * 0.8));
      const raw = Math.max(item.moq, target - pos);
      orderQty = Math.ceil(raw / Math.max(1, item.moq)) * Math.max(1, item.moq);
    }
    return {
      sku: item.sku,
      pos,
      d_adj: Number(dAdj.toFixed(1)),
      ss,
      rop,
      order_qty: orderQty,
      order_cost: Math.round(orderQty * item.cost),
    };
  });

  // Build SVG matching Python script output (English title, legend, axes)
  const w = 640;
  const h = 250;
  const padL = 56;
  const padB = 48;
  const padT = 36;
  const padR = 20;
  const maxV =
    Math.max(...results.map((r) => Math.max(r.pos, r.rop, r.ss)), 100) * 1.15;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const n = Math.max(1, results.length);
  const grpW = plotW / n;

  const bars = results
    .map((r, i) => {
      const gx = padL + i * grpW + grpW * 0.14;
      const bw = Math.max(8, grpW * 0.22);
      const rects = [
        [r.pos, '#64748B'],
        [r.ss, '#D97706'],
        [r.rop, '#2563EB'],
      ]
        .map(([val, color], j) => {
          const bh = (Number(val) / maxV) * plotH;
          const bx = gx + j * (bw + 2);
          const by = padT + plotH - bh;
          return `<rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${bw.toFixed(
            1
          )}" height="${bh.toFixed(1)}" rx="2" fill="${color}"/>`;
        })
        .join('');
      return `${rects}<text x="${(gx + bw * 1.5).toFixed(1)}" y="${
        h - 28
      }" text-anchor="middle" font-size="9" fill="#475569" font-family="monospace">${
        r.sku
      }</text>`;
    })
    .join('');

  const yTicks = [0, 0.5, 1]
    .map(
      (f) =>
        `<line x1="${padL}" y1="${(padT + plotH * (1 - f)).toFixed(
          1
        )}" x2="${w - padR}" y2="${(padT + plotH * (1 - f)).toFixed(
          1
        )}" stroke="#E2E8F0"/>` +
        `<text x="${padL - 6}" y="${(padT + plotH * (1 - f) + 3).toFixed(
          1
        )}" text-anchor="end" font-size="9" fill="#64748B" font-family="monospace">${Math.round(
          maxV * f
        )}</text>`
    )
    .join('');

  const chartSvg = `<svg viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg" style="width:100%;height:auto;background:#fff">
  <text x="${padL}" y="18" font-size="12" font-weight="600" fill="#0F172A">Dynamic Safety Stock vs. Reorder Point (ROP) by SKU</text>
  <g font-size="9" fill="#475569">
    <rect x="360" y="10" width="8" height="8" fill="#64748B"/><text x="372" y="17">Available</text>
    <rect x="425" y="10" width="8" height="8" fill="#D97706"/><text x="437" y="17">Safety Stock (SS)</text>
    <rect x="528" y="10" width="8" height="8" fill="#2563EB"/><text x="540" y="17">ROP</text>
  </g>
  ${yTicks}
  <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + plotH}" stroke="#94A3B8"/>
  <line x1="${padL}" y1="${padT + plotH}" x2="${w - padR}" y2="${padT + plotH}" stroke="#94A3B8"/>
  ${bars}
  <text x="${w / 2}" y="${h - 8}" text-anchor="middle" font-size="10" fill="#475569">SKU Code</text>
  <text x="14" y="${padT + plotH / 2}" text-anchor="middle" transform="rotate(-90 14 ${
    padT + plotH / 2
  })" font-size="10" fill="#475569">Inventory Units (pcs)</text>
</svg>`;

  const lines = [
    `Service Level = ${Math.round(serviceLevel * 100)}% (Z = ${z.toFixed(
      2
    )}) | SKUs Evaluated = ${results.length}`,
    `${'SKU'.padEnd(14)} ${'Pos'.padStart(7)} ${'D_adj'.padStart(7)} ${'SS'.padStart(
      7
    )} ${'ROP'.padStart(7)} ${'OrderQty'.padStart(9)}`,
    ...results.map(
      (r) =>
        `${r.sku.padEnd(14)} ${String(r.pos).padStart(7)} ${r.d_adj
          .toFixed(1)
          .padStart(7)} ${String(r.ss).padStart(7)} ${String(r.rop).padStart(
          7
        )} ${String(r.order_qty).padStart(9)}`
    ),
  ];

  return {
    exitCode: 0,
    durationMs: Math.max(1, Math.round(performance.now() - start)),
    stdout: lines.join('\n'),
    stderr: '',
    runtimeLabel: '浏览器内置运行时 (纯前端兼容)',
    structured: {
      chartSvg,
      summary: [
        { label: 'Z-Score (alpha)', value: z.toFixed(2) },
        {
          label: 'Replenish SKUs',
          value: String(results.filter((r) => r.order_qty > 0).length),
        },
        {
          label: 'Total Order Qty',
          value: `${results
            .reduce((s, r) => s + r.order_qty, 0)
            .toLocaleString()} pcs`,
        },
      ],
      tableHeaders: [
        'SKU',
        'Available',
        'D_adj/d',
        'Safety Stock',
        'ROP',
        'Order Qty',
        'Est. Cost',
      ],
      tableRows: results.map((r) => [
        r.sku,
        r.pos,
        r.d_adj,
        r.ss,
        r.rop,
        r.order_qty,
        `¥${r.order_cost.toLocaleString()}`,
      ]),
    },
  };
}

function runAbcInBrowser(code: string, start: number): BrowserPythonResult {
  const abcA = parseNumberVar(code, 'ABC_A_CUTOFF', 80);
  const abcB = parseNumberVar(code, 'ABC_B_CUTOFF', 95);
  const xyzX = parseNumberVar(code, 'XYZ_X_CUTOFF', 0.25);
  const xyzY = parseNumberVar(code, 'XYZ_Y_CUTOFF', 0.6);
  const skus = parseSkusArray(code);

  const items = skus
    .map((s) => ({
      ...s,
      annual_rev: s.d_mean * 365.0 * s.price,
      cv: s.d_std / Math.max(0.1, s.d_mean),
      share_pct: 0,
      cum_pct: 0,
      tag: 'CZ',
    }))
    .sort((a, b) => b.annual_rev - a.annual_rev);

  const totalRev = Math.max(
    items.reduce((s, x) => s + x.annual_rev, 0),
    1.0
  );
  let cum = 0;
  for (const x of items) {
    const share = (x.annual_rev / totalRev) * 100.0;
    cum += share;
    const mid = cum - share * 0.5;
    const abc = mid <= abcA ? 'A' : mid <= abcB ? 'B' : 'C';
    const xyz = x.cv <= xyzX ? 'X' : x.cv <= xyzY ? 'Y' : 'Z';
    x.share_pct = Number(share.toFixed(1));
    x.cum_pct = Number(Math.min(100.0, cum).toFixed(1));
    x.tag = `${abc}${xyz}`;
  }

  const w = 640;
  const h = 250;
  const padL = 52;
  const padB = 48;
  const padT = 36;
  const padR = 20;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const n = Math.max(1, items.length);
  const step = plotW / n;
  const pts: string[] = [];

  const bars = items
    .map((r, i) => {
      const bw = Math.max(14, step * 0.45);
      const bx = padL + i * step + (step - bw) / 2;
      const bh = (r.share_pct / 100.0) * plotH;
      const by = padT + plotH - bh;
      const color = r.tag.startsWith('A')
        ? '#2563EB'
        : r.tag.startsWith('B')
        ? '#64748B'
        : '#CBD5E1';
      const cx = bx + bw / 2;
      const cy = padT + plotH - (r.cum_pct / 100.0) * plotH;
      pts.push(`${cx.toFixed(1)},${cy.toFixed(1)}`);
      return (
        `<rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${bw.toFixed(
          1
        )}" height="${bh.toFixed(1)}" rx="2" fill="${color}"/>` +
        `<text x="${cx.toFixed(1)}" y="${
          h - 28
        }" text-anchor="middle" font-size="9" fill="#475569" font-family="monospace">${
          r.sku
        }</text>`
      );
    })
    .join('');

  const cutY = padT + plotH * (1.0 - abcA / 100.0);
  const chartSvg = `<svg viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg" style="width:100%;height:auto;background:#fff">
  <text x="${padL}" y="18" font-size="12" font-weight="600" fill="#0F172A">ABC-XYZ Pareto Revenue Contribution Curve</text>
  <g font-size="9" fill="#475569">
    <rect x="375" y="10" width="8" height="8" fill="#2563EB"/><text x="387" y="17">Revenue Share (%)</text>
    <line x1="485" y1="14" x2="500" y2="14" stroke="#0F172A" stroke-width="2"/><text x="505" y="17">Cumulative (%)</text>
  </g>
  <line x1="${padL}" y1="${cutY.toFixed(1)}" x2="${w - padR}" y2="${cutY.toFixed(
    1
  )}" stroke="#D97706" stroke-dasharray="4 3"/>
  <text x="${w - padR}" y="${(cutY - 4).toFixed(
    1
  )}" text-anchor="end" font-size="9" fill="#B45309">Class A Cutoff (${abcA.toFixed(
    0
  )}%)</text>
  <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + plotH}" stroke="#94A3B8"/>
  <line x1="${padL}" y1="${padT + plotH}" x2="${w - padR}" y2="${padT + plotH}" stroke="#94A3B8"/>
  ${bars}
  <polyline fill="none" stroke="#0F172A" stroke-width="2" points="${pts.join(' ')}"/>
  <text x="${w / 2}" y="${h - 8}" text-anchor="middle" font-size="10" fill="#475569">SKU Ranked by Annual Revenue</text>
  <text x="14" y="${padT + plotH / 2}" text-anchor="middle" transform="rotate(-90 14 ${
    padT + plotH / 2
  })" font-size="10" fill="#475569">Revenue Share / Cumulative (%)</text>
</svg>`;

  const lines = [
    `ABC Cutoff: A<=${abcA}%, B<=${abcB}% | XYZ CV: X<=${xyzX}, Y<=${xyzY}`,
    `${'SKU'.padEnd(14)} ${'AnnualRev'.padStart(11)} ${'Share%'.padStart(
      7
    )} ${'Cum%'.padStart(7)} ${'CV'.padStart(6)} ${'Class'.padStart(6)}`,
    ...items.map(
      (r) =>
        `${r.sku.padEnd(14)} ${Math.round(r.annual_rev)
          .toLocaleString()
          .padStart(11)} ${r.share_pct.toFixed(1).padStart(7)} ${r.cum_pct
          .toFixed(1)
          .padStart(7)} ${r.cv.toFixed(2).padStart(6)} ${r.tag.padStart(6)}`
    ),
  ];

  return {
    exitCode: 0,
    durationMs: Math.max(1, Math.round(performance.now() - start)),
    stdout: lines.join('\n'),
    stderr: '',
    runtimeLabel: '浏览器内置运行时 (纯前端兼容)',
    structured: {
      chartSvg,
      summary: [
        {
          label: 'Class A SKUs',
          value: String(items.filter((r) => r.tag.startsWith('A')).length),
        },
        {
          label: 'Stable (X) SKUs',
          value: String(items.filter((r) => r.tag.endsWith('X')).length),
        },
        {
          label: 'Total Annual Rev',
          value: `¥${Math.round(
            items.reduce((s, r) => s + r.annual_rev, 0)
          ).toLocaleString()}`,
        },
      ],
      tableHeaders: [
        'SKU',
        'Annual Revenue',
        'Share (%)',
        'Cum (%)',
        'CV',
        'ABC-XYZ',
      ],
      tableRows: items.map((r) => [
        r.sku,
        `¥${Math.round(r.annual_rev).toLocaleString()}`,
        `${r.share_pct}%`,
        `${r.cum_pct}%`,
        Number(r.cv.toFixed(2)),
        r.tag,
      ]),
    },
  };
}

function runSimInBrowser(code: string, start: number): BrowserPythonResult {
  const skuCode = parseStringVar(code, 'SKU_CODE', 'SKU-001');
  const onHand = parseNumberVar(code, 'ON_HAND', 300);
  const inTransit = parseNumberVar(code, 'IN_TRANSIT', 150);
  const dMean = parseNumberVar(code, 'D_MEAN', 35);
  const dStd = parseNumberVar(code, 'D_STD', 7);
  const lMean = parseNumberVar(code, 'L_MEAN', 16);
  const lStd = parseNumberVar(code, 'L_STD', 3.5);
  const rop = parseNumberVar(code, 'ROP', 700);
  const ss = parseNumberVar(code, 'SS', 160);
  const orderQty = parseNumberVar(code, 'ORDER_QTY', 400);
  const nTrials = Math.min(2000, Math.max(20, Math.round(parseNumberVar(code, 'N_TRIALS', 400))));
  const horizonDays = Math.min(120, Math.max(15, Math.round(parseNumberVar(code, 'HORIZON_DAYS', 60))));

  const rng = createSeededRng(42);
  const dailyPaths: number[][] = Array.from({ length: horizonDays + 1 }, () => []);
  let stockoutTrials = 0;

  for (let t = 0; t < nTrials; t++) {
    let inv = onHand;
    let orders =
      inTransit > 0
        ? [{ day: Math.max(2, Math.floor(lMean * 0.4)), qty: inTransit }]
        : [];
    let hitZero = false;
    dailyPaths[0].push(inv);

    for (let day = 1; day <= horizonDays; day++) {
      for (const o of orders) {
        if (o.day === day) inv += o.qty;
      }
      orders = orders.filter((o) => o.day > day);
      inv -= Math.max(0.0, rng.gauss(dMean, dStd));
      if (inv <= 0) {
        hitZero = true;
        inv = 0.0;
      }
      const inTransitSum = orders.reduce((s, o) => s + o.qty, 0);
      if (inv + inTransitSum <= rop) {
        const lead = Math.max(1, Math.round(rng.gauss(lMean, lStd)));
        orders.push({ day: day + lead, qty: orderQty });
      }
      dailyPaths[day].push(inv);
    }
    if (hitZero) stockoutTrials += 1;
  }

  const traj = dailyPaths.map((vals, d) => {
    const sorted = [...vals].sort((a, b) => a - b);
    const n = sorted.length;
    return {
      day: d,
      p10: Math.round(sorted[Math.floor(0.1 * (n - 1))]),
      p50: Math.round(sorted[Math.floor(0.5 * (n - 1))]),
      p90: Math.round(sorted[Math.floor(0.9 * (n - 1))]),
      zero_pct: Number(
        ((sorted.filter((v) => v <= 0).length / n) * 100).toFixed(1)
      ),
    };
  });

  const riskPct = Number(((stockoutTrials / nTrials) * 100).toFixed(2));
  const sampleDays = [0, 10, 20, 30, 45, horizonDays].filter(
    (d, i, arr) => d <= horizonDays && arr.indexOf(d) === i
  );

  const w = 640;
  const h = 250;
  const padL = 52;
  const padB = 48;
  const padT = 36;
  const padR = 20;
  const maxV = Math.max(...traj.map((s) => s.p90), rop * 1.2, 100);
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const xy = (d: number, v: number) => [
    padL + (d / horizonDays) * plotW,
    padT + plotH - (v / maxV) * plotH,
  ];
  const upper = traj
    .map((s) => {
      const [x, y] = xy(s.day, s.p90);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  const lower = [...traj]
    .reverse()
    .map((s) => {
      const [x, y] = xy(s.day, s.p10);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  const p50Pts = traj
    .map((s) => {
      const [x, y] = xy(s.day, s.p50);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  const ropY = xy(0, rop)[1];
  const ssY = xy(0, ss)[1];

  const chartSvg = `<svg viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg" style="width:100%;height:auto;background:#fff">
  <text x="${padL}" y="18" font-size="12" font-weight="600" fill="#0F172A">Monte Carlo ${horizonDays}-Day Inventory Trajectory (P10 / P50 / P90)</text>
  <g font-size="9" fill="#475569">
    <rect x="355" y="10" width="8" height="8" fill="#2563EB" fill-opacity="0.25"/><text x="367" y="17">P10-P90 Band</text>
    <line x1="445" y1="14" x2="460" y2="14" stroke="#1D4ED8" stroke-width="2"/><text x="464" y="17">P50 Median</text>
    <line x1="530" y1="14" x2="545" y2="14" stroke="#D97706" stroke-dasharray="3 2"/><text x="549" y="17">ROP / SS</text>
  </g>
  <polygon points="${upper} ${lower}" fill="#2563EB" fill-opacity="0.16"/>
  <line x1="${padL}" y1="${ropY.toFixed(1)}" x2="${w - padR}" y2="${ropY.toFixed(1)}" stroke="#2563EB" stroke-dasharray="4 3"/>
  <line x1="${padL}" y1="${ssY.toFixed(1)}" x2="${w - padR}" y2="${ssY.toFixed(1)}" stroke="#D97706" stroke-dasharray="3 3"/>
  <polyline fill="none" stroke="#1D4ED8" stroke-width="2.2" points="${p50Pts}"/>
  <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + plotH}" stroke="#94A3B8"/>
  <line x1="${padL}" y1="${padT + plotH}" x2="${w - padR}" y2="${padT + plotH}" stroke="#94A3B8"/>
  <text x="${w / 2}" y="${h - 8}" text-anchor="middle" font-size="10" fill="#475569">Simulation Day (t)</text>
  <text x="14" y="${padT + plotH / 2}" text-anchor="middle" transform="rotate(-90 14 ${
    padT + plotH / 2
  })" font-size="10" fill="#475569">Projected Stock Level (pcs)</text>
</svg>`;

  const lines = [
    `Target SKU: ${skuCode} | Trials: ${nTrials} | ${horizonDays}-Day Stockout Risk: ${riskPct}%`,
    `${'Day'.padStart(5)} ${'P10'.padStart(8)} ${'P50'.padStart(8)} ${'P90'.padStart(
      8
    )} ${'ZeroRisk%'.padStart(10)}`,
    ...sampleDays.map((d) => {
      const s = traj[d];
      return `${String(s.day).padStart(5)} ${String(s.p10).padStart(8)} ${String(
        s.p50
      ).padStart(8)} ${String(s.p90).padStart(8)} ${(
        s.zero_pct.toFixed(1) + '%'
      ).padStart(10)}`;
    }),
  ];

  return {
    exitCode: 0,
    durationMs: Math.max(1, Math.round(performance.now() - start)),
    stdout: lines.join('\n'),
    stderr: '',
    runtimeLabel: '浏览器内置运行时 (纯前端兼容)',
    structured: {
      chartSvg,
      summary: [
        { label: 'Target SKU', value: skuCode },
        { label: `${horizonDays}d Stockout Prob`, value: `${riskPct}%` },
        { label: 'Ending P50 Stock', value: `${traj[traj.length - 1].p50} pcs` },
      ],
      tableHeaders: [
        'Day',
        'P10 Stock',
        'P50 Median',
        'P90 Stock',
        'Stockout Risk (%)',
      ],
      tableRows: sampleDays.map((d) => [
        `Day ${traj[d].day}`,
        traj[d].p10,
        traj[d].p50,
        traj[d].p90,
        `${traj[d].zero_pct}%`,
      ]),
    },
  };
}

export function executePythonInBrowser(
  code: string,
  activeTab: 'rop' | 'abc' | 'sim'
): BrowserPythonResult {
  const start = performance.now();
  if (code.includes('run_abc_xyz') || activeTab === 'abc') {
    if (code.includes('run_abc_xyz')) return runAbcInBrowser(code, start);
  }
  if (code.includes('run_monte_carlo') || activeTab === 'sim') {
    if (code.includes('run_monte_carlo')) return runSimInBrowser(code, start);
  }
  if (code.includes('run_rop_engine')) {
    return runRopInBrowser(code, start);
  }

  // Fallback by tab
  if (activeTab === 'abc') return runAbcInBrowser(code, start);
  if (activeTab === 'sim') return runSimInBrowser(code, start);
  return runRopInBrowser(code, start);
}
