import React, { useMemo, useState } from 'react';
import { AlertCircle, ShieldCheck } from 'lucide-react';
import type { AnalyzedSku } from '../types/inventory';
import { runReplenishmentSimulation } from '../engine/inventoryMath';

interface VolatilitySimulatorModuleProps {
  skus: AnalyzedSku[];
  selectedSkuId: string;
  onSelectSkuId: (id: string) => void;
}

export const VolatilitySimulatorModule: React.FC<VolatilitySimulatorModuleProps> = ({
  skus,
  selectedSkuId,
  onSelectSkuId,
}) => {
  const activeSku = useMemo(
    () => skus.find((s) => s.id === selectedSkuId) || skus[0],
    [skus, selectedSkuId]
  );

  const [leadDelay, setLeadDelay] = useState(5);
  const [demandMult, setDemandMult] = useState(1.25);
  const [volScale, setVolScale] = useState(1.3);
  const [simDays, setSimDays] = useState(60);

  const simSeries = useMemo(() => {
    if (!activeSku) return [];
    return runReplenishmentSimulation({
      sku: activeSku,
      days: simDays,
      leadTimeDelayExtra: leadDelay,
      demandMultiplier: demandMult,
      volatilityScale: volScale,
    });
  }, [activeSku, simDays, leadDelay, demandMult, volScale]);

  const riskSummary = useMemo(() => {
    const firstP10Zero = simSeries.find((s) => s.p10Stock === 0);
    const firstP50Zero = simSeries.find((s) => s.p50Stock === 0);
    const minP50 = Math.min(...simSeries.map((s) => s.p50Stock));
    const recommendedAdvanceDays = Math.max(
      0,
      leadDelay + (demandMult > 1.2 ? Math.ceil((demandMult - 1) * 8) : 0)
    );
    return {
      firstP10ZeroDay: firstP10Zero ? firstP10Zero.day : null,
      firstP50ZeroDay: firstP50Zero ? firstP50Zero.day : null,
      minP50,
      recommendedAdvanceDays,
    };
  }, [simSeries, leadDelay, demandMult]);

  const applyPreset = (preset: 'base' | 'port' | 'promo' | 'extreme') => {
    if (preset === 'base') {
      setLeadDelay(0);
      setDemandMult(1.0);
      setVolScale(1.0);
    } else if (preset === 'port') {
      setLeadDelay(10);
      setDemandMult(1.05);
      setVolScale(1.2);
    } else if (preset === 'promo') {
      setLeadDelay(2);
      setDemandMult(1.65);
      setVolScale(1.5);
    } else {
      setLeadDelay(12);
      setDemandMult(1.8);
      setVolScale(1.7);
    }
  };

  if (!activeSku) return null;

  const maxY = Math.max(
    activeSku.rop * 1.6,
    ...simSeries.map((s) => s.p90Stock),
    100
  );

  // Build polygon points for P10-P90 confidence band
  const upperPts = simSeries
    .map((p, idx) => {
      const x = 48 + (idx / simDays) * 612;
      const y = 215 - (p.p90Stock / maxY) * 185;
      return `${x},${y}`;
    })
    .join(' ');
  const lowerPts = [...simSeries]
    .reverse()
    .map((p, idx) => {
      const origIdx = simSeries.length - 1 - idx;
      const x = 48 + (origIdx / simDays) * 612;
      const y = 215 - (p.p10Stock / maxY) * 185;
      return `${x},${y}`;
    })
    .join(' ');

  return (
    <div className="space-y-6">
      {/* Top Bar: SKU + Stress Presets */}
      <div className="bg-white border border-slate-200/90 rounded-xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex-1 min-w-[260px]">
          <label className="block text-xs text-slate-500 mb-1.5">
            压力测试目标 SKU
          </label>
          <select
            value={activeSku.id}
            onChange={(e) => onSelectSkuId(e.target.value)}
            className="w-full max-w-xl px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-blue-600"
          >
            {skus.map((s) => (
              <option key={s.id} value={s.id}>
                [{s.abcXyz}] {s.skuCode} · {s.name} (当前现货 {s.onHand})
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 rounded-lg">
          <button
            type="button"
            onClick={() => applyPreset('base')}
            className="px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-white rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            正常基准态
          </button>
          <button
            type="button"
            onClick={() => applyPreset('port')}
            className="px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-white rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            港口延误 +10天
          </button>
          <button
            type="button"
            onClick={() => applyPreset('promo')}
            className="px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-white rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            大促放量 1.65x
          </button>
          <button
            type="button"
            onClick={() => applyPreset('extreme')}
            className="px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-white rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            双叠加极限冲击
          </button>
        </div>
      </div>

      {/* Simulation Controls + Fan Chart */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-4 bg-white border border-slate-200/90 rounded-xl p-6 space-y-5">
          <h3 className="text-base font-semibold text-slate-900">扰动因子注入设置</h3>

          <div>
            <div className="flex justify-between text-xs mb-1.5">
              <span className="text-slate-700">采购交期额外延长</span>
              <span className="font-mono font-semibold text-amber-700 tabular-nums">
                +{leadDelay} 天 (总 {activeSku.leadTimeMean + leadDelay} 天)
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={20}
              step={1}
              value={leadDelay}
              onChange={(e) => setLeadDelay(Number(e.target.value))}
              className="w-full accent-blue-600 cursor-pointer"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs mb-1.5">
              <span className="text-slate-700">销量突增倍率</span>
              <span className="font-mono font-semibold text-blue-700 tabular-nums">
                {demandMult.toFixed(2)}x ({Math.round(activeSku.adjustedDailyDemand * demandMult)} 件/天)
              </span>
            </div>
            <input
              type="range"
              min={0.5}
              max={2.5}
              step={0.05}
              value={demandMult}
              onChange={(e) => setDemandMult(Number(e.target.value))}
              className="w-full accent-blue-600 cursor-pointer"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs mb-1.5">
              <span className="text-slate-700">需求方差放大系数</span>
              <span className="font-mono font-semibold text-slate-900 tabular-nums">
                {volScale.toFixed(1)}x
              </span>
            </div>
            <input
              type="range"
              min={0.6}
              max={2.2}
              step={0.1}
              value={volScale}
              onChange={(e) => setVolScale(Number(e.target.value))}
              className="w-full accent-blue-600 cursor-pointer"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs mb-1.5">
              <span className="text-slate-700">推演时间窗口</span>
              <span className="font-mono font-semibold text-slate-900 tabular-nums">
                {simDays} 天
              </span>
            </div>
            <input
              type="range"
              min={30}
              max={90}
              step={15}
              value={simDays}
              onChange={(e) => setSimDays(Number(e.target.value))}
              className="w-full accent-blue-600 cursor-pointer"
            />
          </div>

          {/* Risk Diagnostic Verdict */}
          <div className="pt-4 border-t border-slate-100">
            {riskSummary.firstP50ZeroDay !== null || riskSummary.firstP10ZeroDay !== null ? (
              <div className="p-4 rounded-lg bg-red-50 border border-red-200/80 space-y-1.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-red-800">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>识别到潜在断货时间窗口</span>
                </div>
                <p className="text-xs text-red-700 leading-relaxed tabular-nums">
                  悲观分位 (P10) 最早将在 <strong>第 {riskSummary.firstP10ZeroDay ?? '-'} 天</strong> 触底断货
                  {riskSummary.firstP50ZeroDay !== null &&
                    `，中位预期 (P50) 第 ${riskSummary.firstP50ZeroDay} 天耗尽`}
                  。建议立即将下单节点提前 <strong>{riskSummary.recommendedAdvanceDays} 天</strong> 并启用空运/跨仓急调预案。
                </p>
              </div>
            ) : (
              <div className="p-4 rounded-lg bg-emerald-50 border border-emerald-200/80 space-y-1.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-800">
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>当前动态缓冲可扛过该压力场景</span>
                </div>
                <p className="text-xs text-emerald-700 leading-relaxed tabular-nums">
                  {simDays} 天仿真周期内中位最低库存维持在 <strong>{riskSummary.minP50} 件</strong>，未击穿零库存红线。
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Confidence Fan Chart SVG */}
        <div className="xl:col-span-8 bg-white border border-slate-200/90 rounded-xl p-6 flex flex-col justify-between">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                交期延误与需求冲击分位带仿真 (P10–P90 置信区间)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                浅蓝扇区覆盖 80% 随机波动可能落点；下沿 P10 曲线一旦触底即代表出现断货敞口
              </p>
            </div>
            <div className="flex items-center gap-4 text-[11px] text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-2 bg-blue-600/20 border border-blue-600/30 inline-block" /> P10–P90 波动带
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-0.5 bg-blue-700 inline-block" /> P50 中位路径
              </span>
            </div>
          </div>

          <svg viewBox="0 0 680 255" className="w-full h-auto overflow-visible">
            <line x1="48" y1="20" x2="48" y2="215" stroke="#CBD5E1" />
            <line x1="48" y1="215" x2="660" y2="215" stroke="#CBD5E1" />

            {/* Confidence Polygon */}
            <polygon
              fill="#2563EB"
              fillOpacity="0.16"
              points={`${upperPts} ${lowerPts}`}
            />

            {/* P10 lower risk line */}
            <polyline
              fill="none"
              stroke="#DC2626"
              strokeWidth="1.3"
              strokeDasharray="3 3"
              points={simSeries
                .map((p, idx) => {
                  const x = 48 + (idx / simDays) * 612;
                  const y = 215 - (p.p10Stock / maxY) * 185;
                  return `${x},${y}`;
                })
                .join(' ')}
            />

            {/* P50 median line */}
            <polyline
              fill="none"
              stroke="#1D4ED8"
              strokeWidth="2.4"
              points={simSeries
                .map((p, idx) => {
                  const x = 48 + (idx / simDays) * 612;
                  const y = 215 - (p.p50Stock / maxY) * 185;
                  return `${x},${y}`;
                })
                .join(' ')}
            />

            {/* First P10 Zero Marker */}
            {riskSummary.firstP10ZeroDay !== null && (
              (() => {
                const mx = 48 + (riskSummary.firstP10ZeroDay / simDays) * 612;
                return (
                  <g>
                    <line x1={mx} y1="25" x2={mx} y2="215" stroke="#DC2626" strokeWidth="1.2" strokeDasharray="4 3" />
                    <circle cx={mx} cy="215" r="4" fill="#DC2626" />
                    <text x={mx} y="18" textAnchor="middle" className="fill-red-700 text-[10px] font-mono font-semibold">
                      P10 断货风险点 Day {riskSummary.firstP10ZeroDay}
                    </text>
                  </g>
                );
              })()
            )}

            {/* X ticks */}
            {[0, Math.round(simDays * 0.25), Math.round(simDays * 0.5), Math.round(simDays * 0.75), simDays].map(
              (d) => {
                const x = 48 + (d / simDays) * 612;
                return (
                  <text key={d} x={x} y="233" textAnchor="middle" className="fill-slate-500 text-[10px] font-mono">
                    D+{d}
                  </text>
                );
              }
            )}

            {[0, 0.5, 1].map((frac) => (
              <text
                key={frac}
                x="42"
                y={215 - frac * 185 + 3}
                textAnchor="end"
                className="fill-slate-400 text-[10px] font-mono"
              >
                {Math.round(maxY * frac)}
              </text>
            ))}
          </svg>
        </div>
      </div>
    </div>
  );
};
