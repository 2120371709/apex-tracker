# APEX 开箱记录（Apex Pack Tracker）

一款极简、纯离线、免账号、体积低于 **0.5 MB** 的《Apex 英雄》开箱与传家宝保底记录 Android 应用。

---

## 核心特性

- **精准 500 抽保底追踪**：SVG 渐变环形进度条，支持自定义保底阈值，临近/超过保底自动切换流金高亮警示。
- **免费箱与付费箱精准分账**：区分「免费白嫖（升级/通行证/活动）」与「付费购买（百包/直购）」，独立计算**付费单包均价**、**综合摊薄均价**与**距保底预计花费**，不再被免费箱拉偏预估。
- **内置 Apex 等级箱数计算器**：基于官方 1~2000 级（基础 500 级 199 包 + 巅峰 1~3 阶每阶 115 包 = 544 包）精确公式，结合赛季通行证一键估算并写入历史基数。
- **传家宝出货档案与趋势图**：记录每次出货的兑换名称、箱数、花费与备注，自动评定欧非等级（天选欧皇 / 手气很欧 / 中规中矩 / 保底战神）并绘制纯 SVG 历次出货对比图。
- **全链路数据防丢**：
  - 所有金额采用整数「分」运算，彻底规避浮点数精度误差；
  - 修改/删除历史开箱记录自动联动同步对应轮次的传家宝成本；
  - WebView `localStorage` + Android 原生私有 JSON 文件原子双写持久化，支持系统原生文件导入/导出与旧版 `v2` 备份无损迁移。

---

## 工程架构

```text
apex-tracker/
├── app/
│   ├── build.gradle                     # 开启 R8 代码混淆与无用资源瘦身 + Release 签名配置
│   ├── proguard-rules.pro               # 保留 @JavascriptInterface 原生桥接
│   └── src/main/
│       ├── AndroidManifest.xml          # 零危险权限，启用 Android 13+ 预测性返回
│       ├── java/com/dsh/apextracker/
│       │   └── MainActivity.java        # WebViewAssetLoader + MIME 兜底 + 原生防丢/SAF 文件桥接
│       └── assets/
│           ├── index.html               # 语义化三视图页面骨架
│           ├── css/style.css            # 暗黑电竞视觉体系（含全面屏 safe-area 适配）
│           └── js/
│               ├── calc.js              # 纯函数核心算法引擎（保底、分账均价、等级换算公式）
│               ├── store.js             # v3 状态管理、内存撤销栈与 v2 无损迁移
│               ├── bridge.js            # Android 原生能力适配层（浏览器自动平滑降级）
│               ├── ui.js                # 安全 DOM 渲染、SVG 图表与自定义 Modal/Toast
│               └── app.js               # 交互事件绑定与原生返回键回调
├── tests/
│   └── calc_and_store.test.mjs          # Node 原生单元测试套件（零第三方测试依赖）
└── .github/workflows/build.yml          # CI/CD：自动跑单测 + 编译 Release 瘦身包
```

---

## 本地运行测试

无需安装任何第三方依赖包，只要本机有 Node.js（18+）即可运行核心算法与数据迁移单测：

```bash
node --test tests/*.test.mjs
```

---

## 云端编译与正式签名指引（GitHub Actions）

### 1. 直接云端构建（零配置即可安装）
1. 将本项目所有文件（含 `.github/workflows/build.yml`）推送到 GitHub 仓库。
2. 打开仓库顶部的 **Actions**，等待 `Test & Build APK` 运行完成（会先自动执行单元测试，再编译 APK）。
3. 在运行结果底部的 **Artifacts** 中下载 **`apex-tracker-release-apk`**（已启用 `R8` 瘦身的正式版）。

### 2. 配置固定正式签名（推荐，确保以后换电脑也能覆盖升级不丢数据）
1. 在任意装有 JDK 的环境中生成一次个人签名证书：
   ```bash
   keytool -genkeypair -v -keystore release.jks -keyalg RSA -keysize 2048 -validity 10000 -alias apex
   ```
2. 将 `release.jks` 转为 Base64 字符串，在 GitHub 仓库的 **Settings → Secrets and variables → Actions** 中添加 4 个 Secret：
   - `RELEASE_KEYSTORE_BASE64`：证书文件的 Base64 内容
   - `RELEASE_STORE_PASSWORD`：密钥库密码
   - `RELEASE_KEY_ALIAS`：别名（如 `apex`）
   - `RELEASE_KEY_PASSWORD`：密钥密码
3. 下次触发 Actions 时即可自动使用您的固定证书签名发布正式包。
