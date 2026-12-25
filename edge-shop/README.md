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

## Chion Vue 商城

线上使用原版 Vue 用户端的 Chion 构建。默认 wrangler.toml 仅用于旧版模拟测试。以下命令从仓库根目录开始，使用 pnpm 10.34.3 和 Node 24。

```sh
cd frontend/user
pnpm install --frozen-lockfile
pnpm run test
VITE_CHION=true pnpm run build
cd ../../edge-shop
pnpm install --frozen-lockfile
pnpm test
pnpm db:local
pnpm exec wrangler dev --config chion.toml --local --test-scheduled
```

chion.toml 的全零 ID 仅供本地测试。远端 preview 使用独立的 chion-shop-preview D1 库。上线需先应用全部迁移，保留现有 Secrets，绑定实际的 DB。前台仅游客模式，单次一个规格一件，不启用实付或采购。原版 Go 站点构建不设置 VITE_CHION。

仅在 Worker Secrets 配置 MERCHANT_ID 和 SECRET。为兼容已有配置也识别 haiwhao.com 和 secret。每分钟检查一次，成功后间隔 10 分钟，失败间隔 3 分钟。supplier_status 记录连接状态及数量，不存余额。supplier_items 保存可售自动发货规格的私有快照。仅支持无需表单、库存充足的自动发货规格，最多 20 页每页 100 条。首次同步或失败时检查状态，抓取不完整不会覆盖旧快照。

在 retail 表为需展示的 SKU 设定 sku、product_id 和人民币售价 price（分），须不低于拿货价。下次同步成功后生效。未配置售价不公开进价。测试 SKU 1、2 保留，暂不支持映射同号上游 SKU。超过 30 分钟未成功同步会隐藏上游商品。预览环境无已发布上游商品时展示本地演示数据。

## 默认加价

003.sql 将全局加价设为 25%，以人民币分为单位向上取整。retail_quotes 只提供内部报价，生成报价不会自动发布商品。经审核的商品可按 sku 和 product_id 选取对应报价，写入 retail 的 sku、product_id、price、follow_markup 四列。follow_markup 为 1 时每次上游同步自动调整，0 为手动固定价。售价更新在下一次完整同步后反映到商城，历史订单金额不变。已手动执行迁移的数据库请勿重复执行。
