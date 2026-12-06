# Lumina 部署指南 (DEPLOY.md)

本文档说明如何在 Render 等云平台上部署 Lumina AI 聊天应用。

## 前置要求

- Node.js 18+（推荐 LTS）
- 一个 Groq API Key（或任意 OpenAI 兼容 provider key）

## 环境变量清单

以下所有变量均通过 `.env` 文件传入，**不要**提交到版本库。

### 必需变量

| 变量名 | 示例值 | 说明 |
|--------|--------|------|
| `GROQ_API_KEY` | `gsk_xxx…` | Groq API Key，从 [console.groq.com](https://console.groq.com) 获取。也可用 `AI_API_KEY` 替代，两者选其一即可。 |
| `NODE_ENV` | `production` | 设为 `production` 以启用 HSTS / HTTPS 重定向。本地开发时留空即可。 |

### 网络相关

| 变量名 | 默认值 | 说明 |
|--------|--------|------|
| `PORT` | `3000` | 服务监听端口。**云平台（Render 等）会从运行时注入此变量**，通常无需手动设置。 |
| `TRUST_PROXY` | `0` | 设为 `1` 表示在反向代理后面运行（如 Render）。开启后绑定地址变为 `0.0.0.0`，rate limit 使用真实客户端 IP。生产环境必须设 `1`。 |
| `ALLOWED_ORIGINS` | `http://localhost:3000,http://127.0.0.1:3000,http://localhost:3001,http://127.0.0.1:3001` | CORS 白名单，逗号分隔。生产环境替换为你的域名，例如 `https://lumina.example.com`。 |

### 站点信息

| 变量名 | 默认值 | 说明 |
|--------|--------|------|
| `SITE_URL` | `https://YOUR-DOMAIN.example` | 站点主域名，驱动 sitemap、robots.txt 中的 canonical URL。部署时请替换为你自己的域名。 |
| `HTTPS_VERIFIED` | *(unset)* | **仅在 TLS/HTTPS 已在代理层验证通过后才设为 `true`**。设为后响应头会携带 HSTS Strict-Transport-Security。未验证前勿设，否则浏览器会拒绝所有 HTTP 访问。 |

### AI Provider 配置

| 变量名 | 默认值 | 说明 |
|--------|--------|------|
| `AI_PROVIDER` | `groq` | 选用的 provider 模块名：`groq` / `router` / `openrouter` / `gemini`。默认 groq，无需额外 Key 即可工作。 |
| `AI_PROVIDER_URL` | `https://api.groq.com/openai/v1/chat/completions` | Provider 的 API 端点。 |
| `AI_MODEL` | `openai/gpt-oss-120b` | 默认模型 ID。 |
| `AI_TEMPERATURE` | `0.3` | 生成温度，范围 0–1。 |
| `AI_MAX_TOKENS` | *(unset)* | 最大输出 token 数，unset 时使用 provider 默认。 |
| `ROUTER_API_KEY` | *(unset)* | FreeLLMAPI 路由 Key。不设则 router provider 不可用。 |
| `ROUTER_BASE_URL` | `https://api.freellmapi.com/v1/chat/completions` | Router 基础 URL。 |
| `ROUTER_MODEL` | `auto` | Router 默认模型。 |
| `OPENROUTER_API_KEY` | *(unset)* | OpenRouter Key，不设则该 provider 不可用。 |
| `OPENROUTER_BASE_URL` | `https://openrouter.ai/api/v1/chat/completions` | OpenRouter 端点。 |
| `OPENROUTER_MODEL` | `openrouter/free` | OpenRouter 默认模型。 |
| `GEMINI_API_KEY` | *(unset)* | Gemini Key，不设则该 provider 不可用。 |
| `GEMINI_BASE_URL` | `https://generativelanguage.googleapis.com/v1beta/openai/chat/completions` | Gemini 端点。 |
| `GEMINI_MODEL` | `gemini-2.0-flash` | Gemini 默认模型。 |

### Security & Quotas

| Variable | Default | Description |
|----------|---------|-------------|
| `RATE_LIMIT` | `30` | Maximum requests per IP per minute. Prevents abuse. |
| `SESSION_TTL_MS` | `2592000000` (30 days) | Session lifetime in milliseconds. |
| `MAX_USERS` | *(unset → Infinity)* | Total user registration cap. Set to positive integer to enable cap; unset, empty string, or "0" means off (unlimited). |
| `DAILY_MESSAGE_LIMIT` | *(unset → Infinity)* | Per-user daily message cap to prevent infinite API usage. Set to positive integer to enable; unset, empty string, or "0" means off (unlimited). |
| `DEMO_EMAIL`, `DEMO_PASSWORD` | *(unset)* | Optional demo account. If both set, creates that user on server start (if not exists). Demo account does NOT count toward MAX_USERS cap; can login even when cap reached. Password must be >= 8 chars. If skipped (password too short or user exists) only logs warning — never logs actual credentials. Do not set to enable this feature. |

### 搜索功能 (可选)

| 变量名 | 默认值 | 说明 |
|--------|--------|------|
| `SEARCH_PROVIDER` | `tavily` | 搜索引擎：`tavily` 或 `brave`。不配置 key 时搜索开关自动隐藏。 |
| `SEARCH_API_KEY` | *(unset)* | 搜索引擎 API Key。 |
| `SEARCH_MAX_RESULTS` | `5` | 搜索返回结果数量上限（1–10）。 |

### 上传功能 (可选)

| 变量名 | 默认值 | 说明 |
|--------|--------|------|
| `UPLOAD_DIR` | `./data/uploads` | 附件存储目录（绝对路径或相对于项目根目录）。 |
| `UPLOAD_MAX_BYTES` | `4194304` (4 MB) | 单个附件解码后最大字节数。 |
| `UPLOAD_MAX_TEXT_CHARS` | `16000` | 文本类附件最大字符数。 |

### 数据库 (可选)

| 变量名 | 默认值 | 说明 |
|--------|--------|------|
| `DB_PATH` | `./data/lumina.db` | SQLite 数据库文件路径。测试环境建议设为 `:memory:`。 |

---

## Render 部署步骤

### 0. 替换 YOUR-DOMAIN.example 占位符

部署前，把 `YOUR-DOMAIN.example` 换成你真实的域名。搜索命令：

```bash
grep -rln "YOUR-DOMAIN.example" public/
```

结果（9 个文件）必须全部替换：

| 文件 |
|------|
| `public/forgot-password.html` |
| `public/index.html` |
| `public/login.html` |
| `public/privacy-policy.html` |
| `public/register.html` |
| `public/reset-password.html` |
| `public/robots.txt` |
| `public/sitemap.xml` |
| `public/terms-and-conditions.html` |

> **注意**：`SITE_URL` 环境变量不会自动注入 HTML，所以**部署之前**必须手动 grep + sed 替换。

---

### 1. 创建新 Service

在 [Render Dashboard](https://dashboard.render.com/) → 新建 `Web Service` → 连接你的 GitHub 仓库。

### 2. 基本配置

```
Build Command:  npm install
Start Command:  npm start
Runtime:        Node
Region:         按需选择（亚洲可用 Tokyo / Singapore）
Instance Type:  Free（免费方案支持单副本，每日自动重启一次）
```

### 3. 设置环境变量

进入 Service → Environment 标签 → 添加以下变量（必填项）：

```
NODE_ENV=production
TRUST_PROXY=1
GROQ_API_KEY=<你的Groq密钥>
SITE_URL=https://你的域名.example
ALLOWED_ORIGINS=https://你的域名.example
```

如需注册用户数限制：
```
MAX_USERS=100
```

如需限制单日消息量：
```
DAILY_MESSAGE_LIMIT=50
```

### 4. 确认健康检查

URL: `/healthz`（框架会自动检测该端点是否返回 200）。

### 5. 推送代码

```bash
git add -A
git commit -m "feat: deploy to render with env config"
git push origin main   # 或 master
```

Git push 触发 Render 构建；关注 Deploy Logs 查看启动状态。

---

## 手动校验清单

部署完成后执行以下检查：

| 检查项 | 命令 / 操作 | 预期结果 |
|--------|------------|----------|
| 健康检查 | `curl https://你的域名/healthz` | `{"ok":true}` |
| 模型列表 | `curl https://你的域名/api/models` | 返回包含 `auto` + 可用 provider 模型的 JSON |
| 注册接口 | `curl -X POST .../api/auth/register` | 201 或合理的业务错误 |
| Chat 接口 | `curl -X POST .../api/chat/stream` (带 session cookie) | SSE 流式响应 |
| CSP 检查 | 浏览器 DevTools → Network 面板查看响应头 | 无 `script-src 'unsafe-inline'` / `unsafe-eval` |
| CORS 检查 | 从不同域名发起 XHR | 仅白名单域名返回正确 Access-Control-Allow-Origin |
| HTTPS | 浏览器地址栏锁图标 | 显示 HTTPS，无混合内容警告 |

---

## 常见问题

**Q: 部署后 Chat 报 503「AI service not configured」**
→ 检查 `AI_API_KEY` 或 `GROQ_API_KEY` 是否正确注入到环境变量。

**Q: 部署后 CORS 报错**
→ 确保 `ALLOWED_ORIGINS` 包含你调用的前端域名（不含末尾斜杠）。

**Q: 注册被 429 拦截**
→ 说明已配置 `MAX_USERS` 且当前用户数已达上限；联系管理员调大配额或清理过期账号。

**Q: 聊天被 429 拦截提示「Daily message limit reached」**
→ 说明已配置 `DAILY_MESSAGE_LIMIT` 且当日用量已达上限；24 小时后自动恢复。
