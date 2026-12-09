import test from 'node:test';
import assert from 'node:assert/strict';

import {
  yuanToCents,
  centsToYuan,
  formatMoney,
  computeMetrics,
  evaluateLuck,
  calcLevelPacks,
  estimateHistoryPacks,
} from '../app/src/main/assets/js/calc.js';
import {
  createStore,
  normalizeAndMigrate,
} from '../app/src/main/assets/js/store.js';

function createMemoryAdapter(initial = null) {
  let buf = initial;
  return {
    read: () => buf,
    write: (v) => { buf = v; },
    peek: () => buf,
  };
}

test('金额分整数转换避免浮点误差', () => {
  const c1 = yuanToCents(19.9);
  const c2 = yuanToCents(0.1);
  assert.equal(c1 + c2, 2000);
  assert.equal(centsToYuan(c1 + c2), 20);
  assert.equal(formatMoney(199950), '¥1,999.5');
  assert.equal(yuanToCents(-10), 0);
  assert.equal(yuanToCents('abc'), 0);
});

test('Apex 官方等级箱数换算公式精确匹配 1~2000 级（满级 544 包）', () => {
  // 基础阶关键节点
  assert.deepEqual(calcLevelPacks(0, 1), { totalLevel: 1, levelPacks: 0 });
  assert.deepEqual(calcLevelPacks(0, 20), { totalLevel: 20, levelPacks: 19 });
  assert.deepEqual(calcLevelPacks(0, 300), { totalLevel: 300, levelPacks: 159 });
  assert.deepEqual(calcLevelPacks(0, 500), { totalLevel: 500, levelPacks: 199 });

  // 巅峰 1 阶关键节点（基础 199 + 巅峰 1 阶 115 = 314）
  assert.deepEqual(calcLevelPacks(1, 100), { totalLevel: 600, levelPacks: 199 + 10 });
  assert.deepEqual(calcLevelPacks(1, 200), { totalLevel: 700, levelPacks: 199 + 23 });
  assert.deepEqual(calcLevelPacks(1, 300), { totalLevel: 800, levelPacks: 199 + 40 });
  assert.deepEqual(calcLevelPacks(1, 400), { totalLevel: 900, levelPacks: 199 + 65 });
  assert.deepEqual(calcLevelPacks(1, 500), { totalLevel: 1000, levelPacks: 314 });

  // 满巅峰 3 阶（总 2000 级）= 199 + 115 * 3 = 544 包
  assert.deepEqual(calcLevelPacks(3, 500), { totalLevel: 2000, levelPacks: 544 });

  // 综合估算器（等级 + 通行证 + 活动）
  const est = estimateHistoryPacks({
    prestigeTier: 0,
    levelInTier: 500,
    freePassCount: 2,
    paidPassCount: 3,
    extraPacks: 10,
  });
  assert.equal(est.levelPacks, 199);
  assert.equal(est.freePassPacks, 14);
  assert.equal(est.paidPassPacks, 42);
  assert.equal(est.grandTotal, 199 + 14 + 42 + 10);
});

test('区分免费箱与付费箱后，单包付费均价与保底预计花费不被免费箱拉偏', () => {
  const store = createStore(createMemoryAdapter());
  store.init();

  // 先白嫖 100 箱免费升级包
  store.addPacks(100, 0, 'free', '升级免费');
  // 再买 100 包百包花费 350 元（付费均价 = ¥3.5/包）
  store.addPacks(100, 350, 'paid', '百包活动');

  const m = computeMetrics(store.getState());
  assert.equal(m.round, 200);
  assert.equal(m.remain, 300);
  assert.equal(m.totalFreePacks, 100);
  assert.equal(m.totalPaidPacks, 100);
  assert.equal(m.paidAvgCents, 350);       // 付费均价 ¥3.50/包
  assert.equal(m.overallAvgCents, 175);    // 综合摊薄 ¥1.75/包
  assert.equal(m.estLeftCostCents, 300 * 350); // 按付费均价估算剩余 300 包 = ¥1,050
});

