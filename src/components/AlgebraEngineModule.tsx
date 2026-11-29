import React, { useMemo, useState } from 'react';
import { normalQuantile } from '../engine/inventoryMath';

export const AlgebraEngineModule: React.FC = () => {
  const [servicePct, setServicePct] = useState(96);
  const [demandMean, setDemandMean] = useState(40);
  const [demandStd, setDemandStd] = useState(9);
  const [leadMean, setLeadMean] = useState(14);
  const [leadStd, setLeadStd] = useState(3);
  const [unitCost, setUnitCost] = useState(80);

  const calc = useMemo(() => {
    const alpha = servicePct / 100;
    const z = normalQuantile(alpha);
    const demandTerm = leadMean * Math.pow(demandStd, 2);
    const leadTerm = Math.pow(demandMean, 2) * Math.pow(leadStd, 2);
    const combinedSigma = Math.sqrt(demandTerm + leadTerm);
    const ss = Math.ceil(z * combinedSigma);
    const rop = Math.ceil(demandMean * leadMean + ss);
    const demandSharePct =
      demandTerm + leadTerm > 0 ? (demandTerm / (demandTerm + leadTerm)) * 100 : 50;
    const leadSharePct = 100 - demandSharePct;
    const ssCapital = ss * unitCost;
    return { z, combinedSigma, ss, rop, demandSharePct, leadSharePct, ssCapital };
  }, [servicePct, demandMean, demandStd, leadMean, leadStd, unitCost]);

  // Normal distribution curve points (-3.5 to +3.5)
  const curveData = useMemo(() => {
    const pts: { z: number; pdf: number; x: number; y: number }[] = [];
    const steps = 70;
    for (let i = 0; i <= steps; i++) {
      const zv = -3.4 + (i / steps) * 6.8;
      const pdf = Math.exp(-0.5 * zv * zv) / Math.sqrt(2 * Math.PI);
      const x = 40 + (i / steps) * 520;
      const y = 175 - (pdf / 0.42) * 140;
      pts.push({ z: zv, pdf, x, y });
    }
    const zThresholdX = 40 + ((calc.z + 3.4) / 6.8) * 520;
    const shadedAccept = pts.filter((p) => p.z <= calc.z);
    const shadedTail = pts.filter((p) => p.z >= calc.z);
    return { pts, zThresholdX, shadedAccept, shadedTail };
  }, [calc.z]);

  return (
    <div className="space-y-6">
      {/* Algebraic Model Equations */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="bg-white border border-slate-200/90 rounded-xl p-6">
          <div className="text-xs text-slate-500">01. 动态再订货点方程</div>
          <div className="mt-2.5 font-mono text-base font-semibold text-slate-900 bg-slate-50 border border-slate-200/70 rounded-lg px-3.5 py-2.5">
            ROP = D̄_adj × L̄ + SS
          </div>
          <p className="mt-3 text-xs text-slate-600 leading-relaxed">
            融合趋势修正后的预期交期消耗 <span className="font-mono">D̄_adj × L̄</span> 与动态安全库存缓冲 <span className="font-mono">SS</span>，确保在途补货到达前不断货。
          </p>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-xl p-6">
          <div className="text-xs text-slate-500">02. 需求与交期联合方差安全库存</div>
          <div className="mt-2.5 font-mono text-sm font-semibold text-slate-900 bg-slate-50 border border-slate-200/70 rounded-lg px-3.5 py-2.5">
            SS = Z_α · √(L̄·σ_D² + D̄²·σ_L²)
          </div>
          <p className="mt-3 text-xs text-slate-600 leading-relaxed">
            摒弃静态固定天数经验，显式耦合销量标准差 <span className="font-mono">σ_D</span> 与供应商交期波动 <span className="font-mono">σ_L</span> 的平方叠加效应。
          </p>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-xl p-6">
          <div className="text-xs text-slate-500">03. 库存健康度综合评分函数</div>
          <div className="mt-2.5 font-mono text-sm font-semibold text-slate-900 bg-slate-50 border border-slate-200/70 rounded-lg px-3.5 py-2.5">
            H = 96 − P_stockout − P_aging − P_cv
          </div>
          <p className="mt-3 text-xs text-slate-600 leading-relaxed">
            由断货穿底惩罚 (<span className="font-mono">DOS &lt; L̄</span>)、库龄沉淀惩罚 (<span className="font-mono">60/90天+</span>) 与波动拖累项联合映射至 0–100 分。
          </p>
        </div>
      </div>

      {/* Interactive Normal Distribution & Variance Decomposition Lab */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-5 bg-white border border-slate-200/90 rounded-xl p-6 space-y-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              正态分布服务水平与方差分解实验台
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              拖动参数观察服务水平 α 逼近 99% 时安全库存资金的非线性攀升
            </p>
          </div>

          <div className="space-y-4 pt-2">
            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-slate-700 font-medium">目标现货满足率 (服务水平 α)</span>
                <span className="font-mono font-semibold text-blue-700 tabular-nums">
                  {servicePct}% (Z = {calc.z.toFixed(2)})
                </span>
              </div>
              <input
                type="range"
                min={80}
                max={99.5}
                step={0.5}
                value={servicePct}
                onChange={(e) => setServicePct(Number(e.target.value))}
                className="w-full accent-blue-600 cursor-pointer"
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-slate-600">日均销量 D̄</span>
                  <span className="font-mono tabular-nums">{demandMean}</span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={120}
                  value={demandMean}
                  onChange={(e) => setDemandMean(Number(e.target.value))}
                  className="w-full accent-blue-600 cursor-pointer"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-slate-600">需求标准差 σ_D</span>
                  <span className="font-mono tabular-nums">{demandStd}</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={40}
                  value={demandStd}
                  onChange={(e) => setDemandStd(Number(e.target.value))}
                  className="w-full accent-blue-600 cursor-pointer"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-slate-600">平均交期 L̄ (天)</span>
                  <span className="font-mono tabular-nums">{leadMean}</span>
                </div>
                <input
                  type="range"
                  min={3}
                  max={35}
                  value={leadMean}
                  onChange={(e) => setLeadMean(Number(e.target.value))}
                  className="w-full accent-blue-600 cursor-pointer"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-slate-600">交期标准差 σ_L</span>
                  <span className="font-mono tabular-nums">{leadStd}</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={10}
                  step={0.5}
                  value={leadStd}
                  onChange={(e) => setLeadStd(Number(e.target.value))}
                  className="w-full accent-blue-600 cursor-pointer"
                />
              </div>
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-slate-600">单件采购成本 (测算安全库存占资)</span>
                <span className="font-mono tabular-nums">¥{unitCost}</span>
              </div>
              <input
                type="range"
                min={10}
                max={500}
                step={10}
                value={unitCost}
                onChange={(e) => setUnitCost(Number(e.target.value))}
                className="w-full accent-blue-600 cursor-pointer"
              />
            </div>
          </div>

          {/* Variance Contribution Decomposition Bar */}
          <div className="pt-4 border-t border-slate-100">
            <div className="flex justify-between text-xs text-slate-600 mb-2">
              <span>安全库存总方差归因拆解</span>
              <span className="font-mono tabular-nums">
                需求端 {calc.demandSharePct.toFixed(0)}% vs 交期端 {calc.leadSharePct.toFixed(0)}%
              </span>
            </div>
            <div className="h-3 w-full rounded-full overflow-hidden flex bg-slate-100">
              <div
                style={{ width: `${calc.demandSharePct}%` }}
                className="bg-blue-600 h-full transition-all duration-200"
              />
              <div
                style={{ width: `${calc.leadSharePct}%` }}
                className="bg-amber-500 h-full transition-all duration-200"
              />
            </div>
            <div className="mt-2 flex justify-between text-[11px] text-slate-500">
              <span>蓝色：销量波动贡献 L̄·σ_D²</span>
              <span>琥珀：供应商交期不稳贡献 D̄²·σ_L²</span>
            </div>
          </div>
        </div>

        {/* Bell Curve Visualization */}
        <div className="xl:col-span-7 bg-white border border-slate-200/90 rounded-xl p-6 flex flex-col justify-between">
          <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                交期内总需求概率分布与断货尾风险图谱
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                蓝色区域为服务水平 α ({servicePct}%) 覆盖能力，右侧红色尾部为容许断货概率 (1 − α = {(100 - servicePct).toFixed(1)}%)
              </p>
            </div>
          </div>

          <svg viewBox="0 0 600 220" className="w-full h-auto overflow-visible">
            {/* Accepted area */}
            <polygon
              fill="#2563EB"
              fillOpacity="0.16"
              points={`40,175 ${curveData.shadedAccept
                .map((p) => `${p.x},${p.y}`)
                .join(' ')} ${curveData.zThresholdX},175`}
            />
            {/* Stockout tail area */}
            {curveData.shadedTail.length > 0 && (
              <polygon
                fill="#DC2626"
                fillOpacity="0.28"
                points={`${curveData.zThresholdX},175 ${curveData.shadedTail
                  .map((p) => `${p.x},${p.y}`)
                  .join(' ')} 560,175`}
              />
            )}

            {/* Baseline */}
            <line x1="30" y1="175" x2="570" y2="175" stroke="#CBD5E1" strokeWidth="1" />

            {/* Mean line */}
            <line
              x1="300"
              y1="30"
              x2="300"
              y2="175"
              stroke="#94A3B8"
              strokeWidth="1"
              strokeDasharray="3 3"
            />
            <text x="300" y="192" textAnchor="middle" className="fill-slate-600 text-[10px] font-mono">
              交期均值 D̄·L̄ = {demandMean * leadMean} 件
            </text>

            {/* ROP Cutoff Line */}
            <line
              x1={curveData.zThresholdX}
              y1="25"
              x2={curveData.zThresholdX}
              y2="175"
              stroke="#1D4ED8"
              strokeWidth="2"
            />
            <text
              x={curveData.zThresholdX}
              y="18"
              textAnchor="middle"
              className="fill-blue-700 text-[11px] font-mono font-semibold"
            >
              ROP = {calc.rop} 件 (Z={calc.z.toFixed(2)})
            </text>

            {/* Bell Curve Stroke */}
            <polyline
              fill="none"
              stroke="#0F172A"
              strokeWidth="2"
              points={curveData.pts.map((p) => `${p.x},${p.y}`).join(' ')}
            />

            {/* SS bracket */}
            <line
              x1="300"
              y1="205"
              x2={curveData.zThresholdX}
              y2="205"
              stroke="#2563EB"
              strokeWidth="2"
            />
            <text
              x={(300 + curveData.zThresholdX) / 2}
              y="218"
              textAnchor="middle"
              className="fill-blue-700 text-[10px] font-mono font-medium"
            >
              安全缓冲 SS = +{calc.ss} 件
            </text>
          </svg>

          <div className="grid grid-cols-3 gap-4 pt-4 border-t border-slate-100 text-xs tabular-nums">
            <div>
              <div className="text-slate-500">动态安全库存 SS</div>
              <div className="mt-1 text-lg font-semibold text-slate-900 font-mono">{calc.ss} 件</div>
            </div>
            <div>
              <div className="text-slate-500">触发再订货点 ROP</div>
              <div className="mt-1 text-lg font-semibold text-blue-700 font-mono">{calc.rop} 件</div>
            </div>
            <div>
              <div className="text-slate-500">安全库存资金占用</div>
              <div className="mt-1 text-lg font-semibold text-slate-900 font-mono">
                ¥{calc.ssCapital.toLocaleString()}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
