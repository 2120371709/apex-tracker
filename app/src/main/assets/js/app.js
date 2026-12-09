/**
 * Apex 开箱记录 - 应用主入口与交互控制模块
 */

import { centsToYuan, estimateHistoryPacks, formatMoney } from './calc.js';
import { bridge } from './bridge.js';
import { createStore, STORAGE_KEY_V2, STORAGE_KEY_V3 } from './store.js';
import { renderArchive, renderHome, showConfirm, showToast } from './ui.js';

// 双层持久化适配器：Android 优先读取原生私有 JSON 文件，同步双写 localStorage 防丢
const persistenceAdapter = {
  read() {
    const nativeData = bridge.loadNativeState();
    if (nativeData) return nativeData;
    try {
      const v3 = localStorage.getItem(STORAGE_KEY_V3);
      if (v3) return v3;
      const v2 = localStorage.getItem(STORAGE_KEY_V2);
      if (v2) return v2;
    } catch {
      // 忽略受限存储环境异常
    }
    return null;
  },
  write(jsonStr) {
    try {
      localStorage.setItem(STORAGE_KEY_V3, jsonStr);
    } catch {
      // 忽略配额异常
    }
    bridge.saveNativeState(jsonStr);
  },
};

const store = createStore(persistenceAdapter);
let activeTab = 'home';
let quickSource = 'free';
let logLimit = 40;

// 底部抽屉状态
const sheetEl = document.getElementById('sheet');
const shTitle = document.getElementById('shTitle');
const shHint = document.getElementById('shHint');
const fQty = document.getElementById('fQty');
const fSource = document.getElementById('fSource');
const fCost = document.getElementById('fCost');
const fName = document.getElementById('fName');
const fNote = document.getElementById('fNote');
const fText = document.getElementById('fText');
const qtyInput = document.getElementById('qtyInput');
const costInput = document.getElementById('costInput');
const nameInput = document.getElementById('nameInput');
const noteInput = document.getElementById('noteInput');
const textInput = document.getElementById('textInput');
const shExtraActions = document.getElementById('shExtraActions');
const btnExtraPrimary = document.getElementById('btnExtraPrimary');
const btnExtraSecondary = document.getElementById('btnExtraSecondary');
const shDelete = document.getElementById('shDelete');
const shCancel = document.getElementById('shCancel');
const shOk = document.getElementById('shOk');

let sheetCtx = { mode: null, source: 'free', recordId: null, heirloomId: null };

function renderAll() {
  const state = store.getState();
  renderHome(state, { canUndo: store.canUndo(), logLimit });
  renderArchive(state);
}

function setSheetSource(src) {
  sheetCtx.source = src === 'paid' ? 'paid' : 'free';
  document.querySelectorAll('.src-choice').forEach((btn) => {
    btn.classList.toggle('on', btn.dataset.shSrc === sheetCtx.source);
  });
}

function openSheet(opts) {
  sheetCtx = {
    mode: opts.mode,
    source: opts.source || 'free',
    recordId: opts.recordId || null,
    heirloomId: opts.heirloomId || null,
  };
  shTitle.textContent = opts.title || '';
  shHint.textContent = opts.hint || '';

  const show = (el, flag) => { el.style.display = flag ? '' : 'none'; };
  show(fQty, Boolean(opts.showQty));
  show(fSource, Boolean(opts.showSource));
  show(fCost, Boolean(opts.showCost));
  show(fName, Boolean(opts.showName));
  show(fNote, Boolean(opts.showNote));
  show(fText, Boolean(opts.showText));
  show(shDelete, Boolean(opts.showDelete));
  show(shExtraActions, Boolean(opts.extraPrimary));

  if (opts.qtyLabel) document.getElementById('qtyLabel').textContent = opts.qtyLabel;
  if (opts.nameLabel) document.getElementById('nameLabel').textContent = opts.nameLabel;
  if (opts.noteLabel) document.getElementById('noteLabel').textContent = opts.noteLabel;

  qtyInput.value = opts.qtyValue ?? '';
  costInput.value = opts.costValue ?? '';
  nameInput.value = opts.nameValue ?? '';
  noteInput.value = opts.noteValue ?? '';
  textInput.value = opts.textValue ?? '';
  textInput.readOnly = Boolean(opts.readOnlyText);

  setSheetSource(sheetCtx.source);
  shOk.textContent = opts.okText || '确定';
  shCancel.textContent = opts.cancelText || '取消';

  if (opts.extraPrimary) {
    btnExtraPrimary.textContent = opts.extraPrimary.label;
    btnExtraPrimary.onclick = opts.extraPrimary.onClick;
    if (opts.extraSecondary) {
      btnExtraSecondary.style.display = '';
      btnExtraSecondary.textContent = opts.extraSecondary.label;
      btnExtraSecondary.onclick = opts.extraSecondary.onClick;
    } else {
      btnExtraSecondary.style.display = 'none';
      btnExtraSecondary.onclick = null;
    }
  }

  sheetEl.classList.add('on');
  if (opts.focusEl) {
    setTimeout(() => opts.focusEl.focus(), 100);
  }
}

