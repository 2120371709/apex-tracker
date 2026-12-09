/**
 * Apex 开箱记录 - UI 渲染与安全 DOM 工具模块
 *
 * 所有用户输入（备注、传家宝名称）统一做 HTML 转义或通过 textContent 写入，
 * 杜绝 XSS 风险，同时用自定义 Toast 和 Confirm Modal 彻底替代浏览器原生弹窗。
 */

import { computeMetrics, evaluateLuck, formatMoney, formatNumber } from './calc.js';

const RING_CIRCUMFERENCE = 2 * Math.PI * 80; // r = 80 -> 502.65

/** HTML 安全转义 */
export function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** 格式化日期时间戳 */
function formatTime(ts) {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  const m = d.getMonth() + 1;
  const day = d.getDate();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${m}/${day} ${hh}:${mm}`;
}

function formatDate(ts) {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** 顶部轻提示 Toast */
let toastTimer = null;
export function showToast(msg, variant = 'default') {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.className = 'toast show' + (variant !== 'default' ? ` ${variant}` : '');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.remove('show');
  }, 2200);
}

/** 自定义异步二次确认弹窗（替代 window.confirm） */
export function showConfirm({ title, message, okText = '确认', danger = false }) {
  return new Promise((resolve) => {
    const modal = document.getElementById('confirmModal');
    const titleEl = document.getElementById('cmTitle');
    const descEl = document.getElementById('cmDesc');
    const cancelBtn = document.getElementById('cmCancel');
    const okBtn = document.getElementById('cmOk');

    titleEl.textContent = title || '确认操作';
    descEl.textContent = message || '';
    okBtn.textContent = okText;
    okBtn.className = danger ? 'danger' : 'primary';

    const cleanup = (result) => {
      modal.classList.remove('on');
      cancelBtn.onclick = null;
      okBtn.onclick = null;
      modal.onclick = null;
      resolve(result);
    };

    cancelBtn.onclick = () => cleanup(false);
    okBtn.onclick = () => cleanup(true);
    modal.onclick = (e) => {
      if (e.target === modal) cleanup(false);
    };
    modal.classList.add('on');
  });
}

/** 渲染主页核心状态与流水列表 */
export function renderHome(state, { canUndo, logLimit }) {
  const m = computeMetrics(state);

  // 撤销按钮状态
  const undoBtn = document.getElementById('btnUndo');
  undoBtn.classList.toggle('disabled', !canUndo);

  // 环形进度条
  const arc = document.getElementById('arc');
  const ringWrap = document.getElementById('ringWrap');
  arc.setAttribute('stroke-dashoffset', (RING_CIRCUMFERENCE * (1 - m.progress)).toFixed(2));
  const useGold = m.isOverPity || m.progress >= 0.85;
  arc.setAttribute('stroke', useGold ? 'url(#ringGradGold)' : 'url(#ringGradRed)');
  ringWrap.classList.toggle('gold', useGold);

  const remainEl = document.getElementById('remain');
  const labEl = document.getElementById('lab');
  if (m.remain > 0) {
    remainEl.innerHTML = `${m.remain}<small>箱</small>`;
    labEl.textContent = m.progress >= 0.85 ? '临近保底！' : '距离保底';
    labEl.className = m.progress >= 0.85 ? 'ring-lab warn' : 'ring-lab';
  } else {
    remainEl.innerHTML = `超 ${-m.remain}<small>箱</small>`;
    labEl.textContent = '已过保底线';
    labEl.className = 'ring-lab warn';
  }

  document.getElementById('ringPct').textContent = `保底进度 ${Math.round(m.progress * 100)}%`;
  document.getElementById('round').textContent = formatNumber(m.round);
  document.getElementById('pityTxt').textContent = m.pity;
  document.getElementById('roundCost').textContent = formatMoney(m.roundCostCents);
  document.getElementById('roundFree').textContent = formatNumber(m.roundFreePacks);
  document.getElementById('roundPaid').textContent = formatNumber(m.roundPaidPacks);

  // 顶部三指标
  document.getElementById('sTotal').textContent = formatNumber(m.total);
  document.getElementById('sSpend').textContent = formatMoney(m.spendCents);
  document.getElementById('sHero').textContent = String(m.heirloomCount);

  // 精准分账成本区
  document.getElementById('paidPerPack').textContent = m.paidAvgCents > 0
    ? `${formatMoney(m.paidAvgCents)}/包`
    : '—';
  document.getElementById('allPerPack').textContent = m.overallAvgCents > 0
    ? `${formatMoney(m.overallAvgCents)}/包`
    : '—';
  document.getElementById('leftCost').textContent = m.estLeftCostCents > 0
    ? formatMoney(m.estLeftCostCents)
    : (m.isOverPity ? '¥0' : '—');
  document.getElementById('avgLine').textContent = m.heirloomCount > 0
    ? `平均 ${m.avgHeirloomPacks} 箱出货 · 均成本 ${formatMoney(m.avgHeirloomCostCents)}`
    : '尚未记录传家宝出货';

  // 最近记录列表
  const totalLogs = state.log.length;
  document.getElementById('logCountTitle').textContent = totalLogs > 0
    ? `最近记录（共 ${totalLogs} 条）`
    : '最近记录';

  const box = document.getElementById('logBox');
  if (!totalLogs) {
    box.innerHTML = '<div class="empty">还没有开箱记录<br>点击上方快捷按钮或使用「等级计算器」快速起步</div>';
    return;
  }

  const visible = state.log.slice(0, logLimit);
  let html = '';
  for (const item of visible) {
    const ts = formatTime(item.t);
    if (item.type === 'hero') {
      const heroName = escapeHtml(item.note || '传家宝碎片');
      html += `
        <div class="log-item hero" data-id="${escapeHtml(item.id)}" data-type="hero">
          <div class="log-left">
            <div class="log-main">🏆 第 ${item.n} 箱出货 · ${heroName}</div>
          </div>
          <div class="log-right">
            <span class="log-price">${formatMoney(item.costCents)}</span>
            <span class="log-time">${ts}</span>
          </div>
        </div>`;
    } else {
      const srcMap = {
        free: ['免费', 'free'],
        paid: ['付费', 'paid'],
        calc: ['计算器', 'calc'],
      };
      const [srcLabel, srcCls] = srcMap[item.source] || srcMap.free;
      const noteHtml = item.note ? `<div class="log-note">${escapeHtml(item.note)}</div>` : '';
      const priceHtml = item.costCents > 0
        ? `<span class="log-price">${formatMoney(item.costCents)}</span>`
        : `<span class="log-price none">补填金额</span>`;

      html += `
        <div class="log-item" data-id="${escapeHtml(item.id)}" data-type="open">
          <div class="log-left">
            <div class="log-main">
              <span>开箱 +${item.n}</span>
              <span class="src-tag ${srcCls}">${srcLabel}</span>
            </div>
            ${noteHtml}
          </div>
          <div class="log-right">
            ${priceHtml}
            <span class="log-time">${ts}</span>
          </div>
        </div>`;
    }
  }

  if (totalLogs > logLimit) {
    html += `<button type="button" class="load-more" id="btnLoadMore">展开更多（还有 ${totalLogs - logLimit} 条）</button>`;
  }

  box.innerHTML = html;
}

/** 渲染传家宝档案页（含纯 SVG 历次出货柱状图） */
export function renderArchive(state) {
  const m = computeMetrics(state);
  const summaryEl = document.getElementById('archiveSummary');
  const chartBox = document.getElementById('heirloomChart');
  const listEl = document.getElementById('heirloomList');
  const list = state.heirlooms;

  if (!list.length) {
    summaryEl.textContent = '暂无出货记录';
    chartBox.innerHTML = '<div class="empty">出第一把传家宝后，这里会生成历次出货箱数走势图与欧非评级</div>';
    listEl.innerHTML = '';
    return;
  }

  summaryEl.textContent = `共 ${list.length} 次 · 均 ${m.avgHeirloomPacks} 箱 · 均花费 ${formatMoney(m.avgHeirloomCostCents)}`;

  // 生成纯 SVG 柱状图（按时间从旧到新展示，最多显示最近 12 次）
  const ordered = [...list].reverse().slice(-12);
  const pity = m.pity;
  const maxVal = Math.max(pity, ...ordered.map((h) => h.at));
  const width = Math.max(320, ordered.length * 46 + 44);
  const height = 148;
  const padTop = 22;
  const padBottom = 26;
  const plotH = height - padTop - padBottom;
  const pityY = padTop + plotH * (1 - pity / maxVal);

  let bars = '';
  const step = (width - 36) / ordered.length;
  ordered.forEach((h, i) => {
    const barW = Math.min(26, step * 0.56);
    const x = 22 + i * step + (step - barW) / 2;
    const barH = Math.max(4, plotH * (h.at / maxVal));
    const y = padTop + plotH - barH;
    const luck = evaluateLuck(h.at, pity);
    const fill = luck.level === 'god'
      ? '#34d399'
      : (luck.level === 'lucky' ? '#38bdf8' : (luck.level === 'pity' ? '#da292a' : '#f2c14e'));

    bars += `
      <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${barH.toFixed(1)}" rx="5" fill="${fill}" opacity="0.9"/>
      <text x="${(x + barW / 2).toFixed(1)}" y="${(y - 5).toFixed(1)}" fill="#edf2f7" font-size="10" text-anchor="middle" font-weight="600">${h.at}</text>
      <text x="${(x + barW / 2).toFixed(1)}" y="${height - 8}" fill="#8b98ab" font-size="10" text-anchor="middle">#${i + 1}</text>
    `;
  });

  chartBox.innerHTML = `
    <svg viewBox="0 0 ${width} ${height}" aria-label="历次传家宝出货箱数图">
      <line x1="16" y1="${pityY.toFixed(1)}" x2="${width - 12}" y2="${pityY.toFixed(1)}" stroke="#f2c14e" stroke-dasharray="4 4" stroke-width="1" opacity="0.55"/>
      <text x="${width - 14}" y="${(pityY - 4).toFixed(1)}" fill="#f2c14e" font-size="9" text-anchor="end">保底线 ${pity}</text>
      ${bars}
    </svg>
  `;

  // 渲染档案卡片列表
  listEl.innerHTML = list.map((h, idx) => {
    const num = list.length - idx;
    const luck = evaluateLuck(h.at, pity);
    const noteHtml = h.note ? `<div class="h-note">备注：${escapeHtml(h.note)}</div>` : '';
    return `
      <div class="heirloom-card" data-hid="${escapeHtml(h.id)}">
        <div class="h-top">
          <div class="h-name">#${num} ${escapeHtml(h.name || '传家宝碎片')}</div>
          <span class="luck-tag ${luck.level}">${luck.label}</span>
        </div>
        <div class="h-meta">
          <span>第 <b>${h.at}</b> 箱出货</span>
          <span>花费 <b>${formatMoney(h.costCents)}</b></span>
          <span>日期 ${formatDate(h.t)}</span>
        </div>
        ${noteHtml}
      </div>
    `;
  }).join('');
}
