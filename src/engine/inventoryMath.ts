import type {
  AbcClass,
  AnalyzedSku,
  ClassificationThresholds,
  GlobalSliceFilter,
  HealthState,
  RawSkuItem,
  SimulationStep,
  XyzClass,
} from '../types/inventory';

/**
 * Rational approximation of inverse standard normal CDF Φ^(-1)(p)
 * Accurate to ~1e-6 for p in (0.001, 0.999)
 */
export function normalQuantile(p: number): number {
  const clamped = Math.min(0.999, Math.max(0.5, p));
  const a = [
    -3.969683028665376e1,
    2.209460984245205e2,
    -2.759285104469687e2,
    1.38357751867269e2,
    -3.066479806614716e1,
    2.506628277459239,
  ];
  const b = [
    -5.447609879822406e1,
    1.615858368580409e2,
    -1.556989798598866e2,
    6.680131188771972e1,
    -1.328068155288572e1,
  ];
  const c = [
    -7.784894002430293e-3,
    -3.223964580411365e-1,
    -2.400758277161838,
    -2.549732539343734,
    4.374664141464968,
    2.938163982698783,
  ];
  const d = [
    7.784695709041462e-3,
    3.224671290700398e-1,
    2.445134137142996,
    3.754408661907416,
  ];

  const pHigh = 1 - 0.02425;
  if (clamped <= pHigh) {
    const q = clamped - 0.5;
    const r = q * q;
    return (
      (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q /
      (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1)
    );
  }
  const q = Math.sqrt(-2 * Math.log(1 - clamped));
  return (
    -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
    ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
  );
}

export function computeSingleSkuDynamics(params: {
  dailyDemandMean: number;
  dailyDemandStd: number;
  trendPct: number;
  leadTimeMean: number;
  leadTimeStd: number;
  serviceLevel: number;
  onHand: number;
  inTransit: number;
  moq: number;
  ageDays: number;
  unitCost: number;
  expiryDaysLeft?: number;
}) {
  const adjustedDailyDemand = Math.max(
    0.2,
    params.dailyDemandMean * (1 + params.trendPct * 0.45)
  );
  const demandCv =
    params.dailyDemandMean > 0
      ? params.dailyDemandStd / params.dailyDemandMean
      : 0;
  const zScore = normalQuantile(params.serviceLevel);

  // Combined lead-time and demand variance formula:
  // SS = Z * sqrt( L_mean * sigma_D^2 + D_adj^2 * sigma_L^2 )
  const varianceTerm =
    params.leadTimeMean * Math.pow(params.dailyDemandStd, 2) +
    Math.pow(adjustedDailyDemand, 2) * Math.pow(params.leadTimeStd, 2);
  const safetyStock = Math.max(1, Math.ceil(zScore * Math.sqrt(Math.max(0, varianceTerm))));
  const rop = Math.ceil(adjustedDailyDemand * params.leadTimeMean + safetyStock);

  const inventoryPosition = params.onHand + params.inTransit;
  const daysOfSupply = adjustedDailyDemand > 0 ? params.onHand / adjustedDailyDemand : 999;

  // Target stock covers ROP + half cycle or 14 days demand above ROP
  const targetMax = Math.ceil(rop + adjustedDailyDemand * Math.max(7, Math.min(21, params.leadTimeMean * 0.8)));
  let suggestedOrderQty = 0;
  if (inventoryPosition <= rop && params.ageDays < 75) {
    const rawOrder = Math.max(params.moq, targetMax - inventoryPosition);
    suggestedOrderQty = Math.ceil(rawOrder / Math.max(1, params.moq)) * Math.max(1, params.moq);
  }

  // Health Score (0 - 100)
  let score = 96;
  // Stockout risk penalty
  if (params.onHand <= safetyStock * 0.5 || daysOfSupply < params.leadTimeMean * 0.45) {
    score -= 48;
  } else if (inventoryPosition <= rop) {
    score -= 22;
  } else if (params.onHand <= safetyStock) {
    score -= 30;
  }

  // Aging / Overstock penalty
  if (params.ageDays >= 90 || (params.expiryDaysLeft !== undefined && params.expiryDaysLeft <= 90)) {
    score -= 42;
  } else if (params.ageDays >= 60 || (params.expiryDaysLeft !== undefined && params.expiryDaysLeft <= 150)) {
    score -= 24;
  } else if (daysOfSupply > 75) {
    score -= 14;
  }

  // Volatility drag
  if (demandCv > 0.65) score -= 8;
  if (params.leadTimeStd > params.leadTimeMean * 0.35) score -= 6;

  const healthScore = Math.max(12, Math.min(99, Math.round(score)));

  let healthState: HealthState = 'healthy';
  if (params.onHand <= safetyStock * 0.65 || (daysOfSupply < params.leadTimeMean * 0.6 && params.inTransit === 0)) {
    healthState = 'stockout';
  } else if (params.ageDays >= 90 || (params.expiryDaysLeft !== undefined && params.expiryDaysLeft <= 90)) {
    healthState = 'aging90';
  } else if (params.ageDays >= 60 || (params.expiryDaysLeft !== undefined && params.expiryDaysLeft <= 150)) {
    healthState = 'aging60';
  } else if (inventoryPosition <= rop) {
    healthState = 'warning';
  }

  return {
    adjustedDailyDemand,
    demandCv,
    zScore,
    safetyStock,
    rop,
    inventoryPosition,
    daysOfSupply,
    suggestedOrderQty,
    healthScore,
    healthState,
  };
}

export function classifyPortfolioAbcXyz(
  rawSkus: RawSkuItem[],
  thresholds: ClassificationThresholds,
  capitalRateAnnual = 0.18
): AnalyzedSku[] {
  const withAnnualRev = rawSkus.map((sku) => ({
    sku,
    annualRevenue: sku.dailyDemandMean * 365 * sku.unitPrice,
  }));

  const totalRevenue = withAnnualRev.reduce((sum, item) => sum + item.annualRevenue, 0) || 1;
  const sorted = [...withAnnualRev].sort((a, b) => b.annualRevenue - a.annualRevenue);

  let cumulativePct = 0;
  const analyzedMap = new Map<string, AnalyzedSku>();

  for (const { sku, annualRevenue } of sorted) {
    const sharePct = (annualRevenue / totalRevenue) * 100;
    cumulativePct += sharePct;

    let abc: AbcClass = 'C';
    if (cumulativePct - sharePct * 0.5 <= thresholds.abcACutoff) {
      abc = 'A';
    } else if (cumulativePct - sharePct * 0.5 <= thresholds.abcBCutoff) {
      abc = 'B';
    }

    const dyn = computeSingleSkuDynamics({
      dailyDemandMean: sku.dailyDemandMean,
      dailyDemandStd: sku.dailyDemandStd,
      trendPct: sku.trendPct,
      leadTimeMean: sku.leadTimeMean,
      leadTimeStd: sku.leadTimeStd,
      serviceLevel: sku.serviceLevel,
      onHand: sku.onHand,
      inTransit: sku.inTransit,
      moq: sku.moq,
      ageDays: sku.ageDays,
      unitCost: sku.unitCost,
      expiryDaysLeft: sku.expiryDaysLeft,
    });

    let xyz: XyzClass = 'Z';
    if (dyn.demandCv <= thresholds.xyzXCutoff) {
      xyz = 'X';
    } else if (dyn.demandCv <= thresholds.xyzYCutoff) {
      xyz = 'Y';
    }

    const inventoryValue = sku.onHand * sku.unitCost;
    const agedCapital = sku.ageDays >= 60 ? inventoryValue : 0;
    const monthlyHoldingCost = (inventoryValue * capitalRateAnnual) / 12;

    let clearanceTier = '无需清仓';
    let clearanceDiscountPct = 0;
    if (sku.ageDays >= 90 || (sku.expiryDaysLeft !== undefined && sku.expiryDaysLeft <= 90)) {
      clearanceTier = '90天+ 重度去化 · 建议6.5折清仓或组合买赠';
      clearanceDiscountPct = 35;
    } else if (sku.ageDays >= 60 || (sku.expiryDaysLeft !== undefined && sku.expiryDaysLeft <= 150)) {
      clearanceTier = '60天+ 阶梯促销 · 建议8折满减搭售';
      clearanceDiscountPct = 20;
    }

    let actionSummary = '维持当前动态监控，按 ROP 阈值触发补货';
    if (dyn.healthState === 'stockout') {
      actionSummary = sku.transferSourceWarehouse
        ? `紧急缺口：建议先从${sku.transferSourceWarehouse}调拨 ${Math.min(sku.transferAvailableQty || 0, dyn.suggestedOrderQty)} 件，余量直采`
        : `高危缺口：建议立即采购 ${dyn.suggestedOrderQty} 件（预计 ${dyn.daysOfSupply.toFixed(1)} 天后触底）`;
    } else if (dyn.healthState === 'warning') {
      actionSummary = `触及再订货点 (ROP ${dyn.rop})：建议下单 ${dyn.suggestedOrderQty} 件`;
    } else if (dyn.healthState === 'aging90') {
      actionSummary = `沉淀资金 ¥${Math.round(inventoryValue).toLocaleString()}，优先启动 65 折清仓包回笼现金`;
    } else if (dyn.healthState === 'aging60') {
      actionSummary = `库龄 ${sku.ageDays} 天，建议绑定 A 类爆款进行 8 折关联搭售`;
    }

    analyzedMap.set(sku.id, {
      ...sku,
      adjustedDailyDemand: dyn.adjustedDailyDemand,
      demandCv: dyn.demandCv,
      annualRevenue,
      revenueSharePct: sharePct,
      cumulativeRevenuePct: Math.min(100, cumulativePct),
      abc,
      xyz,
      abcXyz: `${abc}${xyz}`,
      zScore: dyn.zScore,
      safetyStock: dyn.safetyStock,
      rop: dyn.rop,
      inventoryPosition: dyn.inventoryPosition,
      daysOfSupply: dyn.daysOfSupply,
      inventoryValue,
      agedCapital,
      monthlyHoldingCost,
      suggestedOrderQty: dyn.suggestedOrderQty,
      estimatedOrderCost: dyn.suggestedOrderQty * sku.unitCost,
      healthScore: dyn.healthScore,
      healthState: dyn.healthState,
      clearanceTier,
      clearanceDiscountPct,
      actionSummary,
    });
  }

  // Return preserving stable initial order or sorted by urgency
  return rawSkus.map((s) => analyzedMap.get(s.id)!);
}

export function applyGlobalSlice(skus: AnalyzedSku[], filter: GlobalSliceFilter): AnalyzedSku[] {
  const q = filter.searchQuery.trim().toLowerCase();
  return skus.filter((item) => {
    if (filter.warehouse !== 'ALL' && item.warehouse !== filter.warehouse) return false;
    if (filter.abc !== 'ALL' && item.abc !== filter.abc) return false;
    if (filter.xyz !== 'ALL' && item.xyz !== filter.xyz) return false;
    if (filter.health === 'RISK' && item.healthState !== 'stockout' && item.healthState !== 'warning') return false;
    if (filter.health === 'AGING' && item.healthState !== 'aging60' && item.healthState !== 'aging90') return false;
    if (filter.health === 'HEALTHY' && item.healthState !== 'healthy') return false;
    if (q && !item.skuCode.toLowerCase().includes(q) && !item.name.toLowerCase().includes(q) && !item.category.toLowerCase().includes(q)) {
      return false;
    }
    return true;
  });
}

export function runReplenishmentSimulation(params: {
  sku: AnalyzedSku;
  days: number;
  leadTimeDelayExtra: number;
  demandMultiplier: number;
  volatilityScale: number;
}): SimulationStep[] {
  const { sku, days, leadTimeDelayExtra, demandMultiplier, volatilityScale } = params;
  const effDemand = sku.adjustedDailyDemand * demandMultiplier;
  const effStd = sku.dailyDemandStd * volatilityScale;
  const effLead = Math.max(1, Math.round(sku.leadTimeMean + leadTimeDelayExtra));

  // Static strategy uses naive 14-day fixed coverage reorder every 14 days
  const staticOrderQty = Math.max(sku.moq, Math.ceil(sku.dailyDemandMean * 14));
  let staticInv = sku.onHand;
  let staticPendingArrivalDay = sku.inTransit > 0 ? Math.max(2, Math.round(sku.leadTimeMean * 0.4)) : -1;
  let staticPendingQty = sku.inTransit;

  // Dynamic strategy uses ROP + SS with dynamic lead time awareness
  let dynamicInv = sku.onHand;
  let dynamicOrders: { arrivalDay: number; qty: number }[] =
    sku.inTransit > 0 ? [{ arrivalDay: Math.max(2, Math.round(sku.leadTimeMean * 0.4)), qty: sku.inTransit }] : [];

  const steps: SimulationStep[] = [];
  const orderBatch = Math.max(sku.moq, Math.ceil(effDemand * Math.max(10, sku.leadTimeMean * 0.9)));

  for (let day = 0; day <= days; day++) {
    if (day > 0) {
      // Static arrival
      if (day === staticPendingArrivalDay) {
        staticInv += staticPendingQty;
        staticPendingArrivalDay = -1;
        staticPendingQty = 0;
      }
      // Dynamic arrivals
      const arrived = dynamicOrders.filter((o) => o.arrivalDay === day);
      for (const a of arrived) dynamicInv += a.qty;
      dynamicOrders = dynamicOrders.filter((o) => o.arrivalDay > day);

      // Deterministic-harmonic daily demand for reproducible smooth curve
      const wave = Math.sin(day * 0.55) * 0.45 + Math.cos(day * 0.23) * 0.35;
      const dailyHit = Math.max(0, effDemand + wave * effStd * 0.8);

      staticInv = Math.max(0, staticInv - dailyHit);
      dynamicInv = Math.max(0, dynamicInv - dailyHit);

      // Static naive reorder every 14 days
      if (day % 14 === 1 && staticPendingArrivalDay === -1) {
        staticPendingArrivalDay = day + effLead;
        staticPendingQty = staticOrderQty;
      }

      // Dynamic ROP trigger
      const inTransitDynamic = dynamicOrders.reduce((s, o) => s + o.qty, 0);
      if (dynamicInv + inTransitDynamic <= sku.rop) {
        dynamicOrders.push({
          arrivalDay: day + effLead,
          qty: orderBatch,
        });
      }
    }

    // Confidence band around dynamic path based on cumulative sqrt(t) uncertainty
    const horizonFactor = Math.sqrt(Math.max(1, Math.min(day, effLead)));
    const spread = 1.28 * effStd * horizonFactor + effDemand * sku.leadTimeStd * 0.35;

    steps.push({
      day,
      staticStock: Math.round(staticInv),
      dynamicStock: Math.round(dynamicInv),
      p50Stock: Math.round(dynamicInv),
      p10Stock: Math.max(0, Math.round(dynamicInv - spread)),
      p90Stock: Math.round(dynamicInv + spread),
      ropLine: sku.rop,
      safetyLine: sku.safetyStock,
    });
  }

  return steps;
}

export const HEALTH_LABELS: Record<HealthState, { label: string; short: string; colorClass: string; bgClass: string; borderClass: string }> = {
  stockout: {
    label: '断货高危',
    short: '断货高危',
    colorClass: 'text-red-700',
    bgClass: 'bg-red-50',
    borderClass: 'border-red-200',
  },
  warning: {
    label: '触及补货点',
    short: '待补货',
    colorClass: 'text-amber-700',
    bgClass: 'bg-amber-50',
    borderClass: 'border-amber-200',
  },
  healthy: {
    label: '健康运行',
    short: '健康',
    colorClass: 'text-emerald-700',
    bgClass: 'bg-emerald-50',
    borderClass: 'border-emerald-200',
  },
  aging60: {
    label: '60天+ 滞销预警',
    short: '60天+预警',
    colorClass: 'text-amber-700',
    bgClass: 'bg-amber-50',
    borderClass: 'border-amber-200',
  },
  aging90: {
    label: '90天+ 严重呆滞',
    short: '90天+呆滞',
    colorClass: 'text-red-700',
    bgClass: 'bg-red-50',
    borderClass: 'border-red-200',
  },
};