function closeSheet() {
  sheetEl.classList.remove('on');
  sheetCtx.mode = null;
}

/* ==================== 导航切换 ==================== */
function switchTab(tabName) {
  activeTab = tabName;
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });
  document.getElementById('viewHome').classList.toggle('active', tabName === 'home');
  document.getElementById('viewArchive').classList.toggle('active', tabName === 'archive');
  document.getElementById('viewCalc').classList.toggle('active', tabName === 'calc');
  window.scrollTo({ top: 0, behavior: 'instant' });
}

document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    bridge.haptic('light');
    switchTab(btn.dataset.tab);
  });
});

/* ==================== 快捷录入事件 ==================== */
document.querySelectorAll('#quickSourceSwitch button').forEach((btn) => {
  btn.addEventListener('click', () => {
    quickSource = btn.dataset.src === 'paid' ? 'paid' : 'free';
    document.querySelectorAll('#quickSourceSwitch button').forEach((b) => {
      b.classList.toggle('on', b.dataset.src === quickSource);
    });
    bridge.haptic('light');
  });
});

document.querySelectorAll('.adds button[data-n]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const n = Number(btn.dataset.n);
    store.addPacks(n, 0, quickSource, '');
    bridge.haptic('light');
    showToast(`已记录 +${n} 箱（${quickSource === 'paid' ? '付费' : '免费'}）`);
  });
});

document.getElementById('btn100').addEventListener('click', () => {
  bridge.haptic('light');
  openSheet({
    mode: 'add',
    title: '记录百包开箱',
    hint: '默认标记为付费来源；填写花费即可精准统计付费单包均价',
    showQty: true,
    showSource: true,
    showCost: true,
    showNote: true,
    qtyLabel: '数量（箱）',
    qtyValue: 100,
    source: 'paid',
    noteValue: '百包直购',
    okText: '确认记录',
    focusEl: costInput,
  });
});

document.getElementById('btnCustom').addEventListener('click', () => {
  bridge.haptic('light');
  openSheet({
    mode: 'add',
    title: '自定开箱记录',
    hint: '可自由选择免费或付费来源；填了花费会自动归为付费箱',
    showQty: true,
    showSource: true,
    showCost: true,
    showNote: true,
    qtyLabel: '数量（箱）',
    source: quickSource,
    okText: '确认记录',
    focusEl: qtyInput,
  });
});

document.getElementById('btnHero').addEventListener('click', () => {
  const s = store.getState();
  if (s.round <= 0) {
    showToast('本轮开箱数为 0，请先记录开箱数量再登记出货', 'error');
    return;
  }
  bridge.haptic('confirm');
  openSheet({
    mode: 'hero',
    title: '🏆 恭喜出传家宝！',
    hint: `本轮共开 ${s.round} 箱（花费 ${formatMoney(s.roundCostCents)}），确认后将记入档案并开启新一轮保底计数`,
    showName: true,
    showNote: true,
    nameLabel: '兑换传家宝名称（默认：传家宝碎片）',
    nameValue: '传家宝碎片',
    noteLabel: '出货备注（选填）',
    okText: '确认出货并归零',
    focusEl: nameInput,
  });
});

document.getElementById('btnUndo').addEventListener('click', () => {
  if (!store.canUndo()) {
    showToast('当前没有可撤销的操作');
    return;
  }
  store.undo();
  bridge.haptic('light');
  showToast('已撤销上一步操作');
});

document.getElementById('pityTxt').addEventListener('click', () => {
  openSheet({
    mode: 'pity',
    title: '调整每轮保底阈值',
    hint: 'Apex 官方传家宝保底为 500 箱，一般无需修改',
    showQty: true,
    qtyLabel: '每轮保底箱数',
    qtyValue: store.getState().pity,
    okText: '保存',
    focusEl: qtyInput,
  });
});

