-- use: shop
-- checks
SELECT c.name, o.id FROM customers c LEFT JOIN orders o ON o.customer_id = c.id ORDER BY c.id, o.id;
SELECT c.name, count(o.id) FROM customers c LEFT JOIN orders o ON o.customer_id = c.id GROUP BY c.id, c.name ORDER BY c.id;
SELECT c.name FROM customers c LEFT JOIN orders o ON o.customer_id = c.id WHERE o.id IS NULL ORDER BY c.id;
SELECT p.name, o.id FROM products p LEFT OUTER JOIN orders o ON o.product_id = p.id AND o.qty > 1 ORDER BY p.id, o.id;
SELECT p.name, o.id FROM products p LEFT JOIN orders o ON o.product_id = p.id WHERE o.qty > 1 ORDER BY p.id, o.id;
SELECT o.id, c.name FROM orders o LEFT JOIN customers c ON c.id = o.customer_id ORDER BY o.id;
SELECT o.id, p.name FROM orders o LEFT JOIN products p ON p.id = o.product_id ORDER BY o.id;
SELECT o.id, c.name, p.name FROM orders o LEFT JOIN customers c ON c.id = o.customer_id LEFT JOIN products p ON p.id = o.product_id ORDER BY o.id;
SELECT c.name, o.id FROM orders o RIGHT JOIN customers c ON o.customer_id = c.id ORDER BY c.id, o.id;
SELECT c.name, o.id FROM orders o RIGHT OUTER JOIN customers c ON o.customer_id = c.id WHERE o.id IS NULL ORDER BY c.id;
SELECT c.id, o.id FROM customers c FULL JOIN orders o ON o.customer_id = c.id ORDER BY c.id, o.id;
SELECT c.id, o.id FROM customers c FULL OUTER JOIN orders o ON o.customer_id = c.id WHERE c.id IS NULL OR o.id IS NULL ORDER BY c.id, o.id;
SELECT p.id, o.id FROM products p FULL JOIN orders o ON o.product_id = p.id WHERE p.id IS NULL OR o.id IS NULL ORDER BY p.id, o.id;
SELECT coalesce(c.name, '(none)'), count(*) FROM orders o LEFT JOIN customers c ON c.id = o.customer_id GROUP BY 1 ORDER BY 1;
SELECT c.name, coalesce(sum(o.qty), 0) FROM customers c LEFT JOIN orders o ON o.customer_id = c.id GROUP BY c.name ORDER BY c.name;
SELECT c.name, max(o.day) FROM customers c LEFT JOIN orders o ON o.customer_id = c.id GROUP BY c.id, c.name ORDER BY c.id;
SELECT c.name, p.name FROM customers c LEFT JOIN orders o ON o.customer_id = c.id LEFT JOIN products p ON p.id = o.product_id ORDER BY c.id, o.id;
SELECT c.name, o.id FROM customers c LEFT JOIN orders o ON o.customer_id = c.id AND o.day >= '2026-03-01' ORDER BY c.id, o.id;
SELECT count(*) FROM customers c LEFT JOIN orders o ON 0;
SELECT c.id, o.id FROM customers c LEFT JOIN orders o ON o.customer_id = c.id AND c.tier = 2 ORDER BY c.id, o.id;
