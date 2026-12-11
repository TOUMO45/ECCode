-- use: shop
-- checks
SELECT o.id, c.name FROM orders o JOIN customers c ON o.customer_id = c.id ORDER BY o.id;
SELECT o.id, c.name, p.name FROM orders o JOIN customers c ON c.id = o.customer_id JOIN products p ON p.id = o.product_id ORDER BY o.id;
SELECT o.id, c.name FROM orders o, customers c WHERE o.customer_id = c.id AND c.city = 'Lisbon' ORDER BY o.id;
SELECT o.id, c.name FROM orders AS o INNER JOIN customers AS c ON o.customer_id = c.id AND o.qty > 1 ORDER BY o.id;
SELECT count(*) FROM customers CROSS JOIN products;
SELECT count(*) FROM customers, products, orders;
SELECT c.name, p.name FROM customers c CROSS JOIN products p WHERE c.id = 1 AND p.id <= 2 ORDER BY p.id;
SELECT c.name, sum(o.qty) FROM customers c JOIN orders o ON o.customer_id = c.id GROUP BY c.id, c.name ORDER BY c.id;
SELECT c.name, sum(o.qty * p.price) FROM customers c JOIN orders o ON o.customer_id = c.id JOIN products p ON p.id = o.product_id GROUP BY c.name ORDER BY c.name;
SELECT a.name, b.name FROM customers a JOIN customers b ON a.city = b.city AND a.id < b.id ORDER BY a.id, b.id;
SELECT a.name, b.name FROM customers a JOIN customers b ON lower(a.city) = lower(b.city) AND a.id < b.id ORDER BY a.id, b.id;
SELECT o.id FROM orders o JOIN products p ON o.product_id = p.id WHERE p.category = 'office' ORDER BY o.id;
SELECT p.name, count(o.id) FROM products p JOIN orders o ON o.product_id = p.id GROUP BY p.name ORDER BY p.name;
SELECT * FROM customers c JOIN orders o ON o.customer_id = c.id WHERE o.id < 3 ORDER BY o.id;
SELECT c.*, o.qty FROM customers c JOIN orders o ON o.customer_id = c.id WHERE o.id IN (4, 5) ORDER BY o.id;
SELECT o.* FROM orders o JOIN customers c ON c.id = o.customer_id WHERE c.name = 'Ana' ORDER BY o.id;
SELECT o.id, c.name FROM orders o JOIN customers c ON o.customer_id = c.id WHERE c.tier IS NULL ORDER BY o.id;
SELECT DISTINCT c.city FROM customers c JOIN orders o ON o.customer_id = c.id ORDER BY 1;
SELECT c.name, o.day FROM customers c JOIN orders o ON o.customer_id = c.id ORDER BY o.day DESC, o.id LIMIT 3;
SELECT x.id, y.id FROM products x JOIN products y ON x.price < y.price WHERE x.id = 1 ORDER BY y.id;
SELECT c.id, o.id FROM customers c JOIN orders o ON 1 WHERE c.id = 2 AND o.id <= 2 ORDER BY o.id;
SELECT c.name FROM customers c JOIN orders o ON o.customer_id = c.id JOIN products p ON p.id = o.product_id WHERE p.price > 40 ORDER BY c.name, o.id;
