import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');
const assetsDir = path.join(projectRoot, 'app/src/main/assets');

test('静态完整性校验：HTML DOM ID 零遗漏、零原生 alert/confirm/prompt、ESM 引用有效', () => {
  const html = fs.readFileSync(path.join(assetsDir, 'index.html'), 'utf8');
  const htmlIds = new Set([...html.matchAll(/id="([^"]+)"/g)].map((m) => m[1]));
  const jsFiles = ['calc.js', 'bridge.js', 'store.js', 'ui.js', 'app.js'];

  for (const file of jsFiles) {
    const filePath = path.join(assetsDir, 'js', file);
    assert.equal(fs.existsSync(filePath), true, `缺少脚本文件: ${file}`);
    const code = fs.readFileSync(filePath, 'utf8');

    // 检查所有 getElementById 引用均存在于 index.html 中
    for (const m of code.matchAll(/getElementById\(['"]([^'"]+)['"]\)/g)) {
      const id = m[1];
      if (id === 'btnLoadMore') continue; // 动态渲染按钮
      assert.equal(htmlIds.has(id), true, `${file} 引用了不存在的 DOM ID: #${id}`);
    }

    // 确保彻底移除丑陋的浏览器原生弹窗调用
    const popups = [...code.matchAll(/\b(alert|confirm|prompt)\s*\(/g)].map((m) => m[1]);
    assert.deepEqual(popups, [], `${file} 中仍残留原生弹窗调用`);

    // 检查所有相对 ES Module import 目标均存在
    for (const m of code.matchAll(/from\s+['"](\.\/[^'"]+)['"]/g)) {
      const target = path.join(assetsDir, 'js', m[1]);
      assert.equal(fs.existsSync(target), true, `${file} 存在无效导入: ${m[1]}`);
    }
  }
});

test('Android 工程与 R8 混淆规则一致性校验', () => {
  const mainActivity = fs.readFileSync(
    path.join(projectRoot, 'app/src/main/java/com/dsh/apextracker/MainActivity.java'),
    'utf8'
  );
  const proguard = fs.readFileSync(
    path.join(projectRoot, 'app/proguard-rules.pro'),
    'utf8'
  );
  const manifest = fs.readFileSync(
    path.join(projectRoot, 'app/src/main/AndroidManifest.xml'),
    'utf8'
  );
  const buildGradle = fs.readFileSync(
    path.join(projectRoot, 'app/build.gradle'),
    'utf8'
  );

  // MainActivity 桥接类名与 ProGuard 保留规则严格一致
  assert.match(mainActivity, /class ApexNativeBridge/);
  assert.match(proguard, /com\.dsh\.apextracker\.MainActivity\$ApexNativeBridge/);
  assert.match(proguard, /@android\.webkit\.JavascriptInterface/);

  // 确认 Release 已开启 R8 压缩与资源瘦身
  assert.match(buildGradle, /minifyEnabled\s+true/);
  assert.match(buildGradle, /shrinkResources\s+true/);

  // 确认未引入任何不必要危险权限
  assert.doesNotMatch(manifest, /uses-permission/);
  assert.match(manifest, /enableOnBackInvokedCallback="true"/);
});
