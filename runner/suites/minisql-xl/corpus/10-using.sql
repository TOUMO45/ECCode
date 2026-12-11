CREATE TABLE a (k INTEGER, x TEXT, shared INTEGER);
CREATE TABLE b (k INTEGER, y TEXT, shared INTEGER);
INSERT INTO a VALUES (1, 'a1', 10), (2, 'a2', 20), (3, 'a3', NULL), (NULL, 'a4', 40);
INSERT INTO b VALUES (1, 'b1', 10), (2, 'b2', 99), (4, 'b4', NULL), (NULL, 'b5', 40);
-- checks
SELECT * FROM a JOIN b USING (k) ORDER BY k;
SELECT * FROM a JOIN b USING (k, shared) ORDER BY k;
SELECT * FROM a NATURAL JOIN b ORDER BY k;
SELECT k, x, y FROM a JOIN b USING (k) ORDER BY k;
SELECT a.k, b.k FROM a JOIN b USING (k) ORDER BY 1;
SELECT * FROM a LEFT JOIN b USING (k) ORDER BY x;
SELECT k, x, y FROM a LEFT JOIN b USING (k) ORDER BY x;
SELECT * FROM a NATURAL LEFT JOIN b ORDER BY x;
SELECT x, y FROM a JOIN b ON a.k = b.k ORDER BY x;
SELECT x, y FROM a JOIN b ON a.k IS b.k ORDER BY x;
SELECT x, y FROM a JOIN b ON a.shared = b.shared ORDER BY x;
SELECT x, y FROM a, b WHERE a.k = b.k OR a.shared = b.shared ORDER BY x, y;
SELECT count(*) FROM a JOIN b ON a.k < b.k;
SELECT x, y FROM a JOIN b ON a.k + 1 = b.k ORDER BY x;