test('0 箱禁止误触出传家宝；出货后修改上一轮历史记录花费自动同步传家宝档案', () => {
  const store = createStore(createMemoryAdapter());
  store.init();

  // 0 箱时阻止出货
  const emptyAttempt = store.recordHeirloom('恶灵苦无');
  assert.equal(emptyAttempt.ok, false);

  // 第一轮：100 包先没填钱，再开 50 免费包，然后出传家宝
  store.addPacks(100, 0, 'free', '百包待补价');
  const firstOpenId = store.getState().log[0].id;
  store.addPacks(50, 0, 'free', '通行证');

  const res = store.recordHeirloom('恶灵苦无', '欧气爆发');
  assert.equal(res.ok, true);
  assert.equal(res.heirloom.at, 150);
  assert.equal(res.heirloom.costCents, 0);
  assert.equal(store.getState().round, 0);
  assert.equal(store.getState().rid, 1);

  // 事后补填上一轮那次百包花了 360 元
  const updated = store.updateOpenRecord(firstOpenId, { costYuan: 360, source: 'paid' });
  assert.equal(updated, true);

  // 核对：总花费与第一把传家宝档案成本必须严格同步为 360 元（36000 分）
  const s = store.getState();
  assert.equal(s.spendCents, 36000);
  assert.equal(s.totalPaidPacks, 100);
  assert.equal(s.roundCostCents, 0);
  assert.equal(s.heirlooms[0].costCents, 36000);
  assert.equal(s.heirlooms[0].paidPacks, 100);

  // 删除该历史记录应完整回退总账与传家宝数据
  store.deleteOpenRecord(firstOpenId);
  assert.equal(store.getState().total, 50);
  assert.equal(store.getState().spendCents, 0);
  assert.equal(store.getState().heirlooms[0].at, 50);
  assert.equal(store.getState().heirlooms[0].costCents, 0);

  // 撤销删除恢复原状
  assert.equal(store.undo(), true);
  assert.equal(store.getState().total, 150);
  assert.equal(store.getState().spendCents, 36000);
});

test('无损迁移旧版 v2 备份数据至 v3 格式', () => {
  const v2Backup = {
    pity: 500,
    rid: 1,
    round: 25,
    roundCost: 88.5,
    total: 325,
    spend: 736.5,
    heirlooms: [
      { t: 1700000001000, at: 300, cost: 648 },
    ],
    log: [
      { t: 1700000002000, n: 25, cost: 88.5, type: 'open', rid: 1 },
      { t: 1700000001000, n: 300, cost: 648, type: 'hero', rid: 0 },
      { t: 1700000000000, n: 100, cost: 648, type: 'open', rid: 0 },
      { t: 1699999999000, n: 200, cost: 0, type: 'open', rid: 0 },
    ],
  };

  const migrated = normalizeAndMigrate(v2Backup);
  assert.equal(migrated.version, 3);
  assert.equal(migrated.round, 25);
  assert.equal(migrated.roundCostCents, 8850);
  assert.equal(migrated.spendCents, 73650);
  assert.equal(migrated.totalPaidPacks, 125);
  assert.equal(migrated.roundPaidPacks, 25);
  assert.equal(migrated.heirlooms[0].costCents, 64800);
  assert.equal(migrated.heirlooms[0].rid, 0);
  assert.equal(migrated.heirlooms[0].name, '传家宝碎片');
});

test('欧非评级边界准确', () => {
  assert.equal(evaluateLuck(50, 500).label, '天选欧皇');
  assert.equal(evaluateLuck(200, 500).label, '手气很欧');
  assert.equal(evaluateLuck(350, 500).label, '中规中矩');
  assert.equal(evaluateLuck(490, 500).label, '保底战神');
});
