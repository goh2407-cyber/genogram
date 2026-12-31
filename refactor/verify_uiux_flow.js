/**
 * UIUX LOOP（2026-12-31 起）操作流程回歸：每項都是真的用滑鼠走一遍。
 * 用法：NODE_PATH=$HOME/.cache/pw-smoke/node_modules node refactor/verify_uiux_flow.js
 */
const { chromium } = require('playwright');
const path = require('path');
const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ' — ' + detail}`); };
const cases = [];
const test = (name, fn) => cases.push([name, fn]);

/** 開新頁並放一位案主「小雨」在 (530,420) */
async function seed(page, people = [{ x: 530, y: 420, gender: 'female', name: '小雨', isIdentifiedPatient: true }]) {
    await page.evaluate(people => {
        people.forEach(o => app.persons.push(new Person(o)));
        app._syncPersonMap(); app._dataVersion++; app.render(); app.updateEmptyState();
    }, people);
}
const toScreen = (page, x, y) => page.evaluate(([x, y]) => {
    const r = document.getElementById('genogramCanvas').getBoundingClientRect(), c = app.canvas;
    return { x: r.left + x * c.scale + c.offsetX, y: r.top + y * c.scale + c.offsetY };
}, [x, y]);
const clickWorld = async (page, x, y) => { const s = await toScreen(page, x, y); await page.mouse.move(s.x, s.y); await page.mouse.click(s.x, s.y); };
const status = page => page.evaluate(() => { const s = document.getElementById('statusBar'); return s.classList.contains('hidden') ? '' : s.textContent; });

test('①加完父母後面板清空，不會改到原成員', async page => {
    await seed(page);
    await clickWorld(page, 530, 420);
    const b = await page.evaluate(() => { const b = app.canvas.getQuickButtonLayout(app.persons[0]).find(b => b.type === 'parent'); return { x: b.x, y: b.y }; });
    await clickWorld(page, b.x, b.y);
    await clickWorld(page, 530, 260);
    const r = await page.evaluate(() => ({ n: app.persons.length, sel: app.selectedPersonId, form: !!document.getElementById('personName') }));
    check('加父母後沒有選取、面板也沒有殘留表單', r.n === 3 && r.sel === null && !r.form, JSON.stringify(r));
});
test('①單純點選不顯示「正在移動」，拖動才顯示、放開就收', async page => {
    await seed(page);
    await clickWorld(page, 530, 420);
    check('點選後沒有移動提示', !(await status(page)).includes('正在移動'), await status(page));
    const s = await toScreen(page, 530, 420);
    await page.mouse.move(s.x, s.y); await page.mouse.down(); await page.mouse.move(s.x + 60, s.y, { steps: 6 });
    check('拖動中顯示移動提示', (await status(page)).includes('正在移動'), await status(page));
    await page.mouse.up();
    check('放開後提示收起', !(await status(page)).includes('正在移動'), await status(page));
});
test('①出生年月範例文字不截斷', async page => {
    await seed(page);
    await clickWorld(page, 530, 420);
    const r = await page.evaluate(() => {
        const e = document.getElementById('personBirthDate'), cs = getComputedStyle(e), c = document.createElement('canvas').getContext('2d');
        c.font = cs.font;
        return { text: c.measureText(e.placeholder).width, room: e.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) };
    });
    check('範例文字放得下', r.text <= r.room, JSON.stringify(r));
});

(async () => {
    const browser = await chromium.launch();
    const errors = [];
    const url = 'file:///' + path.resolve(__dirname, '..', 'index.html').replace(/\\/g, '/');
    for (const [name, fn] of cases) {
        const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
        const page = await ctx.newPage();
        page.on('pageerror', e => errors.push(e.message));
        await page.goto(url);
        await page.waitForFunction(() => window.app && window.app.canvas);
        console.log(name);
        try { await fn(page); } catch (e) { check(name, false, e.message); }
        await ctx.close();
    }
    await browser.close();
    check('沒有頁面錯誤', errors.length === 0, errors.join(' | '));
    const bad = results.filter(x => !x).length;
    console.log(bad ? `RESULT FAIL ${bad}` : `RESULT OK (uiux flow ${results.length}/${results.length})`);
    process.exit(bad ? 1 : 0);
})();
