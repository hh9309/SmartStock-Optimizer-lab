import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  ChevronRight,
  Eye,
  EyeOff,
  KeyRound,
  Send,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import type { AnalyzedSku } from '../types/inventory';

interface AiGuideModuleProps {
  skus: AnalyzedSku[];
  caseTitle: string;
}

type LlmModelId = 'gemini-3-flash' | 'deepseek-v4-pro';

interface ChatTurn {
  id: string;
  role: 'user' | 'assistant';
  modelLabel?: string;
  content: string;
}

interface KnowledgeSlice {
  id: string;
  title: string;
  tag: '模型与分类' | '补货与交期' | '呆滞与仓网';
  formula: string;
  summary: string;
  keyTakeaway: string;
  misconception: string;
  actionRule: string;
  promptTemplate: string;
}

const MODEL_OPTIONS: {
  id: LlmModelId;
  name: string;
  provider: string;
  apiModel: string;
  desc: string;
}[] = [
  {
    id: 'gemini-3-flash',
    name: 'gemini 3 flash',
    provider: 'Google Gemini REST API (浏览器直连)',
    apiModel: 'gemini-3-flash-preview',
    desc: '低延迟高性价比推理，支持浏览器跨域直连调用，适合 GitHub Pages 纯静态部署。',
  },
  {
    id: 'deepseek-v4-pro',
    name: 'deepseek-v4-pro',
    provider: 'DeepSeek Chat Completions API',
    apiModel: 'deepseek-v4-pro',
    desc: '深度中文供应链与数学规划分析，需填入 DeepSeek 平台有效 API-Key 后调用。',
  },
];

