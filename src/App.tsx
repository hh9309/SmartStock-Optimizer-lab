import React, { useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  BookOpen,
  Calculator,
  Code2,
  Download,
  FolderKanban,
  GitCompare,
  Grid3X3,
  Menu,
  RotateCcw,
  Search,
  Sigma,
  X,
} from 'lucide-react';
import { CASE_SCENARIOS } from './data/caseLibrary';
import { applyGlobalSlice, classifyPortfolioAbcXyz } from './engine/inventoryMath';
import type {
  AbcClass,
  ClassificationThresholds,
  GlobalSliceFilter,
  ModuleId,
  XyzClass,
} from './types/inventory';
import { OverviewAgingModule } from './components/OverviewAgingModule';
import { AbcXyzMatrixModule } from './components/AbcXyzMatrixModule';
import { CaseLibraryModule } from './components/CaseLibraryModule';
import { RopCalculatorModule } from './components/RopCalculatorModule';
import { PlanComparatorModule } from './components/PlanComparatorModule';
import { VolatilitySimulatorModule } from './components/VolatilitySimulatorModule';
import { AlgebraEngineModule } from './components/AlgebraEngineModule';
import { PythonEngineModule } from './components/PythonEngineModule';
import { AiGuideModule } from './components/AiGuideModule';
import { ExportCenterModule } from './components/ExportCenterModule';

interface NavGroup {
  groupLabel: string;
  items: { id: ModuleId; label: string; icon: React.ComponentType<{ className?: string }> }[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    groupLabel: '全景诊断与分类',
    items: [
      { id: 'overview', label: '呆滞预警与资金看板', icon: BarChart3 },
      { id: 'abc-xyz', label: 'ABC-XYZ 矩阵分类器', icon: Grid3X3 },
      { id: 'cases', label: '六大实战案例库', icon: FolderKanban },
    ],
  },
  {
    groupLabel: '动态测算与仿真',
    items: [
      { id: 'rop-calc', label: '动态安全库存与 ROP', icon: Calculator },
      { id: 'comparator', label: '补货方案健康对比器', icon: GitCompare },
      { id: 'simulator', label: '交期与需求波动仿真', icon: Activity },
    ],
  },
  {
    groupLabel: '模型引擎与源码',
    items: [
      { id: 'algebra', label: '库存代数与评分引擎', icon: Sigma },
      { id: 'python-engine', label: 'Python 仿真脚本引擎', icon: Code2 },
    ],
  },
  {
    groupLabel: '智能导引与导出',
    items: [
      { id: 'ai-guide', label: 'AI 诊断与知识导引', icon: BookOpen },
      { id: 'export', label: '采购清单与报告导出', icon: Download },
    ],
  },
];

const MODULE_TITLES: Record<ModuleId, string> = {
  overview: '呆滞库存预警与资金占用看板',
  'abc-xyz': 'ABC-XYZ 矩阵自动分类器',
  cases: '六大库存与补货实战案例库',
  'rop-calc': '动态安全库存与 ROP 计算器',
  comparator: '补货方案与健康对比器',
  simulator: '交期与需求波动仿真器',
  algebra: '库存代数与补货模型引擎',
  'python-engine': 'Python 补货仿真脚本引擎',
  'ai-guide': 'AI 诊断与库存知识切片导引',
  export: '采购清单与健康诊断报告导出',
};