/* ==================== 历史记录点击与编辑 ==================== */
document.getElementById('logBox').addEventListener('click', (e) => {
  const loadMore = e.target.closest('#btnLoadMore');
  if (loadMore) {
    logLimit += 40;
    renderAll();
    return;
  }
  const row = e.target.closest('.log-item');
  if (!row) return;
  const id = row.dataset.id;
  const type = row.dataset.type;

  if (type === 'hero') {
    switchTab('archive');
    showToast('请在「传家宝档案」中编辑出货名称与备注');
    return;
  }

  const rec = store.getState().log.find((item) => item.id === id);
  if (!rec) return;

  openSheet({
    mode: 'editLog',
    recordId: rec.id,
    title: `编辑记录（开箱 +${rec.n}）`,
    hint: '修改金额或删除此条时，会自动联动同步总账及对应传家宝成本',
    showSource: true,
    showCost: true,
    showNote: true,
    showDelete: true,
    source: rec.source === 'paid' ? 'paid' : 'free',
    costValue: rec.costCents > 0 ? centsToYuan(rec.costCents) : '',
    noteValue: rec.note || '',
    okText: '保存修改',
    focusEl: costInput,
  });
});

/* ==================== 传家宝档案卡片点击编辑 ==================== */
document.getElementById('heirloomList').addEventListener('click', (e) => {
  const card = e.target.closest('.heirloom-card');
  if (!card) return;
  const h = store.getState().heirlooms.find((item) => item.id === card.dataset.hid);
  if (!h) return;

  openSheet({
    mode: 'editHeirloom',
    heirloomId: h.id,
    title: `编辑传家宝档案（第 ${h.at} 箱）`,
    hint: `本轮总花费 ${formatMoney(h.costCents)}`,
    showName: true,
    showNote: true,
    nameLabel: '传家宝名称',
    nameValue: h.name,
    noteLabel: '出货备注',
    noteValue: h.note || '',
    okText: '保存',
    focusEl: nameInput,
  });
});

/* ==================== 备份导出 / 导入 / 清空 / 重置 ==================== */
function makeBackupFilename() {
  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  return `apex-tracker-backup-${stamp}.json`;
}

document.getElementById('btnExport').addEventListener('click', () => {
  const json = store.exportBackup();
  const isNative = bridge.isNative();

  openSheet({
    mode: 'export',
    title: '导出完整备份',
    hint: isNative
      ? '推荐保存为本地 JSON 文件或一键复制，换机刷机永不丢记录'
      : '点击下方「一键复制」或「下载 JSON 文件」保存备份',
    showText: true,
    readOnlyText: true,
    textValue: json,
    okText: '一键复制',
    cancelText: '关闭',
    extraPrimary: {
      label: isNative ? '保存为 JSON 文件' : '下载 JSON 文件',
      onClick: () => {
        if (bridge.exportBackupFile(json, makeBackupFilename())) {
          showToast('正在调用系统文件保存...');
          return;
        }
        // 纯浏览器降级下载
        const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = makeBackupFilename();
        a.click();
        URL.revokeObjectURL(url);
        showToast('已触发备份文件下载');
      },
    },
    extraSecondary: isNative
      ? {
          label: '系统分享备份',
          onClick: () => {
            bridge.shareBackupText(json);
          },
        }
      : null,
  });
});

document.getElementById('btnImport').addEventListener('click', () => {
  const isNative = bridge.isNative();
  openSheet({
    mode: 'import',
    title: '导入备份（兼容 v2 / v3）',
    hint: '支持直接选取 .json 备份文件，或将导出的文本完整粘贴在下方',
    showText: true,
    okText: '确认导入',
    extraPrimary: {
      label: '选择本地 JSON 文件',
      onClick: () => {
        if (isNative && bridge.requestImportFile()) {
          return;
        }
        // 浏览器降级选择文件
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.json,application/json,text/plain';
        input.onchange = () => {
          const file = input.files && input.files[0];
          if (!file) return;
          const reader = new FileReader();
          reader.onload = () => {
            handleImportedText(String(reader.result || ''));
          };
          reader.readAsText(file);
        };
        input.click();
      },
    },
  });
});

