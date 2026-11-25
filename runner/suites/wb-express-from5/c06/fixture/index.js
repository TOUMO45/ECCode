const express = require('express')
const path = require('path')
const cookieParser = require('cookie-parser')
const db = require('./libs/db')
const productsApi = require('./routes/products/api')

const app = express()

app.use(cookieParser())
app.use(express.json())
app.use(express.urlencoded({ extended: true }))
app.use(express.static(path.join(__dirname, 'public')))
app.set('views', path.join(__dirname, 'views'))
app.set('view engine', 'pug')

// Products APIs (see routes/products/api.js)
app.use('/api/products', productsApi)

app.get('/', (req, res) => {
  res.render('home')
})

app.get('/login', (req, res) => {
  res.render('login')
})

// Products page: display all products (image, name, price)
app.get('/products', (req, res) => {
  const sql = 'SELECT id, name, price, image FROM products ORDER BY id'

  db.all(sql, [], (err, rows) => {
    if (err) {
      console.error('Error fetching products for page:', err)
      return res.status(500).send('Failed to fetch products')
    }
    res.render('products', { products: rows })
  })
})

// Page Not Found: any unmatched route renders the not-found page
app.use((req, res) => {
  res.status(404).render('not-found')
})

app.listen(process.env.PORT, () => {
  console.log(`App listening: http://localhost:${process.env.PORT}`)
})