const KNOWLEDGE_SLICES: KnowledgeSlice[] = [
  {
    id: 'abc-boundary',
    title: 'ABC-XYZ 九宫格边界与差异化服务水平',
    tag: '模型与分类',
    formula: 'ABC = 累计年化销售贡献 (80% / 95%) · XYZ = CV(σD / D̄)',
    summary:
      'ABC 衡量单品对营收的贡献权重，XYZ 衡量日销量的稳定程度（CV ≤ 0.25 为 X 稳定态，CV > 0.60 为 Z 剧烈波动）。将高价值高稳定的 AX 类与低价值高波动的 CZ 类放在同一套安全库存标准下，必然造成“爆款缺货、长尾积压”的双重失衡。',
    keyTakeaway: '项目落地：在「ABC-XYZ 矩阵分类器」中可拖动滑块校准 A/B 与 X/Y 边界，九宫格会自动匹配差异化策略。',
    misconception: '误区：全仓库一刀切设定 98% 服务水平 (Z=2.05)，导致 CZ 长尾品囤积大量低周转安全库存。',
    actionRule: '正解：AX/AY 维持 96%–98% 严防断货；BX/BY 设为 93%–95%；CZ 降至 85% 或转按单采购与小步试单。',
    promptTemplate:
      '请结合当前切片的 ABC-XYZ 分布，指出哪些高波动低贡献 SKU 被过度备货，并给出各象限差异化服务水平建议。',
  },
  {
    id: 'leadtime-nonlinear',
    title: '交期波动 σ_L 对安全库存的非线性放大效应',
    tag: '补货与交期',
    formula: 'SS = Z_α · √( L̄·σD² + D̄_adj²·σL² )',
    summary:
      '在联合方差公式中，供应商交期标准差 σL 与日均销量 D̄_adj 相乘后再取平方。这意味着日销量越大的爆款，供应商哪怕只延迟 2–3 天，其所需安全库存的增量也会呈平方级飙升，远超日常销量起伏带来的影响。',
    keyTakeaway: '项目落地：可在「库存代数与评分引擎」的方差分解条中直接观察销量方差与交期方差的占资比重。',
    misconception: '误区：计算安全库存只看近 30 天销量波动 σD，默认采购交期永远按合同固定天数准时到货。',
    actionRule: '正解：对跨境海运或排产波动大的 A 类爆款，优先考核供应商准交率并压缩 σL，每压降 1 天交期方差即可释放可观现金流。',
    promptTemplate:
      '请分析当前高销量 SKU 中，交期标准差 σL 对安全库存的放大影响，并给出供应商交期管控重点。',
  },
  {
    id: 'trend-rop-trigger',
    title: '趋势修正日均需求与可用库存头寸判定',
    tag: '补货与交期',
    formula: 'D̄_adj = D̄ × (1 + 0.45γ) · 触发条件：(现货 + 在途) ≤ ROP',
    summary:
      '销量处于爬坡期（趋势斜率 γ > 0）时，历史均值会低估未来交期内的消耗速度，因此引擎引入阻尼趋势因子修正 D̄_adj。同时再订货点必须对比“现货 + 在途库存”的总头寸，避免上一批海运或采购尚在途中时重复下达采购单。',
    keyTakeaway: '项目落地：「动态安全库存与 ROP」模块会依据近 14 日销量斜率实时重算 ROP 线与 32 天锯齿补货轨迹。',
    misconception: '误区：仅看仓库现有库存低于阈值就下单，忽略已在途货量，导致到货重叠瞬间爆仓。',
    actionRule: '正解：严格以 (OnHand + InTransit) ≤ ROP 作为下单红线，并用 0.45 阻尼系数避免短期脉冲引发过度追单。',
    promptTemplate:
      '检查当前切片中已触及 ROP 但包含在途库存的 SKU，判断哪些需要立即追单、哪些可等待在途入库。',
  },
  {
    id: 'service-marginal-cost',
    title: '服务水平 α 在 95%–99% 的边际占资拐点',
    tag: '模型与分类',
    formula: 'Z(95%) = 1.65 → Z(98%) = 2.05 (+24%) → Z(99.5%) = 2.58 (+56%)',
    summary:
      '正态分布尾部越接近 100%，所需的标准差倍数 Z_α 呈陡峭上升。将满足率从 95% 提升到 99.5% 仅增加 4.5 个百分点的履约保障，却需要额外多备 56% 的安全库存与流动资金，极易拖累高单价品类的资金周转率。',
    keyTakeaway: '项目落地：在「库存代数引擎」拖动 α 滑块，可直观看到红色尾风险面积缩小与资金占用的非线性权衡。',
    misconception: '误区：追求所有商品“永不断货（99.9%）”，忽视库存持有成本与新品迭代跌价风险。',
    actionRule: '正解：高毛利核心爆款定在 96%–98%；高客单 3C 或季节款建议锁在 92%–95%，用短频补货替代高额压货。',
    promptTemplate:
      '评估当前高单价或高库存 SKU 的服务水平设置是否过高，测算适度下调 α 后可释放的流动资金空间。',
  },
  {
    id: 'aging-clearance',
    title: '60/90 天呆滞库龄与沉没成本清仓拐点',
    tag: '呆滞与仓网',
    formula: '月资金损耗 = 库存货值 × (年化资金成本率 / 12) · 库龄红线 60d / 90d',
    summary:
      '零售与电商库存的年化资金成本、仓租及跌价损耗通常高达 18%–25%。库龄一旦跨越 60 天预警线且动销放缓，继续观望等待原价出清，累计持仓成本与过季贬值损失往往会迅速超过提前打折清仓的毛利让渡。',
    keyTakeaway: '项目落地：「呆滞预警与资金看板」自动高亮 61–90 天及 90 天+ 沉淀资金，并在导出中心生成清仓明细。',
    misconception: '误区：认为“只要不降价赔本卖就不算亏损”，把 60 天观察品拖成 120 天完全死货。',
    actionRule: '正解：库龄达 60 天即绑定 A 类爆款做 8 折关联搭售；突破 90 天坚决启动 65 折梯级清仓以回笼现金流。',
    promptTemplate:
      '针对当前切片中库龄超过 60 天与 90 天的呆滞 SKU，设计一套可落地的阶梯清仓与关联搭售方案。',
  },
  {
    id: 'expiry-batch-guard',
    title: '效期刚性品（美妆/快消）临期熔断与停补规则',
    tag: '呆滞与仓网',
    formula: '停补熔断：ageDays ≥ 75 或 剩余效期 ≤ 150 天',
    summary:
      '美妆护肤与食品饮料具备刚性保质期约束，剩余效期低于 5 个月（150 天）时主流平台动销率会断崖式下跌，低于 90 天则面临拒收或销毁核销。此类商品即使表面库存接近 ROP，也严禁机械触发常规补货。',
    keyTakeaway: '项目落地：引擎在库龄 ≥ 75 天或临期触发健康分重度扣减时，会自动将建议采购量清零并切换为清仓动作。',
    misconception: '误区：补货系统未接入效期与库龄状态，一边在临期促销、一边又自动生成新采购单。',
    actionRule: '正解：对剩余效期 ≤ 150 天单品立即锁死自动请购，优先以正装买赠或效期特卖渠道快速出清旧批次。',
    promptTemplate:
      '排查当前切片中是否存在高库龄或临期风险 SKU，给出停补边界与效期去化优先级建议。',
  },
  {
    id: 'moq-lot-sizing',
    title: '起订量 (MOQ) 约束对周转天数 (DIO) 的隐性推高',
    tag: '补货与交期',
    formula: '周期平均库存 ≈ SS + Q_order / 2 （Q_order ≥ MOQ）',
    summary:
      '当供应商要求的最小起订量 (MOQ) 远高于 SKU 的 30 天销量时，即便单次采购金额看似享受到阶梯低价，实际会强行拉长单批消化周期至 60–90 天以上，直接制造后续呆滞库存并放大仓储与资金占用风险。',
    keyTakeaway: '项目落地：「补货方案健康对比器」对比静态大单与动态 ROP 批量的平均 DIO 与资金占用差异。',
    misconception: '误区：为了拿供应商 3% 的批量折扣，盲目接受高于 2 个月销量的 MOQ。',
    actionRule: '正解：对于 B/C 类或季节波动品，宁可溢价 5% 协商拆单降 MOQ，也要将单次采购覆盖控制在 21–30 天以内。',
    promptTemplate:
      '分析当前 SKU 的 MOQ 与日均销量比例，指出哪些 SKU 因起订量过高存在潜在积压风险。',
  },
  {
    id: 'transfer-vs-po',
    title: '跨仓调拨 vs 向供应商直采的成本与时效阈值',
    tag: '呆滞与仓网',
    formula: '调拨优先条件：区域仓缺货(DOS < L̄) ∧ 兄弟仓冗余(age ≥ 60d)',
    summary:
      '多仓运营中极易出现“华东仓断货、华南仓积压”的区域错配。国内干线调拨通常仅需 2–4 天且无需新增货款支出，而向工厂重新排产下单需等待 15–25 天并再次锁定营运资金。',
    keyTakeaway: '项目落地：在「多仓调拨协同」案例中，系统会自动标注可优先调拨的源仓库及可用余量。',
    misconception: '误区：各区域仓独立核算、各自向供应商请购，导致全网库存总量膨胀却依然局部断货。',
    actionRule: '正解：触发补货前先检索跨仓冗余余量，优先完成内部调拨填补急缺口，仅对全网净缺口下达外部采购单。',
    promptTemplate:
      '评估当前数据中是否存在“一方缺货、另一方积压”或跨仓调拨优化空间，给出具体执行顺序。',
  },
];

