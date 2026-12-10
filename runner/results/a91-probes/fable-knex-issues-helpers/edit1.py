import re,sys
def sub(path, old, new, count=1):
    s=open(path).read()
    if s.count(old)!=count:
        sys.exit(f"{path}: expected {count} of {old[:50]!r}, got {s.count(old)}")
    open(path,'w').write(s.replace(old,new))

qc='lib/query/querycompiler.js'
# toSQL guard
sub(qc, """    method = method || this.method;
    const val = this[method]() || '';
""", """    method = method || this.method;
    this._assertSupportedClauses(method);
    const val = this[method]() || '';
""")
sub(qc, """  // Compiles the `select` statement, or nested sub-selects by calling each of
""", """  // Whether the dialect can limit the number of rows removed by a delete.
  get _supportsDeleteLimit() {
    return false;
  }

  _hasLimit() {
    return this.single.limit !== undefined && this.single.limit !== null;
  }

  // Refuses the clauses that a `delete` or a `truncate` cannot honor, instead
  // of silently building a statement which affects more rows than asked.
  _assertSupportedClauses(method) {
    if (method === 'del') {
      if (this.grouped.having && this.grouped.having.length) {
        throw new Error('.having() is not supported on a delete query');
      }
      if (this._hasLimit()) {
        if (!this._supportsDeleteLimit) {
          throw new Error(
            `.limit() is not supported on a delete query by the ${this.client.dialect} dialect`
          );
        }
        if (this.grouped.join && this.grouped.join.length) {
          throw new Error(
            '.limit() is not supported on a delete query with joins'
          );
        }
      }
    } else if (method === 'truncate') {
      if (this.grouped.where && this.grouped.where.length) {
        throw new Error('.where() is not supported on a truncate query');
      }
      if (this._hasLimit()) {
        throw new Error('.limit() is not supported on a truncate query');
      }
    }
  }

  // Compiles the `select` statement, or nested sub-selects by calling each of
""")
# onIn order
sub(qc, """    if (Array.isArray(statement.column)) return this.multiOnIn(statement);

    let values;
""", """    if (Array.isArray(statement.column)) return this.multiOnIn(statement);

    // The column goes first: its bindings come before those of the values.
    const column = wrap_(
      statement.column,
      undefined,
      this.builder,
      this.client,
      this.bindingsHolder
    );
    let values;
""")
sub(qc, """    return (
      wrap_(
        statement.column,
        undefined,
        this.builder,
        this.client,
        this.bindingsHolder
      ) +
      ' ' +
      this._not(statement, 'in ') +
      this.wrap(values)
    );""", """    return column + ' ' + this._not(statement, 'in ') + this.wrap(values);""")
sub(qc, """    const values = this.client.values(
      statement.value,
      this.builder,
      this.bindingsHolder
    );
    return `${this._columnClause(statement)} ${this._not(
      statement,
      'in '
    )}${values}`;""", """    // The column goes first: its bindings come before those of the values.
    const columns = this._columnClause(statement);
    const values = this.client.values(
      statement.value,
      this.builder,
      this.bindingsHolder
    );
    return `${columns} ${this._not(statement, 'in ')}${values}`;""")
# del order
sub(qc, """    const withSQL = this.with();
    const wheres = this.where();
    const joins = this.join();
    // When using joins, delete the "from" table values as a default
    const deleteSelector = joins ? tableName + ' ' : '';
    return (
      withSQL +
      `delete ${deleteSelector}from ${
        this.single.only ? 'only ' : ''
      }${tableName}` +
      (joins ? ` ${joins}` : '') +
      (wheres ? ` ${wheres}` : '')
    );""", """    const withSQL = this.with();
    // Joins come before wheres in the statement, and so do their bindings.
    const joins = this.join();
    const wheres = this.where();
    // When using joins, delete the "from" table values as a default
    const deleteSelector = joins ? tableName + ' ' : '';
    return (
      withSQL +
      `delete ${deleteSelector}from ${
        this.single.only ? 'only ' : ''
      }${tableName}` +
      (joins ? ` ${joins}` : '') +
      (wheres ? ` ${wheres}` : '') +
      this._deleteLimit()
    );""")
