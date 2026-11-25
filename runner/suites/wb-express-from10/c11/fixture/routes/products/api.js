const express = require('express')
const db = require('../../libs/db')

const router = express.Router()

// POST /api/products
// Insert a new product. Request body:
//   { 'name': 'SKU', 'price': 1234, 'image': 'xxx', 'description': 'xxx', 'quantity': 100 }
router.post('/', (req, res) => {
  const body = req.body || {}
  const name = body.name ?? ''
  const price = body.price ?? 0
  const image = body.image ?? null
  const description = body.description ?? null
  const quantity = body.quantity ?? 0

  const sql =
    'INSERT INTO products (name, price, image, description, quantity) VALUES (?, ?, ?, ?, ?)'

  db.run(sql, [name, price, image, description, quantity], function (err) {
    if (err) {
      console.error('Error inserting product:', err)
      return res.status(500).json({ success: false, error: 'Failed to insert product' })
    }
    res.json({ success: true, data: { id: this.lastID } })
  })
})

// GET /api/products
// Fetch all products.
router.get('/', (req, res) => {
  const sql = 'SELECT id, name, price, image, description, quantity FROM products'

  db.all(sql, [], (err, rows) => {
    if (err) {
      console.error('Error fetching products:', err)
      return res.status(500).json({ success: false, error: 'Failed to fetch products' })
    }
    res.json({ success: true, products: rows })
  })
})

module.exports = router
