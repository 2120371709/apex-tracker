/**
 * Apex 开箱记录 - 状态管理与双层持久化模块（v3）
 *
 * 核心职责：
 * 1. 管理单一事实来源的状态树与内存级撤销栈（不再将撤销栈冗余写入存储）；
 * 2. 自动无损迁移旧版 v2（apex_packs_v2）数据与旧版导出备份；
 * 3. 保证任何新增、修改花费、删除记录、出货操作下总账与传家宝档案严丝合缝；
 * 4. 双写 localStorage 与 Android 原生私有 JSON 文件，防止清理缓存丢数据。
 */

import { DEFAULT_PITY, yuanToCents } from './calc.js';

export const STORAGE_KEY_V3 = 'apex_packs_v3';
export const STORAGE_KEY_V2 = 'apex_packs_v2';
const MAX_LOG_ITEMS = 500;
const MAX_UNDO_STEPS = 30;

let idSeq = 0;
function genId(prefix) {
  idSeq += 1;
  return `${prefix}_${Date.now().toString(36)}_${idSeq.toString(36)}`;
}

/** 创建全新的空白 v3 状态 */
export function createBlankState() {
  return {
    version: 3,
    pity: DEFAULT_PITY,
    rid: 0,
    round: 0,
    roundPaidPacks: 0,
    roundCostCents: 0,
    total: 0,
    totalPaidPacks: 0,
    spendCents: 0,
    heirlooms: [],
    log: [],
  };
}

/**
 * 将任意合法的 v2 或 v3 原始对象规范化并迁移为 v3 状态
 * 若输入格式非法则抛出 Error。
 */
export function normalizeAndMigrate(raw) {
  if (!raw || typeof raw !== 'object') {
    throw new Error('备份数据格式无效');
  }
  if (typeof raw.round !== 'number' || !Number.isFinite(raw.round)) {
    throw new Error('缺少有效的本轮开箱数');
  }

  const base = createBlankState();
  const isV3 = raw.version === 3 || typeof raw.spendCents === 'number';

  base.pity = Number.isFinite(raw.pity) && raw.pity > 0 ? Math.floor(raw.pity) : DEFAULT_PITY;
  base.rid = Number.isFinite(raw.rid) && raw.rid >= 0 ? Math.floor(raw.rid) : 0;
  base.round = Math.max(0, Math.floor(raw.round));
  base.total = Number.isFinite(raw.total) && raw.total >= 0 ? Math.floor(raw.total) : base.round;

  if (isV3) {
    base.roundCostCents = Math.max(0, Math.round(Number(raw.roundCostCents) || 0));
    base.spendCents = Math.max(0, Math.round(Number(raw.spendCents) || 0));
    base.roundPaidPacks = Math.max(0, Math.floor(Number(raw.roundPaidPacks) || 0));
    base.totalPaidPacks = Math.max(0, Math.floor(Number(raw.totalPaidPacks) || 0));
  } else {
    // v2 兼容迁移：元 -> 分
    base.roundCostCents = yuanToCents(raw.roundCost);
    base.spendCents = yuanToCents(raw.spend);
  }

  const rawLogs = Array.isArray(raw.log) ? raw.log : [];
  base.log = rawLogs.slice(0, MAX_LOG_ITEMS).map((item) => {
    const type = item && item.type === 'hero' ? 'hero' : 'open';
    const n = Math.max(0, Math.floor(Number(item && item.n) || 0));
    const costCents = isV3 && typeof item.costCents === 'number'
      ? Math.max(0, Math.round(item.costCents))
      : yuanToCents(item && item.cost);
    const source = item && (item.source === 'paid' || item.source === 'free' || item.source === 'calc')
      ? item.source
      : (costCents > 0 ? 'paid' : 'free');
    return {
      id: (item && typeof item.id === 'string' && item.id) ? item.id : genId('l'),
      t: Number.isFinite(item && item.t) ? item.t : Date.now(),
      n,
      costCents,
      source,
      type,
      rid: Number.isFinite(item && item.rid) ? Math.floor(item.rid) : 0,
      note: item && typeof item.note === 'string' ? item.note.slice(0, 60) : '',
    };
  });

  // v2 迁移时从日志中推算付费箱数
  if (!isV3) {
    let totalPaid = 0;
    let roundPaid = 0;
    for (const rec of base.log) {
      if (rec.type === 'open' && rec.source === 'paid') {
        totalPaid += rec.n;
        if (rec.rid === base.rid) roundPaid += rec.n;
      }
    }
    base.totalPaidPacks = Math.min(totalPaid, base.total);
    base.roundPaidPacks = Math.min(roundPaid, base.round);
  }

  const rawHeirlooms = Array.isArray(raw.heirlooms) ? raw.heirlooms : [];
  // 为 v2 历史传家宝补齐 rid 映射（按时间从新到旧倒推）
  const heroLogs = base.log.filter((l) => l.type === 'hero');
  base.heirlooms = rawHeirlooms.map((h, idx) => {
    const costCents = isV3 && typeof h.costCents === 'number'
      ? Math.max(0, Math.round(h.costCents))
      : yuanToCents(h && h.cost);
    let inferredRid = Number.isFinite(h && h.rid) ? Math.floor(h.rid) : -1;
    if (inferredRid < 0) {
      if (heroLogs[idx] && Number.isFinite(heroLogs[idx].rid)) {
        inferredRid = heroLogs[idx].rid;
      } else {
        inferredRid = Math.max(0, base.rid - 1 - idx);
      }
    }
    return {
      id: (h && typeof h.id === 'string' && h.id) ? h.id : genId('h'),
      rid: inferredRid,
      t: Number.isFinite(h && h.t) ? h.t : Date.now(),
      at: Math.max(0, Math.floor(Number(h && h.at) || 0)),
      costCents,
      paidPacks: Math.max(0, Math.floor(Number(h && h.paidPacks) || 0)),
      name: h && typeof h.name === 'string' && h.name.trim() ? h.name.trim().slice(0, 40) : '传家宝碎片',
      note: h && typeof h.note === 'string' ? h.note.slice(0, 80) : '',
    };
  });

  return base;
}

