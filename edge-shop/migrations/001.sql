CREATE TABLE products (
 sku INTEGER PRIMARY KEY, title TEXT NOT NULL, cents INTEGER NOT NULL CHECK(cents>0),
 stock INTEGER NOT NULL, active INTEGER DEFAULT 1, source TEXT NOT NULL
);
CREATE TABLE orders (
 id TEXT PRIMARY KEY, access_hash TEXT NOT NULL, sku INTEGER REFERENCES products(sku),
 cents INTEGER NOT NULL, rate INTEGER NOT NULL, milli INTEGER UNIQUE NOT NULL,
 created INTEGER NOT NULL, expires INTEGER NOT NULL, state TEXT DEFAULT 'pending',
 tx TEXT UNIQUE, upstream_id INTEGER UNIQUE, delivery TEXT
);
CREATE INDEX pending ON orders(state,expires);
