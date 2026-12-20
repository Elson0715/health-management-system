# 健迹 · 个人全维度健康智能监管与数据洞察系统

> 为有体重 / 体脂管理需求的在校大学生与年轻上班族，提供「记录 → 量化 → 可视化 → 洞察」的个人健康监管 Web 应用。
>
> 课程：Vibe Coding 大模型驱动开发【微】· 综合实训（数据洞察与可视化方向）　作者：罗致轩（25大数据班 / 25551120027）

## 在线访问

| 项目 | 地址 / 值 |
|---|---|
| 线上地址（公网） | 【待部署后填写：https://…】 |
| Git 仓库地址 | https://gitee.com/Elsonn/health-management-system （SSH：`git@gitee.com:Elsonn/health-management-system.git`） |
| 演示账号 | `demo@jianji.app` / `Demo@12345`（执行 `npm run seed` 后生成） |
| 健康检查 | `<线上地址>/health` |

> 说明：本项目由 AI（WorkBuddy）辅助完成编码、测试与文档，详见 [AI_LOG.md](./AI_LOG.md) 与 [spec.md](./spec.md)。
>
> CI/CD 说明：仓库内置 GitHub Actions 工作流（`.github/workflows/ci-cd.yml`，lint → test → build → deploy）。当前远程仓库托管在 Gitee，Gitee 不会执行 GitHub Actions；如需远程触发流水线，可将仓库镜像/推送到 GitHub 后启用 Actions，或按同等步骤改用 Gitee Go。本地 `npm run lint`、`npm test`、`npm run build` 均已实际通过。

## 功能一览（3 个核心功能 + 1 个亮点）

1. **多用户账号与健康档案**：邮箱注册 / 登录 / 登出，`HttpOnly` 会话 Cookie，全部业务数据按 `user_id` 隔离；录入性别、年龄、身高、体重、体脂率、腰围、活动水平、目标等，自动计算 BMI、BMR（Mifflin-St Jeor）、TDEE 与每日推荐摄入。
2. **饮食与运动日志**：内置 40 项常见食物（每 100 g 热量、蛋白、碳水、脂肪、纤维、钠、糖）与 26 项运动（MET 系数）；按餐次 / 时段录入，自动换算热量与营养 / 消耗；支持按日期查询、补录、删除。
3. **健康数据可视化看板**：热量平衡柱线图（含目标线）、三大营养素供能环图、钠 / 糖 / 纤维 / 蛋白质达标进度、近 28 天运动热力日历、体重 / 体脂趋势线（含目标体重线）、综合健康评分环与评分构成；支持 7 / 30 / 90 天切换，异常日与超标项自动高亮。
4. **亮点 · 个性化健康洞察引擎**：规则引擎根据当日数据输出评分拆解与可执行建议（如「钠摄入超上限 82%，下一餐建议少酱料」）；配置大模型后追加自然语言日报，**超时或失败自动降级为规则洞察**，接口不报错。

## 技术栈与架构

| 层 | 选型 | 说明 |
|---|---|---|
| 前端 | 原生 HTML / CSS / ES Module + 手写 SVG 图表 | 零构建、零外部 CDN，离线可演示 |
| 后端 | Node.js ≥ 22.5 内置 `node:http` + `node:sqlite` | **零第三方运行时依赖**（本机 npm 源不可达，实测 8 s 超时） |
| 存储 | SQLite 单文件（`DB_PATH`，默认 `data/jianji.db`） | 重启后数据仍在；接口层全部参数化查询 |
| 测试 | `node:test` + 内置 `fetch` | 临时数据库 + 随机端口，互不污染 |
| 部署 | Docker 单容器 + 持久化磁盘 | 单端口，HTTPS 由平台提供 |
| CI/CD | GitHub Actions（`.github/workflows/ci-cd.yml`） | lint → test → build → deploy(仅 main) |

