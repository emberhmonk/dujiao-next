-- All prices are integer CNY cents. Quotes do not grant listing approval.
CREATE TABLE pricing_settings(
 id INTEGER PRIMARY KEY CHECK(id=1),
 markup_percent INTEGER NOT NULL CHECK(typeof(markup_percent)='integer' AND markup_percent BETWEEN 0 AND 10000)
);
INSERT INTO pricing_settings VALUES(1,25);

CREATE VIEW retail_quotes AS
 SELECT s.sku,s.product_id,s.cost,p.markup_percent,
        CAST((s.cost*(100+p.markup_percent)+99)/100 AS INTEGER) AS price
 FROM supplier_items s CROSS JOIN pricing_settings p WHERE p.id=1;

-- Preserve existing manually approved fixed prices. A new approval through
-- the view follows upstream costs; removing its retail row delists it.
ALTER TABLE retail ADD COLUMN follow_markup INTEGER NOT NULL DEFAULT 0 CHECK(follow_markup IN(0,1));
CREATE TRIGGER refresh_markup_on_sync AFTER INSERT ON supplier_items
BEGIN
 UPDATE retail SET price=(SELECT price FROM retail_quotes WHERE sku=NEW.sku)
 WHERE sku=NEW.sku AND product_id=NEW.product_id AND follow_markup=1;
END;
CREATE TRIGGER refresh_markup_on_change AFTER UPDATE OF markup_percent ON pricing_settings
BEGIN
 UPDATE retail SET price=(SELECT price FROM retail_quotes q WHERE q.sku=retail.sku)
 WHERE follow_markup=1 AND EXISTS (
  SELECT 1 FROM retail_quotes q WHERE q.sku=retail.sku AND q.product_id=retail.product_id
 );
END;