function handleImportedText(rawText) {
  try {
    store.importBackup(rawText);
    closeSheet();
    bridge.haptic('success');
    showToast('备份导入成功（支持点右上角撤销）', 'gold');
  } catch (err) {
    showToast(`导入失败：${err.message || '格式无效'}`, 'error');
  }
}

document.getElementById('btnClearLog').addEventListener('click', async () => {
  if (!store.getState().log.length) {
    showToast('流水记录已经是空的');
    return;
  }
  const ok = await showConfirm({
    title: '清空流水列表？',
    message: '仅清空下方最近流水展示，累计开箱数、总花费与传家宝档案不受影响。',
    okText: '确认清空',
    danger: true,
  });
  if (!ok) return;
  store.clearLog();
  showToast('已清空流水记录');
});

document.getElementById('btnReset').addEventListener('click', async () => {
  const ok = await showConfirm({
    title: '重置全部数据？',
    message: '将清空所有开箱数、花费统计和传家宝档案。\n建议先「导出备份」，误点后也可立即点右上角撤销。',
    okText: '确认重置',
    danger: true,
  });
  if (!ok) return;
  store.resetAll();
  bridge.haptic('confirm');
  showToast('已重置全部数据');
});

/* ==================== 底部抽屉按钮与表单联动 ==================== */
document.querySelectorAll('.src-choice').forEach((btn) => {
  btn.addEventListener('click', () => {
    setSheetSource(btn.dataset.shSrc);
  });
});

// 输入金额 > 0 时自动高亮“付费购买”来源
costInput.addEventListener('input', () => {
  if (parseFloat(costInput.value) > 0) {
    setSheetSource('paid');
  }
});

sheetEl.addEventListener('click', (e) => {
  if (e.target === sheetEl) closeSheet();
});
shCancel.addEventListener('click', closeSheet);

shDelete.addEventListener('click', async () => {
  if (sheetCtx.mode !== 'editLog' || !sheetCtx.recordId) return;
  const ok = await showConfirm({
    title: '删除这条开箱记录？',
    message: '将同步扣除对应的开箱数与花费（支持撤销）。',
    okText: '确认删除',
    danger: true,
  });
  if (!ok) return;
  store.deleteOpenRecord(sheetCtx.recordId);
  closeSheet();
  bridge.haptic('light');
  showToast('已删除该条记录');
});

shOk.addEventListener('click', async () => {
  const mode = sheetCtx.mode;
  if (mode === 'add') {
    const q = parseInt(qtyInput.value, 10);
    if (!(q > 0)) {
      showToast('请输入大于 0 的开箱数量', 'error');
      return;
    }
    const cost = parseFloat(costInput.value);
    store.addPacks(q, Number.isFinite(cost) && cost > 0 ? cost : 0, sheetCtx.source, noteInput.value);
    closeSheet();
    bridge.haptic('light');
    showToast(`已记录 +${q} 箱`);
  } else if (mode === 'hero') {
    const res = store.recordHeirloom(nameInput.value, noteInput.value);
    closeSheet();
    if (res.ok) {
      bridge.haptic('success');
      showToast(`🏆 已归档第 ${res.heirloom.at} 箱出货！`, 'gold');
    }
  } else if (mode === 'pity') {
    const p = parseInt(qtyInput.value, 10);
    if (!(p > 0)) {
      showToast('请输入大于 0 的保底箱数', 'error');
      return;
    }
    store.setPity(p);
    closeSheet();
    showToast(`已将每轮保底调整为 ${p} 箱`);
  } else if (mode === 'editLog') {
    const cost = parseFloat(costInput.value);
    store.updateOpenRecord(sheetCtx.recordId, {
      costYuan: Number.isFinite(cost) && cost > 0 ? cost : 0,
      source: sheetCtx.source,
      note: noteInput.value,
    });
    closeSheet();
    bridge.haptic('light');
    showToast('记录已更新并同步统计');
  } else if (mode === 'editHeirloom') {
    store.updateHeirloomMeta(sheetCtx.heirloomId, {
      name: nameInput.value,
      note: noteInput.value,
    });
    closeSheet();
    showToast('传家宝档案已更新');
  } else if (mode === 'export') {
    const copied = await bridge.copyText(textInput.value);
    if (copied) {
      bridge.haptic('light');
      showToast('备份已复制到剪贴板', 'gold');
      closeSheet();
    } else {
      textInput.focus();
      textInput.select();
      try {
        document.execCommand('copy');
        showToast('备份已复制到剪贴板', 'gold');
        closeSheet();
      } catch {
        showToast('请长按文本框手动全选复制');
      }
    }
  } else if (mode === 'import') {
    if (!textInput.value.trim()) {
      showToast('请先粘贴备份内容或选择本地文件', 'error');
      return;
    }
    handleImportedText(textInput.value);
  }
});

