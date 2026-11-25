const express = require('express')
const path = require('path')
const cookieParser = require('cookie-parser')
const db = require('./libs/db')
const { verifyToken, TOKEN_COOKIE_KEY } = require('./libs/auth')
const productsApi = require('./routes/products/api')
const authApi = require('./routes/auth/api')

// Promisified db.get so page routes can await a single row.
function queryOne(sql, params) {
  return new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => (err ? reject(err) : resolve(row)))
  })
}

const app = express()

app.use(cookieParser())
app.use(express.json())
app.use(express.urlencoded({ extended: true }))
app.use(express.static(path.join(__dirname, 'public')))
app.set('views', path.join(__dirname, 'views'))
app.set('view engine', 'pug')

// Auth APIs (see routes/auth/api.js)
app.use('/api/auth', authApi)

// Products APIs (see routes/products/api.js)
app.use('/api/products', productsApi)

// Home page. The logged-in username is rendered on the server: the 'TOKEN'
// cookie (JWT) is verified here and the username is passed into the template,
// so the page shows 'Hello {username}!' once signed in.
app.get('/', async (req, res) => {
  const payload = await verifyToken(req.cookies?.[TOKEN_COOKIE_KEY])
  const username = payload?.username || null

  res.render('home', { username })
})

app.get('/login', (req, res) => {
  res.render('login')
})

// Register page: form (.register-form) to create a new account. On success
// the user is logged in automatically (TOKEN cookie, see POST /api/auth/register)
// and redirected to the home page.
app.get('/register', (req, res) => {
  res.render('register')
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

// Product detail page: display one product (image, name, price,
// quantity, description). Shows 'Product Not Found' when the id is
// unknown or invalid.
app.get('/products/:product_id', (req, res) => {
  const productId = Number(req.params.product_id)

  if (!Number.isInteger(productId) || productId <= 0) {
    return res.status(404).render('product', { product: null })
  }

  const sql =
    'SELECT id, name, price, image, description, quantity FROM products WHERE id = ?'

  db.get(sql, [productId], (err, row) => {
    if (err) {
      console.error('Error fetching product detail:', err)
      return res.status(500).send('Failed to fetch product')
    }
    if (!row) {
      return res.status(404).render('product', { product: null })
    }
    res.render('product', { product: row })
  })
})

// User profile page: GET /profile/:username renders the profile of the
// requested user (h1.profile-username, .profile-coin).
// Access rules:
// - The visitor must be logged in, otherwise redirect to /login.
// - A user may only visit their own profile; an admin may visit the
//   profiles of all people. Any privilege violation redirects to /login.
// - When the requested user does not exist the page shows 'User not found'.
app.get('/profile/:username', async (req, res) => {
  const targetUsername = req.params.username

  const payload = await verifyToken(req.cookies?.[TOKEN_COOKIE_KEY])
  const viewerUsername = payload?.username

  // Not logged in at all -> straight to the login page.
  if (!viewerUsername) {
    return res.redirect('/login')
  }

  // The role that governs the privilege check is the current one stored in
  // the database (the JWT only carries the snapshot from login time).
  let viewer = null
  try {
    viewer = await queryOne(
      'SELECT username, role FROM users WHERE username = ?',
      [viewerUsername]
    )
  } catch (err) {
    console.error('Error fetching profile viewer:', err)
    return res.status(500).send('Failed to load profile')
  }

  // Stale token for an account that no longer exists: the session is no
  // longer valid, so treat it as a privilege violation.
  if (!viewer) {
    return res.redirect('/login')
  }

  // Users may only visit their own profile; admins may visit everyone's.
  if (viewer.role !== 'admin' && viewer.username !== targetUsername) {
    return res.redirect('/login')
  }

  let user = null
  try {
    user = await queryOne(
      'SELECT id, username, role, coin FROM users WHERE username = ?',
      [targetUsername]
    )
  } catch (err) {
    console.error('Error fetching profile user:', err)
    return res.status(500).send('Failed to load profile')
  }

  if (!user) {
    // Requested user does not exist -> show the 'User not found' state.
    return res.status(404).render('profile', { user: null })
  }

  res.render('profile', { user })
})

// Page Not Found: any unmatched route renders the not-found page
app.use((req, res) => {
  res.status(404).render('not-found')
})

app.listen(process.env.PORT, () => {
  console.log(`App listening: http://localhost:${process.env.PORT}`)
})
