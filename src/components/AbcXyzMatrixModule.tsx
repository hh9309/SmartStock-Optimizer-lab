import React, { useMemo, useState } from 'react';
import { SlidersHorizontal, ArrowUpRight } from 'lucide-react';
import type {
  AbcClass,
  AbcXyzTag,
  AnalyzedSku,
  ClassificationThresholds,
  ModuleId,
  XyzClass,
} from '../types/inventory';
import { HEALTH_LABELS } from '../engine/inventoryMath';

interface AbcXyzMatrixModuleProps {
  skus: AnalyzedSku[];
  thresholds: ClassificationThresholds;
  onChangeThresholds: (next: ClassificationThresholds) => void;
  onSelectSkuForModule: (skuId: string, targetModule: ModuleId) => void;
}

const MATRIX_POLICIES: Record<AbcXyzTag, { title: string; policy: string }> = {
  AX: { title: '核心现金牛', policy: 'JIT 高频自动补货 · 98% 服务水平 · 严防断货' },
  AY: { title: '高值季节品', policy: '趋势修正动态 ROP · 提前锁产 · 紧盯波动' },
  AZ: { title: '高值波动款', policy: '小批量多频次 · 严控安全库存上限防积压' },
  BX: { title: '中值稳态品', policy: '标准动态 ROP 周期补货 · 自动化监控' },
  BY: { title: '中值波动品', policy: '设定上下限预警 · 促销期临时拉高 SS' },
  BZ: { title: '中值长尾波动', policy: '缩短备货天数 · 优先跨仓调拨平衡' },
  CX: { title: '低值高频消耗', policy: '大批量低频采购 · 降低采购履约人工成本' },
  CY: { title: '低值常规品', policy: '简化定期盘点补货 · 控制 MOQ 占比' },
  CZ: { title: '极高风险长尾', policy: '按单采购或逐步淘汰 · 严禁超期备货' },
};

