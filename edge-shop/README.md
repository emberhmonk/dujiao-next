# Cloudflare 商城与后台

`live.toml` 部署商城，`admin.toml` 部署独立后台：两套 Workers 分别承载原版 Vue 应用和 API，D1 保存商品与订单，Cron 执行采购重试、发货查询及商品同步。无需租用 VPS。下方旧预览配置继续独立保留，不能用于收款。

生产地址：

- 前台：https://dujiao.chion-shop.workers.dev/
- 后台：https://dujiao-admin.chion-shop.workers.dev/login
- 健康检查：https://dujiao.chion-shop.workers.dev/api/health

本版本只保留商品、支付、订单、上游采购和后台配置。前台直接使用原版 Classic 的 App、Navbar、Home、ProductCatalog、ProductDetail、ProductQuickBuy 和 Footer；后台直接使用原版 App、Login、AdminLayout、侧栏和 shadcn 组件。仅结算、查单和业务管理表单通过 Cloudflare 适配层接入现有 D1 API，未移植完整 Go 后台的会员、营销等功能。前台不提供管理入口或管理 API；旧 `/admin` 跳转至独立后台。上游导入改变商品名称、分类、图片、价格和库存，不会改变页面布局。新库没有演示商品，不冒充真实库存。

## 后台配置

1. 使用已交付的管理员密码登录独立后台（用户名 `admin`），可在「账户安全」改密。
2. 「上游对接」填 haiwhao 商户 ID、商户密钥，保存后测试连接。
3. 「商品管理」同步商品，输入加价百分比，点击「应用加价并上架」。按当前筛选作用于有效、有库存的商品，确认框显示数量；售价按拿货价计算并向上取整到分。也可逐个修改售价、取消上架。
4. 注册 NOWPayments，在其后台设置收款钱包，生成 API Key 和 IPN Secret。后台「支付渠道」填写两项，选择 USDT TRC20 / USDC Arbitrum，保存后测试连接。IPN URL 为 `https://dujiao.chion-shop.workers.dev/api/payments/nowpayments`。
5. 填好凭证前保持关闭下单。启用后先进行一笔真实小额付款，核对自动采购和卡密交付，再对外营业。连接测试不能代替真实交易。

NOWPayments 通过官方 `/v1/payment` 建立独立订单，按 CNY 报价，固定汇率；买家在本站订单页查看网关返回的网络、地址、金额、二维码和报价截止时间。报价期限来自 `expiration_estimate_date`，不是旧 BEpusdt 的五分钟。固定地址、随机尾数和 Binance 最高价不适用于此接入。退款和异常付款需在 NOWPayments 人工处理。本商城不代持或发送私钥。

回调按官方规则递归排序、HMAC-SHA512 验签，并校验支付 ID、商户订单号、币种、地址、人民币金额和实付金额。只接受原始支付的 `finished` 完成状态；不足额、超额、重复充值、错币及过期结算不会自动发货。订单独立保存加密凭证快照，改密钥不影响旧订单核验；重复回调不会重复采购。每分钟对三笔未结算订单补查官方支付状态，最长七天。BEpusdt 仅保留旧单兼容代码，新后台不要求部署它。

上游采购使用稳定的 `downstream_order_no`，重试不生成新单号。拿货价变化、余额不足、缺货等会在后台订单中显示；已取得上游订单号后只查询该单。每分钟最多处理三笔采购任务，每十分钟同步商品，最多 2000 个商品 / 5000 个有效规格。较大业务量需另行扩容。

订单访问密钥保存在买家浏览器；订单页可复制私密恢复链接。卡密、API Key、IPN Secret 和商户凭证使用 APP_KEY 加密保存在 D1。请保管 APP_KEY，更新时不要重新生成，否则旧数据无法解密。

## 开发与部署

使用 Node.js 24、pnpm 10.34.3 和锁定的 Wrangler。先安装三个目录的现有依赖，不提交构建产物：

```bash
cd frontend/user
corepack pnpm install --frozen-lockfile
corepack pnpm test
corepack pnpm build
cd ../admin
corepack pnpm install --frozen-lockfile
corepack pnpm test
corepack pnpm build
cd ../../edge-shop
corepack pnpm install --frozen-lockfile
corepack pnpm test
corepack pnpm live:runtime
node live/ui-smoke.mjs
corepack pnpm live:db
corepack pnpm live:deploy
```

`live:ui` 用 `VITE_EDGE=true` 构建 `frontend/user/index.html` 与 `frontend/admin/index.html`，分别作为两个 Workers 的 Static Assets 发布；默认 Go 构建入口不变。两套 Worker 共享已有 D1 和相同 APP_KEY，只有商城 Worker 配置 Cron。部署需应用 `001_initial.sql` 和 `002_nowpayments.sql`，并保留 APP_KEY、ADMIN_PASSWORD_HASH；新后台须配置相同 Secrets，不要重新生成 APP_KEY。首次部署密钥通过 `wrangler secret put --config admin.toml` 的受保护输入设置，不写入源码。

本地测试使用模拟网关和供应商，覆盖错额、签名、重放、过期、漏回调补查、凭证轮换、采购幂等、权限、批量加价和商品同步。没有 API Key 时不能证明真实收款已可用。

依据用户提供的 haiwhao 协议、[NOWPayments API](https://nowpayments.zendesk.com/hc/en-us/articles/21345824322717-API-and-endpoint-description)、[IPN 规范](https://nowpayments.zendesk.com/hc/en-us/articles/21395546303389-IPN-and-how-to-setup) 和[报价期限说明](https://nowpayments.zendesk.com/hc/en-us/articles/18393446018461-Invoices-and-payments)实现。

---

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

旧 preview 环境使用 Vue 用户端的 Chion 构建，与上面的生产 Worker 独立。默认 wrangler.toml 仅用于旧版模拟测试。以下命令从仓库根目录开始，使用 pnpm 10.34.3 和 Node 24。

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
