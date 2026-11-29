import React, { useEffect, useMemo, useState } from 'react';
import { Download, Eye, FileText, Printer, Table2 } from 'lucide-react';
import type { AnalyzedSku, CaseScenario } from '../types/inventory';
import { runReplenishmentSimulation } from '../engine/inventoryMath';

interface ExportCenterModuleProps {
  skus: AnalyzedSku[];
  activeCase: CaseScenario;
  cases: CaseScenario[];
  onSelectCase: (caseId: string) => void;
}

export const ExportCenterModule: React.FC<ExportCenterModuleProps> = ({
  skus,
  activeCase,
  cases,
  onSelectCase,
}) => {
  const [orderQuantities, setOrderQuantities] = useState<Record<string, number>>({});
  const [viewMode, setViewMode] = useState<'tables' | 'preview'>('preview');

  useEffect(() => {
    const init: Record<string, number> = {};
    for (const s of skus) {
      init[s.id] = s.suggestedOrderQty;
    }
    setOrderQuantities(init);
  }, [skus]);

  const replenishItems = useMemo(
    () =>
      skus.filter(
        (s) =>
          (orderQuantities[s.id] ?? s.suggestedOrderQty) > 0 ||
          s.healthState === 'stockout' ||
          s.healthState === 'warning'
      ),
    [skus, orderQuantities]
  );

  const clearanceItems = useMemo(
    () =>
      skus.filter(
        (s) =>
          s.ageDays >= 60 ||
          s.healthState === 'aging60' ||
          s.healthState === 'aging90'
      ),
    [skus]
  );

  const poTotalCost = useMemo(
    () =>
      replenishItems.reduce(
        (sum, s) => sum + (orderQuantities[s.id] ?? s.suggestedOrderQty) * s.unitCost,
        0
      ),
    [replenishItems, orderQuantities]
  );

  const totalClearanceCash = useMemo(
    () =>
      clearanceItems.reduce(
        (sum, s) => sum + s.onHand * s.unitPrice * (1 - s.clearanceDiscountPct / 100),
        0
      ),
    [clearanceItems]
  );

  const reportStats = useMemo(() => {
    const totalInvVal = skus.reduce((s, k) => s + k.inventoryValue, 0);
    const avgHealth =
      skus.length > 0
        ? Math.round(skus.reduce((s, k) => s + k.healthScore, 0) / skus.length)
        : 0;
    const agedCapital = clearanceItems.reduce((s, k) => s + k.inventoryValue, 0);
    const monthlyHolding = clearanceItems.reduce((s, k) => s + k.monthlyHoldingCost, 0);
    const stockoutRisks = skus.filter(
      (k) => k.healthState === 'stockout' || k.healthState === 'warning'
    );

    const abcGroups = (['A', 'B', 'C'] as const).map((cls) => {
      const items = skus.filter((k) => k.abc === cls);
      const revShare = items.reduce((s, k) => s + k.revenueSharePct, 0);
      const val = items.reduce((s, k) => s + k.inventoryValue, 0);
      return { cls, count: items.length, revShare, val };
    });

    // Aggregate static vs dynamic comparison across top SKU or portfolio sample
    const leadSku = stockoutRisks[0] || skus[0];
    let staticOutPct = 0;
    let dynamicOutPct = 0;
    if (leadSku) {
      const sim = runReplenishmentSimulation({
        sku: leadSku,
        days: 30,
        leadTimeDelayExtra: 2,
        demandMultiplier: 1.08,
        volatilityScale: 1.0,
      });
      staticOutPct = (sim.filter((x) => x.staticStock === 0).length / sim.length) * 100;
      dynamicOutPct = (sim.filter((x) => x.dynamicStock === 0).length / sim.length) * 100;
    }

    const highVolSkus = [...skus]
      .sort((a, b) => b.leadTimeStd * b.adjustedDailyDemand - a.leadTimeStd * a.adjustedDailyDemand)
      .slice(0, 3);

    const transferItems = skus.filter((s) => s.transferSourceWarehouse && (s.transferAvailableQty || 0) > 0);

    return {
      totalInvVal,
      avgHealth,
      agedCapital,
      monthlyHolding,
      stockoutRisks,
      abcGroups,
      leadSku,
      staticOutPct,
      dynamicOutPct,
      highVolSkus,
      transferItems,
    };
  }, [skus, clearanceItems]);

  const downloadFile = (content: string, filename: string, mime: string) => {
    const bom = '\uFEFF';
    const blob = new Blob([bom + content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadCaseRawCsv = (c: CaseScenario) => {
    const header =
      'SKU编码,商品名称,品类,仓库,采购成本(元),销售单价(元),现有库存,在途库存,日均销量,销量标准差,近期趋势系数,平均交期(天),交期标准差(天),目标服务水平,MOQ,库龄(天),剩余效期(天),近14日销量序列';
    const rows = c.skus.map((s) =>
      [
        `"${s.skuCode}"`,
        `"${s.name}"`,
        `"${s.category}"`,
        `"${s.warehouse}"`,
        s.unitCost,
        s.unitPrice,
        s.onHand,
        s.inTransit,
        s.dailyDemandMean,
        s.dailyDemandStd,
        s.trendPct,
        s.leadTimeMean,
        s.leadTimeStd,
        s.serviceLevel,
        s.moq,
        s.ageDays,
        s.expiryDaysLeft ?? '',
        `"${s.recent14dSales.join('|')}"`,
      ].join(',')
    );
    downloadFile([header, ...rows].join('\n'), `raw_${c.id}.csv`, 'text/csv;charset=utf-8');
  };

  const handleDownloadCaseRawJson = (c: CaseScenario) => {
    downloadFile(
      JSON.stringify(
        {
          caseId: c.id,
          title: c.title,
          industry: c.industry,
          capitalRateAnnual: c.capitalRateAnnual,
          defaultThresholds: c.defaultThresholds,
          skus: c.skus,
        },
        null,
        2
      ),
      `raw_${c.id}.json`,
      'application/json;charset=utf-8'
    );
  };

  const handleExportPurchaseCsv = () => {
    const header =
      'SKU编码,商品名称,仓库,ABC-XYZ,当前现货,在途库存,安全库存SS,再订货点ROP,建议采购数量,采购单价(元),预估采购金额(元),执行动作备注';
    const rows = replenishItems.map((s) => {
      const qty = orderQuantities[s.id] ?? s.suggestedOrderQty;
      const cost = (qty * s.unitCost).toFixed(2);
      return `"${s.skuCode}","${s.name}","${s.warehouse}","${s.abcXyz}",${s.onHand},${s.inTransit},${s.safetyStock},${s.rop},${qty},${s.unitCost},${cost},"${s.actionSummary}"`;
    });
    downloadFile(
      [header, ...rows].join('\n'),
      `purchase_plan_${activeCase.id}.csv`,
      'text/csv;charset=utf-8'
    );
  };

  const handleExportClearanceCsv = () => {
    const header =
      'SKU编码,商品名称,仓库,库龄(天),当前现货,占用货值(元),月资金成本(元),建议折扣(%),预计回笼现金(元),阶梯清仓建议';
    const rows = clearanceItems.map((s) => {
      const rec = Math.round(s.onHand * s.unitPrice * (1 - s.clearanceDiscountPct / 100));
      return `"${s.skuCode}","${s.name}","${s.warehouse}",${s.ageDays},${s.onHand},${Math.round(
        s.inventoryValue
      )},${Math.round(s.monthlyHoldingCost)},${100 - s.clearanceDiscountPct}%,${rec},"${s.clearanceTier}"`;
    });
    downloadFile(
      [header, ...rows].join('\n'),
      `clearance_plan_${activeCase.id}.csv`,
      'text/csv;charset=utf-8'
    );
  };

  const markdownReport = useMemo(() => {
    return `# 智能库存与动态补货实验 · 库存健康诊断与补货报告

- **所属实战案例**：${activeCase.title}（${activeCase.industry}）
- **生成时间**：${new Date().toLocaleString('zh-CN', { hour12: false })}
- **诊断覆盖范围**：${skus.length} 款 SKU · 库存总货值 ¥${Math.round(reportStats.totalInvVal).toLocaleString()} · 综合健康均分 ${reportStats.avgHealth}/100

## 一、场景背景与库存健康总览
- **核心业务痛点**：${activeCase.painPoint}
- **策略优化方向**：${activeCase.solutionFocus}
- **关键健康指标**：断货高危/待补 SKU **${reportStats.stockoutRisks.length} 款**；60 天以上呆滞沉淀资金 **¥${Math.round(reportStats.agedCapital).toLocaleString()}**（月均资金占用成本 ¥${Math.round(reportStats.monthlyHolding).toLocaleString()}）。

## 二、ABC-XYZ 分级分布与策略矩阵
| 价值分级 | SKU 数量 | 年化营收占比 | 当前库存货值 | 差异化补货与服务水平建议 |
| :--- | ---: | ---: | ---: | :--- |
${reportStats.abcGroups
  .map((g) => {
    const policy =
      g.cls === 'A'
        ? '高服务水平 (96%–98%) · 动态 ROP 严防断货'
        : g.cls === 'B'
        ? '均衡控制 (92%–95%) · 关注季节波动趋势'
        : '严控压货 (85%–90%) · 小批量或按单采购';
    return `| ${g.cls} 类 | ${g.count} | ${g.revShare.toFixed(1)}% | ¥${Math.round(g.val).toLocaleString()} | ${policy} |`;
  })
  .join('\n')}

## 三、动态安全库存与每日建议采购清单（合计 ¥${Math.round(poTotalCost).toLocaleString()}）
| SKU 编码 | 商品名称 | 标签 | 仓库 | 现货/在途 | 安全库存 SS | ROP 线 | 确认采购量 | 预估金额 |
| :--- | :--- | :--- | :--- | :--- | ---: | ---: | ---: | ---: |
${replenishItems
  .map((s) => {
    const qty = orderQuantities[s.id] ?? s.suggestedOrderQty;
    return `| ${s.skuCode} | ${s.name} | ${s.abcXyz} | ${s.warehouse} | ${s.onHand}/${s.inTransit} | ${s.safetyStock} | ${s.rop} | ${qty} | ¥${Math.round(qty * s.unitCost).toLocaleString()} |`;
  })
  .join('\n')}

## 四、呆滞库存（60天+/90天+）预警与阶梯清仓明细（预计回笼 ¥${Math.round(totalClearanceCash).toLocaleString()}）
| SKU 编码 | 商品名称 | 库龄 | 占用货值 | 月持有成本 | 阶梯促销或清仓建议 |
| :--- | :--- | ---: | ---: | ---: | :--- |
${clearanceItems
  .map(
    (s) =>
      `| ${s.skuCode} | ${s.name} | ${s.ageDays} 天 | ¥${Math.round(s.inventoryValue).toLocaleString()} | ¥${Math.round(s.monthlyHoldingCost).toLocaleString()} | ${s.clearanceTier} |`
  )
  .join('\n')}

## 五、补货策略效能对比与交期波动风险提示
- **30 天策略对比基准**（以重点风险品 ${reportStats.leadSku?.skuCode || '-'} 测算）：静态 14 天经验补货预计断货率 **${reportStats.staticOutPct.toFixed(1)}%**，切换动态 ROP 策略后预计降至 **${reportStats.dynamicOutPct.toFixed(1)}%**。
- **交期方差重点监控 SKU**：${reportStats.highVolSkus.map((k) => `${k.skuCode} (σL=${k.leadTimeStd}天, SS=${k.safetyStock}件)`).join('；')}。

## 六、分优先级行动清单与跨仓协同建议
1. **P0 紧急断货与调拨处置**：${
      reportStats.transferItems.length > 0
        ? reportStats.transferItems
            .map((t) => `优先从 ${t.transferSourceWarehouse} 调拨 ${t.transferAvailableQty} 件至 ${t.warehouse}（${t.skuCode}）`)
            .join('；')
        : `立即下达 ${replenishItems.filter((x) => x.healthState === 'stockout').length} 款高危缺口 SKU 采购订单。`
    }
2. **P1 常态触及 ROP 下单**：共 ${replenishItems.length} 款需按建议补货量下单，锁定安全库存水位。
3. **P2 呆滞与临期资金回笼**：对 ${clearanceItems.length} 款库龄 ≥ 60 天单品停止新增采购，按阶梯折扣回笼现金流。
`;
  }, [
    activeCase,
    skus.length,
    reportStats,
    poTotalCost,
    replenishItems,
    orderQuantities,
    totalClearanceCash,
    clearanceItems,
  ]);

  const handleExportMarkdown = () => {
    downloadFile(
      markdownReport,
      `diagnosis_report_${activeCase.id}.md`,
      'text/markdown;charset=utf-8'
    );
  };

  return (
    <div className="space-y-6">
      {/* Top Export Controls & View Switcher */}
      <div className="bg-white border border-slate-200/90 rounded-xl p-6 flex flex-wrap items-center justify-between gap-4 no-print">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            每日采购清单与健康诊断报告导出中心
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            支持下载六大实战案例原始数据集、在线预览 6 章节完整诊断报告及导出 CSV / Markdown / PDF
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg mr-1">
            <button
              type="button"
              onClick={() => setViewMode('preview')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                viewMode === 'preview' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              <span>诊断报告预览 (6部分)</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('tables')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                viewMode === 'tables' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              <Table2 className="w-3.5 h-3.5" />
              <span>采购与清仓微调表</span>
            </button>
          </div>

          <button
            type="button"
            onClick={handleExportPurchaseCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>导出补货单 (.csv)</span>
          </button>
          <button
            type="button"
            onClick={handleExportClearanceCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>导出呆滞明细 (.csv)</span>
          </button>
          <button
            type="button"
            onClick={handleExportMarkdown}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>导出报告 (.md)</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-slate-900 hover:bg-slate-800 text-white rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>打印 / PDF</span>
          </button>
        </div>
      </div>

      {/* Six-Case Raw Dataset Download Panel */}
      <div className="bg-white border border-slate-200/90 rounded-xl p-6 no-print">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              六大实战案例原始数据下载
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              包含各场景全部原始 SKU 现货、在途、日销量序列、标准差、交期与库龄字段；点击“切换报告”可即时预览对应案例 6 章节报告
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {cases.map((c, idx) => {
            const isCurrent = c.id === activeCase.id;
            return (
              <div
                key={c.id}
                className={`p-3.5 rounded-lg border flex flex-col justify-between gap-3 ${
                  isCurrent
                    ? 'border-blue-600 bg-blue-50/30'
                    : 'border-slate-200/80 bg-slate-50/40'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[11px] text-slate-500">
                      0{idx + 1}. {c.industry} · {c.skus.length} SKU
                    </div>
                    <div className="text-xs font-semibold text-slate-900 truncate mt-0.5">
                      {c.title.split('·')[0].trim()}
                    </div>
                  </div>
                  {!isCurrent ? (
                    <button
                      type="button"
                      onClick={() => onSelectCase(c.id)}
                      className="text-[11px] font-medium text-blue-600 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      切换报告
                    </button>
                  ) : (
                    <span className="text-[11px] font-medium text-blue-700 whitespace-nowrap shrink-0">
                      当前预览
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleDownloadCaseRawCsv(c)}
                    className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-[11px] font-medium bg-white border border-slate-200 hover:border-slate-300 text-slate-800 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Download className="w-3 h-3" />
                    <span>原始 CSV</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadCaseRawJson(c)}
                    className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-[11px] font-medium bg-white border border-slate-200 hover:border-slate-300 text-slate-800 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Download className="w-3 h-3" />
                    <span>原始 JSON</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Mode 1: 6-Section Full Diagnosis Report Preview */}
      {viewMode === 'preview' && (
        <div className="print-container bg-white border border-slate-200/90 rounded-xl p-6 sm:p-8 space-y-8">
          <div className="border-b border-slate-200 pb-5 flex flex-wrap items-end justify-between gap-4">
            <div>
              <div className="text-xs text-slate-500">智能库存与动态补货实验 · 库存健康诊断与动态补货报告</div>
              <h3 className="text-xl font-bold text-slate-900 mt-1">{activeCase.title}</h3>
              <div className="text-xs text-slate-500 mt-1.5">
                行业属性：{activeCase.industry} · 覆盖 {skus.length} 款 SKU · 生成时间：{new Date().toLocaleDateString('zh-CN')}
              </div>
            </div>
            <div className="flex items-center gap-6 text-xs tabular-nums">
              <div>
                <span className="text-slate-400">总货值 </span>
                <span className="font-semibold text-slate-900 font-mono">
                  ¥{Math.round(reportStats.totalInvVal).toLocaleString()}
                </span>
              </div>
              <div>
                <span className="text-slate-400">健康均分 </span>
                <span className="font-semibold text-blue-700 font-mono">{reportStats.avgHealth}/100</span>
              </div>
            </div>
          </div>

          {/* Part 1 */}
          <section className="space-y-3">
            <h4 className="text-sm font-semibold text-slate-900">
              一、场景背景与库存健康总览
            </h4>
            <p className="text-xs text-slate-600 leading-relaxed">{activeCase.painPoint}</p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1 text-xs tabular-nums">
              <div className="p-3 bg-slate-50 rounded-lg border border-slate-200/70">
                <div className="text-slate-500">覆盖 SKU 规模</div>
                <div className="mt-1 text-base font-semibold text-slate-900 font-mono">{skus.length} 款</div>
              </div>
              <div className="p-3 bg-slate-50 rounded-lg border border-slate-200/70">
                <div className="text-slate-500">断货高危 / 待补</div>
                <div className="mt-1 text-base font-semibold text-red-700 font-mono">
                  {reportStats.stockoutRisks.length} 款
                </div>
              </div>
              <div className="p-3 bg-slate-50 rounded-lg border border-slate-200/70">
                <div className="text-slate-500">60天+ 呆滞占资</div>
                <div className="mt-1 text-base font-semibold text-amber-700 font-mono">
                  ¥{Math.round(reportStats.agedCapital).toLocaleString()}
                </div>
              </div>
              <div className="p-3 bg-slate-50 rounded-lg border border-slate-200/70">
                <div className="text-slate-500">月资金持有成本</div>
                <div className="mt-1 text-base font-semibold text-slate-900 font-mono">
                  ¥{Math.round(reportStats.monthlyHolding).toLocaleString()}/月
                </div>
              </div>
            </div>
          </section>

          {/* Part 2 */}
          <section className="space-y-3 pt-4 border-t border-slate-100">
            <h4 className="text-sm font-semibold text-slate-900">
              二、ABC-XYZ 分级分布与差异化策略矩阵
            </h4>
            <div className="overflow-x-auto border border-slate-200/80 rounded-lg">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200/80 text-[11px] text-slate-500">
                    <th className="py-2.5 px-4">价值分级</th>
                    <th className="py-2.5 px-3 text-right">SKU 数</th>
                    <th className="py-2.5 px-3 text-right">年化营收占比</th>
                    <th className="py-2.5 px-3 text-right">库存占资</th>
                    <th className="py-2.5 px-4">策略重点</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {reportStats.abcGroups.map((g) => (
                    <tr key={g.cls}>
                      <td className="py-2.5 px-4 font-semibold text-slate-900">{g.cls} 类核心层</td>
                      <td className="py-2.5 px-3 text-right font-mono">{g.count}</td>
                      <td className="py-2.5 px-3 text-right font-mono">{g.revShare.toFixed(1)}%</td>
                      <td className="py-2.5 px-3 text-right font-mono">
                        ¥{Math.round(g.val).toLocaleString()}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600">
                        {g.cls === 'A'
                          ? '维持 96%–98% 高服务水平，严防爆款断货'
                          : g.cls === 'B'
                          ? '动态 ROP 跟踪趋势波动，保持均衡周转'
                          : '下调服务水平至 85%–90%，严控 MOQ 压货'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Part 3 */}
          <section className="space-y-3 pt-4 border-t border-slate-100">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-semibold text-slate-900">
                三、动态安全库存与每日建议采购清单
              </h4>
              <span className="text-xs font-mono text-blue-700 font-semibold tabular-nums">
                预估采购额 ¥{Math.round(poTotalCost).toLocaleString()}
              </span>
            </div>
            <div className="overflow-x-auto border border-slate-200/80 rounded-lg">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200/80 text-[11px] text-slate-500">
                    <th className="py-2.5 px-4">SKU / 品名</th>
                    <th className="py-2.5 px-3">标签 · 仓库</th>
                    <th className="py-2.5 px-3 text-right">现货 / 在途</th>
                    <th className="py-2.5 px-3 text-right">SS / ROP</th>
                    <th className="py-2.5 px-3 text-right">建议采购</th>
                    <th className="py-2.5 px-4 text-right">预估金额</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {replenishItems.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-slate-400">
                        暂无触及 ROP 补货线的 SKU。
                      </td>
                    </tr>
                  ) : (
                    replenishItems.map((s) => {
                      const qty = orderQuantities[s.id] ?? s.suggestedOrderQty;
                      return (
                        <tr key={s.id}>
                          <td className="py-2.5 px-4">
                            <span className="font-mono text-slate-500 mr-1.5">{s.skuCode}</span>
                            <span className="font-medium text-slate-900">{s.name}</span>
                          </td>
                          <td className="py-2.5 px-3 text-slate-600">
                            {s.abcXyz} · {s.warehouse}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono">
                            {s.onHand} / +{s.inTransit}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono">
                            {s.safetyStock} / {s.rop}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-semibold text-blue-700">
                            {qty}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono">
                            ¥{Math.round(qty * s.unitCost).toLocaleString()}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* Part 4 */}
          <section className="space-y-3 pt-4 border-t border-slate-100">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-semibold text-slate-900">
                四、呆滞库存（60天+/90天+）预警与阶梯清仓明细
              </h4>
              <span className="text-xs font-mono text-amber-700 font-semibold tabular-nums">
                预计回笼现金 ¥{Math.round(totalClearanceCash).toLocaleString()}
              </span>
            </div>
            <div className="overflow-x-auto border border-slate-200/80 rounded-lg">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200/80 text-[11px] text-slate-500">
                    <th className="py-2.5 px-4">SKU / 品名</th>
                    <th className="py-2.5 px-3 text-right">库龄</th>
                    <th className="py-2.5 px-3 text-right">沉淀货值</th>
                    <th className="py-2.5 px-4">阶梯促销或清仓执行建议</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {clearanceItems.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-6 text-center text-slate-400">
                        当前切片下暂无库龄 ≥ 60 天呆滞品。
                      </td>
                    </tr>
                  ) : (
                    clearanceItems.map((s) => (
                      <tr key={s.id}>
                        <td className="py-2.5 px-4">
                          <span className="font-mono text-slate-500 mr-1.5">{s.skuCode}</span>
                          <span className="font-medium text-slate-900">{s.name}</span>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-red-700 font-medium">
                          {s.ageDays} 天
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono">
                          ¥{Math.round(s.inventoryValue).toLocaleString()}
                        </td>
                        <td className="py-2.5 px-4 text-slate-700">{s.clearanceTier}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* Part 5 */}
          <section className="space-y-2.5 pt-4 border-t border-slate-100">
            <h4 className="text-sm font-semibold text-slate-900">
              五、补货策略效能对比与交期波动风险提示
            </h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200/70 leading-relaxed text-slate-700">
                <strong className="text-slate-900">策略切换收益测算：</strong>
                以核心风险品 <span className="font-mono">{reportStats.leadSku?.skuCode || '-'}</span> 为基准推演 30 天，静态 14 天经验补货预计断货率为{' '}
                <span className="font-mono font-semibold text-red-700">{reportStats.staticOutPct.toFixed(1)}%</span>，切换动态 ROP 模型后可压降至{' '}
                <span className="font-mono font-semibold text-emerald-700">{reportStats.dynamicOutPct.toFixed(1)}%</span>。
              </div>
              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200/70 leading-relaxed text-slate-700">
                <strong className="text-slate-900">高交期方差 (σL) 重点监控清单：</strong>
                {reportStats.highVolSkus.map((k) => `${k.skuCode} (σL=${k.leadTimeStd}d, SS=${k.safetyStock})`).join('；')}。建议优先锁定该批次供应商准交承诺。
              </div>
            </div>
          </section>

          {/* Part 6 */}
          <section className="space-y-2.5 pt-4 border-t border-slate-100">
            <h4 className="text-sm font-semibold text-slate-900">
              六、分优先级行动清单与跨仓协同建议
            </h4>
            <ul className="space-y-2 text-xs text-slate-700 leading-relaxed list-disc pl-5">
              <li>
                <strong className="text-slate-900">P0 紧急缺口与跨仓调拨：</strong>
                {reportStats.transferItems.length > 0
                  ? reportStats.transferItems
                      .map(
                        (t) =>
                          `优先从 ${t.transferSourceWarehouse} 调拨 ${t.transferAvailableQty} 件至 ${t.warehouse} 支援 ${t.skuCode}，避免工厂长周期重复请购。`
                      )
                      .join(' ')
                  : `立即对 ${replenishItems.filter((x) => x.healthState === 'stockout').length} 款断货高危 SKU 发起加急下单或空运锁仓。`}
              </li>
              <li>
                <strong className="text-slate-900">P1 常规 ROP 补货执行：</strong>
                今日合计待补 {replenishItems.length} 款 SKU，按 MOQ 圆整后预估采购预算 ¥{Math.round(poTotalCost).toLocaleString()}。
              </li>
              <li>
                <strong className="text-slate-900">P2 呆滞与临期资金回笼：</strong>
                锁死 {clearanceItems.length} 款 ≥60 天高龄单品自动请购权限，执行 8 折关联搭售或 65 折梯级清仓，预期回笼现金约 ¥{Math.round(totalClearanceCash).toLocaleString()}。
              </li>
            </ul>
          </section>
        </div>
      )}

      {/* Mode 2: Editable Purchase & Clearance Tables */}
      {viewMode === 'tables' && (
        <div className="print-container space-y-6">
          {/* Editable Purchase List */}
          <div className="bg-white border border-slate-200/90 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                每日建议采购补货清单（支持手工微调采购量）
              </h3>
              <span className="text-xs font-mono text-slate-600 tabular-nums">
                合计 ¥{Math.round(poTotalCost).toLocaleString()}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200/80 text-[11px] text-slate-500">
                    <th className="py-3 pl-6 pr-3">SKU / 品名</th>
                    <th className="py-3 px-3">仓库 · 分级</th>
                    <th className="py-3 px-3 text-right">现货 / 在途</th>
                    <th className="py-3 px-3 text-right">ROP 线</th>
                    <th className="py-3 px-3 text-right">确认采购量</th>
                    <th className="py-3 pl-3 pr-6 text-right">预估采购额</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {replenishItems.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-400">
                        当前切片下暂无需要紧急采购补货的 SKU。
                      </td>
                    </tr>
                  ) : (
                    replenishItems.map((s) => {
                      const qty = orderQuantities[s.id] ?? s.suggestedOrderQty;
                      return (
                        <tr key={s.id} className="hover:bg-slate-50/70">
                          <td className="py-3 pl-6 pr-3">
                            <div className="font-medium text-slate-900">{s.name}</div>
                            <div className="text-[11px] text-slate-400 font-mono">{s.skuCode}</div>
                          </td>
                          <td className="py-3 px-3 text-slate-600 whitespace-nowrap">
                            {s.warehouse} · <span className="font-mono font-medium">{s.abcXyz}</span>
                          </td>
                          <td className="py-3 px-3 text-right tabular-nums">
                            {s.onHand} / +{s.inTransit}
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-600">
                            {s.rop}
                          </td>
                          <td className="py-3 px-3 text-right">
                            <input
                              type="number"
                              min={0}
                              step={10}
                              value={qty}
                              onChange={(e) =>
                                setOrderQuantities((prev) => ({
                                  ...prev,
                                  [s.id]: Math.max(0, Number(e.target.value)),
                                }))
                              }
                              className="w-24 px-2 py-1 text-right font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
                            />
                          </td>
                          <td className="py-3 pl-3 pr-6 text-right font-mono font-medium text-slate-900 tabular-nums">
                            ¥{Math.round(qty * s.unitCost).toLocaleString()}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Clearance List */}
          <div className="bg-white border border-slate-200/90 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">呆滞库存阶梯清仓明细</h3>
              <span className="text-xs text-slate-500 tabular-nums">
                {clearanceItems.length} 款待处理
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200/80 text-[11px] text-slate-500">
                    <th className="py-3 pl-6 pr-3">SKU / 品名</th>
                    <th className="py-3 px-3 text-right">库龄</th>
                    <th className="py-3 px-3 text-right">沉淀资金</th>
                    <th className="py-3 pl-3 pr-6">阶梯促销或清仓执行建议</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {clearanceItems.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-8 text-center text-slate-400">
                        当前切片下暂无库龄 ≥ 60 天的呆滞 SKU。
                      </td>
                    </tr>
                  ) : (
                    clearanceItems.map((s) => (
                      <tr key={s.id} className="hover:bg-slate-50/70">
                        <td className="py-3 pl-6 pr-3">
                          <div className="font-medium text-slate-900">{s.name}</div>
                          <div className="text-[11px] text-slate-400 font-mono">
                            {s.skuCode} · {s.warehouse}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-red-700 font-medium">
                          {s.ageDays} 天
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-900">
                          ¥{Math.round(s.inventoryValue).toLocaleString()}
                        </td>
                        <td className="py-3 pl-3 pr-6 text-slate-700">{s.clearanceTier}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