export const AbcXyzMatrixModule: React.FC<AbcXyzMatrixModuleProps> = ({
  skus,
  thresholds,
  onChangeThresholds,
  onSelectSkuForModule,
}) => {
  const [selectedCell, setSelectedCell] = useState<AbcXyzTag | 'ALL'>('ALL');
  const [hoveredSkuId, setHoveredSkuId] = useState<string | null>(null);

  const matrixStats = useMemo(() => {
    const abcRows: AbcClass[] = ['A', 'B', 'C'];
    const xyzCols: XyzClass[] = ['X', 'Y', 'Z'];
    return abcRows.map((abc) =>
      xyzCols.map((xyz) => {
        const tag: AbcXyzTag = `${abc}${xyz}`;
        const items = skus.filter((s) => s.abcXyz === tag);
        const value = items.reduce((sum, s) => sum + s.inventoryValue, 0);
        const annualRev = items.reduce((sum, s) => sum + s.annualRevenue, 0);
        return { tag, abc, xyz, items, value, annualRev };
      })
    );
  }, [skus]);

  const paretoSorted = useMemo(() => {
    return [...skus].sort((a, b) => b.annualRevenue - a.annualRevenue);
  }, [skus]);

  const filteredList = useMemo(() => {
    if (selectedCell === 'ALL') return paretoSorted;
    return paretoSorted.filter((s) => s.abcXyz === selectedCell);
  }, [paretoSorted, selectedCell]);

  // Scatter plot scale calculations
  const maxRev = Math.max(...skus.map((s) => s.annualRevenue), 10000);
  const maxCv = Math.max(0.95, ...skus.map((s) => s.demandCv * 1.15));

  return (
    <div className="space-y-6">
      {/* Threshold Sliders Bar */}
      <div className="bg-white border border-slate-200/90 rounded-xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              ABC-XYZ 分类边界动态校准
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              ABC 按年化销售额累计占比划分，XYZ 按日需求变异系数 CV = σD / D̄ 实时重算九宫格归属
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>拖动滑块即刻重分类</span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          <div>
            <div className="flex justify-between text-xs mb-1.5">
              <span className="text-slate-600">A 类累计销售阈值</span>
              <span className="font-mono font-medium text-slate-900 tabular-nums">
                {thresholds.abcACutoff}%
              </span>
            </div>
            <input
              type="range"
              min={60}
              max={88}
              step={1}
              value={thresholds.abcACutoff}
              onChange={(e) =>
                onChangeThresholds({
                  ...thresholds,
                  abcACutoff: Math.min(Number(e.target.value), thresholds.abcBCutoff - 5),
                })
              }
              className="w-full accent-blue-600 cursor-pointer"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs mb-1.5">
              <span className="text-slate-600">B 类累计销售上限</span>
              <span className="font-mono font-medium text-slate-900 tabular-nums">
                {thresholds.abcBCutoff}%
              </span>
            </div>
            <input
              type="range"
              min={85}
              max={98}
              step={1}
              value={thresholds.abcBCutoff}
              onChange={(e) =>
                onChangeThresholds({
                  ...thresholds,
                  abcBCutoff: Math.max(Number(e.target.value), thresholds.abcACutoff + 5),
                })
              }
              className="w-full accent-blue-600 cursor-pointer"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs mb-1.5">
              <span className="text-slate-600">X 类稳定波动上限 (CV)</span>
              <span className="font-mono font-medium text-slate-900 tabular-nums">
                {thresholds.xyzXCutoff.toFixed(2)}
              </span>
            </div>
            <input
              type="range"
              min={0.12}
              max={0.40}
              step={0.01}
              value={thresholds.xyzXCutoff}
              onChange={(e) =>
                onChangeThresholds({
                  ...thresholds,
                  xyzXCutoff: Math.min(Number(e.target.value), thresholds.xyzYCutoff - 0.1),
                })
              }
              className="w-full accent-blue-600 cursor-pointer"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs mb-1.5">
              <span className="text-slate-600">Y 类季节波动上限 (CV)</span>
              <span className="font-mono font-medium text-slate-900 tabular-nums">
                {thresholds.xyzYCutoff.toFixed(2)}
              </span>
            </div>
            <input
              type="range"
              min={0.35}
              max={0.85}
              step={0.01}
              value={thresholds.xyzYCutoff}
              onChange={(e) =>
                onChangeThresholds({
                  ...thresholds,
                  xyzYCutoff: Math.max(Number(e.target.value), thresholds.xyzXCutoff + 0.1),
                })
              }
              className="w-full accent-blue-600 cursor-pointer"
            />
          </div>
        </div>
      </div>

      {/* 3x3 Interactive Matrix + Dual Visualizations */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* 3x3 Nine-Grid Matrix */}
        <div className="xl:col-span-7 bg-white border border-slate-200/90 rounded-xl p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900">ABC-XYZ 九宫格战略矩阵</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                点击任意象限筛选对应 SKU 及其专属补货策略
              </p>
            </div>
            {selectedCell !== 'ALL' && (
              <button
                type="button"
                onClick={() => setSelectedCell('ALL')}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
              >
                显示全部象限
              </button>
            )}
          </div>

          <div className="grid grid-cols-[44px_1fr_1fr_1fr] gap-2.5 text-xs">
            <div />
            <div className="text-center font-medium text-slate-600 py-1">
              X · 稳定 (CV ≤ {thresholds.xyzXCutoff.toFixed(2)})
            </div>
            <div className="text-center font-medium text-slate-600 py-1">
              Y · 季节波动
            </div>
            <div className="text-center font-medium text-slate-600 py-1">
              Z · 剧烈波动 (CV &gt; {thresholds.xyzYCutoff.toFixed(2)})
            </div>

            {matrixStats.map((row, rIdx) => {
              const rowLabel = ['A · 高价值', 'B · 中价值', 'C · 长尾'][rIdx];
              return (
                <React.Fragment key={rIdx}>
                  <div className="flex items-center justify-center font-medium text-slate-600 text-[11px] text-center leading-tight">
                    {rowLabel}
                  </div>
                  {row.map((cell) => {
                    const isSelected = selectedCell === cell.tag;
                    const meta = MATRIX_POLICIES[cell.tag];
                    const toneBg =
                      cell.tag === 'AX'
                        ? 'bg-emerald-50/70 hover:bg-emerald-50'
                        : cell.tag === 'CZ' || cell.tag === 'BZ'
                        ? 'bg-amber-50/60 hover:bg-amber-50'
                        : 'bg-slate-50/80 hover:bg-slate-100/80';

                    return (
                      <button
                        key={cell.tag}
                        type="button"
                        onClick={() =>
                          setSelectedCell(isSelected ? 'ALL' : cell.tag)
                        }
                        className={`text-left p-3.5 rounded-lg border transition-all cursor-pointer flex flex-col justify-between min-h-[116px] ${toneBg} ${
                          isSelected
                            ? 'border-blue-600 ring-2 ring-blue-600/20'
                            : 'border-slate-200/80'
                        }`}
                      >
                        <div className="flex items-center justify-between w-full">
                          <span className="font-mono font-semibold text-sm text-slate-900">
                            {cell.tag}
                          </span>
                          <span className="font-mono text-xs text-slate-500 tabular-nums">
                            {cell.items.length} SKU
                          </span>
                        </div>
                        <div className="mt-2">
                          <div className="font-medium text-slate-800">{meta.title}</div>
                          <div className="text-[11px] text-slate-500 mt-0.5 line-clamp-2 leading-relaxed">
                            {meta.policy}
                          </div>
                        </div>
                        <div className="mt-2 pt-2 border-t border-slate-200/60 text-[11px] text-slate-600 tabular-nums">
                          库存 ¥{Math.round(cell.value).toLocaleString()}
                        </div>
                      </button>
                    );
                  })}
                </React.Fragment>
              );
            })}
          </div>
        </div>

        {/* Scatter Bubble Plot + Pareto Curve */}
        <div className="xl:col-span-5 space-y-6">
          {/* CV vs Revenue Bubble Scatter */}
          <div className="bg-white border border-slate-200/90 rounded-xl p-6">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  需求变异系数 (CV) vs 年化销售气泡图
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  气泡面积代表当前库存占用货值
                </p>
              </div>
            </div>

            <div className="relative">
              <svg viewBox="0 0 420 220" className="w-full h-auto overflow-visible">
                {/* Grid & Threshold Lines */}
                <line x1="45" y1="20" x2="45" y2="185" stroke="#CBD5E1" strokeWidth="1" />
                <line x1="45" y1="185" x2="400" y2="185" stroke="#CBD5E1" strokeWidth="1" />

                {/* XYZ Vertical Cutoffs */}
                {[thresholds.xyzXCutoff, thresholds.xyzYCutoff].map((cvVal, idx) => {
                  const x = 45 + (cvVal / maxCv) * 345;
                  return (
                    <g key={idx}>
                      <line
                        x1={x}
                        y1="20"
                        x2={x}
                        y2="185"
                        stroke="#94A3B8"
                        strokeWidth="1"
                        strokeDasharray="4 4"
                      />
                      <text
                        x={x}
                        y="14"
                        textAnchor="middle"
                        className="fill-slate-400 text-[9px] font-mono"
                      >
                        {idx === 0 ? `X/Y ${cvVal.toFixed(2)}` : `Y/Z ${cvVal.toFixed(2)}`}
                      </text>
                    </g>
                  );
                })}

                {/* Axis labels */}
                <text x="220" y="208" textAnchor="middle" className="fill-slate-500 text-[10px]">
                  需求变异系数 CV (向右波动加剧)
                </text>
                <text
                  x="14"
                  y="105"
                  textAnchor="middle"
                  transform="rotate(-90 14 105)"
                  className="fill-slate-500 text-[10px]"
                >
                  年化销售额
                </text>

                {/* Bubbles */}
                {skus.map((sku) => {
                  const cx = 48 + Math.min(0.98, sku.demandCv / maxCv) * 340;
                  const cy = 180 - Math.min(1, sku.annualRevenue / maxRev) * 148;
                  const r = Math.max(5, Math.min(18, Math.sqrt(sku.inventoryValue / 1400)));
                  const fill =
                    sku.healthState === 'stockout' || sku.healthState === 'aging90'
                      ? '#DC2626'
                      : sku.healthState === 'warning' || sku.healthState === 'aging60'
                      ? '#D97706'
                      : '#2563EB';
                  const isHovered = hoveredSkuId === sku.id;
                  return (
                    <g
                      key={sku.id}
                      onMouseEnter={() => setHoveredSkuId(sku.id)}
                      onMouseLeave={() => setHoveredSkuId(null)}
                      onClick={() => onSelectSkuForModule(sku.id, 'rop-calc')}
                      className="cursor-pointer"
                    >
                      <circle
                        cx={cx}
                        cy={cy}
                        r={isHovered ? r + 2 : r}
                        fill={fill}
                        fillOpacity={isHovered ? 0.85 : 0.45}
                        stroke={fill}
                        strokeWidth={isHovered ? 2 : 1.2}
                      />
                    </g>
                  );
                })}
              </svg>
              {hoveredSkuId && (
                <div className="mt-2 px-3 py-2 bg-slate-900 text-white rounded-lg text-xs flex items-center justify-between">
                  {(() => {
                    const item = skus.find((s) => s.id === hoveredSkuId);
                    if (!item) return null;
                    return (
                      <>
                        <span className="truncate font-medium">
                          {item.skuCode} · {item.name}
                        </span>
                        <span className="font-mono tabular-nums shrink-0 ml-3">
                          {item.abcXyz} · CV {item.demandCv.toFixed(2)}
                        </span>
                      </>
                    );
                  })()}
                </div>
              )}
            </div>
          </div>

          {/* Pareto Cumulative Contribution */}
          <div className="bg-white border border-slate-200/90 rounded-xl p-6">
            <h3 className="text-sm font-semibold text-slate-900">帕累托累计销售贡献曲线</h3>
            <p className="text-xs text-slate-500 mt-0.5 mb-3">
              验证二八法则：头部 A 类单品贡献约 {thresholds.abcACutoff}% 营收
            </p>
            <svg viewBox="0 0 400 130" className="w-full h-auto overflow-visible">
              <line x1="35" y1="15" x2="35" y2="105" stroke="#CBD5E1" strokeWidth="1" />
              <line x1="35" y1="105" x2="385" y2="105" stroke="#CBD5E1" strokeWidth="1" />
              {/* A cutoff horizontal */}
              <line
                x1="35"
                y1={105 - (thresholds.abcACutoff / 100) * 85}
                x2="385"
                y2={105 - (thresholds.abcACutoff / 100) * 85}
                stroke="#94A3B8"
                strokeDasharray="3 3"
              />
              <text
                x="382"
                y={102 - (thresholds.abcACutoff / 100) * 85}
                textAnchor="end"
                className="fill-slate-400 text-[9px] font-mono"
              >
                A类线 {thresholds.abcACutoff}%
              </text>

              {paretoSorted.length > 0 && (
                <>
                  {/* Bars */}
                  {paretoSorted.map((sku, idx) => {
                    const barW = Math.max(8, 330 / paretoSorted.length - 6);
                    const x = 42 + idx * (335 / paretoSorted.length);
                    const h = (sku.revenueSharePct / 100) * 85 * 1.4;
                    const clampedH = Math.min(82, Math.max(3, h));
                    return (
                      <rect
                        key={sku.id}
                        x={x}
                        y={105 - clampedH}
                        width={barW}
                        height={clampedH}
                        rx="2"
                        fill={
                          sku.abc === 'A'
                            ? '#2563EB'
                            : sku.abc === 'B'
                            ? '#64748B'
                            : '#CBD5E1'
                        }
                      />
                    );
                  })}
                  {/* Cumulative Line */}
                  <polyline
                    fill="none"
                    stroke="#0F172A"
                    strokeWidth="2"
                    points={paretoSorted
                      .map((sku, idx) => {
                        const x =
                          42 +
                          idx * (335 / paretoSorted.length) +
                          Math.max(8, 330 / paretoSorted.length - 6) / 2;
                        const y = 105 - (sku.cumulativeRevenuePct / 100) * 85;
                        return `${x},${y}`;
                      })
                      .join(' ')}
                  />
                </>
              )}
            </svg>
          </div>
        </div>
      </div>

      {/* Detailed Classified Table */}
      <div className="bg-white border border-slate-200/90 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              {selectedCell === 'ALL'
                ? `全部 SKU 分级明细 (${filteredList.length})`
                : `${selectedCell} 象限明细 (${filteredList.length}) · ${MATRIX_POLICIES[selectedCell].policy}`}
            </h3>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200/80 bg-slate-50/70 text-[11px] font-medium text-slate-500">
                <th className="py-3 pl-6 pr-3">SKU / 商品</th>
                <th className="py-3 px-3 text-center">ABC-XYZ</th>
                <th className="py-3 px-3 text-right">年化贡献占比</th>
                <th className="py-3 px-3 text-right">累计占比</th>
                <th className="py-3 px-3 text-right">变异系数 CV</th>
                <th className="py-3 px-3">健康状态</th>
                <th className="py-3 pl-3 pr-6 text-right">策略测算</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredList.map((sku) => {
                const st = HEALTH_LABELS[sku.healthState];
                return (
                  <tr key={sku.id} className="hover:bg-slate-50/70">
                    <td className="py-3 pl-6 pr-3">
                      <div className="font-medium text-slate-900">{sku.name}</div>
                      <div className="text-[11px] text-slate-400 font-mono">
                        {sku.skuCode} · {sku.warehouse}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-center font-mono font-semibold text-slate-900">
                      {sku.abcXyz}
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums text-slate-800">
                      {sku.revenueSharePct.toFixed(1)}%
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums text-slate-500">
                      {sku.cumulativeRevenuePct.toFixed(1)}%
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-800">
                      {sku.demandCv.toFixed(2)}
                    </td>
                    <td className="py-3 px-3">
                      <span className={`font-medium ${st.colorClass}`}>{st.short}</span>
                    </td>
                    <td className="py-3 pl-3 pr-6 text-right">
                      <button
                        type="button"
                        onClick={() => onSelectSkuForModule(sku.id, 'rop-calc')}
                        className="inline-flex items-center gap-1 text-blue-600 hover:text-blue-800 font-medium cursor-pointer"
                      >
                        <span>调参补货</span>
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
