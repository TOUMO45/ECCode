# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: task-15.spec.js >> Cart Add, Remove, Persistence >> Add product to cart
- Location: test/task-15.spec.js:57:3

# Error details

```
Error: expect(locator).toContainText(expected) failed

Locator: locator('.cart-button')
Expected substring: "1"
Received string:    "🛒 Cart 0"
Timeout: 10000ms

Call log:
  - Expect "toContainText" locator('.cart-button') with timeout 10000ms
  - waiting for locator('.cart-button')
    24 × locator resolved to <button type="button" aria-label="Cart" class="cart-button">…</button>
       - unexpected value "🛒 Cart 0"

```

```yaml
- button "Cart": 🛒 Cart 0
```

# Test source

```ts
  1   | // Copyright (c) 2025 Bytedance Ltd. and/or its affiliates
  2   | // 
  3   | // Licensed under the Apache License, Version 2.0 (the "License");
  4   | // you may not use this file except in compliance with the License.
  5   | // You may obtain a copy of the License at
  6   | // 
  7   | //     http://www.apache.org/licenses/LICENSE-2.0
  8   | // 
  9   | // Unless required by applicable law or agreed to in writing, software
  10  | // distributed under the License is distributed on an "AS IS" BASIS,
  11  | // WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
  12  | // See the License for the specific language governing permissions and
  13  | // limitations under the License.
  14  | 
  15  | const { test, expect } = require('@playwright/test')
  16  | const {
  17  |   pageLoginUser,
  18  |   addProduct,
  19  |   pageRegisterUser,
  20  |   pageLoginNewUser,
  21  |   getMockSKU,
  22  | } = require('@web-bench/shop-test-util')
  23  | 
  24  | const sku1 = getMockSKU({
  25  |   price: 180,
  26  |   quantity: 35,
  27  | })
  28  | 
  29  | test.beforeEach(async ({ page }) => {
  30  |   await page.goto('/')
  31  | })
  32  | 
  33  | test('Cart button visibility and counter', async ({ page }) => {
  34  |   await pageLoginUser(page)
  35  |   await expect(page.locator('.cart-button')).toBeVisible()
  36  |   await expect(page.locator('.cart-button')).toContainText('0')
  37  | })
  38  | 
  39  | test('Cart button position and styling', async ({ page }) => {
  40  |   await pageLoginUser(page)
  41  |   const cartButton = page.locator('.cart-button')
  42  |   // Check if cart button is positioned in right-bottom
  43  |   const box = await cartButton.boundingBox()
  44  |   const viewport = page.viewportSize()
  45  |   expect(box.x).toBeGreaterThan(viewport.width / 2) // Right side
  46  |   expect(box.y).toBeGreaterThan(viewport.height / 2) // Bottom half
  47  | })
  48  | 
  49  | test.describe('Cart Add, Remove, Persistence', () => {
  50  |   test.describe.configure({ mode: 'serial' })
  51  | 
  52  |   let productId = ''
  53  |   test.beforeAll(async ({ request }) => {
  54  |     productId = (await addProduct(request, sku1)).id
  55  |   })
  56  | 
  57  |   test('Add product to cart', async ({ page, request }) => {
  58  |     await pageRegisterUser(page, 'user_task_15_1')
  59  | 
  60  |     // Go to product detail and add to cart
  61  |     await page.goto(`/products/${productId}`)
  62  |     await page.locator('.add-to-cart-button').click()
  63  | 
  64  |     // Verify cart counter updated
> 65  |     await expect(page.locator('.cart-button')).toContainText('1')
      |                                                ^ Error: expect(locator).toContainText(expected) failed
  66  | 
  67  |     // Check cart popover content
  68  |     await page.locator('.cart-button').click()
  69  |     const cartItem = page.locator(`#cart_item_${productId}`)
  70  |     await expect(cartItem).toBeVisible()
  71  |     await expect(cartItem).toContainText(sku1.name)
  72  |   })
  73  | 
  74  |   test('Cart persistence after logout and login', async ({ page }) => {
  75  |     // New Test will auto logout
  76  |     await pageLoginNewUser(page, 'user_task_15_1')
  77  | 
  78  |     // Verify cart items persisted
  79  |     await expect(page.locator('.cart-button')).toContainText('1')
  80  |     await page.locator('.cart-button').click()
  81  |     await expect(page.locator(`#cart_item_${productId}`)).toBeVisible()
  82  |   })
  83  | 
  84  |   test('Delete Cart Item', async ({ page }) => {
  85  |     await pageLoginNewUser(page, 'user_task_15_1')
  86  | 
  87  |     await page.locator('.cart-button').click()
  88  |     const cartItem = page.locator(`#cart_item_${productId}`)
  89  | 
  90  |     await cartItem.locator('.cart-item-remove').click()
  91  |     await expect(page.locator('.cart-button')).toContainText('0')
  92  |   })
  93  | 
  94  |   test('Add multiple quantities of same product', async ({ page }) => {
  95  |     await pageLoginNewUser(page, 'user_task_15_1')
  96  | 
  97  |     // Add same product multiple times
  98  |     await page.goto(`/products/${productId}`)
  99  |     await page.locator('.add-to-cart-button').click()
  100 |     await page.locator('.add-to-cart-button').click()
  101 |     await page.locator('.add-to-cart-button').click()
  102 | 
  103 |     // Verify quantity in cart
  104 |     await expect(page.locator('.cart-button')).toContainText('3')
  105 |     await page.locator('.cart-button').click()
  106 |     await expect(page.locator('.cart-item-quantity')).toContainText('3')
  107 |   })
  108 | })
  109 | 
```