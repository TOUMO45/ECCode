const sqlite3 = require('sqlite3')

// The SQLite database file path is provided through the DB_HOST environment
// variable, e.g. DB_HOST=/tmp/shop.sqlite node index.js
module.exports = new sqlite3.Database(process.env.DB_HOST || 'test.sqlite')