sub(qc, """  // Compiles a `truncate` query.
  truncate() {
    return `truncate ${this.tableName}`;""", """  // Compiles the `order by` and `limit` of a delete, for the dialects which
  // can limit a delete.
  _deleteLimit() {
    if (!this._supportsDeleteLimit || !this._hasLimit()) return '';
    const order = this.order();
    return (
      (order ? ` ${order}` : '') +
      ` limit ${this._getValueOrParameterFromAttribute('limit')}`
    );
  }

  // Compiles a `truncate` query.
  truncate() {
    return `truncate ${this.tableName}`;""")
sub(qc, """    if (stmt.alias) {
      sql += ' as ' + stmt.alias;
    }
""", """    if (stmt.alias) {
      sql +=
        ' as ' +
        (isString(stmt.alias)
          ? wrapAsIdentifier(stmt.alias, this.builder, this.client)
          : this.formatter.wrap(stmt.alias));
    }
""")
sub(qc, """const debugBindings =""", """const { wrapAsIdentifier } = require('../formatter/formatterUtils');

const debugBindings =""")

my='lib/dialects/mysql/query/mysql-querycompiler.js'
sub(my, """  // Compiles an `delete` allowing comments
""", """  // MySQL can limit the rows removed by a single-table delete.
  get _supportsDeleteLimit() {
    return true;
  }

  // Compiles an `delete` allowing comments
""")

pg='lib/dialects/postgres/query/pg-querycompiler.js'
sub(pg, """    const updateData = this._prepUpdate(this.single.update);
    const wheres = this.where();
    const { returning, updateFrom } = this.single;
    return {
      sql:
        withSQL +
        `update ${this.single.only ? 'only ' : ''}${this.tableName} ` +
        `set ${updateData.join(', ')}` +
        this._updateFrom(updateFrom) +""", """    // Make sure tableName is processed by the formatter first.
    const { tableName } = this;
    const updateData = this._prepUpdate(this.single.update);
    const { returning, updateFrom } = this.single;
    // The `from` clause comes before the wheres, and so do its bindings.
    const from = this._updateFrom(updateFrom);
    const wheres = this.where();
    return {
      sql:
        withSQL +
        `update ${this.single.only ? 'only ' : ''}${tableName} ` +
        `set ${updateData.join(', ')}` +
        from +""")
sub(pg, """    let wheres = this.where() || '';
    let using = this.using() || '';
    const joins = this.grouped.join;

    const tableJoins = [];
    if (Array.isArray(joins)) {
      for (const join of joins) {
        tableJoins.push(
          wrap_(
            this._joinTable(join),
            undefined,
            this.builder,
            this.client,
            this.bindingsHolder
          )
        );

        const joinWheres = [];""", """    // The `using` clause comes before the wheres, and so do its bindings.
    let using = this.using() || '';
    const joins = this.grouped.join;

    const tableJoins = [];
    if (Array.isArray(joins)) {
      for (const join of joins) {
        tableJoins.push(
          wrap_(
            this._joinTable(join),
            undefined,
            this.builder,
            this.client,
            this.bindingsHolder
          )
        );
      }
    }
    let wheres = this.where() || '';
    if (Array.isArray(joins)) {
      for (const join of joins) {
        const joinWheres = [];""")
sub(pg, """  // Join array of table names and apply default schema.
  _tableNames(tables) {
    const schemaName = this.single.schema;
    const sql = [];

    for (let i = 0; i < tables.length; i++) {
      let tableName = tables[i];

      if (tableName) {
        if (schemaName) {
          tableName = `${schemaName}.${tableName}`;
        }
        sql.push(this.formatter.wrap(tableName));
      }
    }
""", """  // Join array of table names. The list after `of` in a locking clause takes
  // the names of the tables as used in the query, without a schema.
  _tableNames(tables) {
    const sql = [];

    for (let i = 0; i < tables.length; i++) {
      const tableName = tables[i];

      if (tableName) {
        sql.push(this.formatter.wrap(tableName));
      }
    }
""")
ms='lib/dialects/mssql/query/mssql-querycompiler.js'
sub(ms, """    const wheres = this.where();
    const joins = this.join();
    const { returning } = this.single;
    const returningStr""", """    const { returning } = this.single;
    const returningStr""", 2)
sub(ms, """    const deleteSelector = joins ? `${tableName}${returningStr} ` : '';""", """    const joins = this.join();
    const wheres = this.where();
    const deleteSelector = joins ? `${tableName}${returningStr} ` : '';""", 2)
