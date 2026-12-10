CREATE TABLE "my table" ("select" INTEGER, "two words" TEXT, plain TEXT);
create table Mixed (Id integer primary key, Val text);
-- checks
INSERT INTO "my table" VALUES (1, 'a;b', 'x'), (2, 'it''s', '-- not a comment'), (3, '/* nor this */', ';');
SELECT "select", "two words", plain FROM "my table" ORDER BY "select";
SELECT "select" + 1 AS "the sum" FROM "my table" ORDER BY 1;
select count(*) from "MY TABLE";
insert into mixed (val) values ('A'), ('b');
SeLeCt ID, vAl FrOm MIXED oRdEr By iD;
SELECT mixed.val FROM Mixed WHERE MIXED.ID = 2;
SELECT 1 -- trailing comment
;
SELECT /* inline */ 2 /* another */ + /* more */ 3;
/* a comment before */ SELECT 4;
SELECT 5; -- after
-- only a comment
;
SELECT 'semi;colon', 'quote''s', '';
SELECT 6
/* multi
   line ; comment */
;
SELECT    7   ,
  8
  ,9;
SELECT 1e3, .5, 5., 2.5E-3, 1E+2, typeof(5.), typeof(.5);
SELECT TRUE, FALSE, true + true, NOT TRUE, NOT 0, NOT NULL;
SELECT - - 3, -(-3), +4, - 'x', -'5', +'5';
SELECT 1 = 1 == 1, 1 <> 2, 1 != 1, 2 < 3 < 4, 3 > 2 > 1;
SELECT 1 + 2 * 3, (1 + 2) * 3, 7 % 3 * 2, 2 * 7 % 3, 10 - 2 - 3, 100 / 10 / 5, 2 || 3 + 4, 'a' || 1 + 2;
SELECT 1 OR 0 AND 0, (1 OR 0) AND 0, NOT 1 OR 1, NOT (1 OR 1), 1 = 1 AND 2 = 2 OR 0;
SELECT 1 < 2 = 1, 1 BETWEEN 0 AND 2 AND 0, 1 IS NOT NULL = 1, 5 IN (5) = 1;
SELECT 'a' LIKE 'A' AND 1, 1 + 1 BETWEEN 1 AND 3, -2 * -2;
SELECT id FROM (SELECT 1 AS id) AS sub;
SELECT a.Id FROM mixed AS a JOIN mixed b ON a.id = b.ID ORDER BY 1;
SELECT ALL val FROM mixed ORDER BY id;
SELECT 1 AS x, 2 AS X;
SELECT 3 x, 4 "y z";
