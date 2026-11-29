export type ModuleId =
  | 'overview'
  | 'abc-xyz'
  | 'cases'
  | 'rop-calc'
  | 'comparator'
  | 'simulator'
  | 'algebra'
  | 'python-engine'
  | 'ai-guide'
  | 'export';

export type AbcClass = 'A' | 'B' | 'C';
export type XyzClass = 'X' | 'Y' | 'Z';
export type AbcXyzTag = `${AbcClass}${XyzClass}`;

export type HealthState =
  | 'stockout'   // 断货高危
  | 'warning'    // 触及补货线
  | 'healthy'    // 健康运行
  | 'aging60'    // 60天+预警
  | 'aging90';   // 90天+重度呆滞

export interface RawSkuItem {
  id: string;
  skuCode: string;
  name: string;
  category: string;
  warehouse: string;
  unitCost: number;
  unitPrice: number;
  onHand: number;
  inTransit: number;
  dailyDemandMean: number;
  dailyDemandStd: number;
  trendPct: number; // e.g. +0.18 means +18% recent momentum
  leadTimeMean: number;
  leadTimeStd: number;
  serviceLevel: number; // e.g. 0.95
  moq: number;
  ageDays: number;
  expiryDaysLeft?: number;
  transferSourceWarehouse?: string;
  transferAvailableQty?: number;
  recent14dSales: number[];
}

export interface AnalyzedSku extends RawSkuItem {
  adjustedDailyDemand: number;
  demandCv: number;
  annualRevenue: number;
  revenueSharePct: number;
  cumulativeRevenuePct: number;
  abc: AbcClass;
  xyz: XyzClass;
  abcXyz: AbcXyzTag;
  zScore: number;
  safetyStock: number;
  rop: number;
  inventoryPosition: number;
  daysOfSupply: number;
  inventoryValue: number;
  agedCapital: number;
  monthlyHoldingCost: number;
  suggestedOrderQty: number;
  estimatedOrderCost: number;
  healthScore: number;
  healthState: HealthState;
  clearanceTier: string;
  clearanceDiscountPct: number;
  actionSummary: string;
}

export interface ClassificationThresholds {
  abcACutoff: number; // default 80 (%)
  abcBCutoff: number; // default 95 (%)
  xyzXCutoff: number; // default 0.25 (CV)
  xyzYCutoff: number; // default 0.60 (CV)
}

export interface GlobalSliceFilter {
  warehouse: string; // 'ALL' or warehouse name
  abc: 'ALL' | AbcClass;
  xyz: 'ALL' | XyzClass;
  health: 'ALL' | 'RISK' | 'AGING' | 'HEALTHY';
  searchQuery: string;
}

export interface CaseScenario {
  id: string;
  title: string;
  industry: string;
  shortTag: string;
  painPoint: string;
  solutionFocus: string;
  capitalRateAnnual: number; // e.g. 0.18 (18% annual holding + capital cost)
  defaultThresholds: ClassificationThresholds;
  highlights: {
    leadTimeRange: string;
    demandPattern: string;
    keyRisk: string;
  };
  skus: RawSkuItem[];
}

export interface SimulationStep {
  day: number;
  staticStock: number;
  dynamicStock: number;
  p10Stock: number;
  p50Stock: number;
  p90Stock: number;
  ropLine: number;
  safetyLine: number;
}
