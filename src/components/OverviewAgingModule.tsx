import React, { useMemo, useState } from 'react';
import { ArrowUpRight, AlertTriangle, PackageCheck, TrendingDown, Layers } from 'lucide-react';
import type { AnalyzedSku, ModuleId } from '../types/inventory';
import { HEALTH_LABELS } from '../engine/inventoryMath';

interface OverviewAgingModuleProps {
  skus: AnalyzedSku[];
  caseTitle: string;
  onSelectSkuForModule: (skuId: string, targetModule: ModuleId) => void;
  onQuickHealthFilter: (health: 'ALL' | 'RISK' | 'AGING' | 'HEALTHY') => void;
}

export const OverviewAgingModule: React.FC<OverviewAgingModuleProps> = ({
  skus,
  caseTitle,
  onSelectSkuForModule,
  onQuickHealthFilter,
}) => {
  const [activeTab, setActiveTab] = useState<'aging' | 'replenish'>('aging');
  const [hoveredBucket, setHoveredBucket] = useState<string | null>(null);

  const metrics = useMemo(() => {
    const totalValue = skus.reduce((s, k) => s + k.inventoryValue, 0);
    const avgHealth =
      skus.length > 0
        ? Math.round(skus.reduce((s, k) => s + k.healthScore, 0) / skus.length)
        : 0;
    const stockoutSkus = skus.filter(
      (k) => k.healthState === 'stockout' || k.healthState === 'warning'
    );
    const agedSkus = skus.filter((k) => k.ageDays >= 60);
    const agedCapital = agedSkus.reduce((s, k) => s + k.inventoryValue, 0);
    const monthlyCapitalCost = agedSkus.reduce((s, k) => s + k.monthlyHoldingCost, 0);
    const potentialStockoutLoss = stockoutSkus.reduce(
      (s, k) => s + k.adjustedDailyDemand * Math.max(2, k.leadTimeMean * 0.35) * k.unitPrice,
      0
    );

    const ageBuckets = [
      {
        key: '0-30',
        label: '0–30 天 · 健康周转期',
        short: '0–30天',
        color: '#16A34A',
        bg: 'bg-emerald-500',
        items: skus.filter((k) => k.ageDays <= 30),
      },
      {
        key: '31-60',
        label: '31–60 天 · 常态观察期',
        short: '31–60天',
        color: '#2563EB',
        bg: 'bg-blue-600',
        items: skus.filter((k) => k.ageDays > 30 && k.ageDays <= 60),
      },
      {
        key: '61-90',
        label: '61–90 天 · 轻度呆滞预警',
        short: '61–90天',
        color: '#D97706',
        bg: 'bg-amber-500',
        items: skus.filter((k) => k.ageDays > 60 && k.ageDays <= 90),
      },
      {
        key: '90+',
        label: '90 天+ · 重度沉淀呆滞',
        short: '90天+',
        color: '#DC2626',
        bg: 'bg-red-600',
        items: skus.filter((k) => k.ageDays > 90),
      },
    ].map((b) => ({
      ...b,
      value: b.items.reduce((s, k) => s + k.inventoryValue, 0),
      count: b.items.length,
    }));

    // Warehouse breakdown for donut chart
    const whMap = new Map<string, number>();
    for (const k of skus) {
      whMap.set(k.warehouse, (whMap.get(k.warehouse) || 0) + k.inventoryValue);
    }
    const palette = ['#2563EB', '#0EA5E9', '#64748B', '#D97706', '#16A34A'];
    const warehouses = Array.from(whMap.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([name, value], idx) => ({
        name,
        value,
        pct: totalValue > 0 ? (value / totalValue) * 100 : 0,
        color: palette[idx % palette.length],
      }));

    return {
      totalValue,
      avgHealth,
      stockoutSkus,
      agedSkus,
      agedCapital,
      monthlyCapitalCost,
      potentialStockoutLoss,
      ageBuckets,
      warehouses,
    };
  }, [skus]);

  const sortedAged = useMemo(
    () =>
      [...skus]
        .filter((k) => k.ageDays >= 30 || k.healthState === 'aging60' || k.healthState === 'aging90')
        .sort((a, b) => b.ageDays - a.ageDays),
    [skus]
  );

  const sortedReplenish = useMemo(
    () =>
      [...skus]
        .sort((a, b) => {
          const priority = (s: AnalyzedSku) =>
            s.healthState === 'stockout' ? 0 : s.healthState === 'warning' ? 1 : 2;
          return priority(a) - priority(b) || a.daysOfSupply - b.daysOfSupply;
        }),
    [skus]
  );

  if (skus.length === 0) {
    return (
      <div className="bg-white border border-slate-200/90 rounded-xl p-12 text-center">
        <Layers className="w-8 h-8 text-slate-400 mx-auto mb-3" />
        <h3 className="text-base font-semibold text-slate-900">当前筛选切片下暂无匹配 SKU</h3>
        <p className="text-sm text-slate-500 mt-1 mb-5">
          请放宽上方仓库、ABC-XYZ 或健康状态切片条件，以恢复全量诊断视图。
        </p>
        <button
          onClick={() => onQuickHealthFilter('ALL')}
          className="px-4 py-2 text-sm font-medium bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors cursor-pointer"
        >
          重置状态筛选
        </button>
      </div>
    );
  }

  // Compute SVG Donut arcs
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  let cumulativeFraction = 0;

  return (
    <div className="space-y-6">
      {/* Top 4 KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200/90 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>当前切片库存总货值</span>
            <span className="font-mono text-slate-400">{skus.length} SKU</span>
          </div>
          <div className="mt-2.5 text-2xl font-semibold text-slate-900 tabular-nums tracking-tight">
            ¥{Math.round(metrics.totalValue).toLocaleString()}
          </div>
          <div className="mt-2 text-xs text-slate-500 tabular-nums">
            场景：{caseTitle.split('·')[0].trim()}
          </div>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>综合库存健康度均值</span>
            <PackageCheck className="w-4 h-4 text-slate-400" />
          </div>
          <div className="mt-2.5 flex items-baseline gap-2">
            <span className="text-2xl font-semibold text-slate-900 tabular-nums tracking-tight">
              {metrics.avgHealth}
            </span>
            <span className="text-xs text-slate-500">/ 100 分</span>
          </div>
          <div className="mt-2.5 h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                metrics.avgHealth >= 80
                  ? 'bg-emerald-600'
                  : metrics.avgHealth >= 60
                  ? 'bg-amber-500'
                  : 'bg-red-600'
              }`}
              style={{ width: `${metrics.avgHealth}%` }}
            />
          </div>
        </div>

        <button
          type="button"
          onClick={() => onQuickHealthFilter('RISK')}
          className="text-left bg-white border border-slate-200/90 hover:border-red-300 rounded-xl p-5 transition-colors cursor-pointer group"
        >
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>断货高危 / 触及 ROP</span>
            <AlertTriangle className="w-4 h-4 text-red-600" />
          </div>
          <div className="mt-2.5 flex items-baseline gap-2">
            <span className="text-2xl font-semibold text-red-700 tabular-nums tracking-tight">
              {metrics.stockoutSkus.length}
            </span>
            <span className="text-xs text-slate-500">款待补货</span>
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-slate-500 tabular-nums">
            <span>潜在断货损失 ¥{Math.round(metrics.potentialStockoutLoss).toLocaleString()}</span>
            <span className="text-blue-600 group-hover:underline">切片查看</span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onQuickHealthFilter('AGING')}
          className="text-left bg-white border border-slate-200/90 hover:border-amber-300 rounded-xl p-5 transition-colors cursor-pointer group"
        >
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>60天+ 呆滞沉淀资金</span>
            <TrendingDown className="w-4 h-4 text-amber-600" />
          </div>
          <div className="mt-2.5 text-2xl font-semibold text-amber-700 tabular-nums tracking-tight">
            ¥{Math.round(metrics.agedCapital).toLocaleString()}
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-slate-500 tabular-nums">
            <span>月资金持有成本 ¥{Math.round(metrics.monthlyCapitalCost).toLocaleString()}</span>
            <span className="text-blue-600 group-hover:underline">切片查看</span>
          </div>
        </button>
      </div>

      {/* Dual Visual Analytics Row: Aging Distribution & Warehouse Capital Donut */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Aging Distribution Chart */}
        <div className="lg:col-span-7 bg-white border border-slate-200/90 rounded-xl p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                库龄结构与沉淀资金分层看板
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                高亮超过 60 天预警线与 90 天重度呆滞区的资金占比，悬停查看各库龄段货值
              </p>
            </div>
            <span className="text-xs text-slate-500 tabular-nums">
              呆滞占比{' '}
              <strong className="text-slate-900 font-semibold">
                {metrics.totalValue > 0
                  ? ((metrics.agedCapital / metrics.totalValue) * 100).toFixed(1)
                  : '0.0'}
                %
              </strong>
            </span>
          </div>

          {/* Segmented Horizontal Stacked Bar */}
          <div className="h-4 w-full bg-slate-100 rounded-lg overflow-hidden flex mb-6">
            {metrics.ageBuckets.map((bucket) => {
              const pct = metrics.totalValue > 0 ? (bucket.value / metrics.totalValue) * 100 : 0;
              if (pct <= 0) return null;
              return (
                <div
                  key={bucket.key}
                  onMouseEnter={() => setHoveredBucket(bucket.key)}
                  onMouseLeave={() => setHoveredBucket(null)}
                  style={{ width: `${pct}%`, backgroundColor: bucket.color }}
                  className="h-full transition-opacity duration-150 cursor-pointer border-r border-white/60 last:border-r-0"
                  title={`${bucket.label}: ¥${Math.round(bucket.value).toLocaleString()} (${pct.toFixed(1)}%)`}
                />
              );
            })}
          </div>

          {/* Detailed 4-bucket bar breakdown */}
          <div className="space-y-3.5">
            {metrics.ageBuckets.map((bucket) => {
              const pct = metrics.totalValue > 0 ? (bucket.value / metrics.totalValue) * 100 : 0;
              const isHighlighted = hoveredBucket === bucket.key;
              return (
                <div
                  key={bucket.key}
                  onMouseEnter={() => setHoveredBucket(bucket.key)}
                  onMouseLeave={() => setHoveredBucket(null)}
                  className={`p-2.5 -mx-2.5 rounded-lg transition-colors ${
                    isHighlighted ? 'bg-slate-50' : ''
                  }`}
                >
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <div className="flex items-center gap-2">
                      <span
                        className="w-2.5 h-2.5 rounded-xs shrink-0"
                        style={{ backgroundColor: bucket.color }}
                      />
                      <span className="font-medium text-slate-800">{bucket.label}</span>
                      <span className="text-slate-400 tabular-nums">({bucket.count} SKU)</span>
                    </div>
                    <div className="flex items-center gap-3 tabular-nums">
                      <span className="font-medium text-slate-900">
                        ¥{Math.round(bucket.value).toLocaleString()}
                      </span>
                      <span className="text-slate-500 w-12 text-right">{pct.toFixed(1)}%</span>
                    </div>
                  </div>
                  <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${Math.max(pct > 0 ? 2 : 0, pct)}%`,
                        backgroundColor: bucket.color,
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Warehouse Donut Visualization */}
        <div className="lg:col-span-5 bg-white border border-slate-200/90 rounded-xl p-6 flex flex-col justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">分仓库存货值分布</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              识别跨仓资金集中度，辅助判断区域仓调拨可行性
            </p>
          </div>

          <div className="my-5 flex flex-col sm:flex-row items-center gap-6">
            <div className="relative w-36 h-36 shrink-0">
              <svg viewBox="0 0 140 140" className="w-full h-full -rotate-90">
                <circle
                  cx="70"
                  cy="70"
                  r={radius}
                  fill="none"
                  stroke="#F1F5F9"
                  strokeWidth="16"
                />
                {metrics.warehouses.map((wh) => {
                  const fraction = wh.pct / 100;
                  const dashArray = `${fraction * circumference} ${circumference}`;
                  const dashOffset = -cumulativeFraction * circumference;
                  cumulativeFraction += fraction;
                  return (
                    <circle
                      key={wh.name}
                      cx="70"
                      cy="70"
                      r={radius}
                      fill="none"
                      stroke={wh.color}
                      strokeWidth="16"
                      strokeDasharray={dashArray}
                      strokeDashoffset={dashOffset}
                      className="transition-all duration-300"
                    />
                  );
                })}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="text-[11px] text-slate-500">仓库数</span>
                <span className="text-lg font-semibold text-slate-900 tabular-nums">
                  {metrics.warehouses.length}
                </span>
              </div>
            </div>

            <div className="flex-1 w-full space-y-2.5">
              {metrics.warehouses.map((wh) => (
                <div key={wh.name} className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-xs shrink-0"
                      style={{ backgroundColor: wh.color }}
                    />
                    <span className="text-slate-700 truncate">{wh.name}</span>
                  </div>
                  <div className="text-right tabular-nums shrink-0 ml-2">
                    <span className="font-medium text-slate-900">
                      ¥{Math.round(wh.value).toLocaleString()}
                    </span>
                    <span className="text-slate-400 ml-1.5">{wh.pct.toFixed(0)}%</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
            <span>高价值核心 A 类 SKU 占比</span>
            <span className="font-medium text-slate-900 tabular-nums">
              {skus.filter((k) => k.abc === 'A').length} / {skus.length} 款
            </span>
          </div>
        </div>
      </div>

      {/* Actionable Dual-View Table: Aging Clearance vs Urgent Replenishment */}
      <div className="bg-white border border-slate-200/90 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              {activeTab === 'aging'
                ? '呆滞库存资金占用与阶梯清仓建议明细'
                : '补货优先级队列与动态 ROP 监控明细'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {activeTab === 'aging'
                ? '自动识别库龄 ≥ 60 天 / 90 天及临期 SKU，测算月均资金占用并生成折扣或搭售动作'
                : '按断货紧迫度与可售天数排序，点击右侧操作可直达动态 ROP 测算或交期压力仿真'}
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setActiveTab('aging')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'aging'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              呆滞预警与清仓 ({metrics.agedSkus.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('replenish')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'replenish'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              动态补货队列 ({metrics.stockoutSkus.length})
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200/80 bg-slate-50/70 text-[11px] font-medium text-slate-500">
                <th className="py-3 pl-6 pr-3 whitespace-nowrap">SKU / 商品名称</th>
                <th className="py-3 px-3 whitespace-nowrap">标签 · 仓库</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">现货 / 在途</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">库龄 / 可售天数</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">
                  {activeTab === 'aging' ? '占用货值 / 月成本' : '动态 SS / ROP'}
                </th>
                <th className="py-3 px-3 whitespace-nowrap">状态判定</th>
                <th className="py-3 px-3 whitespace-nowrap">
                  {activeTab === 'aging' ? '阶梯促销 / 调拨建议' : '建议补货量'}
                </th>
                <th className="py-3 pl-3 pr-6 text-right whitespace-nowrap">联动分析</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {(activeTab === 'aging' ? sortedAged : sortedReplenish).map((sku) => {
                const st = HEALTH_LABELS[sku.healthState];
                return (
                  <tr key={sku.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3.5 pl-6 pr-3">
                      <div className="font-medium text-slate-900">{sku.name}</div>
                      <div className="text-[11px] text-slate-400 font-mono mt-0.5">
                        {sku.skuCode} · {sku.category}
                      </div>
                    </td>
                    <td className="py-3.5 px-3 whitespace-nowrap">
                      <div className="font-mono font-medium text-slate-800">{sku.abcXyz}</div>
                      <div className="text-[11px] text-slate-500">{sku.warehouse}</div>
                    </td>
                    <td className="py-3.5 px-3 text-right tabular-nums whitespace-nowrap">
                      <div className="font-medium text-slate-900">{sku.onHand.toLocaleString()}</div>
                      <div className="text-[11px] text-slate-400">+{sku.inTransit} 在途</div>
                    </td>
                    <td className="py-3.5 px-3 text-right tabular-nums whitespace-nowrap">
                      <div
                        className={`font-medium ${
                          sku.ageDays >= 90
                            ? 'text-red-700'
                            : sku.ageDays >= 60
                            ? 'text-amber-700'
                            : 'text-slate-800'
                        }`}
                      >
                        {sku.ageDays} 天库龄
                      </div>
                      <div className="text-[11px] text-slate-500">
                        DOS {sku.daysOfSupply > 180 ? '180+' : sku.daysOfSupply.toFixed(1)} 天
                      </div>
                    </td>
                    <td className="py-3.5 px-3 text-right tabular-nums whitespace-nowrap">
                      {activeTab === 'aging' ? (
                        <>
                          <div className="font-medium text-slate-900">
                            ¥{Math.round(sku.inventoryValue).toLocaleString()}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            ¥{Math.round(sku.monthlyHoldingCost).toLocaleString()}/月
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="font-medium text-slate-900">ROP {sku.rop}</div>
                          <div className="text-[11px] text-slate-500">SS {sku.safetyStock} 件</div>
                        </>
                      )}
                    </td>
                    <td className="py-3.5 px-3 whitespace-nowrap">
                      <span className={`font-medium ${st.colorClass}`}>{st.label}</span>
                      <div className="text-[11px] text-slate-400 tabular-nums">
                        健康分 {sku.healthScore}
                      </div>
                    </td>
                    <td className="py-3.5 px-3 max-w-[230px]">
                      {activeTab === 'aging' ? (
                        <span className="text-slate-700 leading-relaxed block">
                          {sku.ageDays >= 60 ? sku.clearanceTier : sku.actionSummary}
                        </span>
                      ) : (
                        <div className="tabular-nums">
                          {sku.suggestedOrderQty > 0 ? (
                            <span className="font-semibold text-blue-700">
                              建议采买 {sku.suggestedOrderQty} 件
                            </span>
                          ) : (
                            <span className="text-slate-400">暂无需采购</span>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 pl-3 pr-6 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() =>
                          onSelectSkuForModule(
                            sku.id,
                            activeTab === 'aging' ? 'ai-guide' : 'rop-calc'
                          )
                        }
                        className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-800 cursor-pointer"
                      >
                        <span>{activeTab === 'aging' ? 'AI 去化问诊' : 'ROP 精算'}</span>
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