```
浏览器（单页应用：登录/看板/档案/饮食/运动）
        │  HTTPS / JSON / Cookie(sid)
        ▼
Node.js HTTP 服务（静态资源 + /api/* + /health）
   ├─ 路由与鉴权（会话 Cookie → sessions 表，SHA-256 摘要）
   ├─ 输入校验（字段范围 / 枚举 / 日期，统一 400 VALIDATION_ERROR）
   ├─ 健康计算（src/calc.js：BMR / TDEE / 目标摄入 / MET 消耗 / 营养换算）
   ├─ 洞察引擎（src/insights.js 规则评分与建议；src/llm.js 可选大模型 + 降级）
   └─ SQLite（users / sessions / profiles / foods / exercises / meal_logs / exercise_logs / body_metrics）
```

完整需求、数据模型、接口契约、验收标准与 T1–T8 任务见 [spec.md](./spec.md)。

## 本地启动

环境要求：Node.js ≥ 22.5（使用内置 `node:sqlite`），无需 `npm install` 第三方包。

```bash
cp .env.example .env      # 可选；不创建也能用默认值启动
npm run seed              # 初始化演示账号与近 14 天示例数据（可重复执行）
npm start                 # http://localhost:3000 ，/health 返回 {"status":"ok",...}
```

| 命令 | 作用 |
|---|---|
| `npm start` | 启动服务（默认 3000 端口） |
| `npm run dev` | 开发模式（文件改动自动重启） |
| `npm run seed` | 写入演示账号 `demo@jianji.app / Demo@12345` 及 14 天饮食、运动、体脂数据 |
| `npm run lint` | 全部 JS 语法检查 + 前端敏感引用扫描 |
| `npm test` | 16 条自动化测试（单元 + 接口） |
| `npm run build` | 产出可部署的 `dist/` 目录与 `BUILD_INFO.json` |

## 环境变量

所有变量只由服务端读取，`.env` 已被 `.gitignore` 忽略，仓库只提供 `.env.example`。

| 变量 | 说明 | 默认 |
|---|---|---|
| `PORT` / `HOST` | 监听端口与地址 | `3000` / `0.0.0.0` |
| `DB_PATH` | SQLite 文件路径（容器内建议 `/data/jianji.db`） | `./data/jianji.db` |
| `NODE_ENV` | `production` 时开启生产行为 | `development` |
| `COOKIE_SECURE` | 置 `1` 时会话 Cookie 追加 `Secure`（HTTPS 线上必须） | 空 |
| `LLM_API_URL` / `LLM_API_KEY` / `LLM_MODEL` | 可选，OpenAI 兼容的 Chat Completions 接口 | 空（只用规则洞察） |
| `LLM_TIMEOUT_MS` | 大模型摘要超时（毫秒） | `4000` |

## 部署步骤（Docker / 支持持久化磁盘的平台）

以「Docker 容器 + 持久化磁盘 + Deploy Hook」为例（Render、Zeabur、Railway、阿里云 / 腾讯云服务器均可按此思路）：

1. 将仓库推送到 GitHub，并把 `Dockerfile` 作为构建方式（Render 选择 *Docker* 时自动识别）。
2. 挂载持久化磁盘到 `/data`，配置环境变量：`DB_PATH=/data/jianji.db`、`COOKIE_SECURE=1`、`NODE_ENV=production`；如需大模型摘要再配置 `LLM_*`（密钥只放平台环境变量，绝不写入仓库）。
3. 健康检查路径填写 `/health`；平台分配的 HTTPS 域名即为线上地址，写入本 README 与报告 1.5。
4. 首次部署后在平台控制台执行一次种子脚本（或用 SSH 进入容器）：`npm run seed`。
5. 在部署平台创建 Deploy Hook，把 URL 填到 GitHub 仓库 `Settings → Secrets and variables → Actions` 的 `DEPLOY_WEBHOOK_URL`；把线上地址填入 Variables 的 `PUBLIC_URL`。此后 main 分支的每次通过推送都会自动触发部署，并在部署后 90 秒内轮询 `/health` 确认上线。
6. 自建服务器可直接：

```bash
docker build -t jianji-health:latest .
docker run -d --name jianji -p 3000:3000 -v jianji-data:/data \
  -e COOKIE_SECURE=0 -e DB_PATH=/data/jianji.db jianji-health:latest
docker exec jianji node --disable-warning=ExperimentalWarning scripts/seed.mjs
curl http://localhost:3000/health
```

