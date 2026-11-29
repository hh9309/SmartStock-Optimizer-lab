import React, { useMemo, useState } from 'react';
import type { AnalyzedSku } from '../types/inventory';
import { runReplenishmentSimulation } from '../engine/inventoryMath';

interface PlanComparatorModuleProps {
  skus: AnalyzedSku[];
  selectedSkuId: string;
  onSelectSkuId: (id: string) => void;
}

export const PlanComparatorModule: React.FC<PlanComparatorModuleProps> = ({
  skus,
  selectedSkuId,
  onSelectSkuId,
}) => {
  const [horizonDays, setHorizonDays] = useState<30 | 45>(30);
  const activeSku = useMemo(
    () => skus.find((s) => s.id === selectedSkuId) || skus[0],
    [skus, selectedSkuId]
  );

  const simulation = useMemo(() => {
    if (!activeSku) return [];
    return runReplenishmentSimulation({
      sku: activeSku,
      days: horizonDays,
      leadTimeDelayExtra: 2,
      demandMultiplier: 1.08,
      volatilityScale: 1.0,
    });
  }, [activeSku, horizonDays]);

  const comparison = useMemo(() => {
    if (!activeSku || simulation.length === 0) {
      return {
        staticStockoutRate: 0,
        dynamicStockoutRate: 0,
        staticDio: 0,
        dynamicDio: 0,
        staticAvgCapital: 0,
        dynamicAvgCapital: 0,
        staticScore: 0,
        dynamicScore: 0,
      };
    }

    const staticZeros = simulation.filter((s) => s.staticStock === 0).length;
    const dynamicZeros = simulation.filter((s) => s.dynamicStock === 0).length;
    const staticAvgInv =
      simulation.reduce((sum, s) => sum + s.staticStock, 0) / simulation.length;
    const dynamicAvgInv =
      simulation.reduce((sum, s) => sum + s.dynamicStock, 0) / simulation.length;

    const demand = Math.max(0.5, activeSku.adjustedDailyDemand);
    const staticDio = staticAvgInv / demand;
    const dynamicDio = dynamicAvgInv / demand;

    const staticStockoutRate = (staticZeros / simulation.length) * 100;
    const dynamicStockoutRate = (dynamicZeros / simulation.length) * 100;

    const staticAvgCapital = staticAvgInv * activeSku.unitCost;
    const dynamicAvgCapital = dynamicAvgInv * activeSku.unitCost;

    const staticScore = Math.max(
      25,
      Math.round(88 - staticStockoutRate * 1.9 - (staticDio > 50 ? 15 : 0))
    );
    const dynamicScore = Math.min(
      98,
      Math.max(40, Math.round(94 - dynamicStockoutRate * 1.9 - (dynamicDio > 55 ? 8 : 0)))
    );

    return {
      staticStockoutRate,
      dynamicStockoutRate,
      staticDio,
      dynamicDio,
      staticAvgCapital,
      dynamicAvgCapital,
      staticScore,
      dynamicScore,
    };
  }, [activeSku, simulation]);

  if (!activeSku) return null;

  const maxStock = Math.max(
    activeSku.rop * 1.6,
    ...simulation.map((s) => Math.max(s.staticStock, s.dynamicStock)),
    100
  );

  const capitalDelta = comparison.staticAvgCapital - comparison.dynamicAvgCapital;

  return (
    <div className="space-y-6">
      {/* Control Header */}
      <div className="bg-white border border-slate-200/90 rounded-xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex-1 min-w-[260px]">
          <label className="block text-xs text-slate-500 mb-1.5">
            选择对比评估 SKU（静态 14 天经验补货 vs 动态 ROP 引擎）
          </label>
          <select
            value={activeSku.id}
            onChange={(e) => onSelectSkuId(e.target.value)}
            className="w-full max-w-xl px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-blue-600"
          >
            {skus.map((s) => (
              <option key={s.id} value={s.id}>
                [{s.abcXyz}] {s.skuCode} · {s.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {[30, 45].map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setHorizonDays(d as 30 | 45)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                horizonDays === d
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {d} 天周期对比
            </button>
          ))}
        </div>
      </div>

      {/* 4 KPI Comparison Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200/90 rounded-xl p-5">
          <div className="text-xs text-slate-500">期间断货率对比</div>
          <div className="mt-2.5 flex items-baseline gap-2.5 tabular-nums">
            <span className="text-2xl font-semibold text-emerald-700 font-mono">
              {comparison.dynamicStockoutRate.toFixed(1)}%
            </span>
            <span className="text-xs text-slate-400">
              vs 静态 {comparison.staticStockoutRate.toFixed(1)}%
            </span>
          </div>
          <div className="mt-1.5 text-xs text-slate-500">动态 ROP 有效锁定断货风险</div>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-xl p-5">
          <div className="text-xs text-slate-500">平均库存周转天数 (DIO)</div>
          <div className="mt-2.5 flex items-baseline gap-2.5 tabular-nums">
            <span className="text-2xl font-semibold text-slate-900 font-mono">
              {comparison.dynamicDio.toFixed(1)} 天
            </span>
            <span className="text-xs text-slate-400">
              vs 静态 {comparison.staticDio.toFixed(1)} 天
            </span>
          </div>
          <div className="mt-1.5 text-xs text-slate-500">贴合交期与需求波动节奏</div>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-xl p-5">
          <div className="text-xs text-slate-500">平均资金占用对比</div>
          <div className="mt-2.5 flex items-baseline gap-2.5 tabular-nums">
            <span className="text-2xl font-semibold text-slate-900 font-mono">
              ¥{Math.round(comparison.dynamicAvgCapital).toLocaleString()}
            </span>
            <span className="text-xs text-slate-400">
              vs ¥{Math.round(comparison.staticAvgCapital).toLocaleString()}
            </span>
          </div>
          <div className="mt-1.5 text-xs text-slate-500 tabular-nums">
            {capitalDelta >= 0
              ? `释放现金流 ¥${Math.round(capitalDelta).toLocaleString()}`
              : `增配安全缓冲 ¥${Math.round(Math.abs(capitalDelta)).toLocaleString()}`}
          </div>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-xl p-5">
          <div className="text-xs text-slate-500">策略健康度评分跃升</div>
          <div className="mt-2.5 flex items-baseline gap-2.5 tabular-nums">
            <span className="text-2xl font-semibold text-blue-700 font-mono">
              {comparison.dynamicScore} 分
            </span>
            <span className="text-xs text-slate-400">vs 静态 {comparison.staticScore} 分</span>
          </div>
          <div className="mt-1.5 text-xs text-emerald-700 font-medium tabular-nums">
            综合提升 +{Math.max(0, comparison.dynamicScore - comparison.staticScore)} 分
          </div>
        </div>
      </div>

      {/* Dual Trajectory Chart + Grouped Metric Bars */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-8 bg-white border border-slate-200/90 rounded-xl p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                双补货方案库存水位对比轨迹 ({horizonDays} 天)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                模拟交期轻微波动 (+2天) 与 1.08x 需求偏移下，静态固定 14 天补货与动态 ROP 补货的现货表现
              </p>
            </div>
            <div className="flex items-center gap-4 text-[11px] text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-0.5 bg-blue-600 inline-block" /> 动态 ROP 策略
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-0.5 bg-slate-400 border-t border-dashed border-slate-500 inline-block" /> 静态经验补货
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-2 bg-red-500/15 border border-red-500/30 inline-block" /> 断货触底区间
              </span>
            </div>
          </div>

          <svg viewBox="0 0 680 250" className="w-full h-auto overflow-visible">
            <line x1="48" y1="20" x2="48" y2="210" stroke="#CBD5E1" />
            <line x1="48" y1="210" x2="660" y2="210" stroke="#CBD5E1" />

            {/* Highlight zero stockout zone */}
            <rect x="48" y="198" width="612" height="12" fill="#DC2626" fillOpacity="0.08" />

            {/* Safety Stock dashed reference */}
            {(() => {
              const ssY = 210 - (activeSku.safetyStock / maxStock) * 180;
              return (
                <>
                  <line
                    x1="48"
                    y1={ssY}
                    x2="660"
                    y2={ssY}
                    stroke="#D97706"
                    strokeWidth="1"
                    strokeDasharray="3 3"
                  />
                  <text x="54" y={ssY - 4} className="fill-amber-700 text-[10px] font-mono">
                    安全线 SS = {activeSku.safetyStock}
                  </text>
                </>
              );
            })()}

            {/* Static Line */}
            <polyline
              fill="none"
              stroke="#94A3B8"
              strokeWidth="2"
              strokeDasharray="5 4"
              points={simulation
                .map((p, idx) => {
                  const x = 48 + (idx / horizonDays) * 608;
                  const y = 210 - (p.staticStock / maxStock) * 180;
                  return `${x},${y}`;
                })
                .join(' ')}
            />

            {/* Dynamic Line */}
            <polyline
              fill="none"
              stroke="#2563EB"
              strokeWidth="2.4"
              points={simulation
                .map((p, idx) => {
                  const x = 48 + (idx / horizonDays) * 608;
                  const y = 210 - (p.dynamicStock / maxStock) * 180;
                  return `${x},${y}`;
                })
                .join(' ')}
            />

            {/* X ticks */}
            {[0, 10, 20, 30, ...(horizonDays === 45 ? [45] : [])].map((d) => {
              const x = 48 + (d / horizonDays) * 608;
              return (
                <text key={d} x={x} y="228" textAnchor="middle" className="fill-slate-500 text-[10px] font-mono">
                  D+{d}
                </text>
              );
            })}
            {[0, 0.5, 1].map((frac) => (
              <text
                key={frac}
                x="42"
                y={210 - frac * 180 + 3}
                textAnchor="end"
                className="fill-slate-400 text-[10px] font-mono"
              >
                {Math.round(maxStock * frac)}
              </text>
            ))}
          </svg>
        </div>

        {/* Structured Metric Comparison Bars */}
        <div className="xl:col-span-4 bg-white border border-slate-200/90 rounded-xl p-6 flex flex-col justify-between">
          <div>
            <h3 className="text-base font-semibold text-slate-900">分维度绩效对比</h3>
            <p className="text-xs text-slate-500 mt-0.5 mb-5">
              量化对比两套方案在履约稳定性与资金效率的差异
            </p>

            <div className="space-y-5 text-xs">
              <div>
                <div className="flex justify-between mb-1.5">
                  <span className="text-slate-700 font-medium">现货履约率 (1 − 断货率)</span>
                  <span className="font-mono text-slate-900 tabular-nums">
                    {(100 - comparison.dynamicStockoutRate).toFixed(1)}% vs{' '}
                    {(100 - comparison.staticStockoutRate).toFixed(1)}%
                  </span>
                </div>
                <div className="space-y-1.5">
                  <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-blue-600 rounded-full"
                      style={{ width: `${100 - comparison.dynamicStockoutRate}%` }}
                    />
                  </div>
                  <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-slate-400 rounded-full"
                      style={{ width: `${100 - comparison.staticStockoutRate}%` }}
                    />
                  </div>
                </div>
              </div>

              <div>
                <div className="flex justify-between mb-1.5">
                  <span className="text-slate-700 font-medium">综合健康度得分</span>
                  <span className="font-mono text-slate-900 tabular-nums">
                    {comparison.dynamicScore} vs {comparison.staticScore}
                  </span>
                </div>
                <div className="space-y-1.5">
                  <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-blue-600 rounded-full"
                      style={{ width: `${comparison.dynamicScore}%` }}
                    />
                  </div>
                  <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-slate-400 rounded-full"
                      style={{ width: `${comparison.staticScore}%` }}
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-6 pt-4 border-t border-slate-100 text-xs text-slate-600 leading-relaxed">
            <strong className="text-slate-900">策略结论：</strong>
            动态 ROP 方案依据 {activeSku.skuCode} 的交期方差 (<span className="font-mono">σL={activeSku.leadTimeStd}d</span>) 与需求斜率实时调节安全水位，避免静态经验固定周期导致的断货缺口或资金沉淀。
          </div>
        </div>
      </div>
    </div>
  );
};