export default function App() {
  const [activeModule, setActiveModule] = useState<ModuleId>('overview');
  const [activeCaseId, setActiveCaseId] = useState<string>(CASE_SCENARIOS[0].id);
  const [thresholds, setThresholds] = useState<ClassificationThresholds>(
    CASE_SCENARIOS[0].defaultThresholds
  );
  const [sliceFilter, setSliceFilter] = useState<GlobalSliceFilter>({
    warehouse: 'ALL',
    abc: 'ALL',
    xyz: 'ALL',
    health: 'ALL',
    searchQuery: '',
  });
  const [selectedSkuId, setSelectedSkuId] = useState<string>(CASE_SCENARIOS[0].skus[0].id);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const activeCase = useMemo(
    () => CASE_SCENARIOS.find((c) => c.id === activeCaseId) || CASE_SCENARIOS[0],
    [activeCaseId]
  );

  const classifiedSkus = useMemo(
    () =>
      classifyPortfolioAbcXyz(
        activeCase.skus,
        thresholds,
        activeCase.capitalRateAnnual
      ),
    [activeCase, thresholds]
  );

  const warehouses = useMemo(() => {
    const set = new Set(classifiedSkus.map((s) => s.warehouse));
    return Array.from(set);
  }, [classifiedSkus]);

  const slicedSkus = useMemo(
    () => applyGlobalSlice(classifiedSkus, sliceFilter),
    [classifiedSkus, sliceFilter]
  );

  const handleSelectCase = (caseId: string, stayInCurrentModule = false) => {
    const target = CASE_SCENARIOS.find((c) => c.id === caseId);
    if (!target) return;
    setActiveCaseId(target.id);
    setThresholds(target.defaultThresholds);
    setSliceFilter({
      warehouse: 'ALL',
      abc: 'ALL',
      xyz: 'ALL',
      health: 'ALL',
      searchQuery: '',
    });
    setSelectedSkuId(target.skus[0]?.id || '');
    if (!stayInCurrentModule) {
      setActiveModule('overview');
    }
  };

  const handleSelectSkuForModule = (skuId: string, targetModule: ModuleId) => {
    setSelectedSkuId(skuId);
    setActiveModule(targetModule);
  };

  const hasActiveSlice =
    sliceFilter.warehouse !== 'ALL' ||
    sliceFilter.abc !== 'ALL' ||
    sliceFilter.xyz !== 'ALL' ||
    sliceFilter.health !== 'ALL' ||
    sliceFilter.searchQuery.trim() !== '';

  const resetSlice = () => {
    setSliceFilter({
      warehouse: 'ALL',
      abc: 'ALL',
      xyz: 'ALL',
      health: 'ALL',
      searchQuery: '',
    });
  };

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full justify-between">
      <div>
        {/* Brand Wordmark */}
        <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200/80">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveModule('overview');
            }}
            className="text-[15px] font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            智能库存与动态补货实验
          </a>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer"
            aria-label="关闭导航"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Grouped Module Navigation */}
        <nav className="p-3 space-y-5 overflow-y-auto max-h-[calc(100vh-72px)]">
          {NAV_GROUPS.map((group) => (
            <div key={group.groupLabel}>
              <div className="px-3 mb-1.5 text-[11px] font-medium text-slate-400">
                {group.groupLabel}
              </div>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeModule === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setActiveModule(item.id);
                        setMobileMenuOpen(false);
                      }}
                      className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer text-left ${
                        isActive
                          ? 'bg-blue-50 text-blue-700'
                          : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                      }`}
                    >
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          isActive ? 'text-blue-600' : 'text-slate-400'
                        }`}
                      />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F8FAFC] text-[#0F172A]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 bg-white border-r border-slate-200/80 sticky top-0 h-screen no-print">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div
            className="fixed inset-0 bg-slate-900/30"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-64 max-w-[80vw] bg-white h-full border-r border-slate-200 z-10">
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract: Breadcrumb left, Primary Action right */}
        <header className="h-16 px-4 sm:px-8 bg-white border-b border-slate-200/80 flex items-center justify-between gap-8 sticky top-0 z-30 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 cursor-pointer"
              aria-label="打开菜单"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-xs text-slate-500 min-w-0 truncate">
              <span className="hidden sm:inline whitespace-nowrap">智能库存与动态补货实验</span>
              <span className="hidden sm:inline" aria-hidden="true">/</span>
              <span className="hidden md:inline truncate max-w-[200px]">
                {activeCase.industry}
              </span>
              <span className="hidden md:inline" aria-hidden="true">/</span>
              <span className="text-sm font-semibold text-slate-900 truncate">
                {MODULE_TITLES[activeModule]}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setActiveModule('export')}
              className="px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              导出采购与诊断报告
            </button>
          </div>
        </header>

        {/* Global Multi-Dimensional Slice Toolbar */}
        <div className="px-4 sm:px-8 py-3.5 bg-white/75 border-b border-slate-200/70 flex flex-wrap items-center gap-3 no-print">
          {/* Scenario Switcher */}
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-medium text-slate-500 whitespace-nowrap">
              实战场景
            </span>
            <select
              value={activeCaseId}
              onChange={(e) => handleSelectCase(e.target.value)}
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:border-blue-600 max-w-[210px]"
            >
              {CASE_SCENARIOS.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title.split('·')[0].trim()}
                </option>
              ))}
            </select>
          </div>

          {/* Warehouse Slice */}
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-medium text-slate-500 whitespace-nowrap">
              仓库切片
            </span>
            <select
              value={sliceFilter.warehouse}
              onChange={(e) =>
                setSliceFilter((prev) => ({ ...prev, warehouse: e.target.value }))
              }
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:border-blue-600"
            >
              <option value="ALL">全部仓库 ({classifiedSkus.length})</option>
              {warehouses.map((w) => (
                <option key={w} value={w}>
                  {w}
                </option>
              ))}
            </select>
          </div>

          {/* ABC & XYZ Segmented Filters */}
          <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
            {(['ALL', 'A', 'B', 'C'] as const).map((val) => (
              <button
                key={val}
                type="button"
                onClick={() =>
                  setSliceFilter((prev) => ({ ...prev, abc: val as 'ALL' | AbcClass }))
                }
                className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  sliceFilter.abc === val
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {val === 'ALL' ? '全部价值' : `${val}类`}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
            {(['ALL', 'X', 'Y', 'Z'] as const).map((val) => (
              <button
                key={val}
                type="button"
                onClick={() =>
                  setSliceFilter((prev) => ({ ...prev, xyz: val as 'ALL' | XyzClass }))
                }
                className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  sliceFilter.xyz === val
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {val === 'ALL' ? '全部波动' : `${val}态`}
              </button>
            ))}
          </div>

          {/* Health State Filter */}
          <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
            {[
              { id: 'ALL', label: '全状态' },
              { id: 'RISK', label: '断货/待补' },
              { id: 'AGING', label: '呆滞预警' },
              { id: 'HEALTHY', label: '健康' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() =>
                  setSliceFilter((prev) => ({
                    ...prev,
                    health: item.id as GlobalSliceFilter['health'],
                  }))
                }
                className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  sliceFilter.health === item.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {/* Search */}
          <div className="relative flex-1 min-w-[160px] max-w-[240px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={sliceFilter.searchQuery}
              onChange={(e) =>
                setSliceFilter((prev) => ({ ...prev, searchQuery: e.target.value }))
              }
              placeholder="搜 SKU / 品名..."
              className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
            />
          </div>

          {hasActiveSlice && (
            <button
              type="button"
              onClick={resetSlice}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>重置切片</span>
            </button>
          )}
        </div>

        {/* Main Viewport */}
        <main className="flex-1 p-4 sm:p-8 max-w-[1440px] w-full mx-auto">
          {activeModule === 'overview' && (
            <OverviewAgingModule
              skus={slicedSkus}
              caseTitle={activeCase.title}
              onSelectSkuForModule={handleSelectSkuForModule}
              onQuickHealthFilter={(health) =>
                setSliceFilter((prev) => ({ ...prev, health }))
              }
            />
          )}

          {activeModule === 'abc-xyz' && (
            <AbcXyzMatrixModule
              skus={slicedSkus}
              thresholds={thresholds}
              onChangeThresholds={setThresholds}
              onSelectSkuForModule={handleSelectSkuForModule}
            />
          )}

          {activeModule === 'cases' && (
            <CaseLibraryModule
              cases={CASE_SCENARIOS}
              activeCaseId={activeCaseId}
              onSelectCase={handleSelectCase}
            />
          )}

          {activeModule === 'rop-calc' && (
            <RopCalculatorModule
              skus={slicedSkus.length > 0 ? slicedSkus : classifiedSkus}
              selectedSkuId={selectedSkuId}
              onSelectSkuId={setSelectedSkuId}
            />
          )}

          {activeModule === 'comparator' && (
            <PlanComparatorModule
              skus={slicedSkus.length > 0 ? slicedSkus : classifiedSkus}
              selectedSkuId={selectedSkuId}
              onSelectSkuId={setSelectedSkuId}
            />
          )}

          {activeModule === 'simulator' && (
            <VolatilitySimulatorModule
              skus={slicedSkus.length > 0 ? slicedSkus : classifiedSkus}
              selectedSkuId={selectedSkuId}
              onSelectSkuId={setSelectedSkuId}
            />
          )}

          {activeModule === 'algebra' && <AlgebraEngineModule />}

          {activeModule === 'python-engine' && (
            <PythonEngineModule
              skus={slicedSkus.length > 0 ? slicedSkus : classifiedSkus}
              thresholds={thresholds}
              caseTitle={activeCase.title}
            />
          )}

          {activeModule === 'ai-guide' && (
            <AiGuideModule
              skus={slicedSkus.length > 0 ? slicedSkus : classifiedSkus}
              caseTitle={activeCase.title}
            />
          )}

          {activeModule === 'export' && (
            <ExportCenterModule
              skus={slicedSkus.length > 0 ? slicedSkus : classifiedSkus}
              activeCase={activeCase}
              cases={CASE_SCENARIOS}
              onSelectCase={(id) => handleSelectCase(id, true)}
            />
          )}
        </main>
      </div>
    </div>
  );
}
