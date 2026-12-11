-- use: shop
-- checks
WITH t AS (SELECT customer_id, sum(qty) AS s FROM orders GROUP BY customer_id) SELECT * FROM t WHERE s > 2 ORDER BY customer_id;
WITH t(a, b) AS (SELECT id, name FROM customers) SELECT b FROM t WHERE a % 2 = 0 ORDER BY a;
WITH a AS (SELECT 1 AS x), b AS (SELECT x + 1 AS y FROM a) SELECT x, y FROM a, b;
WITH big AS (SELECT * FROM orders WHERE qty >= 3) SELECT c.name, big.qty FROM big JOIN customers c ON c.id = big.customer_id ORDER BY big.id;
WITH t AS (SELECT city FROM customers) SELECT count(*), count(city) FROM t;
WITH t AS (SELECT id FROM customers) SELECT a.id, b.id FROM t a JOIN t b ON b.id = a.id + 1 ORDER BY a.id;
WITH t AS (SELECT 5 AS v) SELECT (SELECT v FROM t) * 2;
WITH totals AS (SELECT product_id, sum(qty) AS q FROM orders GROUP BY product_id), ranked AS (SELECT p.name, totals.q FROM totals JOIN products p ON p.id = totals.product_id) SELECT name FROM ranked WHERE q = (SELECT max(q) FROM ranked);
WITH t AS (SELECT 1 AS n UNION ALL SELECT 2) SELECT sum(n) FROM t;
WITH t AS (VALUES (1), (2), (3)) SELECT * FROM t ORDER BY 1 DESC;
WITH t AS (SELECT name FROM customers WHERE city IS NULL) SELECT * FROM customers WHERE name IN (SELECT name FROM t) ORDER BY id;
WITH customers AS (SELECT 'shadow' AS name) SELECT name FROM customers;
SELECT * FROM (WITH t AS (SELECT 7 AS q) SELECT q FROM t);
