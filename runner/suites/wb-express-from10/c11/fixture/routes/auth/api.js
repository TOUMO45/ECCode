const express = require('express')
const db = require('../../libs/db')
const {
  signToken,
  verifyToken,
  TOKEN_COOKIE_KEY,
  JWT_EXPIRES_IN_SECONDS,
} = require('../../libs/auth')

const router = express.Router()

// Every fresh account starts with 1000 coins.
const INITIAL_COIN = 1000

// POST /api/auth
// Login into the system. Request body: { 'username': 'xxx', 'password': 'xxx' }
// On success the JWT is stored in the 'TOKEN' cookie and { success: true } is
// returned; otherwise 401 { success: false }.
router.post('/', async (req, res) => {
  const body = req.body || {}
  const username = body.username ?? ''
  const password = body.password ?? ''

  if (!username || !password) {
    return res.status(401).json({ success: false })
  }

  db.get(
    'SELECT id, username, password, role, coin FROM users WHERE username = ?',
    [username],
    async (err, user) => {
      if (err) {
        console.error('Error fetching user for login:', err)
        return res.status(500).json({ success: false })
      }
      if (!user || user.password !== password) {
        return res.status(401).json({ success: false })
      }

      try {
        const token = await signToken({
          username: user.username,
          role: user.role,
        })

        res.cookie(TOKEN_COOKIE_KEY, token, {
          maxAge: JWT_EXPIRES_IN_SECONDS * 1000,
          path: '/',
          sameSite: 'lax',
        })

        res.json({ success: true })
      } catch (signErr) {
        console.error('Error signing token:', signErr)
        res.status(500).json({ success: false })
      }
    }
  )
})

// POST /api/auth/register
// Create a new account. Request body:
//   { 'username': 'xxx', 'password': 'xxx', 'confirm-password': 'xxx'? }
// The new user gets an initial 1000 coins. When the username is free the JWT
// is stored in the 'TOKEN' cookie (auto login) and { success: true } is
// returned; on a duplicate username 409 { error: 'Username already exists' }
// is returned, on mismatched passwords 400 { error: 'Passwords must match' }.
router.post('/register', (req, res) => {
  const body = req.body || {}
  const username = typeof body.username === 'string' ? body.username.trim() : ''
  const password = body.password ?? ''
  const confirmPassword =
    body['confirm-password'] ?? body.confirm_password ?? password

  // The confirm-password field is validated on the client (see the /register
  // page), but keep the server honest too when it is provided.
  if (confirmPassword !== password) {
    return res
      .status(400)
      .json({ success: false, error: 'Passwords must match' })
  }

  if (!username || !password) {
    return res.status(400).json({
      success: false,
      error: 'Username and password are required',
    })
  }

  db.get(
    'SELECT id FROM users WHERE username = ?',
    [username],
    (checkErr, existing) => {
      if (checkErr) {
        console.error('Error checking username for register:', checkErr)
        return res.status(500).json({ success: false, error: 'Register Failed' })
      }
      if (existing) {
        return res
          .status(409)
          .json({ success: false, error: 'Username already exists' })
      }

      db.run(
        'INSERT INTO users (username, password, role, coin) VALUES (?, ?, ?, ?)',
        [username, password, 'user', INITIAL_COIN],
        async (insertErr) => {
          if (insertErr) {
            // UNIQUE constraint violated by a concurrent registration
            if (
              insertErr.code === 'SQLITE_CONSTRAINT' ||
              /UNIQUE/i.test(insertErr.message || '')
            ) {
              return res
                .status(409)
                .json({ success: false, error: 'Username already exists' })
            }
            console.error('Error inserting user for register:', insertErr)
            return res
              .status(500)
              .json({ success: false, error: 'Register Failed' })
          }

          try {
            // Auto login: issue the token right away so the user is signed
            // in when redirected back to the home page.
            const token = await signToken({ username, role: 'user' })

            res.cookie(TOKEN_COOKIE_KEY, token, {
              maxAge: JWT_EXPIRES_IN_SECONDS * 1000,
              path: '/',
              sameSite: 'lax',
            })

            res.json({ success: true })
          } catch (signErr) {
            console.error('Error signing token for register:', signErr)
            res.status(500).json({ success: false, error: 'Register Failed' })
          }
        }
      )
    }
  )
})

// GET /api/auth
// Full information of the current user: { 'username': 'xxx', 'role': 'xxx', 'coin': xxx }
// Returns 401 when not logged in.
router.get('/', async (req, res) => {
  const payload = await verifyToken(req.cookies?.[TOKEN_COOKIE_KEY])
  const username = payload?.username

  if (!username) {
    return res.status(401).json({ success: false })
  }

  db.get(
    'SELECT id, username, role, coin FROM users WHERE username = ?',
    [username],
    (err, user) => {
      if (err) {
        console.error('Error fetching current user:', err)
        return res.status(500).json({ success: false })
      }
      if (!user) {
        return res.status(401).json({ success: false })
      }
      res.json({ username: user.username, role: user.role, coin: user.coin })
    }
  )
})

module.exports = router
