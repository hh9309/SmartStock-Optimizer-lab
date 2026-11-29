import React, { useMemo } from 'react';
import { Check, ArrowRight } from 'lucide-react';
import type { CaseScenario } from '../types/inventory';
import { classifyPortfolioAbcXyz } from '../engine/inventoryMath';

interface CaseLibraryModuleProps {
  cases: CaseScenario[];
  activeCaseId: string;
  onSelectCase: (caseId: string) => void;
}

export const CaseLibraryModule: React.FC<CaseLibraryModuleProps> = ({
  cases,
  activeCaseId,
  onSelectCase,
}) => {
  const summaries = useMemo(() => {
    return cases.map((c) => {
      const analyzed = classifyPortfolioAbcXyz(
        c.skus,
        c.defaultThresholds,
        c.capitalRateAnnual
      );
      const totalVal = analyzed.reduce((s, k) => s + k.inventoryValue, 0);
      const avgHealth = Math.round(
        analyzed.reduce((s, k) => s + k.healthScore, 0) / Math.max(1, analyzed.length)
      );
      const riskCount = analyzed.filter(
        (k) => k.healthState === 'stockout' || k.healthState === 'warning'
      ).length;
      const agedCount = analyzed.filter((k) => k.ageDays >= 60).length;
      return {
        scenario: c,
        totalVal,
        avgHealth,
        riskCount,
        agedCount,
      };
    });
  }, [cases]);

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200/90 rounded-xl p-6">
        <h2 className="text-base font-semibold text-slate-900">
          六大库存与补货实战案例库
        </h2>
        <p className="text-xs text-slate-500 mt-1 max-w-3xl leading-relaxed">
          覆盖跨境电商海运、服饰季末清仓、快消品日配、3C 数码高货值周转、美妆临期清理与多仓调拨协同六大典型业务切片。点击任意场景的“载入此实战场景”，全站 ABC-XYZ 矩阵、动态 ROP 计算、仿真器与 AI 诊断上下文将同步切换。
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {summaries.map(({ scenario, totalVal, avgHealth, riskCount, agedCount }, idx) => {
          const isActive = scenario.id === activeCaseId;
          return (
            <div
              key={scenario.id}
              className={`bg-white rounded-xl border p-6 flex flex-col justify-between transition-colors ${
                isActive
                  ? 'border-blue-600 ring-1 ring-blue-600/20'
                  : 'border-slate-200/90 hover:border-slate-300'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-4 text-xs text-slate-500">
                  <span>
                    0{idx + 1}. {scenario.industry} · {scenario.shortTag}
                  </span>
                  {isActive && (
                    <span className="inline-flex items-center gap-1 font-medium text-blue-700 shrink-0">
                      <Check className="w-3.5 h-3.5" /> 当前已载入
                    </span>
                  )}
                </div>

                <h3 className="mt-2 text-lg font-semibold text-slate-900">
                  {scenario.title}
                </h3>

                <p className="mt-2.5 text-xs text-slate-600 leading-relaxed">
                  {scenario.painPoint}
                </p>

                <div className="mt-4 pt-4 border-t border-slate-100 grid grid-cols-3 gap-3 text-xs">
                  <div>
                    <div className="text-slate-400">交期范围</div>
                    <div className="mt-0.5 font-medium text-slate-800">
                      {scenario.highlights.leadTimeRange}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400">需求形态</div>
                    <div className="mt-0.5 font-medium text-slate-800">
                      {scenario.highlights.demandPattern}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400">核心痛点</div>
                    <div className="mt-0.5 font-medium text-slate-800">
                      {scenario.highlights.keyRisk}
                    </div>
                  </div>
                </div>
              </div>

              <div className="mt-5 pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-5 text-xs tabular-nums">
                  <div>
                    <span className="text-slate-400">货值 </span>
                    <span className="font-semibold text-slate-900">
                      ¥{Math.round(totalVal).toLocaleString()}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400">健康均分 </span>
                    <span className="font-semibold text-slate-900">{avgHealth}</span>
                  </div>
                  <div>
                    <span className="text-slate-400">断货/呆滞 </span>
                    <span className="font-semibold text-red-700">{riskCount}</span>
                    <span className="text-slate-400"> / </span>
                    <span className="font-semibold text-amber-700">{agedCount}</span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onSelectCase(scenario.id)}
                  className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      : 'bg-blue-600 text-white hover:bg-blue-700'
                  }`}
                >
                  <span>{isActive ? '进入健康总览' : '载入此实战场景'}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
