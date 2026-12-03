# 开箱记录（APEX 开箱计数器）

一个纯本地的小 App：记录开箱数量、花费、传家宝出货轮次。不联网、不上传、不需要账号。

## 拿到 APK 的步骤（全程在电脑浏览器里点，不用敲命令）

### 1. 建仓库
1. 浏览器打开 `https://github.com`，登录（没有就注册一个，免费）。
2. 右上角 **+** → **New repository**。
3. 名字填 `apex-tracker`，选 **Public** 或 **Private** 都行。
4. 点 **Create repository**。

### 2. 上传文件
1. 在新建的仓库页面，点中间那行 **uploading an existing file**。
2. 把解压出来的**所有文件和文件夹**（包括 `.github` 那个）一起拖进网页。
   - 注意：要拖**文件夹里面的内容**，不是外面的那层目录。
3. 等文件列表刷出来，点底部绿色 **Commit changes**。

### 3. 等它自动编译
1. 点仓库顶部的 **Actions** 标签。
2. 会看到一条 `Build APK` 正在跑（黄色小圆点在转）。
3. 等 **3～5 分钟**，变成绿色对勾。

### 4. 下载 APK
1. 点进那条 `Build APK`。
2. 滚到页面最下面 **Artifacts** 区域。
3. 点 **apex-tracker-apk** 下载（是个 zip）。
4. 解压得到 `app-debug.apk`。

### 5. 装到手机
1. 把 `app-debug.apk` 传到手机（微信/QQ 发给自己，或者数据线）。
2. 在手机上点开安装，提示「未知来源」时选择允许。
3. 桌面出现「开箱记录」图标。

## 以后想改

- 改界面：直接编辑 `app/src/main/assets/index.html`。
- 改完重新上传，Actions 会自动再编译一次，重新下载 APK 覆盖安装即可（数据不会丢）。

## 数据说明

- 数据存在 App 自己的存储里，卸载会清空。
- 换手机/刷机前，用 App 里的「导出备份」存一份，新机用「导入」恢复。

## 如果编译失败

- 点开失败的那条任务，把红色报错那几行截图发出来。
- 常见原因：`.github/workflows/build.yml` 没传上去（这个文件夹是隐藏的，容易被漏掉）。
  可以在网页上手动新建：Add file → Create new file → 文件名填 `.github/workflows/build.yml`，把原来的内容粘进去。
