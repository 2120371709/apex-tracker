/**
 * Android 原生桥接适配层
 *
 * 在 Android App 中自动调用 MainActivity 注入的 window.ApexNative；
 * 在桌面浏览器预览或 Node 测试环境中自动平滑降级，不影响运行。
 */

function getNative() {
  if (typeof window !== 'undefined' && window.ApexNative) {
    return window.ApexNative;
  }
  return null;
}

export const bridge = {
  /** 是否运行在 Android 原生 App 环境中 */
  isNative() {
    return Boolean(getNative());
  },

  /** 从原生私有文件读取持久化状态 JSON（失败返回 null） */
  loadNativeState() {
    const n = getNative();
    if (!n || typeof n.loadState !== 'function') return null;
    try {
      const raw = n.loadState();
      return raw && raw.length > 0 ? raw : null;
    } catch {
      return null;
    }
  },

  /** 同步写入原生私有文件实现双重防丢持久化 */
  saveNativeState(jsonStr) {
    const n = getNative();
    if (!n || typeof n.saveState !== 'function') return false;
    try {
      return Boolean(n.saveState(jsonStr));
    } catch {
      return false;
    }
  },

  /** 触发原生微震动反馈（'light' | 'confirm' | 'success'） */
  haptic(type = 'light') {
    const n = getNative();
    if (n && typeof n.haptic === 'function') {
      try {
        n.haptic(type);
        return;
      } catch {
        // 忽略不支持的设备异常
      }
    }
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(type === 'success' ? [20, 40, 30] : 12);
    }
  },

  /** 复制文本到系统剪贴板（原生优先，浏览器回退） */
  async copyText(text) {
    const n = getNative();
    if (n && typeof n.copyToClipboard === 'function') {
      try {
        if (n.copyToClipboard(text)) return true;
      } catch {
        // 回退浏览器实现
      }
    }
    if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        // 回退传统 execCommand
      }
    }
    return false;
  },

  /** 调用 Android 原生 SAF 文件保存器导出 JSON 文件 */
  exportBackupFile(jsonStr, filename) {
    const n = getNative();
    if (n && typeof n.exportBackupFile === 'function') {
      try {
        n.exportBackupFile(jsonStr, filename);
        return true;
      } catch {
        return false;
      }
    }
    return false;
  },

  /** 调用 Android 原生分享面板分享备份文本/文件 */
  shareBackupText(jsonStr) {
    const n = getNative();
    if (n && typeof n.shareText === 'function') {
      try {
        n.shareText(jsonStr, 'APEX 开箱记录备份');
        return true;
      } catch {
        return false;
      }
    }
    return false;
  },

  /** 调用 Android 原生文件选择器导入 JSON 备份（结果通过 window.__apexOnFileImported 回调） */
  requestImportFile() {
    const n = getNative();
    if (n && typeof n.requestImportFile === 'function') {
      try {
        n.requestImportFile();
        return true;
      } catch {
        return false;
      }
    }
    return false;
  },
};
