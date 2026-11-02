/* global __dirname */
const { chromium } = require('/Applications/ChatGPT.app/Contents/Resources/cua_node/lib/node_modules/playwright');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const out = path.resolve(__dirname, '../screenshots');
const base = 'http://localhost:8089';
const checks = [];

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ headless: true, executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(20000);

  const post = async method => {
    const response = await fetch('http://127.0.0.1:8091', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ method }) });
    assert.ok(response.ok, `preview database ${method}`);
    return response.json();
  };
  const load = async route => {
    await page.goto(`${base}/?${route}`, { waitUntil: 'networkidle', timeout: 120000 });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(500);
  };
  const shot = async name => {
    await page.screenshot({ path: path.join(out, `${name}.png`) });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    checks.push({ name, horizontalOverflow: overflow });
    assert.equal(overflow, false, `${name} horizontal overflow`);
  };

  await post('reset');
  await post('seed');

  await load('screen=finder');
  await page.getByText('把食物放在框内', { exact: true }).waitFor();
  const frame = await page.getByTestId('camera-scan-frame').boundingBox();
  assert.ok(frame && Math.round(frame.width) === 280 && Math.round(frame.height) === 280);
  await shot('01-camera');
  await page.screenshot({ path: path.join(out, '02-camera-corner-detail.png'), clip: { x: Math.max(0, frame.x - 14), y: Math.max(0, frame.y - 14), width: 104, height: 104 } });
  checks.push({ name: '02-camera-corner-detail', clipped: true, frame });

  await load('screen=aiKey');
  await page.getByRole('heading', { name: 'AI 与 Key', exact: true }).waitFor();
  await page.getByRole('button', { name: '替换 Key', exact: true }).click();
  await page.getByLabel('DeepSeek API Key 输入框').fill('sk-preview-new-key-do-not-use-000000000000');
  await page.getByRole('button', { name: '测试并保存', exact: true }).click();
  await page.getByRole('heading', { name: '测试这个 Key？', exact: true }).waitFor();
  await page.getByRole('button', { name: '同意并测试', exact: true }).click();
  const failure = '测试没有成功：请求配置需要检查。新 Key 没有保存，原来的 Key 没有改变。';
  await page.getByText(failure, { exact: true }).waitFor();
  assert.equal(await page.getByText(failure, { exact: true }).count(), 1);
  assert.equal(await page.getByText(/Key 已保存，但还没用真实请求验证/, { exact: false }).count(), 0);
  await shot('03-ai-key-failed');

  await load('screen=privacy');
  await page.getByRole('heading', { name: '隐私说明', exact: true }).waitFor();
  await shot('04-privacy');

  await load('screen=onboarding&step=0');
  await page.getByRole('heading', { name: '先来认识你', exact: true }).waitFor();
  await page.getByRole('radio', { name: '男', exact: true }).waitFor();
  await page.getByRole('radio', { name: '女', exact: true }).waitFor();
  assert.equal(await page.getByText('男性参数', { exact: true }).count(), 0);
  assert.equal(await page.getByText('女性参数', { exact: true }).count(), 0);
  assert.equal(await page.getByText('不适用 / 暂不提供', { exact: true }).count(), 1);
  await shot('05-onboarding-step1');
  await page.getByRole('radio', { name: '女', exact: true }).evaluate(node => node.click());
  await page.waitForTimeout(250);
  await shot('06-onboarding-step1-female-selected');

  await load('screen=onboarding&step=1');
  await page.getByRole('heading', { name: '你的年龄是？', exact: true }).waitFor();
  assert.equal(await page.getByText('100–250 cm', { exact: true }).count(), 0);
  await shot('07-onboarding-step2');

  await load('screen=onboarding&step=2');
  await page.getByRole('heading', { name: '了解你的身体', exact: true }).waitFor();
  await page.getByTestId('onboarding-bmi').waitFor();
  assert.equal(await page.getByText('BMI · 中国标准', { exact: true }).count(), 1);
  assert.equal(await page.getByText('24.9', { exact: true }).count(), 1);
  assert.equal(await page.getByText('超重', { exact: true }).count(), 1);
  await page.getByTestId('onboarding-bmi').evaluate(node => node.scrollIntoView({ block: 'center', inline: 'nearest' }));
  await page.waitForTimeout(250);
  const bmiCard = await page.getByTestId('onboarding-bmi').boundingBox();
  assert.ok(bmiCard && bmiCard.y >= 80 && bmiCard.y + bmiCard.height <= 760, 'BMI card fully visible above the fixed action');
  await shot('08-onboarding-step3-bmi');

  await load('screen=onboarding&step=4');
  await page.getByRole('heading', { name: '你的健康目标', exact: true }).waitFor();
  assert.equal(await page.getByRole('button', { name: '保存并预览参考目标', exact: true }).count(), 1);
  assert.equal(await page.getByText('仅保存档案', { exact: true }).count(), 0);
  await shot('09-onboarding-step5');

  assert.deepEqual(errors, []);
  fs.writeFileSync(path.join(out, 'checks.json'), JSON.stringify({ viewport: '390×844, DSF2', previewFixtures: true, checks, errors }, null, 2));
  await browser.close();
  process.stdout.write('v12 screenshots and UI checks passed\n');
})().catch(error => {
  process.stderr.write(`${error.stack || error}\n`);
  process.exit(1);
});