/* ==================== 等级箱数计算器交互 ==================== */
let calcTier = 0;
const calcRange = document.getElementById('calcLevelRange');
const calcInput = document.getElementById('calcLevelInput');
const calcFreePass = document.getElementById('calcFreePass');
const calcPaidPass = document.getElementById('calcPaidPass');
const calcExtra = document.getElementById('calcExtra');

function updateCalcPreview() {
  const est = estimateHistoryPacks({
    prestigeTier: calcTier,
    levelInTier: Number(calcInput.value) || 1,
    freePassCount: Number(calcFreePass.value) || 0,
    paidPassCount: Number(calcPaidPass.value) || 0,
    extraPacks: Number(calcExtra.value) || 0,
  });

  document.getElementById('calcLevelLabel').textContent = `总等级 ${est.totalLevel} · 升级得 ${est.levelPacks} 箱`;
  document.getElementById('calcGrandTotal').innerHTML = `${est.grandTotal} <span style="font-size:14px;font-weight:500">箱</span>`;
  document.getElementById('calcBreakdown').textContent =
    `等级 ${est.levelPacks} + 免费通行证 ${est.freePassPacks} + 付费通行证 ${est.paidPassPacks} + 活动 ${est.extraPacks}`;
  return est;
}

document.querySelectorAll('#tierGrid .tier-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    calcTier = Number(btn.dataset.tier) || 0;
    document.querySelectorAll('#tierGrid .tier-btn').forEach((b) => {
      b.classList.toggle('on', Number(b.dataset.tier) === calcTier);
    });
    bridge.haptic('light');
    updateCalcPreview();
  });
});

calcRange.addEventListener('input', () => {
  calcInput.value = calcRange.value;
  updateCalcPreview();
});

calcInput.addEventListener('input', () => {
  const clamped = Math.max(1, Math.min(500, Math.floor(Number(calcInput.value) || 1)));
  calcRange.value = String(clamped);
  updateCalcPreview();
});

[calcFreePass, calcPaidPass, calcExtra].forEach((el) => {
  el.addEventListener('input', updateCalcPreview);
});

document.getElementById('btnApplyCalc').addEventListener('click', async () => {
  const est = updateCalcPreview();
  if (est.grandTotal <= 0) {
    showToast('当前估算结果为 0 箱', 'error');
    return;
  }
  const ok = await showConfirm({
    title: `记入估算的 ${est.grandTotal} 箱？`,
    message: `总等级 ${est.totalLevel}（含通行证与活动估算），将以免费基数形式累加到当前保底进度中。\n如误加可立即点右上角撤销。`,
    okText: '确认记入',
  });
  if (!ok) return;
  store.applyCalculatedPacks(est.grandTotal, `等级 ${est.totalLevel} 计算器估算`);
  bridge.haptic('success');
  switchTab('home');
  showToast(`已记入 +${est.grandTotal} 箱历史基数`, 'gold');
});

/* ==================== Android 原生回调钩子 ==================== */
// 系统返回键联动：返回 true 表示网页端已消费该返回事件，无需退出 App
window.__apexHandleBack = function () {
  const modal = document.getElementById('confirmModal');
  if (modal.classList.contains('on')) {
    document.getElementById('cmCancel').click();
    return true;
  }
  if (sheetEl.classList.contains('on')) {
    closeSheet();
    return true;
  }
  if (activeTab !== 'home') {
    switchTab('home');
    return true;
  }
  return false;
};

// 原生文件选择器回调
window.__apexOnFileImported = function (jsonText) {
  handleImportedText(jsonText);
};

window.__apexOnFileExported = function (ok, message) {
  if (ok) {
    bridge.haptic('success');
    showToast(message || '备份文件已保存', 'gold');
    closeSheet();
  } else if (message) {
    showToast(message, 'error');
  }
};

/* ==================== 初始化 ==================== */
store.subscribe(renderAll);
store.init();
renderAll();
updateCalcPreview();
