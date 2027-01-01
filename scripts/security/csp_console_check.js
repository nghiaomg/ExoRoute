// Loads the dashboard from a running ExoRoute and fails on any CSP violation
// or page error, and when the app does not mount. Usage:
//   node scripts/security/csp_console_check.js http://127.0.0.1:18686
const { chromium } = require('playwright');

const base = process.argv[2] || 'http://127.0.0.1:8686';

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const problems = [];
  page.on('console', (message) => {
    const text = message.text();
    if (message.type() === 'error' && /content security policy|Refused to/i.test(text)) {
      problems.push(`console: ${text}`);
    }
  });
  page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
  page.on('securitypolicyviolation', (event) => problems.push(`csp: ${event.violatedDirective}`));
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (event) => {
      window.__cspViolations = (window.__cspViolations || 0) + 1;
      console.error('Refused to (CSP) ' + event.violatedDirective);
    });
  });
  for (const path of ['/login', '/']) {
    await page.goto(base + path, { waitUntil: 'networkidle' });
    await page.waitForTimeout(500);
  }
  const mounted = await page.evaluate(() => document.querySelector('#app, #root')?.childElementCount > 0);
  if (!mounted) problems.push('app did not mount');
  await browser.close();
  if (problems.length) {
    console.log(problems.join('\n'));
    console.log('RESULT fail');
    process.exit(1);
  }
  console.log('RESULT pass: dashboard mounted with no CSP violations or page errors');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
