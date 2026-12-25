# Chion · Cloudflare 本地预览

在 edge-shop 目录使用 Node.js 24 执行以下命令。

```sh
node --test shop.test.mjs
node local.mjs
```

访问 http://127.0.0.1:8787 。本地 SQLite 模拟 D1，重启清空数据。只展示两种测试商品，每次一件，测试汇率 6.70。禁止转账。另可在 Vue 前台开发环境设置 VITE_EDGE_PREVIEW=true，将 /api 代理到本地服务后访问 /edge-preview。完整站点的其他接口仍依赖原 Go 服务。

Worker 配置是模板。预览需要独立 D1、migrations/001.sql 和 demo.sql。不要将测试表用于生产。没有开放收款或采购 HTTP 入口。sync、match 和 fulfill 仅用于内部联调，实际 TRON 事件验证、调度、重试、访问限流和卡密加密存储尚未接通。不要把密钥放入源码。仅凭固定地址和金额无法证明付款人身份。当前永久保留已分配金额，每种基础价格最多分配 291 个不同尾数，耗尽返回 409。

## Wrangler 本地联调

使用 Node 24 和 pnpm 10.34.3，在 edge-shop 目录运行以下命令。

```sh
pnpm install --frozen-lockfile
pnpm test
pnpm check
pnpm db:local
pnpm dev
```

另开终端进入 edge-shop 运行 `pnpm smoke`。该测试只访问本地 8787 端口，会创建一个模拟订单并触发一次本地定时任务。访问 /api/health 可检查两张表。每分钟最多将 100 个已超时待付订单标为 expired，读接口独立判断截止时间。只有在原窗口内上链的交易才能通过内部匹配检查。定时任务不联网查账，不会下单采购。

wrangler.toml 内全零的数据库 ID 仅供本地测试。未配置远端数据库，禁止直接用于收款。

## 托管预览

线上测试 Worker 名为 preview。在线绑定的 DB 指向 chion-shop-preview，仓库中的数据库 ID 仅供本地开发。重新发布前请使用独立的本地配置填入测试库 ID，勿直接覆盖线上绑定。

测试页只读演示商品，模拟订单不提供收款地址。定时任务每分钟执行一次，配置 MERCHANT_ID 和 SECRET 两个 Worker Secrets 后，每十分钟尝试从上游只读同步一次。不要将值填入仓库或普通变量。同步结果仅在 D1 内可见，未定零售价前不对外展示。仅处理自动发货、无需填表的有货规格。测试 SKU 1 和 2 已保留，若上游有同号规格，导入会中止以保护原数据。目录上限为 20 页，超限应另行分页改造。