export const AiGuideModule: React.FC<AiGuideModuleProps> = ({ skus, caseTitle }) => {
  const [question, setQuestion] = useState(
    '请诊断当前切片库存最大的断货与呆滞隐患，并按优先级给出今日采购与清仓行动清单。'
  );
  const [activeSliceId, setActiveSliceId] = useState<string>(KNOWLEDGE_SLICES[0].id);
  const [sliceCategory, setSliceCategory] = useState<'ALL' | KnowledgeSlice['tag']>('ALL');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatTurn[]>([]);

  // Confirmed browser-side LLM configuration (strictly requires API-Key before any call)
  const [confirmedApiKey, setConfirmedApiKey] = useState<string>('');
  const [confirmedModel, setConfirmedModel] = useState<LlmModelId>('gemini-3-flash');

  // Settings modal state
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [draftApiKey, setDraftApiKey] = useState('');
  const [draftModel, setDraftModel] = useState<LlmModelId>('gemini-3-flash');
  const [showKey, setShowKey] = useState(false);
  const [modalNotice, setModalNotice] = useState<string | null>(null);

  const isKeyConfigured = confirmedApiKey.trim().length > 0;

  const contextSummary = useMemo(() => {
    const totalVal = skus.reduce((s, k) => s + k.inventoryValue, 0);
    const risks = skus
      .filter((k) => k.healthState === 'stockout' || k.healthState === 'warning')
      .map(
        (k) =>
          `${k.skuCode}(${k.name}, ${k.abcXyz}, 现货${k.onHand}, 在途${k.inTransit}, ROP=${k.rop}, 可售${k.daysOfSupply.toFixed(
            1
          )}天, 建议买${k.suggestedOrderQty}件)`
      )
      .join('; ');
    const aged = skus
      .filter((k) => k.ageDays >= 60)
      .map(
        (k) =>
          `${k.skuCode}(${k.name}, 库龄${k.ageDays}天, 占资¥${Math.round(
            k.inventoryValue
          )}, 建议:${k.clearanceTier})`
      )
      .join('; ');

    return `场景: ${caseTitle}
当前切片SKU数: ${skus.length}, 总库存货值: ¥${Math.round(totalVal).toLocaleString()}
断货/待补SKU: ${risks || '无'}
60天+呆滞SKU: ${aged || '无'}`;
  }, [skus, caseTitle]);

  const activeSlice = useMemo(
    () => KNOWLEDGE_SLICES.find((s) => s.id === activeSliceId) || KNOWLEDGE_SLICES[0],
    [activeSliceId]
  );

  const openSettingsDialog = (notice?: string) => {
    setDraftApiKey(confirmedApiKey);
    setDraftModel(confirmedModel);
    setModalNotice(notice || null);
    setSettingsOpen(true);
  };

  const handleConfirmModel = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draftApiKey.trim();
    if (!trimmed) {
      setModalNotice('请先手工输入有效的 API-Key 后再确认大模型。');
      return;
    }
    setConfirmedApiKey(trimmed);
    setConfirmedModel(draftModel);
    setModalNotice(null);
    setErrorMsg(null);
    setSettingsOpen(false);
  };

  const handleClearConfig = () => {
    setConfirmedApiKey('');
    setDraftApiKey('');
    setModalNotice('已清除本地 API-Key 配置，调用大模型前需重新输入。');
  };

  const callBrowserLlm = async (promptText: string): Promise<string> => {
    const systemInstruction = `你是 SmartStock Optimizer 的首席供应链与库存优化顾问，专精于零售电商动态安全库存 (SS)、再订货点 (ROP)、ABC-XYZ 分类矩阵、交期波动建模与呆滞库存去化。
请严格遵循以下要求：
1. 全程使用专业、精炼、易懂的简体中文作答，紧扣当前切片中的 SKU 编号、库龄天数、ROP 缺口与资金占用。
2. 输出结构包含：【核心诊断结论】、【量化风险与资金测算】、【可执行补货/清仓动作清单】。
3. 控制篇幅在 450~700 字，使用清晰分点。`;

    const fullUserContent = `【当前业务切片数据摘要】
${contextSummary}

【关联知识切片主题】
${activeSlice.title} — ${activeSlice.actionRule}

【用户问诊问题】
${promptText}`;

    if (confirmedModel === 'gemini-3-flash') {
      const endpoint =
        'https://generativelanguage.googleapis.com/v1beta/models/gemini-3-flash-preview:generateContent';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': confirmedApiKey,
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: systemInstruction }],
          },
          contents: [
            {
              role: 'user',
              parts: [{ text: fullUserContent }],
            },
          ],
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg =
          data?.error?.message || `Gemini API 返回错误 (HTTP ${res.status})`;
        throw new Error(msg);
      }

      const text = data?.candidates?.[0]?.content?.parts
        ?.map((p: { text?: string }) => p.text || '')
        .join('')
        .trim();
      if (!text) {
        throw new Error('Gemini 3 Flash 返回内容为空，请检查 API-Key 权限或重试。');
      }
      return text;
    }

    // deepseek-v4-pro browser fetch
    const dsRes = await fetch('https://api.deepseek.com/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${confirmedApiKey}`,
      },
      body: JSON.stringify({
        model: 'deepseek-v4-pro',
        messages: [
          { role: 'system', content: systemInstruction },
          { role: 'user', content: fullUserContent },
        ],
        stream: false,
      }),
    });

    const dsData = await dsRes.json().catch(() => ({}));
    if (!dsRes.ok) {
      const msg =
        dsData?.error?.message || `DeepSeek API 返回错误 (HTTP ${dsRes.status})`;
      throw new Error(msg);
    }

    const dsText = dsData?.choices?.[0]?.message?.content?.trim();
    if (!dsText) {
      throw new Error('DeepSeek-V4-Pro 返回内容为空，请重试。');
    }
    return dsText;
  };

  const runDiagnosis = async (customPrompt?: string) => {
    const q = (customPrompt ?? question).trim();
    if (!q) return;

    // Enforce API-Key requirement before ANY LLM call
    if (!isKeyConfigured) {
      openSettingsDialog('所有大模型调用必须先输入 API-Key 并点击「确认大模型」。');
      return;
    }

    if (customPrompt) setQuestion(customPrompt);
    setLoading(true);
    setErrorMsg(null);

    const userMsg: ChatTurn = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: q,
    };
    setMessages((prev) => [...prev, userMsg]);

    try {
      const replyText = await callBrowserLlm(q);
      const assistantMsg: ChatTurn = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        modelLabel: confirmedModel,
        content: replyText,
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err: unknown) {
      const rawMsg = err instanceof Error ? err.message : '浏览器调用异常';
      const corsHint =
        rawMsg.toLowerCase().includes('failed to fetch') &&
        confirmedModel === 'deepseek-v4-pro'
          ? '（提示：若浏览器触发 CORS 跨域拦截，建议切换为支持浏览器直连的 gemini 3 flash，或在允许 CORS 的中转环境下使用 DeepSeek。）'
          : '';
      setErrorMsg(`大模型调用失败：${rawMsg}${corsHint}`);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
      {/* Left: AI Diagnosis & Q&A Dialog Workbench */}
      <div className="xl:col-span-7 bg-white border border-slate-200/90 rounded-xl p-6 flex flex-col justify-between space-y-5">
        <div>
          {/* Header with Right-Most Gear Settings Icon */}
          <div className="flex items-start justify-between gap-4 mb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                AI 断货与滞销深度问诊工作台
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                浏览器直连调用 · 已挂载当前切片 {skus.length} 款 SKU 实时数据
              </p>
            </div>

            <button
              type="button"
              onClick={() => openSettingsDialog()}
              aria-label="设置大模型与 API-Key"
              className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer shrink-0 ${
                isKeyConfigured
                  ? 'border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100'
                  : 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
              }`}
            >
              <span className="font-mono whitespace-nowrap">
                {isKeyConfigured ? confirmedModel : '请先设置 API-Key'}
              </span>
              <Settings className="w-4 h-4 text-slate-600" />
            </button>
          </div>

          {/* API-Key Mandatory Gate Notice when unconfigured */}
          {!isKeyConfigured && (
            <div className="mb-4 p-3.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2 text-slate-700">
                <KeyRound className="w-4 h-4 text-amber-600 shrink-0" />
                <span>
                  为适配 GitHub 浏览器直连部署，调用大模型前必须先点击右上角齿轮图标输入 API-Key。
                </span>
              </div>
              <button
                type="button"
                onClick={() => openSettingsDialog()}
                className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-md font-medium whitespace-nowrap shrink-0 cursor-pointer"
              >
                去配置
              </button>
            </div>
          )}

          {/* Quick Prompt Buttons */}
          <div className="flex flex-wrap gap-2 mb-4">
            {[
              '排查当前最大断货风险及应急补货方案',
              '生成 60/90 天以上呆滞品清仓与资金回笼策略',
              '优化当前 ABC-XYZ 各象限的服务水平参数',
            ].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => runDiagnosis(preset)}
                disabled={loading}
                className="px-3 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
              >
                {preset}
              </button>
            ))}
          </div>

          {/* Q&A Input Bar */}
          <div className="flex flex-col sm:flex-row gap-2.5">
            <textarea
              rows={2}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="输入具体的 SKU 问题、交期异常或清仓诉求..."
              className="flex-1 px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-blue-600 resize-none"
            />
            <button
              type="button"
              onClick={() => runDiagnosis()}
              disabled={loading || !question.trim()}
              className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 text-sm font-medium bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Send className="w-4 h-4" />
              <span>{loading ? '诊断分析中...' : '开始诊断'}</span>
            </button>
          </div>
        </div>

        {/* Q&A Conversation Dialog Output Area */}
        <div className="min-h-[320px] max-h-[480px] overflow-y-auto border border-slate-200/80 rounded-xl bg-slate-50/50 p-5 space-y-4">
          {messages.length === 0 && !loading && !errorMsg && (
            <div className="h-full flex flex-col items-center justify-center text-center py-10 text-slate-400">
              <BookOpen className="w-7 h-7 mb-2.5 text-slate-300" />
              <div className="text-sm font-medium text-slate-600">
                大模型问诊对话框就绪
              </div>
              <p className="text-xs text-slate-400 mt-1 max-w-md">
                {isKeyConfigured
                  ? `已选定 ${confirmedModel}，点击“开始诊断”或快捷问题即可从浏览器发起实时分析。`
                  : '请先点击右上角齿轮图标，手工输入 API-Key 并确认大模型。'}
              </p>
            </div>
          )}

          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`rounded-xl p-4 text-xs leading-relaxed ${
                msg.role === 'user'
                  ? 'bg-blue-600 text-white ml-8'
                  : 'bg-white border border-slate-200/90 text-slate-800 mr-4'
              }`}
            >
              <div
                className={`text-[11px] font-mono mb-1.5 ${
                  msg.role === 'user' ? 'text-blue-100' : 'text-slate-400'
                }`}
              >
                {msg.role === 'user' ? '采购/运营提问' : `模型回复 · ${msg.modelLabel}`}
              </div>
              <div className="whitespace-pre-wrap">{msg.content}</div>
            </div>
          ))}

          {loading && (
            <div className="bg-white border border-slate-200/90 rounded-xl p-4 mr-4 space-y-2.5 animate-pulse">
              <div className="h-3 bg-slate-200 rounded w-1/4" />
              <div className="h-3 bg-slate-200 rounded w-full" />
              <div className="h-3 bg-slate-200 rounded w-5/6" />
              <div className="h-3 bg-slate-200 rounded w-3/4" />
            </div>
          )}

          {!loading && errorMsg && (
            <div className="p-4 bg-red-50 border border-red-200 rounded-lg flex items-start gap-2.5 text-xs text-red-800">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
              <div>
                <div className="font-semibold">诊断请求未能完成</div>
                <p className="mt-1 text-red-700 leading-relaxed">{errorMsg}</p>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Right: Interactive Inventory Knowledge Slices */}
      <div className="xl:col-span-5 bg-white border border-slate-200/90 rounded-xl p-6 space-y-4">
        <div>
          <h3 className="text-base font-semibold text-slate-900">库存要素切片知识导引</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            涵盖 8 大核心库存决策边界、公式机制与避坑指南，点击展开并可一键带入左侧大模型诊断
          </p>
        </div>

        {/* Category Slice Tabs */}
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {(['ALL', '模型与分类', '补货与交期', '呆滞与仓网'] as const).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSliceCategory(cat)}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                sliceCategory === cat
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {cat === 'ALL' ? `全部要素 (${KNOWLEDGE_SLICES.length})` : cat}
            </button>
          ))}
        </div>

        <div className="space-y-2.5 max-h-[600px] overflow-y-auto pr-1">
          {KNOWLEDGE_SLICES.filter(
            (s) => sliceCategory === 'ALL' || s.tag === sliceCategory
          ).map((slice) => {
            const isActive = slice.id === activeSliceId;
            return (
              <div
                key={slice.id}
                className={`rounded-xl border transition-colors ${
                  isActive
                    ? 'border-blue-600 bg-blue-50/30'
                    : 'border-slate-200/80 bg-white hover:border-slate-300'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setActiveSliceId(slice.id)}
                  className="w-full text-left p-3.5 flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div>
                    <div className="text-[11px] text-slate-500">{slice.tag}</div>
                    <div className="text-xs font-semibold text-slate-900 mt-0.5">
                      {slice.title}
                    </div>
                  </div>
                  <ChevronRight
                    className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${
                      isActive ? 'rotate-90 text-blue-600' : ''
                    }`}
                  />
                </button>

                {isActive && (
                  <div className="px-3.5 pb-4 pt-2 border-t border-slate-200/60 space-y-2.5 text-xs">
                    <div className="font-mono text-[11px] text-slate-800 bg-slate-100/90 border border-slate-200/70 px-2.5 py-1.5 rounded-md">
                      {slice.formula}
                    </div>
                    <p className="text-slate-600 leading-relaxed">{slice.summary}</p>
                    <div className="text-slate-700 bg-white border border-slate-200/80 px-3 py-2 rounded-lg leading-relaxed">
                      {slice.keyTakeaway}
                    </div>
                    <div className="text-red-700 bg-red-50/80 px-3 py-2 rounded-lg leading-relaxed">
                      {slice.misconception}
                    </div>
                    <div className="text-emerald-800 bg-emerald-50/80 px-3 py-2 rounded-lg leading-relaxed">
                      {slice.actionRule}
                    </div>
                    <button
                      type="button"
                      onClick={() => runDiagnosis(slice.promptTemplate)}
                      disabled={loading}
                      className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline cursor-pointer"
                    >
                      <span>用此原理诊断当前库存数据 →</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Model Configuration Dialog Modal */}
      {settingsOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="llm-settings-title"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg shadow-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 id="llm-settings-title" className="text-base font-semibold text-slate-900">
                  大模型参数与 API-Key 设置
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  浏览器直连模式（适用于 GitHub Pages 静态部署）
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md cursor-pointer"
                aria-label="关闭设置对话框"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmModel} className="p-6 space-y-5">
              {modalNotice && (
                <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-800">
                  {modalNotice}
                </div>
              )}

              {/* Step 1: Manual API-Key Input */}
              <div>
                <label className="block text-xs font-semibold text-slate-900 mb-1.5">
                  1. 手工输入 API-Key（必填）
                </label>
                <div className="relative">
                  <input
                    type={showKey ? 'text' : 'password'}
                    value={draftApiKey}
                    onChange={(e) => setDraftApiKey(e.target.value)}
                    placeholder="输入 AIza... (Gemini) 或 sk-... (DeepSeek)"
                    autoComplete="off"
                    className="w-full pl-3.5 pr-10 py-2.5 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-blue-600"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                    aria-label={showKey ? '隐藏密钥' : '显示密钥'}
                  >
                    {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 mt-1.5 leading-relaxed">
                  密钥仅保留在当前浏览器会话内存中用于直连请求，不会上传至第三方服务器；请勿在公共设备上保存。
                </p>
              </div>

              {/* Step 2: Select Model */}
              <div>
                <div className="text-xs font-semibold text-slate-900 mb-2">
                  2. 选择大模型
                </div>
                <div className="grid grid-cols-1 gap-2.5">
                  {MODEL_OPTIONS.map((opt) => {
                    const selected = draftModel === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setDraftModel(opt.id)}
                        className={`text-left p-3.5 rounded-lg border transition-colors cursor-pointer ${
                          selected
                            ? 'border-blue-600 bg-blue-50/40 ring-1 ring-blue-600/20'
                            : 'border-slate-200 hover:border-slate-300 bg-white'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-mono text-xs font-semibold text-slate-900">
                            {opt.name}
                          </span>
                          <span className="text-[11px] text-slate-500">{opt.provider}</span>
                        </div>
                        <p className="text-[11px] text-slate-600 mt-1 leading-relaxed">
                          {opt.desc}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Step 3: Confirm Button */}
              <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-3">
                {isKeyConfigured ? (
                  <button
                    type="button"
                    onClick={handleClearConfig}
                    className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-red-700 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>清除密钥</span>
                  </button>
                ) : (
                  <div />
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSettingsOpen(false)}
                    className="px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                  >
                    取消
                  </button>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>3. 确认大模型</span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
