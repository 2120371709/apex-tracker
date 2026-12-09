/**
 * Apex 开箱记录 - 核心纯函数算法引擎
 *
 * 设计原则：
 * 1. 所有金额均以整数“分（cents）”参与运算，避免 JS 浮点数精度误差；
 * 2. 所有计算均为无副作用纯函数，便于自动化单元测试与状态一致性校验。
 */

/** 默认保底箱数（Apex 官方传家宝 500 抽必出保底） */
export const DEFAULT_PITY = 500;

/** 将“元”安全转换为整数“分” */
export function yuanToCents(yuan) {
  const n = Number(yuan);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.round(n * 100);
}

/** 将整数“分”转换为数值“元” */
export function centsToYuan(cents) {
  const n = Number(cents);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n) / 100;
}

/**
 * 格式化数字（带千分位，最多保留 2 位小数并去掉多余尾零）
 */
export function formatNumber(num) {
  if (!Number.isFinite(num)) return '0';
  const rounded = Math.round(num * 100) / 100;
  const parts = String(rounded).split('.');
  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return parts.join('.');
}

/** 将“分”格式化为人民币展示文本 */
export function formatMoney(cents) {
  return '¥' + formatNumber(centsToYuan(cents));
}

/**
 * 计算核心保底与花费统计指标
 *
 * @param {object} state 当前应用状态（v3）
 * @returns {object} 派生统计结果
 */
export function computeMetrics(state) {
  const pity = state.pity > 0 ? Math.floor(state.pity) : DEFAULT_PITY;
  const round = Math.max(0, Math.floor(state.round || 0));
  const remain = pity - round;
  const progress = Math.min(round / pity, 1);

  const total = Math.max(0, Math.floor(state.total || 0));
  const totalPaidPacks = Math.max(0, Math.floor(state.totalPaidPacks || 0));
  const totalFreePacks = Math.max(0, total - totalPaidPacks);
  const spendCents = Math.max(0, Math.round(state.spendCents || 0));
  const roundCostCents = Math.max(0, Math.round(state.roundCostCents || 0));
  const roundPaidPacks = Math.max(0, Math.floor(state.roundPaidPacks || 0));
  const roundFreePacks = Math.max(0, round - roundPaidPacks);

  // 区分“付费包均价”与“综合摊薄均价”，解决免费箱拉偏保底预估成本的问题
  const paidAvgCents = totalPaidPacks > 0 && spendCents > 0
    ? Math.round(spendCents / totalPaidPacks)
    : 0;
  const overallAvgCents = total > 0 && spendCents > 0
    ? Math.round(spendCents / total)
    : 0;

  // 若剩余箱数全部靠买箱冲保底，优先用付费单包均价估算
  const unitForEstimate = paidAvgCents > 0 ? paidAvgCents : overallAvgCents;
  const estLeftCostCents = remain > 0 && unitForEstimate > 0
    ? remain * unitForEstimate
    : 0;

  // 传家宝历史平均统计
  const heirlooms = Array.isArray(state.heirlooms) ? state.heirlooms : [];
  let avgHeirloomPacks = 0;
  let avgHeirloomCostCents = 0;
  if (heirlooms.length > 0) {
    let sumAt = 0;
    let sumCost = 0;
    for (const h of heirlooms) {
      sumAt += Math.max(0, Math.floor(h.at || 0));
      sumCost += Math.max(0, Math.round(h.costCents || 0));
    }
    avgHeirloomPacks = Math.round(sumAt / heirlooms.length);
    avgHeirloomCostCents = Math.round(sumCost / heirlooms.length);
  }

  return {
    pity,
    round,
    remain,
    isOverPity: remain <= 0,
    progress,
    total,
    totalPaidPacks,
    totalFreePacks,
    spendCents,
    roundCostCents,
    roundPaidPacks,
    roundFreePacks,
    paidAvgCents,
    overallAvgCents,
    estLeftCostCents,
    heirloomCount: heirlooms.length,
    avgHeirloomPacks,
    avgHeirloomCostCents,
  };
}

/**
 * 根据单轮出货箱数评定“欧非等级”
 *
 * @param {number} at 出货时的本轮开箱数
 * @param {number} pity 保底阈值（默认 500）
 */
export function evaluateLuck(at, pity = DEFAULT_PITY) {
  const ratio = pity > 0 ? at / pity : 1;
  if (at <= 0) return { label: '补录', level: 'normal' };
  if (ratio <= 0.2) return { label: '天选欧皇', level: 'god' };
  if (ratio <= 0.5) return { label: '手气很欧', level: 'lucky' };
  if (ratio <= 0.85) return { label: '中规中矩', level: 'normal' };
  return { label: '保底战神', level: 'pity' };
}

