# China LLM Gateway

一个零第三方运行时依赖的 OpenAI 兼容模型网关，当前支持 DeepSeek、Qwen 和 Xiaomi MiMo 文本模型配置，适合先在本地验证，再迁移到单台云服务器。

云开发入口见 [CLOUD_DEVELOPMENT.md](CLOUD_DEVELOPMENT.md)。仓库包含 GitHub Codespaces / Dev Container 配置，创建 Codespace 后会自动启动 HTTPS 预览网站。

## 已实现

- `POST /v1/chat/completions`：普通响应和 SSE 流式响应。
- `GET /v1/models`：仅返回已配置且已启用的模型。
- `GET /v1/usage`：余额、预留金额和最近用量。
- 客户 API Key、管理员发 Key、充值和停用。
- 请求前原子预留，结束后按实际 Token 原子结算。
- SQLite WAL 账本、限流、超时、模型白名单和输出上限。
- Dockerfile、Compose、自动化测试和全链路 smoke test。
- 自带响应式 Web 控制台，可创建测试 Key、调用模型并查看用量。

## MiMo 配置说明

根据你提供的 Max 套餐页面，OpenAI 兼容地址为：

```text
https://token-plan-cn.xiaomimimo.com/v1
```

当前聊天接口接入：

- `mimo-v2.5-pro`
- `mimo-v2.5`

图片中其余模型记录在 [mimo-model-catalog.json](config/mimo-model-catalog.json)：

- `mimo-v2.5-asr`
- `mimo-v2.5-tts-voiceclone`
- `mimo-v2.5-tts-voicedesign`
- `mimo-v2.5-tts`
- `mimo-v2-pro`
- `mimo-v2-omni`
- `mimo-v2-tts`

ASR、TTS 和 Omni 不能直接当作文本 `chat/completions` 使用，需要后续按各自协议添加独立接口。

套餐页面明确说明：专属 Key 仅限兼容的 AI 编程和智能体工具交互，不能用于自动化脚本或应用后端。因此 MiMo 默认关闭，只有同时设置以下变量才会加载：

```dotenv
MIMO_API_KEY=你的专属Key
ENABLE_MIMO_TOOL_MODE=true
```

这只适合按小米条款允许的本地、私有交互工具测试。公共 API 或商业中转应另外申请允许应用后端或转售的正式 API 合同。

## 快速开始

要求 Node.js 24 或更高版本。

```powershell
npm run setup
npm run local
```

该命令会自动打开浏览器，并在当前终端前台运行服务。终端关闭后网站也会停止。也可以手动打开：

```text
http://127.0.0.1:8787
```

Windows 也可以直接双击项目根目录的 `start-modelport.cmd`。弹出的窗口必须保持打开。

不要直接双击 `public/index.html`，页面需要通过 Node 服务访问 API。首次打开后点击右上角“连接 API Key”：

1. 已有客户 Key：直接输入并连接。
2. 本地首次测试：从 `.env` 读取 `ADMIN_KEY`，在弹窗下半部分创建测试账户。
3. 上游模型 Key 未配置时，控制台可以打开，但模型列表为空。

`npm run setup` 只在 `.env` 不存在时执行，并自动生成随机 `ADMIN_KEY`。`.env` 已被 Git 忽略。

不要把完整 API Key 发到聊天、截图或命令行参数中。重新生成 MiMo Key 后，可通过隐藏输入保存：

```powershell
npm run configure:mimo
```

该命令只保存密钥，不会启用受限套餐的公共网关模式。

健康检查：

```powershell
Invoke-RestMethod http://127.0.0.1:8787/health
```

网站打不开时运行：

```powershell
npm run doctor
```

开发配置仍可使用 `npm start` 和端口 `3000`；日常打开网站推荐统一使用 `npm run local`。

没有填写任何上游 Key 时服务仍能启动，但 `models_available` 为 `0`。

## 一键完整验证

```powershell
npm run check
npm test
npm run smoke
npm run verify:site
```

`npm run smoke` 会启动本地模拟 MiMo 上游，并完整验证：

