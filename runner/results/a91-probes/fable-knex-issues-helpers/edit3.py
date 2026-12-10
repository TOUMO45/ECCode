import sys
def sub(path, old, new, count=1):
    s=open(path).read()
    if s.count(old)!=count:
        sys.exit(f"{path}: expected {count} of {old[:50]!r}, got {s.count(old)}")
    open(path,'w').write(s.replace(old,new))
sub('lib/dialects/mysql/schema/mysql-tablecompiler.js', """    this.pushQuery(`alter table ${this.tableName()} drop index ${indexName}`);
  }
}
""", """    this.pushQuery(`alter table ${this.tableName()} drop index ${indexName}`);
  }

  // Compile a drop unique key command which does not fail on a missing key.
  // MySQL has no `drop index if exists`, so look the index up first.
  dropUniqueIfExists(column, indexName) {
    const rawName = indexName
      ? this.client.customWrapIdentifier(indexName, identity)
      : this.client.customWrapIdentifier(
          this._indexCommand('unique', this.tableNameRaw, column).replace(
            /^`|`$/g,
            ''
          ),
          identity
        );
    indexName = indexName
      ? this.formatter.wrap(indexName)
      : this._indexCommand('unique', this.tableNameRaw, column);
    const table = this.tableName();
    this.pushQuery({
      sql:
        `show index from ${table} where key_name = ` +
        this.client.parameter(rawName, this.tableBuilder, this.bindingsHolder),
      output(resp) {
        if (!resp || !resp.length) return;
        return this.query({
          sql: `alter table ${table} drop index ${indexName}`,
        });
      },
    });
  }
}
""")
sub('types/index.d.ts', """    dropPrimary(constraintName?: string): TableBuilder;""", """    dropUniqueIfExists(
      columnNames: readonly (string | Raw)[],
      indexName?: string
    ): TableBuilder;
    dropPrimary(constraintName?: string): TableBuilder;""")