/**
 * Apex 英雄官方账号等级免费组合包精确换算
 *
 * 官方规则（总计 2000 级 = 544 包）：
 * - 基础阶（tier = 0，1~500 级，共 199 包）：
 *   * 2~20 级：每 1 级 1 包（19 包）
 *   * 22~300 级：每 2 级 1 包（140 包）
 *   * 305~500 级：每 5 级 1 包（40 包）
 * - 巅峰阶（tier = 1/2/3，每阶 1~500 级，每阶 115 包，3 阶共 345 包）：
 *   * 1~100 级：每 10 级 1 包（10 包）
 *   * 101~200 级：每 8 级 1 包（13 包）
 *   * 201~300 级：每 6 级 1 包（17 包）
 *   * 301~400 级：每 4 级 1 包（25 包）
 *   * 401~500 级：每 2 级 1 包（50 包）
 *
 * @param {number} prestigeTier 巅峰阶数：0（未巅峰）、1（巅峰1阶）、2（巅峰2阶）、3（巅峰3阶）
 * @param {number} levelInTier 当前阶内等级（1~500）
 */
export function calcLevelPacks(prestigeTier, levelInTier) {
  const tier = Math.max(0, Math.min(3, Math.floor(Number(prestigeTier) || 0)));
  const lvl = Math.max(1, Math.min(500, Math.floor(Number(levelInTier) || 1)));

  const calcBaseTier = (l) => {
    let packs = 0;
    if (l >= 2) {
      packs += Math.min(l, 20) - 1;
    }
    if (l >= 22) {
      packs += Math.floor((Math.min(l, 300) - 20) / 2);
    }
    if (l >= 305) {
      packs += Math.floor((Math.min(l, 500) - 300) / 5);
    }
    return packs;
  };

  const calcPrestigeTier = (l) => {
    let packs = 0;
    // 1~100：10, 20, ..., 100（满 100 级 = 10）
    packs += Math.floor(Math.min(l, 100) / 10);
    // 101~200：104, 112, ..., 200（满 200 级增 13）
    if (l > 100) {
      packs += Math.floor((Math.min(l, 200) - 100 + 4) / 8);
    }
    // 201~300：204, 210, ..., 300（满 300 级增 17）
    if (l > 200) {
      packs += Math.floor((Math.min(l, 300) - 200 + 2) / 6);
    }
    // 301~400：304, 308, ..., 400（满 400 级增 25）
    if (l > 300) {
      packs += Math.floor((Math.min(l, 400) - 300) / 4);
    }
    // 401~500：402, 404, ..., 500（满 500 级增 50）
    if (l > 400) {
      packs += Math.floor((Math.min(l, 500) - 400) / 2);
    }
    return packs;
  };

  if (tier === 0) {
    return {
      totalLevel: lvl,
      levelPacks: calcBaseTier(lvl),
    };
  }

  // 已完成基础 500 级（199 包）+ 已完成的前置巅峰阶（每阶 115 包）+ 当前阶
  const completedPacks = 199 + (tier - 1) * 115;
  const currentPacks = calcPrestigeTier(lvl);
  return {
    totalLevel: tier * 500 + lvl,
    levelPacks: completedPacks + currentPacks,
  };
}

/**
 * 综合历史开箱估算器（账号等级 + 赛季通行证 + 额外活动/购买）
 *
 * @param {object} params 估算参数
 * @param {number} params.prestigeTier 巅峰阶数（0~3）
 * @param {number} params.levelInTier 当前阶内等级（1~500）
 * @param {number} params.freePassCount 打满的免费赛季通行证数（约 7 包/季）
 * @param {number} params.paidPassCount 打满的付费高级通行证数（约 14 包/季）
 * @param {number} params.extraPacks 额外活动/任务/直购估算箱数
 * @param {number} params.claimedHeirlooms 已开出的传家宝次数（估算本轮进度时可扣除）
 */
export function estimateHistoryPacks(params) {
  const { totalLevel, levelPacks } = calcLevelPacks(
    params.prestigeTier,
    params.levelInTier
  );
  const freePassCount = Math.max(0, Math.floor(Number(params.freePassCount) || 0));
  const paidPassCount = Math.max(0, Math.floor(Number(params.paidPassCount) || 0));
  const extraPacks = Math.max(0, Math.floor(Number(params.extraPacks) || 0));

  const freePassPacks = freePassCount * 7;
  const paidPassPacks = paidPassCount * 14;
  const grandTotal = levelPacks + freePassPacks + paidPassPacks + extraPacks;

  return {
    totalLevel,
    levelPacks,
    freePassPacks,
    paidPassPacks,
    extraPacks,
    grandTotal,
  };
}
