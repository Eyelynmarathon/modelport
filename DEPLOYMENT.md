# ModelPort 部署手册

## 地址说明

- 本机地址：`http://127.0.0.1:8787`，仅在运行 `npm run local` 或 `npm run prod:start` 时可访问。
- 目标域名：`https://rmxy-lyh.com`，当前公共 DNS 未生效，暂不可访问。
- 生产管理员 API：关闭
- HTTPS 本机方案：Cloudflare Tunnel
- 云服务器方案：Docker Compose + Caddy

截至 2026-06-14，公共 DNS 查询不到 `rmxy-lyh.com` 的 NS 记录。本机解析出的 `198.18.0.32` 属于保留测试网段，是代理软件常见的 Fake-IP，不是服务器公网地址。

## 一、本机生产模式

推荐前台启动，它能自动打开浏览器，并且服务退出原因可直接看到：

```powershell
npm run local
```

保持这个终端窗口打开。按 `Ctrl+C` 停止网站。

诊断：

```powershell
npm run doctor
```

首次初始化：

```powershell
npm run setup:production -- rmxy-lyh.com
npm run check:production
```

启动与检查：

```powershell
npm run prod:start
npm run prod:status
```

停止：

```powershell
npm run prod:stop
```

生产模式监听 `127.0.0.1:8787`，不会直接暴露到局域网。日志位于 `.runtime/`。

## 二、创建客户 Key

生产环境不开放 `/admin/*`。在服务器终端创建 Key：

```powershell
npm run key:create:production -- customer-name 10
```

最后一个参数是初始美元额度。明文 Key 只显示一次。

## 三、本机 HTTPS Tunnel

### 1. 域名准备

1. 确认 `rmxy-lyh.com` 已注册且未过期。
2. 把域名 DNS 托管到 Cloudflare，并等待 NS 生效。
3. 在 Cloudflare Zero Trust 创建 Tunnel。
4. Public Hostname 填 `rmxy-lyh.com`。
5. Service 填 `http://127.0.0.1:8787`。

### 2. 保存 Token 并启动

```powershell
npm run configure:tunnel
npm run tunnel:start
npm run tunnel:status
```

停止：

```powershell
npm run tunnel:stop
```

### 3. 当前 DNS 故障

如果日志出现：

```text
Could not lookup srv records on _v2-origintunneld._tcp.argotunnel.com
```

说明系统代理或 DNS 过滤阻止了 Cloudflare Tunnel 所需的 SRV 查询。处理方法：

1. 在代理软件中关闭 Fake-IP，或把 `argotunnel.com`、`trycloudflare.com` 加入真实 DNS/直连规则。
2. 允许 UDP/TCP 53 的 SRV 查询，或让系统 DNS 使用可正常递归的解析器。
3. 允许 cloudflared 出站连接 Cloudflare 边缘网络。
4. 修复后重新执行 `npm run tunnel:quick:start` 验证。

不要为了修复 Tunnel 关闭 Windows 防火墙或把网关直接监听到公网。

## 四、云服务器部署

推荐 Ubuntu 24.04，至少 2 核、2 GB 内存、20 GB SSD。

### 1. DNS

给 `rmxy-lyh.com` 创建 `A` 记录，指向云服务器公网 IPv4。申请证书期间确保 80 和 443 能到达服务器。

### 2. 上传项目

项目传到例如 `/opt/modelport`，然后：

```bash
cd /opt/modelport
cp .env.production.example .env.production
chmod 600 .env.production
```

编辑 `.env.production`，填写真实域名和上游 API Key。保持：

```dotenv
ADMIN_API_ENABLED=false
CORS_ORIGINS=https://rmxy-lyh.com
```

### 3. 启动

```bash
chmod +x deploy/deploy.sh deploy/backup.sh
./deploy/deploy.sh
```

Caddy 会自动申请并续期 HTTPS 证书，网关容器不直接映射公网端口。

检查：

```bash
docker compose --env-file .env.production -f deploy/compose.prod.yaml ps
docker compose --env-file .env.production -f deploy/compose.prod.yaml logs -f caddy gateway
curl -fsS https://rmxy-lyh.com/health
```

### 4. 云服务器发 Key

```bash
docker compose --env-file .env.production -f deploy/compose.prod.yaml exec gateway \
  node scripts/create-key.js customer-name 10
```

### 5. 备份

```bash
./deploy/backup.sh
```

备份写入项目的 `backups/`，还应同步到另一台机器或对象存储。

## 五、迁移清单

- `.env.production` 中的上游 Key 已填写。
- `ADMIN_API_ENABLED=false`。
- 域名 A 记录是服务器真实公网 IP，不是 `198.18.0.0/15`。
- 云安全组只开放 SSH、80 和 443。
- `3000` 和 `8787` 不对公网开放。
- `data/` 与 `backups/` 有定期异地备份。
- HTTPS、SSE 流式输出和 `/health` 均已验证。
