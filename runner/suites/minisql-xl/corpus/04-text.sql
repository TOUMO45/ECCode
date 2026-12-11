-- use: shop
-- checks
SELECT length('hello'), length(''), length(NULL), length(12345), length(1.5), length('héllo');
SELECT upper('abc'), lower('ABC'), upper('mIxEd 123'), lower(NULL), upper('é');
SELECT substr('hello', 2), substr('hello', 2, 3), substr('hello', 0, 2), substr('hello', -3), substr('hello', -3, 2), substr('hello', 10);
SELECT substr('hello', 1, 0), substr('hello', 2, -1), substr('hello', 0), substr('hello', -10, 3), substring('hello', 3, 2), substr(12345, 2, 2);
SELECT trim('  a b  '), ltrim('  a  '), rtrim('  a  '), trim('xxaxx', 'x'), ltrim('abcab', 'ab'), rtrim('abcab', 'ab');
SELECT replace('banana', 'a', 'o'), replace('banana', 'an', ''), replace('abc', '', 'x'), replace(NULL, 'a', 'b'), replace(12321, 2, 9);
SELECT instr('banana', 'na'), instr('banana', 'x'), instr('banana', ''), instr(NULL, 'a'), instr(12345, 34);
SELECT 'a' || 'b' || 'c', 'n' || 1, 1 || 2 || 3, 'x' || NULL || 'y';
SELECT 'abc' LIKE 'abc', 'abc' LIKE 'ABC', 'abc' LIKE 'a%', 'abc' LIKE '%c', 'abc' LIKE '_b_', 'abc' LIKE 'a_', 'abc' LIKE '%';
SELECT 'a%c' LIKE 'a\%c' ESCAPE '\', 'abc' LIKE 'a\%c' ESCAPE '\', 'a_c' LIKE 'a!_c' ESCAPE '!', 'abc' NOT LIKE 'a%';
SELECT 'ÉCOLE' LIKE 'école', 'Straße' LIKE 'STRASSE', '' LIKE '', '' LIKE '%', 'x' LIKE '';
SELECT 'abc' GLOB 'a*', 'abc' GLOB 'A*', 'abc' GLOB '?b?', 'abc' GLOB '[a-c]*', 'abc' GLOB '[^a]*', 'a*c' GLOB 'a[*]c', 'abc' NOT GLOB 'x*';
SELECT 10 LIKE '1%', 1.5 LIKE '1._', 15 GLOB '1?';
SELECT name FROM customers WHERE name LIKE '%e%' ORDER BY id;
SELECT name FROM customers WHERE name LIKE 'e%' ORDER BY id;
SELECT name FROM customers WHERE name GLOB 'e*' ORDER BY id;
SELECT name FROM customers WHERE city LIKE 'OSLO' ORDER BY id;
SELECT name FROM customers WHERE name NOT LIKE '%n%' ORDER BY id;
SELECT name, upper(substr(name, 1, 1)) || lower(substr(name, 2)) FROM customers ORDER BY id;
SELECT name || ' (' || coalesce(city, '?') || ')' FROM customers ORDER BY id;
SELECT round(2.5), round(-2.5), round(3.14159, 2), round(15.4), round(NULL), typeof(round(2));
SELECT round(2.25, 1), round(0.5), round(1.5), round(-0.4), round(7, 0), round('2.7');
SELECT sign(-5), sign(0), sign(3.2), sign(NULL), sign('x');
SELECT typeof(sign(-5)), typeof(sign(-5.0)), typeof(length('a')), typeof(instr('a','a'));
SELECT 'a' = 'A', 'a' = 'A' COLLATE NOCASE, 'abc' < 'ABD' COLLATE NOCASE, 'b' > 'A';
SELECT 'Z' < 'a', 'apple' < 'apples', '10' < '9', 10 < 9;
