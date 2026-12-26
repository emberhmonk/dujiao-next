# Cloudflare 商城与后台

`live.toml` 是服务器免维护版本：Workers 承载商城、后台和 API，D1 保存商品与订单，Cron 执行采购重试、发货查询及商品同步。无需租用 VPS。下方旧预览配置继续独立保留，不能用于收款。

生产地址：

- 前台：https://dujiao.chion-shop.workers.dev/
- 后台：https://dujiao.chion-shop.workers.dev/admin
- 健康检查：https://dujiao.chion-shop.workers.dev/api/health

本版本专注商品、加密货币付款、采购和自动交付，使用独立 D1 数据库；不是将 Go 管理后台全部功能直接搬到 Workers。未迁移会员、钱包、退款、优惠券、Telegram 或人工表单商品。当前每单一个自动发货 SKU、一件商品。退款须在实际网关/钱包与上游处理，后台不提供虚假的退款按钮。

## 首次配置

1. 用单独提供的初始密码登录后台，在「账户安全」修改密码。没有默认公开密码。
2. 「接入配置」填写 haiwhao 商户 ID、密钥，保存后测试上游。商户余额用于真实采购。
3. 「商品管理」同步商品，检查售价并选择上架。新商品不会自动发布；售价不可低于当前拿货价。已有手动售价和上下架选择在后续同步中保留。超过 30 分钟未成功同步的商品不允许购买。
4. 填写已有 BEpusdt 服务的 HTTPS 地址、API Token 和自己的固定收款地址，可用 TRON USDT / Arbitrum One USDC。网关须支持选中网络并启用 classic 精确匹配。没有网关服务时，只有商城部署完成，尚不能真实收款。
5. 准备好商品后开启收款，在正式对外宣传前完成小额支付、采购、交付测试。默认停止收款，未配置凭证不会展示演示商品或创建假支付。

支付通知地址是 `https://商城域名/api/payments/bepusdt`。浏览器回跳不会发货；服务端校验签名、法币金额、精确币额、地址、交易号和交易哈希。每单 5 分钟，过期后才收到的通知转为人工核查，避免猜测链上付款时间。后台「核实到账并重试发货」仅接受已经存在合法回调交易记录的订单，会留下审计记录。

默认汇率留空使用网关配置，也可设置固定 CNY 汇率。金额分配沿用 BEpusdt，不实现额外的随机尾数上限 0.3 或币安当日最高价。当前只提供加密货币，未开通微信、支付宝收款。

上游采购使用稳定的 `downstream_order_no`，重试不生成新单号。拿货价变化、余额不足、缺货等会在订单中显示；已取得上游订单号后仅轮询该订单。每分钟最多处理三笔到期任务；每十分钟同步商品，最多 2000 个商品 / 5000 个有效规格，超过限额拒绝覆盖旧快照。积压可通过后台查看，较大业务量应改为 Queues/Workflows。

订单查询密钥保存在买家浏览器，订单页可复制私密恢复链接。卡密和商户凭证使用 APP_KEY 加密保存在 D1。日志不记录密码、凭证或卡密。请备份 APP_KEY，**不要重新生成**；否则历史加密数据无法解密。

## 开发与部署

使用现有 pnpm 10.34.3、Node.js 24 和锁定的 Wrangler 4.177.0。运行时兼容日期固定为 2026-12-17，与该版本携带的 workerd 对齐。

```bash
cd edge-shop
pnpm install --frozen-lockfile
pnpm test
pnpm live:runtime
# 部署另一账户时，先创建独立 D1，并修改 live.toml 的 database_id。
pnpm live:db
# 首次部署前，通过受保护输入配置两个 Worker Secrets：
pnpm exec wrangler secret put APP_KEY --config live.toml
pnpm exec wrangler secret put ADMIN_PASSWORD_HASH --config live.toml
pnpm live:deploy
```

APP_KEY 为 32 字节随机值的 Base64；ADMIN_PASSWORD_HASH 使用 `live/security.mjs` 的 `passwordHash()` 格式。两者不写入源码。初始密码及加密密钥应在私密环境生成与保管；后台改密后使用 D1 中的新密码散列，初始散列失效。部署更新须保留现有 Secrets 和数据库。

`pnpm live:runtime` 在本地真实 Workers runtime 中校验路由、D1、加密配置、会话与登录，不连接真实支付或供应商。业务测试覆盖回调重放、错额、晚付、幂等采购、卡密权限与不完整商品同步。部署后还需验证实际站点登录与小额真实交易，不能把模拟测试视为真实收款完成。

接口依据用户提供的 haiwhao 协议文档，以及 [BEpusdt API](https://github.com/v03413/BEpusdt/blob/main/docs/api/api.md)。Cloudflare 的 [D1 batch](https://developers.cloudflare.com/d1/worker-api/d1-database/) 用于原子保存商品快照，条件 UPDATE 用于支付状态转换与采购任务领取。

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
