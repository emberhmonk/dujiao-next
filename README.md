# Dujiao-Next

Dujiao-Next is a digital goods e-commerce platform. This repository contains the complete
application: the Go backend, the customer storefront, and the admin panel.

## ❤️ Brand Partners (Sponsors)

<table>
<tr>
<td width="180"><a href="https://niub.me"><img src="assets/partners/niub.png" alt="openmodel" width="150"></a></td>
<td> <a href="https://niub.me">NIUB — 数字服务，一站直达(DujiaoNext自营旗舰店)</a> 正在寻找更便捷的 AI 服务、社交账号或数字礼品卡？NIUB（niub.me）专注提供多种虚拟商品与数字服务，让不同类型的数字需求都能在一个站点完成选购。</td>
</tr>
<tr>
<td width="180"><a href="https://t.me/okktrxbot"><img src="assets/partners/okk-bot.png" alt="openmodel" width="150"></a></td>
<td> <a href="https://t.me/okktrxbot">OKK能量-能量租赁 · 转 USDT 省 80%+ 手续费 · 钱包出入账实时监听 · 群聊秒查地址</a> 转 USDT 前先租一笔能量，比直接消耗 TRX 更省手续费。能量谷峰计价制，采用全网智能比价，自动选择最低报价。</td>
</tr>



</table>

## Tech Stack

| Layer | Stack |
| --- | --- |
| Backend | Go 1.26 · Gin · GORM · SQLite / PostgreSQL |
| Auth | JWT (separate admin / user realms) · Casbin RBAC · TOTP 2FA |
| Async | asynq on Redis (optional — the server runs without it) |
| Config | Viper (`config.yml`) |
| Frontend | Vue 3 · Vite · TypeScript · Tailwind CSS v4 · pnpm 10 |
| Admin UI | shadcn-vue / reka-ui |

## Repository Layout

```
.
├── cmd/server/               # entry point; also hosts the `admin` operator subcommands
├── internal/
│   ├── app/                  # composition root
│   │   ├── container/        # dependency-injection container
│   │   ├── httpserver/       # Gin router, route groups, middleware
│   │   └── jobs/             # asynq worker service and consumers
│   ├── bootstrap/            # per-module wiring (adapters.go + wiring.go)
│   ├── modules/              # 35 business modules — one vertical slice per domain
│   ├── workflows/            # use cases that span several modules
│   ├── platform/             # framework-facing infrastructure
│   │   ├── database/gormdb/  # connection, auto-migration
│   │   └── http/             # response envelope, Gin helpers
│   ├── shared/               # dependency-free primitives (money, jsonmap, serial …)
│   ├── authz/                # Casbin RBAC: policy model, built-in role seeds
│   ├── web/                  # SPA embedding and mounting (build-tag gated)
│   ├── architecture/         # architecture guard tests — no production code
│   ├── cache/ config/ constants/ crypto/ i18n/ logger/ queue/ version/
│   └── admincmd/ htmltext/ persistence/ telegramidentity/ testkit/ upstream/
├── frontend/
│   ├── admin/                # admin panel SPA        (dev :5174)
│   └── user/                 # customer storefront SPA (dev :5173)
├── config.yml.example
├── Dockerfile                # single full-stack image
└── .goreleaser.yaml
```

Runtime directories created on first start: `db/` (SQLite), `uploads/`, `logs/`.

## Architecture

A modular monolith. Each domain under `internal/modules/<name>/` is a vertical slice with its
own layers:

| Layer | Holds | May import |
| --- | --- | --- |
| `domain/` | entities, value objects, business invariants | nothing from the other layers |
| `application/` | use cases, port interfaces | `domain`, `contract` |
| `infrastructure/` | GORM stores, gateways, queue adapters | `domain`, `application` ports |
| `transport/` | HTTP handlers, presenters | `application` contracts |
| `contract/` | port interfaces the application layer depends on, and the module's public surface for other modules | — |

**These rules are enforced by tests, not convention.** `internal/architecture/` parses every
import in the tree and fails the build on violations. The main ones:

- `domain` must not reach into `application`, `infrastructure`, or `transport`
- `application` must not import Gin or asynq — no transport libraries in use cases
- only a module's `infrastructure/gormstore` adapter may import GORM
- `transport` depends on application contracts, never on concrete stores
- `internal/shared` stays free of modules, GORM, Gin, and asynq
- `internal/platform` must not depend on business modules

Run them with the rest of the suite: `go test ./internal/architecture/...`

Modules never import each other's internals — they talk through `contract/`, and the wiring
lives in `internal/bootstrap/<module>/`.

### RBAC

Every `/api/v1/admin/...` route passes through Casbin. The permission catalog is generated
from the live route table, but the **built-in roles are hand-maintained** in
`internal/authz/bootstrap.go`. Adding an admin route without adding it to a role seed leaves
that route reachable only by the super admin. `internal/app/httpserver/rbac_coverage_test.go`
checks that every registered route is covered.

## Build Tags

| Tag | Effect |
| --- | --- |
| *(none)* | API only. No SPAs mounted — the default for local development. |
| `fullstack` | Embeds `internal/web/dist/{admin,user}` into the binary via `go:embed`. |
| `release` | Production behavior for outbound URL building. |

`go:embed all:dist/admin all:dist/user` requires **both** directories to exist, so a
`fullstack` build fails outright if the frontends were not built first. A plain `go build`
does not compile `embed_fullstack.go` — after touching `internal/web/`, verify with
`go build -tags release,fullstack ./cmd/server`.

## Run Modes

```bash
./dujiao-next                 # all    — HTTP server + background worker (default)
./dujiao-next -mode api       # HTTP server only
./dujiao-next -mode worker    # background worker only
```

Operator subcommands ship in the same binary, so a container needs no extra tooling:

```bash
./dujiao-next admin list-admins
./dujiao-next admin reset-password
./dujiao-next admin reset-2fa
```

## Frontend Notes

Two independent SPAs, both built with Vite and embedded at release time.

**Mount points.** The storefront is served at `/`; the admin panel at `web.admin_path`
(default `/admin`). `/api`, `/uploads`, and `/health` are reserved prefixes — an unmatched
path under them returns 404 instead of falling through to the SPA shell. Adding a new
top-level backend prefix means updating `reservedPaths` in `internal/web/handler.go`.

**The admin base path is resolved at runtime, not at build time.** Since `web.admin_path` is
configurable, `pnpm run build:fullstack` only injects a `<base href="__DJ_ADMIN_BASE__/">`
placeholder, which the server rewrites on startup. Consequences for admin code:

- native `<a href>` and `window.location` navigation must go through `adminUrl()` in
  `src/utils/adminBase.ts`
- `<router-link :to>` and `router.push()` must **not** — vue-router already carries the base,
  and prefixing again yields `/admin/admin/...`

**Storefront templates.** The customer frontend ships more than one look, selected by the
`storefront_template` site setting (`classic`, `vault`). Template pages live in
`src/templates/<name>/` and fall back to `src/views/` when a page has no template-specific
version; see `src/templates/registry.ts`. Append `?template=vault` to preview one locally.

**i18n.** Both frontends and all API responses are localized — Simplified Chinese, Traditional
Chinese, and English. Do not hard-code user-facing strings on either side.

## Quick Start (Deploy)

### Official one-click installer (Ubuntu / Debian)

On a fresh Ubuntu 22.04+ or Debian 12+ server, download and run the official
interactive installer:

```bash
curl -fsSL https://raw.githubusercontent.com/dujiao-next/dujiao-next/main/scripts/dujiao-next-manager.sh \
  -o /tmp/dujiao-next-manager.sh
sudo bash /tmp/dujiao-next-manager.sh install
```

The installer deploys the release binary with systemd, an isolated local Redis,
Nginx, SQLite, and a Let's Encrypt certificate. After installation, reopen the
management menu with:

```bash
sudo dujiao-next-manager
```

Common automation-friendly commands are also available:

