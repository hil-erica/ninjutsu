import { expect, test } from '@playwright/test'

test('Local floor plan pans and zooms independently in the panel and popup without sending data', async ({ context, page, baseURL }) => {
  const external: string[] = []
  await context.route('**/*', route => {
    const url = route.request().url()
    if (url.startsWith(baseURL!) || url.startsWith('blob:')) return route.continue()
    external.push(url)
    return route.abort()
  })
  await page.goto('kagebunshin.html?mode=local&myuserid=op&myroomid=demo&remoteuserid=robot&teleopemode=true')
  await page.locator('#step_button').click()
  await page.locator('#call').click()
  await page.locator('#map-toggle').click()
  const map = page.locator('#map-panel')
  const surface = map.locator('.map-surface')
  const image = surface.locator('img')
  const separate = map.getByText('別窓', { exact: true })
  await expect(separate).toBeDisabled()
  const input = map.locator('input')
  const content = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 900
    canvas.height = 600
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, 900, 600)
    ctx.lineWidth = 6
    ctx.strokeRect(30, 30, 840, 540)
    ctx.strokeRect(30, 30, 360, 190)
    return canvas.toDataURL().split(',')[1]!
  })
  const file = { name: 'plan.png', mimeType: 'image/png', buffer: Buffer.from(content, 'base64') }
  await input.setInputFiles(file)
  await expect(image).toHaveJSProperty('naturalWidth', 900)
  const url = await image.getAttribute('src')
  expect(url).toMatch(/^blob:/)
  await input.setInputFiles({ ...file, buffer: Buffer.from('invalid') })
  await expect(map.getByRole('alert')).toContainText('読み込めません')
  await expect(image).toHaveAttribute('src', url!)
  await map.getByText('+', { exact: true }).click()
  await expect(map.locator('output')).toHaveText('150%')
  const box = (await surface.boundingBox())!
  const x = box.x + box.width / 2, y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 50, y + 20)
  await page.mouse.up()
  await expect.poll(() => image.evaluate(img => img.style.transform)).toContain('50px')
  await page.mouse.wheel(0, -100)
  await expect(map.locator('output')).toHaveText('180%')
  const popup = page.waitForEvent('popup')
  await separate.click()
  const child = await popup
  await expect(child.locator('img')).toHaveJSProperty('naturalWidth', 900)
  await expect(child.locator('output')).toHaveText('100%')
  await child.locator('.map-surface').press('+')
  await expect(child.locator('output')).toHaveText('150%')
  await expect(map.locator('output')).toHaveText('180%')
  await surface.press('0')
  await expect(map.locator('output')).toHaveText('100%')
  const heading = map.locator('h2')
  await heading.press('ArrowRight')
  expect((await surface.boundingBox())!.x).toBeGreaterThan(box.x)
  await heading.press('Escape')
  await expect(map).toBeHidden()
  await expect(child.locator('img')).toBeVisible()
  await page.locator('#map-toggle').click()
  await input.setInputFiles({ ...file, name: 'second.png' })
  await expect(child.locator('.map-name')).toHaveText('second.png')
  await expect(child.locator('output')).toHaveText('100%')
  await page.setViewportSize({ width: 360, height: 670 })
  await expect(map).toBeInViewport({ ratio: 1 })
  await expect(page.locator('#count')).toContainText('robot 0 件')
  await page.locator('#leave').click()
  await expect.poll(() => child.isClosed()).toBe(true)
  await expect(image).not.toHaveAttribute('src')
  expect(external).toEqual([])
})

test('Say grows for wrapped text and explicit newlines, then returns to one line', async ({ page }) => {
  await page.goto('kagebunshin.html?mode=local&myuserid=op&myroomid=demo&remoteuserid=robot')
  await page.locator('#step_button').click()
  await page.locator('#call').click()
  const field = page.locator('#saytext')
  const initial = (await field.boundingBox())!
  await field.fill('テスト文章。'.repeat(32))
  expect((await field.boundingBox())!.height).toBeGreaterThan(initial.height)
  await field.press('Shift+Enter')
  await field.pressSequentially('end')
  await expect(field).toHaveValue(/\nend$/)
  expect(await field.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await expect(page.locator('#count')).toContainText('robot 0 件')
  await field.press('Enter')
  await expect(page.locator('#count')).toContainText('robot 1 件')
  await expect(field).toHaveValue('')
  expect((await field.boundingBox())!.height).toBe(initial.height)
})
