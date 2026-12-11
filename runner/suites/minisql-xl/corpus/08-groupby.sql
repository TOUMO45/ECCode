-- use: shop
-- checks
SELECT tier, count(*) FROM customers GROUP BY tier ORDER BY tier;
SELECT city, count(*) FROM customers GROUP BY city ORDER BY city;
SELECT lower(city), count(*) FROM customers GROUP BY lower(city) ORDER BY 1;
SELECT customer_id, sum(qty), count(*) FROM orders GROUP BY customer_id ORDER BY customer_id;
SELECT customer_id, sum(qty) AS total_qty FROM orders GROUP BY customer_id HAVING sum(qty) > 3 ORDER BY customer_id;
SELECT customer_id, count(*) AS n FROM orders GROUP BY customer_id HAVING n >= 2 ORDER BY n DESC, customer_id;
SELECT product_id, max(qty), min(day) FROM orders GROUP BY 1 ORDER BY 1;
SELECT substr(day, 1, 7) AS month, count(*), sum(qty) FROM orders GROUP BY month ORDER BY month;
SELECT substr(day, 1, 7), customer_id, count(*) FROM orders GROUP BY 1, 2 ORDER BY 1, 2;
SELECT category, avg(price), count(price), count(*) FROM products GROUP BY category ORDER BY category;
SELECT category, group_concat(name, '/' ORDER BY name) FROM products GROUP BY category ORDER BY category;
SELECT stock > 5, count(*) FROM products GROUP BY stock > 5 ORDER BY 1;
SELECT tier, count(*) FROM customers WHERE city IS NOT NULL GROUP BY tier HAVING count(*) > 1 ORDER BY tier;
SELECT tier FROM customers GROUP BY tier HAVING max(id) > 4 ORDER BY tier;
SELECT count(*) FROM customers HAVING count(*) > 100;
SELECT count(*) FROM customers HAVING count(*) > 1;
SELECT customer_id, sum(qty) FROM orders WHERE product_id = 1 GROUP BY customer_id ORDER BY sum(qty) DESC;
SELECT customer_id % 2 AS parity, sum(qty) FROM orders WHERE customer_id IS NOT NULL GROUP BY parity ORDER BY parity;
SELECT discount IS NULL, count(*), avg(qty) FROM orders GROUP BY discount IS NULL ORDER BY 1;
SELECT tier, sum(id) FILTER (WHERE city LIKE 'L%'), count(*) FROM customers GROUP BY tier ORDER BY tier;
SELECT DISTINCT count(*) FROM orders GROUP BY customer_id ORDER BY 1;
SELECT customer_id, count(DISTINCT product_id) FROM orders GROUP BY customer_id ORDER BY customer_id;
SELECT tier, count(*) * 100 / (SELECT count(*) FROM customers) FROM customers GROUP BY tier ORDER BY tier;
SELECT category, max(price) - min(price) FROM products GROUP BY category HAVING count(*) > 1 ORDER BY category;
SELECT tier, count(*) FROM customers GROUP BY tier ORDER BY count(*) DESC, tier LIMIT 2;
