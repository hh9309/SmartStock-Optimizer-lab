import React, { useEffect, useMemo, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import type { AnalyzedSku } from '../types/inventory';
import { computeSingleSkuDynamics, HEALTH_LABELS } from '../engine/inventoryMath';

interface RopCalculatorModuleProps {
  skus: AnalyzedSku[];
  selectedSkuId: string;
  onSelectSkuId: (id: string) => void;
}

export const RopCalculatorModule: React.FC<RopCalculatorModuleProps> = ({
  skus,
  selectedSkuId,
  onSelectSkuId,
}) => {
  const activeSku = useMemo(
    () => skus.find((s) => s.id === selectedSkuId) || skus[0],
    [skus, selectedSkuId]
  );

  const [dailyDemandMean, setDailyDemandMean] = useState(activeSku?.dailyDemandMean ?? 30);
  const [dailyDemandStd, setDailyDemandStd] = useState(activeSku?.dailyDemandStd ?? 6);
  const [trendPct, setTrendPct] = useState(activeSku?.trendPct ?? 0.15);
  const [leadTimeMean, setLeadTimeMean] = useState(activeSku?.leadTimeMean ?? 14);
  const [leadTimeStd, setLeadTimeStd] = useState(activeSku?.leadTimeStd ?? 3);
  const [serviceLevel, setServiceLevel] = useState(activeSku?.serviceLevel ?? 0.96);
  const [onHand, setOnHand] = useState(activeSku?.onHand ?? 250);
  const [inTransit, setInTransit] = useState(activeSku?.inTransit ?? 100);
  const [moq, setMoq] = useState(activeSku?.moq ?? 100);
  const [ageDays, setAgeDays] = useState(activeSku?.ageDays ?? 20);

  useEffect(() => {
    if (!activeSku) return;
    setDailyDemandMean(activeSku.dailyDemandMean);
    setDailyDemandStd(activeSku.dailyDemandStd);
    setTrendPct(activeSku.trendPct);
    setLeadTimeMean(activeSku.leadTimeMean);
    setLeadTimeStd(activeSku.leadTimeStd);
    setServiceLevel(activeSku.serviceLevel);
    setOnHand(activeSku.onHand);
    setInTransit(activeSku.inTransit);
    setMoq(activeSku.moq);
    setAgeDays(activeSku.ageDays);
  }, [activeSku]);

  const result = useMemo(() => {
    return computeSingleSkuDynamics({
      dailyDemandMean,
      dailyDemandStd,
      trendPct,
      leadTimeMean,
      leadTimeStd,
      serviceLevel,
      onHand,
      inTransit,
      moq,
      ageDays,
      unitCost: activeSku?.unitCost ?? 50,
      expiryDaysLeft: activeSku?.expiryDaysLeft,
    });
  }, [
    dailyDemandMean,
    dailyDemandStd,
    trendPct,
    leadTimeMean,
    leadTimeStd,
    serviceLevel,
    onHand,
    inTransit,
    moq,
    ageDays,
    activeSku,
  ]);

  // Generate 30-day Sawtooth Inventory Trajectory
  const sawtooth = useMemo(() => {
    const horizon = 32;
    const pts: { day: number; level: number; rop: number; ss: number }[] = [];
    let inv = onHand;
    let arrivalDay = inTransit > 0 ? Math.max(2, Math.round(leadTimeMean * 0.4)) : -1;
    let pendingQty = inTransit;
    const batch = Math.max(moq, Math.ceil(result.adjustedDailyDemand * Math.max(10, leadTimeMean)));

    for (let d = 0; d <= horizon; d++) {
      if (d > 0) {
        if (d === arrivalDay) {
          inv += pendingQty;
          arrivalDay = -1;
          pendingQty = 0;
        }
        inv = Math.max(0, inv - result.adjustedDailyDemand);
        if (inv + pendingQty <= result.rop && arrivalDay === -1) {
          arrivalDay = d + Math.max(1, Math.round(leadTimeMean));
          pendingQty = batch;
        }
      }
      pts.push({ day: d, level: Math.round(inv), rop: result.rop, ss: result.safetyStock });
    }
    return pts;
  }, [onHand, inTransit, leadTimeMean, moq, result]);

  const maxY = Math.max(
    result.rop * 1.45,
    ...sawtooth.map((p) => p.level),
    onHand + inTransit,
    100
  );

  const resetToSku = () => {
    if (!activeSku) return;
    setDailyDemandMean(activeSku.dailyDemandMean);
    setDailyDemandStd(activeSku.dailyDemandStd);
    setTrendPct(activeSku.trendPct);
    setLeadTimeMean(activeSku.leadTimeMean);
    setLeadTimeStd(activeSku.leadTimeStd);
    setServiceLevel(activeSku.serviceLevel);
    setOnHand(activeSku.onHand);
    setInTransit(activeSku.inTransit);
    setMoq(activeSku.moq);
    setAgeDays(activeSku.ageDays);
  };

  if (!activeSku) return null;
  const st = HEALTH_LABELS[result.healthState];

  return (
    <div className="space-y-6">
      {/* SKU Selector & Reset Header */}
      <div className="bg-white border border-slate-200/90 rounded-xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex-1 min-w-[260px]">
          <label className="block text-xs text-slate-500 mb-1.5">
            选择参考 SKU 载入基准参数（可自由覆写做假设测算）
          </label>
          <select
            value={activeSku.id}
            onChange={(e) => onSelectSkuId(e.target.value)}
            className="w-full max-w-xl px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-blue-600"
          >
            {skus.map((s) => (
              <option key={s.id} value={s.id}>
                [{s.abcXyz}] {s.skuCode} · {s.name} ({s.warehouse})
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={resetToSku}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>还原 SKU 原始数据</span>
        </button>
      </div>

      {/* Main Split: Parameter Sliders Left + Sawtooth & Results Right */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Controls */}
        <div className="xl:col-span-5 bg-white border border-slate-200/90 rounded-xl p-6 space-y-5">
          <h3 className="text-base font-semibold text-slate-900">动态需求与交期参数面板</h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-slate-600">日均基础销量 D̄</span>
                <span className="font-mono font-medium tabular-nums">{dailyDemandMean} 件/天</span>
              </div>
              <input
                type="range"
                min={1}
                max={Math.max(300, activeSku.dailyDemandMean * 2)}
                step={0.5}
                value={dailyDemandMean}
                onChange={(e) => setDailyDemandMean(Number(e.target.value))}
                className="w-full accent-blue-600 cursor-pointer"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-slate-600">销量标准差 σD</span>
                <span className="font-mono font-medium tabular-nums">{dailyDemandStd} 件</span>
              </div>
              <input
                type="range"
                min={0.5}
                max={Math.max(80, activeSku.dailyDemandStd * 3)}
                step={0.5}
                value={dailyDemandStd}
                onChange={(e) => setDailyDemandStd(Number(e.target.value))}
                className="w-full accent-blue-600 cursor-pointer"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-slate-600">近期销量趋势 γ</span>
                <span className="font-mono font-medium tabular-nums">
                  {trendPct >= 0 ? `+${Math.round(trendPct * 100)}%` : `${Math.round(trendPct * 100)}%`}
                </span>
              </div>
              <input
                type="range"
                min={-0.5}
                max={0.8}
                step={0.02}
                value={trendPct}
                onChange={(e) => setTrendPct(Number(e.target.value))}
                className="w-full accent-blue-600 cursor-pointer"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-slate-600">目标服务水平 α</span>
                <span className="font-mono font-medium tabular-nums">
                  {(serviceLevel * 100).toFixed(1)}% (Z={result.zScore.toFixed(2)})
                </span>
              </div>
              <input
                type="range"
                min={0.85}
                max={0.995}
                step={0.005}
                value={serviceLevel}
                onChange={(e) => setServiceLevel(Number(e.target.value))}
                className="w-full accent-blue-600 cursor-pointer"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-slate-600">平均交货周期 L̄</span>
                <span className="font-mono font-medium tabular-nums">{leadTimeMean} 天</span>
              </div>
              <input
                type="range"
                min={2}
                max={45}
                step={1}
                value={leadTimeMean}
                onChange={(e) => setLeadTimeMean(Number(e.target.value))}
                className="w-full accent-blue-600 cursor-pointer"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-slate-600">交期波动标准差 σL</span>
                <span className="font-mono font-medium tabular-nums">{leadTimeStd} 天</span>
              </div>
              <input
                type="range"
                min={0}
                max={12}
                step={0.5}
                value={leadTimeStd}
                onChange={(e) => setLeadTimeStd(Number(e.target.value))}
                className="w-full accent-blue-600 cursor-pointer"
              />
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100 grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">现有库存</label>
              <input
                type="number"
                min={0}
                value={onHand}
                onChange={(e) => setOnHand(Math.max(0, Number(e.target.value)))}
                className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">在途库存</label>
              <input
                type="number"
                min={0}
                value={inTransit}
                onChange={(e) => setInTransit(Math.max(0, Number(e.target.value)))}
                className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">起订量 MOQ</label>
              <input
                type="number"
                min={1}
                value={moq}
                onChange={(e) => setMoq(Math.max(1, Number(e.target.value)))}
                className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">当前库龄(天)</label>
              <input
                type="number"
                min={0}
                value={ageDays}
                onChange={(e) => setAgeDays(Math.max(0, Number(e.target.value)))}
                className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          {/* 14-day sales sparkline */}
          <div className="pt-4 border-t border-slate-100">
            <div className="flex items-center justify-between text-xs text-slate-500 mb-2">
              <span>近 14 日实际销量脉冲参考</span>
              <span className="font-mono tabular-nums">CV = {result.demandCv.toFixed(2)}</span>
            </div>
            <div className="flex items-end gap-1.5 h-12">
              {activeSku.recent14dSales.map((val, idx) => {
                const maxBar = Math.max(...activeSku.recent14dSales, 1);
                return (
                  <div key={idx} className="flex-1 flex flex-col items-center gap-1 h-full justify-end">
                    <div
                      className="w-full bg-blue-600/75 rounded-t-xs transition-all"
                      style={{ height: `${Math.max(10, (val / maxBar) * 100)}%` }}
                      title={`Day -${14 - idx}: ${val} 件`}
                    />
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Outputs & Sawtooth Visualization */}
        <div className="xl:col-span-7 space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200/90 rounded-xl p-4">
              <div className="text-xs text-slate-500">动态安全库存 SS</div>
              <div className="mt-1.5 text-xl font-semibold text-slate-900 font-mono tabular-nums">
                {result.safetyStock} 件
              </div>
              <div className="mt-1 text-[11px] text-slate-400 tabular-nums">
                修正日均 {result.adjustedDailyDemand.toFixed(1)}
              </div>
            </div>

            <div className="bg-white border border-slate-200/90 rounded-xl p-4">
              <div className="text-xs text-slate-500">再订货点 ROP</div>
              <div className="mt-1.5 text-xl font-semibold text-blue-700 font-mono tabular-nums">
                {result.rop} 件
              </div>
              <div className="mt-1 text-[11px] text-slate-400 tabular-nums">
                当前可用 {result.inventoryPosition}
              </div>
            </div>

            <div className="bg-white border border-slate-200/90 rounded-xl p-4">
              <div className="text-xs text-slate-500">建议本次采购</div>
              <div className="mt-1.5 text-xl font-semibold text-slate-900 font-mono tabular-nums">
                {result.suggestedOrderQty} 件
              </div>
              <div className="mt-1 text-[11px] text-slate-400 tabular-nums">
                约 ¥{Math.round(result.suggestedOrderQty * activeSku.unitCost).toLocaleString()}
              </div>
            </div>

            <div className="bg-white border border-slate-200/90 rounded-xl p-4">
              <div className="text-xs text-slate-500">状态 · 可售天数</div>
              <div className={`mt-1.5 text-lg font-semibold ${st.colorClass}`}>
                {st.short}
              </div>
              <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
                DOS {result.daysOfSupply.toFixed(1)} 天 · 分数 {result.healthScore}
              </div>
            </div>
          </div>

          {/* Sawtooth Trajectory Chart */}
          <div className="bg-white border border-slate-200/90 rounded-xl p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  未来 32 日库存锯齿演进与 ROP 触发预览
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  当可用库存（现货+在途）跌破蓝色 ROP 阈值线即刻触发采购单，安全库存带阻尼吸收交期波动
                </p>
              </div>
              <div className="flex items-center gap-4 text-[11px] text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-0.5 bg-slate-900 inline-block" /> 预计现货水位
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-0.5 border-t-2 border-dashed border-blue-600 inline-block" /> ROP 补货线
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-2 bg-amber-500/20 border border-amber-500/40 inline-block" /> 安全库存带
                </span>
              </div>
            </div>

            <svg viewBox="0 0 640 250" className="w-full h-auto overflow-visible">
              {/* Axes */}
              <line x1="48" y1="20" x2="48" y2="210" stroke="#CBD5E1" strokeWidth="1" />
              <line x1="48" y1="210" x2="620" y2="210" stroke="#CBD5E1" strokeWidth="1" />

              {/* Safety stock shaded zone */}
              {(() => {
                const ssY = 210 - (result.safetyStock / maxY) * 180;
                const ropY = 210 - (result.rop / maxY) * 180;
                return (
                  <>
                    <rect
                      x="48"
                      y={ssY}
                      width="572"
                      height={Math.max(0, 210 - ssY)}
                      fill="#F59E0B"
                      fillOpacity="0.12"
                    />
                    <line
                      x1="48"
                      y1={ssY}
                      x2="620"
                      y2={ssY}
                      stroke="#D97706"
                      strokeWidth="1"
                      strokeDasharray="3 3"
                    />
                    <text x="54" y={ssY - 4} className="fill-amber-700 text-[10px] font-mono">
                      安全库存 SS = {result.safetyStock}
                    </text>

                    <line
                      x1="48"
                      y1={ropY}
                      x2="620"
                      y2={ropY}
                      stroke="#2563EB"
                      strokeWidth="1.5"
                      strokeDasharray="5 4"
                    />
                    <text x="615" y={ropY - 5} textAnchor="end" className="fill-blue-700 text-[10px] font-mono">
                      再订货点 ROP = {result.rop}
                    </text>
                  </>
                );
              })()}

              {/* Inventory curve */}
              <polyline
                fill="none"
                stroke="#0F172A"
                strokeWidth="2.2"
                points={sawtooth
                  .map((p, idx) => {
                    const x = 48 + (idx / 32) * 568;
                    const y = 210 - (p.level / maxY) * 180;
                    return `${x},${y}`;
                  })
                  .join(' ')}
              />

              {/* X-axis ticks */}
              {[0, 8, 16, 24, 32].map((d) => {
                const x = 48 + (d / 32) * 568;
                return (
                  <g key={d}>
                    <line x1={x} y1="210" x2={x} y2="215" stroke="#94A3B8" />
                    <text x={x} y="228" textAnchor="middle" className="fill-slate-500 text-[10px] font-mono">
                      D+{d}
                    </text>
                  </g>
                );
              })}

              {/* Y-axis ticks */}
              {[0, 0.5, 1].map((frac) => {
                const y = 210 - frac * 180;
                const labelVal = Math.round(maxY * frac);
                return (
                  <text key={frac} x="42" y={y + 3} textAnchor="end" className="fill-slate-400 text-[10px] font-mono">
                    {labelVal}
                  </text>
                );
              })}
            </svg>
          </div>
        </div>
      </div>
    </div>
  );
};