```bash
sudo dujiao-next-manager status
sudo dujiao-next-manager logs app
sudo dujiao-next-manager restart
sudo dujiao-next-manager configure-domain
sudo dujiao-next-manager configure-admin-path
sudo dujiao-next-manager renew-cert
sudo dujiao-next-manager admin-reset-password
sudo dujiao-next-manager admin-reset-2fa
sudo dujiao-next-manager uninstall
```

The first release supports a single non-wildcard domain on Ubuntu/Debian only.
It does not adopt an existing manual installation. If SMTP is skipped, configure
it in the admin panel before enabling email-verification registration. Application
data lives in `/opt/dujiao-next`; installer state is stored in
`/etc/dujiao-next/install-state.json`. TLS failures leave only the ACME challenge
endpoint enabled, and `install` can be rerun after DNS or firewall repair. Safe
uninstall creates and verifies a `0600` recovery archive under
`/var/backups/dujiao-next` before deleting managed data.

### Manual binary installation

Download the latest `dujiao-next_*.tar.gz` from [Releases](https://github.com/dujiao-next/dujiao-next/releases):

```bash
tar -xzf dujiao-next_*.tar.gz
cp config.yml.example config.yml
# edit config.yml: set jwt.secret, user_jwt.secret, and web.admin_path
./dujiao-next
```

Full instructions: https://dujiao-next.com/deploy/

Or with Docker:

```bash
docker run -d -p 8080:8080 -v $PWD/config.yml:/app/config.yml:ro dujiaonext/dujiao-next:latest
```

## Quick Start (Develop)

Run the backend and the two frontends separately for hot reload:

```bash
go mod tidy && go run ./cmd/server   # :8080 — API only, no SPAs mounted

cd frontend/user  && pnpm install && pnpm run dev   # :5173
cd frontend/admin && pnpm install && pnpm run dev   # :5174
```

Both dev servers proxy `/api`, `/uploads`, `/sitemap.xml`, and `/robots.txt` to
`localhost:8080`. In production everything is same-origin, so these proxies are a
development-only concern.

> Use `pnpm` via corepack. `pnpm --dir X` does not read the `packageManager` field of the
> target directory and will pick the wrong version — `cd` into the package first.

## Building the Full-Stack Binary

```bash
goreleaser build --snapshot --single-target --clean
```

This builds both frontends, embeds them, and compiles with `-tags fullstack` — the same path
CI uses for releases. The manual equivalent:

```bash
(cd frontend/admin && pnpm run build:fullstack)   # injects the <base> placeholder
(cd frontend/user  && pnpm run build)
rm -rf internal/web/dist && mkdir -p internal/web/dist
cp -r frontend/admin/dist internal/web/dist/admin
cp -r frontend/user/dist  internal/web/dist/user
go build -tags release,fullstack -o dujiao-next ./cmd/server
```

Note that admin uses `build:fullstack`, not `build`. Plain `build` produces a bundle pinned to
`/`, which silently breaks a custom `web.admin_path`.

## Testing

```bash
go test ./...                              # full suite
go test ./internal/architecture/...        # dependency and layering guards
go test ./internal/modules/order/...       # one module

cd frontend/user  && pnpm run build        # includes vue-tsc type checking
cd frontend/admin && pnpm run build
```

Health check endpoint: `GET /health`

## Notes on Data Access

SQLite runs with `MaxOpenConns=1`. A store opens a transaction through
`WithinTransaction(func(tx contract.Transaction) error)`, and every query inside the closure
must go through that `tx` handle or a store bound to it via `WithTx(tx)`. Reaching for the
global DB handle instead asks for a second connection that will never be granted, deadlocking
the process — including indirectly, by calling a service that queries on its own. Read any
settings you need *before* opening the transaction, and keep outbound HTTP calls (payment
gateways and the like) outside it.

## Online Documentation

- https://dujiao-next.com

## VPS：完整原版前后台、独立域名

Ubuntu 24.04 安装 Docker、Compose v2 和 Buildx 后，在本仓库目录运行：

```bash
bash scripts/start-vps.sh shop.example.com admin.example.com
tail -n 40 /var/log/chion-install.log
```

两个域名的 A 记录应先指向 VPS，80/443 端口须可从公网访问。脚本使用
`compose.yml` 加 `compose.vps.yml`，运行完整 Go 后端和原版 Vue 前后台，
前台保留 Chion 品牌；不启用 Cloudflare 的功能适配版。
商城域名拒绝管理端路由，后台域名的 `/` 跳转到 `/admin/`。

脚本复用已有 `.env` 中的管理员密码和加密密钥，冲突域名会停止安装。
如果没有交换空间，会创建 2 GiB swap 用于构建。Docker 前端构建默认设置
`FRONTEND_HEAP_MB=2048`，避免小内存主机上 Node 默认堆上限导致编译中止；
该参数仅用于构建阶段，不影响运行中的商城。构建在 systemd 后台服务中
执行，关闭浏览器控制台不会中断；日志出现错误时应先排查，不要重建密钥或删数据卷。
`docker compose -f compose.yml -f compose.vps.yml ps` 可查看服务健康状态。
初始管理员用户名、密码保存在服务器本地 `.env`，不要将该文件发到聊天或提交到 Git。

## Cloudflare 无服务器部署

本仓库另提供 `edge-shop/live/`，将商品、后台配置、NOWPayments 付款及 haiwhao 自动交付部署到 Workers + D1，无需 VPS。使用独立数据库；功能范围、验证方式和首次配置见 [Cloudflare 部署说明](edge-shop/README.md)。它不直接运行下面的 Go / Redis / Docker 部署，也不包含 Go 版的全部功能。

## 本仓库部署：haiwhao.com 上游 + BEpusdt 支付

本仓库已经包含商城和管理后台。以下方式从当前源码构建，避免使用官方预编译镜像时遗漏本仓库的改动。

### Docker Compose 启动

需要 Linux 服务器、Docker Engine / Compose 插件，以及已解析到该服务器的域名。开放 TCP 80/443；启用系统自动校时。

```bash
bash scripts/init-production.sh
# 在服务器本地编辑 .env：SHOP_DOMAIN 填商城域名（不含 https://）
# ADMIN_USERNAME / ADMIN_PASSWORD 为初始后台账号；ADMIN_PATH 可修改
# 不要公开 .env，也不要运行会把密钥打印到公开日志的 compose config 命令

docker compose up -d --build
docker compose ps
```

Caddy 自动申请 HTTPS 证书；商城位于 `https://你的域名/`，后台默认位于 `/admin/`。
Compose 启用 Redis 持久化、任务队列、5 分钟订单支付期限及持久化数据库/上传目录。Redis 和应用端口不会暴露到公网。
配置中只信任 Caddy 的固定地址 `172.29.80.2`；如果该网段与服务器已有网络冲突，需要同时修改 Compose 网络和 `SERVER_TRUSTED_PROXIES`。
现有数据库中的后台设置可能覆盖配置文件默认值，上线时还需核对后台订单超时设置。

初始管理员密码保存在服务器本地 `.env`，首次登录后修改密码并设置 2FA。生产密钥不能随意重新生成，否则已有加密凭证无法解密。
数据库使用命名卷 `shop_db`；备份时先停止 app，再备份数据库卷、上传卷、`.env` 和配置。恢复必须保留原来的 `APP_SECRET_KEY`。
`docker compose down` 保留数据，**不要使用 `down -v`**。升级前先备份，再运行 `docker compose up -d --build`。

### 上游连接与商品

1. 后台「连接管理」→ 新增 →「使用 haiwhao.com 预设」。该预设使用 `haiwhao` 协议配置，Base URL 为 `https://haiwhao.com`。
2. API Key 填商户ID，API Secret 填商户密钥；仅通过 HTTPS 后台提交，切勿放在前端源码、Git、聊天或日志中。
3. 如使用回调，填写 `https://你的域名/api/v1/upstream/callback`；更改过后台回调路由时填写实际路径。留空仍可通过队列轮询交付。
4. 保存并测试连接，确认余额和 CNY 币种。上游 API 下单会直接扣商户余额，需要预先充值。
5. 商城以 CNY 定价时，上游连接汇率设为 `1`，按需要设置加价；在「商品映射」导入分类、商品和 SKU，开启库存/价格同步。
6. 默认每 5 分钟同步完整在售列表。完整同步发现商品消失时下架本地商品，但保留映射，重新上架后自动恢复。分页失败或不完整时不会据此批量下架。

该上游不支持分类过滤、增量拉取或包含下架商品的查询参数。`product_not_found` 也可能表示暂时隐藏/下架，不能作为永久删除依据。
自动发货通过查询订单取得卡密；手动发货不提供回调，依靠持续轮询。采购重试保持相同 `downstream_order_no`，防止重复扣款。
接口实现依据用户提供的《Dujiao-Next 协议对接文档》（2026-12-25 导出），包含签名示例回归测试。

### BEpusdt 实际收款

需要已有可用的 BEpusdt 服务（商城容器不包含区块链扫描器）。在 BEpusdt 后台配置 API Token、对应链节点与自己的收款地址，并启用 `classic` 精确匹配。官方文档：

- [API](https://github.com/v03413/BEpusdt/blob/main/docs/api/api.md)
- [匹配机制](https://github.com/v03413/BEpusdt/blob/main/docs/api/how-it-works.md)
- [交易类型](https://github.com/v03413/BEpusdt/blob/main/docs/trade-type.md)

在商城后台「支付渠道」分别新建以下两个渠道，provider 均选择 BEpusdt，点击对应预设：

| 配置 | TRON USDT | Arbitrum One USDC |
| --- | --- | --- |
| 交易类型 | `usdt.trc20` | `usdc.arbitrum` |
| 模式 | 指定交易类型 + 二维码 | 指定交易类型 + 二维码 |
| 法币 | CNY | CNY |
| 固定收款地址 | 你的 TRON 地址 | 你的 Arbitrum 地址 |
| 有效期 | 300 秒 | 300 秒 |
| 严格金额校验 | 开启 | 开启 |

网关地址和 API Token 填 BEpusdt 实际配置。通知地址填写 `https://你的域名/api/v1/payments/callback`，回跳地址填写 `https://你的域名/pay`；更改过回调路由时使用后台显示的实际路由。新建时默认使用当前后台所在站点域名，前后端分离部署时需要手动修改。
强制汇率留空使用 BEpusdt 汇率，也可填固定汇率或它支持的表达式（如 `7`、`~1.02`）；商城和上游均使用 CNY 时不要再在上游连接重复换算。

创建支付时会将有效期限制在本地订单剩余时间以内。剩余时间小于网关最低值时拒绝创建（交易模式 120 秒，收银台模式 180 秒），请重新下单。
严格模式会核对验签后的法币金额、加密货币金额、收款地址、网关交易号和交易哈希是否齐全；少付、多付或地址错误均不会发货。网关负责链上确认和交易匹配，商城以验签通知为准；买家的浏览器回跳不会触发发货。

BEpusdt 用「地址 + 链/代币 + 金额」分配与匹配支付，并在金额冲突时按原子精度递增；本次接入**不提供随机尾数上限 0.3，也不提供 Binance 当日最高价自动汇率**。这两个旧需求不能当作已实现。买家应按本单显示的完整金额付款，且不要复用过期订单的地址/金额付款。

### 正式开放前的联调

先保持支付渠道关闭，完成上游连接测试和商品导入；配置好 BEpusdt 后再启用渠道，并分别用两条链进行一笔小额真实付款，确认「支付成功 → 采购接受 → 卡密交付」。检查后台采购失败告警、商户余额和订单查询权限。
真实网络、商户余额、钱包地址与密钥只在部署环境中配置；本仓库自动化测试使用本地模拟服务，不会扣上游余额或广播真实交易。
