# Chion · Cloudflare 本地预览

在 edge-shop 目录使用 Node.js 24 执行以下命令。

```sh
node --test shop.test.mjs
node local.mjs
```

访问 http://127.0.0.1:8787 。本地 SQLite 模拟 D1，重启清空数据。只展示两种测试商品，每次一件，测试汇率 6.70。禁止转账。另可在 Vue 前台开发环境设置 VITE_EDGE_PREVIEW=true，将 /api 代理到本地服务后访问 /edge-preview。完整站点的其他接口仍依赖原 Go 服务。

Worker 配置是模板。预览需要独立 D1、migrations/001.sql 和 demo.sql。不要将测试表用于生产。没有开放收款或采购 HTTP 入口。sync、match 和 fulfill 仅用于内部联调，实际 TRON 事件验证、调度、重试、访问限流和卡密加密存储尚未接通。不要把密钥放入源码。仅凭固定地址和金额无法证明付款人身份。当前永久保留已分配金额，每种基础价格最多分配 291 个不同尾数，耗尽返回 409。