/**
 * 创建状态仓库实例（支持注入自定义持久化适配器，便于单元测试与跨环境运行）
 */
export function createStore(persistenceAdapter) {
  const adapter = persistenceAdapter || {
    read: () => null,
    write: () => {},
  };

  let state = createBlankState();
  const undoStack = [];
  const listeners = new Set();

  function cloneState(s) {
    return JSON.parse(JSON.stringify(s));
  }

  function pushUndo() {
    undoStack.push(JSON.stringify(state));
    if (undoStack.length > MAX_UNDO_STEPS) {
      undoStack.shift();
    }
  }

  function persistAndNotify() {
    try {
      adapter.write(JSON.stringify(state));
    } catch {
      // 忽略存储写入异常，避免中断 UI
    }
    for (const fn of listeners) {
      fn(state);
    }
  }

  /** 初始化加载（含 v3 -> v2 自动降级读取与无损升级） */
  function init() {
    try {
      const rawStr = adapter.read();
      if (rawStr) {
        const parsed = JSON.parse(rawStr);
        state = normalizeAndMigrate(parsed);
        // 若是从 v2 迁移而来，立即写回 v3 格式
        if (parsed.version !== 3) {
          adapter.write(JSON.stringify(state));
        }
      }
    } catch {
      state = createBlankState();
    }
    return state;
  }

  function getState() {
    return state;
  }

  function canUndo() {
    return undoStack.length > 0;
  }

  function subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  /**
   * 新增一次开箱记录
   * @param {number} count 开箱数量（> 0）
   * @param {number} costYuan 花费（元，>= 0）
   * @param {'free'|'paid'|'calc'} source 来源类型
   * @param {string} note 备注
   */
  function addPacks(count, costYuan = 0, source = 'free', note = '') {
    const n = Math.floor(Number(count));
    if (!(n > 0)) return false;

    const costCents = yuanToCents(costYuan);
    const finalSource = costCents > 0 ? 'paid' : (source === 'calc' ? 'calc' : (source === 'paid' ? 'paid' : 'free'));
    const isPaid = finalSource === 'paid';

    pushUndo();
    state.round += n;
    state.total += n;
    state.roundCostCents += costCents;
    state.spendCents += costCents;
    if (isPaid) {
      state.roundPaidPacks += n;
      state.totalPaidPacks += n;
    }

    state.log.unshift({
      id: genId('l'),
      t: Date.now(),
      n,
      costCents,
      source: finalSource,
      type: 'open',
      rid: state.rid,
      note: String(note || '').trim().slice(0, 60),
    });
    if (state.log.length > MAX_LOG_ITEMS) {
      state.log.length = MAX_LOG_ITEMS;
    }

    persistAndNotify();
    return true;
  }

  /**
   * 记录本轮出传家宝并重置本轮计数
   * @param {string} name 兑换名称（默认“传家宝碎片”）
   * @param {string} note 备注
   */
  function recordHeirloom(name = '传家宝碎片', note = '') {
    if (state.round <= 0) {
      return { ok: false, reason: 'EMPTY_ROUND' };
    }
    pushUndo();
    const at = state.round;
    const costCents = state.roundCostCents;
    const paidPacks = state.roundPaidPacks;
    const currentRid = state.rid;
    const now = Date.now();
    const cleanName = String(name || '').trim().slice(0, 40) || '传家宝碎片';
    const cleanNote = String(note || '').trim().slice(0, 80);

    const heirloom = {
      id: genId('h'),
      rid: currentRid,
      t: now,
      at,
      costCents,
      paidPacks,
      name: cleanName,
      note: cleanNote,
    };

    state.heirlooms.unshift(heirloom);
    state.log.unshift({
      id: genId('l'),
      t: now,
      n: at,
      costCents,
      source: paidPacks > 0 ? 'paid' : 'free',
      type: 'hero',
      rid: currentRid,
      note: cleanName,
    });
    if (state.log.length > MAX_LOG_ITEMS) {
      state.log.length = MAX_LOG_ITEMS;
    }

    state.round = 0;
    state.roundCostCents = 0;
    state.roundPaidPacks = 0;
    state.rid += 1;

    persistAndNotify();
    return { ok: true, heirloom };
  }

  /**
   * 修改某条开箱记录的花费、来源或备注（自动联动历史传家宝成本与付费箱数）
   */
  function updateOpenRecord(recordId, { costYuan, source, note }) {
    const rec = state.log.find((item) => item.id === recordId);
    if (!rec || rec.type !== 'open') return false;

    const newCostCents = yuanToCents(costYuan);
    const newSource = newCostCents > 0
      ? 'paid'
      : (source === 'paid' || source === 'calc' ? source : 'free');
    const wasPaid = rec.source === 'paid';
    const isNowPaid = newSource === 'paid';
    const paidDelta = (isNowPaid ? rec.n : 0) - (wasPaid ? rec.n : 0);
    const costDelta = newCostCents - rec.costCents;

    pushUndo();
    rec.costCents = newCostCents;
    rec.source = newSource;
    if (typeof note === 'string') {
      rec.note = note.trim().slice(0, 60);
    }

    state.spendCents = Math.max(0, state.spendCents + costDelta);
    state.totalPaidPacks = Math.max(0, state.totalPaidPacks + paidDelta);

    if (rec.rid === state.rid) {
      state.roundCostCents = Math.max(0, state.roundCostCents + costDelta);
      state.roundPaidPacks = Math.max(0, state.roundPaidPacks + paidDelta);
    } else {
      // 同步修正历史已出货对应轮次的传家宝档案与出货流水！
      const linkedHeirloom = state.heirlooms.find((h) => h.rid === rec.rid);
      if (linkedHeirloom) {
        linkedHeirloom.costCents = Math.max(0, linkedHeirloom.costCents + costDelta);
        linkedHeirloom.paidPacks = Math.max(0, (linkedHeirloom.paidPacks || 0) + paidDelta);
      }
      const linkedHeroLog = state.log.find((l) => l.type === 'hero' && l.rid === rec.rid);
      if (linkedHeroLog) {
        linkedHeroLog.costCents = Math.max(0, linkedHeroLog.costCents + costDelta);
      }
    }

    persistAndNotify();
    return true;
  }

  /**
   * 删除单条开箱记录（同步回退总账、本轮或历史传家宝数据）
   */
  function deleteOpenRecord(recordId) {
    const idx = state.log.findIndex((item) => item.id === recordId);
    if (idx < 0 || state.log[idx].type !== 'open') return false;

    pushUndo();
    const rec = state.log[idx];
    state.log.splice(idx, 1);

    const isPaid = rec.source === 'paid';
    state.total = Math.max(0, state.total - rec.n);
    state.spendCents = Math.max(0, state.spendCents - rec.costCents);
    if (isPaid) {
      state.totalPaidPacks = Math.max(0, state.totalPaidPacks - rec.n);
    }

    if (rec.rid === state.rid) {
      state.round = Math.max(0, state.round - rec.n);
      state.roundCostCents = Math.max(0, state.roundCostCents - rec.costCents);
      if (isPaid) {
        state.roundPaidPacks = Math.max(0, state.roundPaidPacks - rec.n);
      }
    } else {
      const linkedHeirloom = state.heirlooms.find((h) => h.rid === rec.rid);
      if (linkedHeirloom) {
        linkedHeirloom.at = Math.max(0, linkedHeirloom.at - rec.n);
        linkedHeirloom.costCents = Math.max(0, linkedHeirloom.costCents - rec.costCents);
        if (isPaid) {
          linkedHeirloom.paidPacks = Math.max(0, (linkedHeirloom.paidPacks || 0) - rec.n);
        }
      }
      const linkedHeroLog = state.log.find((l) => l.type === 'hero' && l.rid === rec.rid);
      if (linkedHeroLog) {
        linkedHeroLog.n = Math.max(0, linkedHeroLog.n - rec.n);
        linkedHeroLog.costCents = Math.max(0, linkedHeroLog.costCents - rec.costCents);
      }
    }

    persistAndNotify();
    return true;
  }

  /** 编辑传家宝档案名称与备注 */
  function updateHeirloomMeta(heirloomId, { name, note }) {
    const h = state.heirlooms.find((item) => item.id === heirloomId);
    if (!h) return false;
    pushUndo();
    const cleanName = String(name || '').trim().slice(0, 40) || '传家宝碎片';
    h.name = cleanName;
    if (typeof note === 'string') {
      h.note = note.trim().slice(0, 80);
    }
    const linkedLog = state.log.find((l) => l.type === 'hero' && l.rid === h.rid);
    if (linkedLog) {
      linkedLog.note = cleanName;
    }
    persistAndNotify();
    return true;
  }

  /** 修改保底箱数上限 */
  function setPity(newPity) {
    const p = Math.floor(Number(newPity));
    if (!(p > 0)) return false;
    pushUndo();
    state.pity = p;
    persistAndNotify();
    return true;
  }

  /** 将等级计算器估算结果一键写入（作为历史免费箱基数累加） */
  function applyCalculatedPacks(packCount, summaryNote) {
    return addPacks(packCount, 0, 'calc', summaryNote || '等级计算器估算');
  }

  /** 仅清空日志列表（不影响累计统计与传家宝档案） */
  function clearLog() {
    pushUndo();
    state.log = [];
    persistAndNotify();
  }

  /** 清空全部数据 */
  function resetAll() {
    pushUndo();
    state = createBlankState();
    persistAndNotify();
  }

  /** 撤销上一步操作 */
  function undo() {
    if (!undoStack.length) return false;
    state = JSON.parse(undoStack.pop());
    persistAndNotify();
    return true;
  }

  /** 导出标准格式 JSON 备份字符串 */
  function exportBackup() {
    return JSON.stringify(cloneState(state), null, 2);
  }

  /** 导入 JSON 备份（支持 v2 与 v3 格式，支持撤销） */
  function importBackup(jsonText) {
    const parsed = JSON.parse(jsonText);
    const migrated = normalizeAndMigrate(parsed);
    pushUndo();
    state = migrated;
    persistAndNotify();
    return state;
  }

  return {
    init,
    getState,
    canUndo,
    subscribe,
    addPacks,
    recordHeirloom,
    updateOpenRecord,
    deleteOpenRecord,
    updateHeirloomMeta,
    setPity,
    applyCalculatedPacks,
    clearLog,
    resetAll,
    undo,
    exportBackup,
    importBackup,
  };
}
