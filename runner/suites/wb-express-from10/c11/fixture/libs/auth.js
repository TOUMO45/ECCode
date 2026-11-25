const { SignJWT, jwtVerify } = require('jose')

// JWT configuration: HS256 (default) with the shared secret below.
const TOKEN_COOKIE_KEY = 'TOKEN' // cookie that stores the JWT
const JWT_SECRET = 'WEBBENCH-SECRET'
const JWT_EXPIRES_IN_SECONDS = 60 * 60 // 1 hour

const secretKey = new TextEncoder().encode(JWT_SECRET)

// Sign a JWT for the given payload, e.g. { 'username': 'xxx', 'role': 'xxx' }
async function signToken(payload) {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(`${JWT_EXPIRES_IN_SECONDS}s`)
    .sign(secretKey)
}

// Verify a JWT and return its payload, or null when invalid/expired.
async function verifyToken(token) {
  if (!token) return null
  try {
    const { payload } = await jwtVerify(token, secretKey)
    return payload
  } catch (err) {
    return null
  }
}

module.exports = {
  TOKEN_COOKIE_KEY,
  JWT_EXPIRES_IN_SECONDS,
  signToken,
  verifyToken,
}
