# ModelPort 云开发环境

本项目支持 GitHub Codespaces 和其他兼容 Dev Container 规范的平台。云环境使用 Node.js 24，自动启动网站并转发端口 `3000`。

## 一、创建云开发环境

当前目录还没有 GitHub 远程仓库，因此需要先创建仓库并推送代码：

```bash
git add .
git commit -m "Add ModelPort cloud development environment"
git branch -M main
git remote add origin https://github.com/YOUR_NAME/YOUR_REPOSITORY.git
git push -u origin main
```

然后在 GitHub 仓库页面选择：

```text
Code -> Codespaces -> Create codespace on main
```

Codespace 创建后会自动执行：

1. 构建 `.devcontainer/Dockerfile`。
2. 创建 `.env.cloud`。
3. 启动 ModelPort。
4. 转发并打开端口 `3000` 的 HTTPS 预览地址。

如果创建日志曾显示 `no matching manifest` 或终端提示 `npm: command not found`，说明旧容器构建失败并进入了恢复模式。拉取最新代码后按 `Ctrl+Shift+P`，运行：

```text
Codespaces: Rebuild Container
```

重建完成后执行 `node --version`，应显示 `v24.x`。

官方 Dev Container 规范允许使用 `forwardPorts` 和 `portsAttributes` 自动转发并打开 Web 端口。

## 二、配置模型密钥

不要把密钥写入仓库。进入 GitHub：

```text
Settings -> Codespaces -> Secrets -> New secret
```

可配置：

| Secret | 用途 |
| --- | --- |
| `DEEPSEEK_API_KEY` | DeepSeek 上游 |
| `DASHSCOPE_API_KEY` | Qwen 上游 |
| `MIMO_API_KEY` | MiMo 上游 |
| `ENABLE_MIMO_TOOL_MODE` | 仅在许可范围内设为 `true` |
| `CLOUDFLARE_TUNNEL_TOKEN` | 自定义域名 Tunnel |

Secret 创建后需要重建或重启 Codespace。检查状态：

```bash
npm run cloud:doctor
npm run cloud:status
```

## 三、使用 Codespaces HTTPS 地址

没有自定义域名时，GitHub 会提供类似下面的 HTTPS 预览地址：

```text
https://CODESPACE_NAME-3000.app.github.dev
```

实际域名以 Codespaces 的 `Ports` 面板为准。端口配置为 public，知道地址的人可以访问网站；管理员 API 在云环境中默认关闭。

## 四、绑定 rmxy-lyh.com

### 前提

1. `rmxy-lyh.com` 已注册且有效。
2. 域名 NS 已切换到 Cloudflare。
3. Cloudflare Zero Trust 已创建 remotely-managed Tunnel。

### Cloudflare 配置

在 Tunnel 的 Public Hostname 中添加：

```text
Hostname: rmxy-lyh.com
Service:  http://localhost:3000
```

复制 Tunnel Token，并保存为 GitHub Codespaces Secret：

```text
CLOUDFLARE_TUNNEL_TOKEN
```

重启 Codespace 后，`.devcontainer` 的启动脚本会自动启动 cloudflared。查看日志：

```bash
npm run cloud:logs
```

截至 2026-06-14，当前网络无法查询到 `rmxy-lyh.com` 的有效公共 NS，本机看到的 `198.18.x.x` 是代理 Fake-IP。域名生效前，先使用 Codespaces 自动生成的 HTTPS 地址。

## 五、常用命令

```bash
npm run cloud:repair
npm run cloud:status
npm run cloud:doctor
npm run cloud:logs
npm run cloud:restart
npm run cloud:stop
npm run cloud:start
```

如果端口 `3000` 打开后显示 HTTP 502，执行：

```bash
git pull origin main
npm run cloud:repair
```

看到 `ModelPort is healthy` 后刷新网页。

创建客户 Key 时不要开放远程管理员接口，直接在 Codespace 终端执行：

```bash
node --env-file=.env.cloud scripts/create-key.js cloud-customer 10
```

## 六、数据持久化

云开发数据库位于：

```text
data/cloud/gateway.sqlite
```

Codespace 删除后工作区也可能被删除，重要数据需要定期导出：

```bash
node --env-file=.env.cloud scripts/backup.js
```

正式客户数据不要长期放在 Codespaces。正式上线应使用 `deploy/compose.prod.yaml` 部署到云服务器，并配置异地备份。

## 七、云开发与正式生产的区别

| 项目 | Codespaces | 云服务器 |
| --- | --- | --- |
| 用途 | 开发、演示、联调 | 正式长期运行 |
| HTTPS | 平台预览或 Tunnel | Caddy 自动证书 |
| 生命周期 | 可能休眠或被删除 | 持续运行 |
| 数据 | 开发数据 | 正式数据与备份 |
| 域名 | Tunnel 可选 | DNS A 记录指向服务器 |

## 官方资料

- GitHub Codespaces：https://docs.github.com/en/codespaces
- Dev Container 配置参考：https://containers.dev/implementors/json_reference/
- Cloudflare Tunnel：https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/get-started/create-remote-tunnel/