**回滚方式**：① 代码/配置回归 → `git revert` 产生新提交，流水线重新构建并部署上一版本；② 平台侧回滚 → 在部署平台选择上一成功版本重新发布；③ 数据损坏 → 用部署前的数据库备份文件覆盖 `/data/jianji.db` 后重启容器。

## CI/CD 流水线

工作流文件：`.github/workflows/ci-cd.yml`。触发条件：push 到 `main`、任意 Pull Request、手动 `workflow_dispatch`。

| 阶段 | Job | 内容 | 失败后果 |
|---|---|---|---|
| 1 | `lint` | `npm ci` → `npm run lint` | 后续阶段不执行 |
| 2 | `test` | `npm test`（16 条测试） | 后续阶段不执行 |
| 3 | `build` | `npm run build` 并上传 `dist/` 产物（保留 7 天） | 不部署 |
| 4 | `deploy` | 仅 `push` 到 `main` 且前三阶段全部通过时执行：调用 `DEPLOY_WEBHOOK_URL` 触发部署 → 配置了 `PUBLIC_URL` 时轮询 `/health` | 部署被阻断 / 健康检查失败任务标红 |

- 失败阻断：`deploy` 通过 `needs: [lint, test, build]` 依赖前三阶段，任一失败即跳过部署；`DEPLOY_WEBHOOK_URL` 未配置时部署步骤主动 `exit 1`。
- 需要配置的仓库项：Secret `DEPLOY_WEBHOOK_URL`；Variable `PUBLIC_URL`（可选，用于部署后健康检查）。
- 如需合并前阻断，可在仓库 `Settings → Branches` 为 `main` 开启分支保护并要求 `lint / test / build` 检查通过。

## 目录结构

```
jianji-health/
├─ src/                  后端：config / db / calc / insights / llm / app / server / reference-data
├─ public/               前端：index.html / styles.css / charts.js / app.js / 404.html / 500.html
├─ scripts/              seed.mjs（种子数据）、lint.mjs、build.mjs
├─ tests/                calc.test.js（单元）、api.test.js（接口）、helpers.js
├─ docs/evidence/        真实过程证据（越权测试失败输出、界面本地截图等）
├─ .github/workflows/    ci-cd.yml
├─ spec.md               需求规格、数据模型、接口契约、T1–T8 任务
├─ AI_LOG.md             Vibe Coding 迭代日志与真实翻车记录
├─ .env.example          环境变量示例（无任何真实密钥）
├─ Dockerfile
└─ package.json
```

## 安全与运维

- 密码使用 `scrypt` + 每用户随机盐哈希；会话只存 token 的 SHA-256 摘要；Cookie `HttpOnly; SameSite=Lax`，生产 HTTPS 下加 `Secure`。
- 所有业务读写都带 `user_id` 条件，越权读取 / 删除统一返回 `404`（见 `tests/api.test.js` 的 T7）。
- 统一错误结构 `{"error":{"code","message","field?"}}`；页面 404 / 500 为独立页面；未捕获异常记录堆栈并只返回通用提示。
- 安全响应头：`X-Content-Type-Options`、`X-Frame-Options`、`Referrer-Policy`、`Content-Security-Policy`；请求体上限 64 KB。
- 请求日志为单行 JSON（`time / request_id / method / path / status / duration_ms / user_id`）；`/health` 探活数据库；容器自带 `HEALTHCHECK`。

## 范围说明

- 已交付：上表 3 核心 + 1 亮点，本地可完整演示并通过全部自动化测试。
- 未实现（原始 9 步愿景中主动裁剪 / 延后）：手机号验证码、找回密码与注销、膳食拍照识别、体脂目标周速率规划与动态调整、长短周期健身计划生成、动作动画库、健康提醒 / 周月报导出 / 知识库。裁剪理由与过程见 [AI_LOG.md](./AI_LOG.md)。
- 数据口径：食物营养与 MET 为常见参考近似值，评分阈值依据中国居民膳食指南成人推荐简化而来，**仅用于课程演示，不构成医疗或营养处方**。
