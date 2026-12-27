# A 股决策台 · Gemini 版（Cloud Run + GCS 适配层）

本目录是 **Gemini 版** 的 Node.js 运行适配层，与 ChatGPT 版共享同一份核心代码与构建产物（`chatgpt/worker/index.js`），**两端必须保持同 commit 发布**。

## 架构说明

| 文件 | 作用 |
| --- | --- |
| `storage.mjs` | 将 Google Cloud Storage 适配为 canonical Worker 的 `BUCKET` 接口；仅允许 `desk/` 下合法路径，强制 `ifGenerationMatch: 0`（只增不改，历史快照不可变） |
| `http.mjs` | Node HTTP 适配层，复用 `chatgpt/worker/index.js`，注入 `DESK_PLATFORM='Gemini'`；对写接口与私有种子导出强制校验 `DESK_WRITE_TOKEN` 并拒绝跨站 `Origin` |
| `start.mjs` | Cloud Run 启动入口，读取 `DESK_GCS_BUCKET`、`DESK_WRITE_TOKEN`（及可选 `DESK_READ_TOKEN`），监听 `PORT`（默认 `8080`）并处理 `SIGTERM` |
| `Dockerfile` | 基于 `node:22-slim` 以非 root 用户 `node` 运行 |
| `adapter.test.mjs` | 本地 mock 单元测试（覆盖只增不改、分页、路径校验、防匿名读私有种子、弱密钥拒绝、可选读密钥） |

## 私有 Seed 准备（严禁提交公开 Git）

公开仓库只保存源码与标准，不包含私有初始化数据。构建 Gemini 镜像前，有权限的维护者必须在本地受控环境中通过合法渠道提供以下三份私有 seed 并放入 `chatgpt/calc/`：

1. `chatgpt/calc/basis.json`
2. `chatgpt/calc/market_seed.json`
3. `chatgpt/calc/latest.json`

然后生成共享 canonical Worker（`.gitignore` 已忽略这些文件与构建产物，切勿强制 `git add`）：

```bash
cd chatgpt
python3 make.py
```

`chatgpt/worker/index.js` 生成后，再从仓库根目录构建 Docker 镜像（`Dockerfile` 会复制 `chatgpt/worker/index.js` 与 `gemini/` 生产代码）。

## 安全与权限要求

1. **禁止公开匿名访问**：Cloud Run 必须部署为 `--no-allow-unauthenticated`，通过 **Cloud Run IAM / IAP** 或受鉴权网关控制读访问。
2. **禁止匿名读私有种子**：`http.mjs` 在应用层对 `GET/HEAD /api/calculator.zip`（内含 `basis.json` 与 `market_seed.json`）强制校验 `X-Desk-Write`（匹配 `DESK_WRITE_TOKEN`）且拒绝 `Origin` 头；未授权请求一律返回 `403 Forbidden`。
3. **禁止匿名写与弱密钥**：`POST /api/day`、`POST /api/month` 必须提供 `>= 32` 字符高熵 `DESK_WRITE_TOKEN`（建议存放于 Google Secret Manager），且不带 `Origin` 头；启动时若未配置 `DESK_GCS_BUCKET` 或 `DESK_WRITE_TOKEN` 长度不足 32 位，服务直接拒绝启动（fail-closed）。
4. **可选应用层读密钥**：若需在边缘鉴权之外叠加应用层读校验，可配置 `DESK_READ_TOKEN`（同样要求 `>= 32` 字符），请求需带 `X-Desk-Read`。
5. **私有持久化存储**：GCS Bucket 必须私有并启用 Uniform Bucket-Level Access，禁止 `allUsers` / `allAuthenticatedUsers` 权限；所有归档写入采用 `ifGenerationMatch: 0`，禁止覆盖历史快照。

## 本地验证（无需 GCP 凭据或私有 Seed）

```bash
cd gemini
npm test
```

## 真实 Cloud Run 部署与验收（须单独授权）

> **重要**：创建 GCS Bucket、Artifact Registry、Secret Manager、Cloud Run 服务及配置 IAM/IAP 均涉及真实云账号权限与潜在计费资源，**必须经顾朋单独明确授权后方可执行**。在获得授权前，严禁执行部署或创建任何云资源。

授权后部署参考流程（需在仓库根目录执行，替换 `<PROJECT>` / `<REGION>` / `<BUCKET>` / `<IMAGE>`）：

```bash
# 1. 本地先用合法私有 seed 构建共享 Worker
(cd chatgpt && python3 make.py)

# 2. 构建并推送镜像（须先获授权）
docker build -f gemini/Dockerfile -t <IMAGE> .
docker push <IMAGE>

# 3. 部署私密 Cloud Run 服务（禁用匿名访问，密钥走 Secret Manager）
gcloud run deploy ashare-desk-gemini \
  --image <IMAGE> \
  --region <REGION> \
  --no-allow-unauthenticated \
  --set-env-vars DESK_GCS_BUCKET=<BUCKET> \
  --set-secrets DESK_WRITE_TOKEN=desk-write-token:latest
```

授权后线上验收项：

- 未携带身份凭据访问服务根路径与 `/api/calculator.zip`，确认均被拒绝（`401`/`403`）。
- 携带合法身份访问 `/` 与 `/api/version`，确认页面渲染正常、`DESK_PLATFORM` 标注为 `Gemini`、`strategy === "long-window-v1"`。
- 仅持普通读身份访问 `/api/calculator.zip` 仍返回 `403`；携带 `DESK_WRITE_TOKEN` 且无 `Origin` 时可受控导出。
- 携带 `DESK_WRITE_TOKEN` 写入当日快照成功，重复写入相同内容幂等，写入不同内容返回 `409 immutable`，缺长历史字段或哈希错误返回 `422`。
