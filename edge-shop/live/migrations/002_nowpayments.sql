ALTER TABLE orders ADD COLUMN provider TEXT NOT NULL DEFAULT 'bepusdt';
ALTER TABLE products ADD COLUMN images TEXT NOT NULL DEFAULT '[]';
CREATE INDEX IF NOT EXISTS orders_payment_poll ON orders(provider,state,next_at);