1. 健康检查。
2. 管理员创建客户 Key。
3. 客户读取模型列表。
4. 非流式生成。
5. SSE 流式生成。
6. 实际用量结算。
7. 客户 Key 停用。

该命令不读取真实上游 Key，也不消耗 Token。

`npm run verify:site` 会额外验证首页、CSS、JavaScript、安全响应头和健康接口是否能够正常加载。

## 配置真实上游

编辑 `.env`：

```dotenv
DEEPSEEK_API_KEY=
DASHSCOPE_API_KEY=
MIMO_API_KEY=
ENABLE_MIMO_TOOL_MODE=false
```

模型别名、上游模型名、计费价格和输出上限位于 [providers.json](config/providers.json)。没有 Key 或没有通过显式开关启用的模型不会出现在 `/v1/models`。

配置中的 `inputUsdPerMillion` 和 `outputUsdPerMillion` 是向客户扣减的美元价格，不一定等于上游成本。上线前需要加入汇率、支付费、退款准备金和目标毛利。

DeepSeek 配置已按 2026-06-13 官方页面更新为 `deepseek-v4-flash`。Qwen 配置使用当前模型目录中的 `qwen3.7-plus`，但不同地域可用模型和价格可能不同，必须以实际开通控制台为准。

## 创建客户 Key

先从 `.env` 读取 `ADMIN_KEY`，再调用：

```powershell
$adminKey = (Get-Content .env | Where-Object { $_ -like 'ADMIN_KEY=*' }).Split('=', 2)[1]
$headers = @{ 'X-Admin-Key' = $adminKey }
$body = @{ name = 'first-customer'; credit_usd = 5 } | ConvertTo-Json

$customer = Invoke-RestMethod `
  -Method Post `
  -Uri http://127.0.0.1:3000/admin/keys `
  -Headers $headers `
  -ContentType 'application/json' `
  -Body $body

$customer
```

明文客户 Key 只在创建时返回一次。

## 调用聊天模型

```powershell
$headers = @{ Authorization = "Bearer $($customer.api_key)" }
$body = @{
  model = 'deepseek-fast'
  messages = @(@{ role = 'user'; content = 'Write a short product description.' })
  max_tokens = 300
} | ConvertTo-Json -Depth 5

Invoke-RestMethod `
  -Method Post `
  -Uri http://127.0.0.1:3000/v1/chat/completions `
  -Headers $headers `
  -ContentType 'application/json' `
  -Body $body
```

OpenAI SDK Base URL：

```text
http://127.0.0.1:3000/v1
```

## 管理接口

管理接口要求请求头 `X-Admin-Key`。

| 方法 | 地址 | 作用 |
| --- | --- | --- |
| GET | `/admin/keys` | 查看客户和余额 |
| POST | `/admin/keys` | 创建客户 Key |
| POST | `/admin/keys/:id/credits` | 增加美元额度 |
| POST | `/admin/keys/:id/status` | 设置 `active` 或 `disabled` |

充值请求：

```json
{ "amount_usd": 10 }
```

## 云服务器部署

完整的本机 Tunnel、DNS 和云服务器迁移步骤见 [DEPLOYMENT.md](DEPLOYMENT.md)。

建议先使用 Ubuntu 24.04、2 核 CPU、2 GB 内存和 20 GB SSD。安装 Docker 后执行：

```bash
cp .env.production.example .env.production
./deploy/deploy.sh
```

生产 Compose 已包含 Caddy 自动 HTTPS：

- 只向公网开放 SSH、`80/443`。
- 网关容器不直接映射公网端口。
- 每日备份 SQLite 数据卷。
- `.env` 仅允许服务账号读取。
- 多实例前迁移 PostgreSQL，并把限流迁移到 Redis。

## 上线前仍需补齐

- 支付 Webhook 和订单幂等发放。
- 用户控制台与管理员 Web UI。
- 每日成本上限、告警和全站熔断。
- 内容安全、目标地区限制和日志脱敏审计。
- 正式上游合同、隐私政策、服务条款与退款流程。

## 官方资料

- DeepSeek API：https://api-docs.deepseek.com/
- Qwen 模型目录：https://help.aliyun.com/zh/model-studio/models
- Xiaomi MiMo：https://mimo.xiaomi.com/
