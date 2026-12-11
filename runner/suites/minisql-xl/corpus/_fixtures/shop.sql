CREATE TABLE customers (id INTEGER PRIMARY KEY, name TEXT NOT NULL, city TEXT, tier INTEGER);
INSERT INTO customers VALUES (1, 'Ana', 'Lisbon', 2), (2, 'Bo', 'Oslo', NULL), (3, 'Chen', 'Lisbon', 1), (4, 'Dee', NULL, 3), (5, 'eve', 'oslo', 2), (6, 'Finn', 'Paris', 1);
CREATE TABLE products (id INTEGER PRIMARY KEY, name TEXT, price REAL, category TEXT, stock INTEGER);
INSERT INTO products VALUES (1, 'pen', 1.5, 'office', 100), (2, 'desk', 120.0, 'furniture', 5), (3, 'chair', 45.25, 'furniture', NULL), (4, 'paper', 4.0, 'office', 0), (5, 'lamp', 19.99, NULL, 12), (6, 'ink', NULL, 'office', 7);
CREATE TABLE orders (id INTEGER PRIMARY KEY, customer_id INTEGER, product_id INTEGER, qty INTEGER, day TEXT, discount REAL);
INSERT INTO orders VALUES (1, 1, 1, 10, '2026-01-03', NULL), (2, 1, 2, 1, '2026-01-05', 0.1), (3, 2, 3, 2, '2026-01-05', NULL), (4, 3, 1, 5, '2026-02-01', 0.0), (5, 3, 4, 3, '2026-02-10', NULL), (6, 5, 5, 1, '2026-02-11', 0.25), (7, NULL, 1, 2, '2026-03-01', NULL), (8, 4, 6, 4, '2026-03-02', NULL), (9, 1, 3, 1, '2026-03-05', 0.05), (10, 6, 9, 1, '2026-03-07', NULL);
