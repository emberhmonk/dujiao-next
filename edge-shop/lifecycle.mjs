// Expiration closes checkout. A confirmed transfer mined before expiry can
// arrive later, so keep its reservation and original payment window intact.
export async function expire(db, now) {
  return db.prepare(`UPDATE orders SET state='expired'
    WHERE id IN (SELECT id FROM orders
      WHERE state='pending' AND expires<=? ORDER BY expires LIMIT 100)
    AND state='pending'`).bind(now).run()
}

export async function health(db) {
  await db.prepare('SELECT id,expires,state FROM orders LIMIT 1').first()
  await db.prepare('SELECT sku FROM products LIMIT 1').first()
  return Response.json({ok:true,mode:'preview'}, {headers:{'Cache-Control':'no-store'}})
}
