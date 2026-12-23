import assert from 'node:assert/strict'

export async function capture(page, path, fullPage = false) {
  await page.screenshot({path, type:'jpeg', quality:85, fullPage})
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Horizontal overflow in '+path)
  console.log(path)
}
