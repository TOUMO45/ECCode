import sys
def sub(path, old, new, count=1):
    s=open(path).read()
    if s.count(old)!=count:
        sys.exit(f"{path}: expected {count} of {old[:50]!r}, got {s.count(old)}")
    open(path,'w').write(s.replace(old,new))
sq='lib/dialects/sqlite3/query/sqlite-querycompiler.js'
sub(sq, """    let sql = this.with() + `insert into ${this.tableName} `;

    if (Array.isArray(insertValues)) {""", """    let sql = this.with() + `insert into ${this.tableName} `;
    // SQLite supports `returning` after `default values` too.
    const emptyInsert = () => {
      const { returning } = this.single;
      return {
        sql: sql + this._emptyInsertValue + this._returning(returning),
        returning,
      };
    };

    if (Array.isArray(insertValues)) {""")
sub(sq, """        return {
          sql: sql + this._emptyInsertValue,
        };""", """        return emptyInsert();""")
sub(sq, """      return {
        sql: sql + this._emptyInsertValue,
      };""", """      return emptyInsert();""")
sub(sq, """      sql +=
        ' where true' + this._merge(merge.updates, onConflict, insertValues);
    }""", """      sql +=
        ' where true' + this._merge(merge.updates, onConflict, insertValues);
      const wheres = this.where();
      if (wheres) sql += ` ${wheres}`;
    }""")
sub(sq, """  // Json functions
  jsonExtract""", """  // SQLite has no `ilike`: its `like` already ignores the case of ASCII letters.
  whereILike(statement) {
    return `${this._columnClause(statement)} ${this._not(
      statement,
      'like '
    )}${this._valueClause(statement)}`;
  }

  // Json functions
  jsonExtract""")

wf='lib/formatter/wrappingFormatter.js'
sub(wf, """  const operator = operators[(value || '').toLowerCase()];
  if (!operator) {""", """  const lowerCased = (value || '').toLowerCase();
  let operator = operators[lowerCased];
  // Operators which only exist in the dialect of the client.
  if (
    !operator &&
    client &&
    Array.isArray(client.dialectOperators) &&
    client.dialectOperators.includes(lowerCased)
  ) {
    operator = lowerCased;
  }
  if (!operator) {""")
sub('lib/dialects/mysql/index.js', """  dialect: 'mysql',
""", """  dialect: 'mysql',

  // Operators which are accepted in addition to the common ones.
  dialectOperators: ['<=>'],
""")
sub('lib/dialects/postgres/index.js', """  dialect: 'postgresql',
""", """  dialect: 'postgresql',

  // Operators which are accepted in addition to the common ones.
  dialectOperators: ['similar to', 'not similar to'],
""")
sub('lib/dialects/postgres/index.js', """    path = path.map((schemaName) => `"${schemaName}"`).join(',');""", """    // Inside a quoted identifier, a double quote is written twice.
    path = path
      .map((schemaName) => `"${String(schemaName).replace(/"/g, '""')}"`)
      .join(',');""")
