# Cloudflare Tunnel 本机部署

这条路线不需要公网 IP、路由器端口映射或在 Windows 防火墙开放 80/443。

## 自定义域名前提

1. 域名已经注册且未过期。
2. 域名 DNS 已托管到 Cloudflare。
3. 在 Cloudflare Zero Trust 中创建 remotely-managed Tunnel。
4. Public Hostname 设置为 `rmxy-lyh.com`，Service 设置为 `http://127.0.0.1:8787`。
5. 从 Tunnel 安装命令中取得 Token，使用 `npm run configure:tunnel` 保存。

## 本机运行

```powershell
npm run setup:production
npm run prod:start
npm run configure:tunnel
npm run tunnel:start
```

状态与停止：

```powershell
npm run prod:status
npm run tunnel:status
npm run tunnel:stop
npm run prod:stop
```

`.env.tunnel` 和运行日志不会进入 Git。Tunnel Token 等同凭据，泄露后应在 Cloudflare 控制台立即轮换。

## 临时随机域名

没有可用域名时，可以先运行：

```powershell
npm run tunnel:quick
```

终端会显示一个 `https://*.trycloudflare.com` 地址。Quick Tunnel 只适合短期演示，不用于正式服务。
