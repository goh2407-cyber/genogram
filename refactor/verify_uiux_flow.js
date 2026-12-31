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

/** 阿美（38）─結婚─阿德（41），獨立的大寶（12） */
const seedCouple = async page => {
    await seed(page, [{ x: 530, y: 420, gender: 'female', name: '阿美', age: 38 }, { x: 650, y: 420, gender: 'male', name: '阿德', age: 41 }, { x: 590, y: 540, gender: 'male', name: '大寶', age: 12 }]);
    await page.evaluate(() => { app.relationships.push(new Relationship({ fromPersonId: app.persons[0].id, toPersonId: app.persons[1].id, type: 'married' })); app._dataVersion++; app.render(); });
};
const quick = async (page, i, type) => {
    const b = await page.evaluate(([i, t]) => { const b = app.canvas.getQuickButtonLayout(app.persons[i]).find(b => b.type === t); return { x: b.x, y: b.y }; }, [i, type]);
    await clickWorld(page, b.x, b.y);
};
test('②放置新成員時打字不會改到原成員，Esc 可取消', async page => {
    await seedCouple(page);
    await clickWorld(page, 590, 540);
    await page.click('#personAge');
    await quick(page, 2, 'partner');
    await page.click('#genderModal [data-gender=female]');
    await page.waitForTimeout(100);
    await page.keyboard.type('30');
    check('大寶年齡不變', await page.evaluate(() => app.persons[2].age) === 12);
    await page.click('#personAge');
    await page.keyboard.press('Escape');
    check('焦點在欄位時 Esc 也能取消放置', await page.evaluate(() => !app.placementSession && app.persons.length === 3));
});
test('②建立關係後不停在舊關係，並有提示', async page => {
    await seedCouple(page);
    const connect = async () => {
        await page.keyboard.press('c');
        await clickWorld(page, 650, 420); await clickWorld(page, 590, 540);
        await page.waitForFunction(() => !document.getElementById('relationshipModal').hidden);
        await page.click('#relationshipModal [data-type=conflict]');
    };
    await clickWorld(page, 580, 420);
    check('前置：已選到婚姻線', await page.evaluate(() => app.relationships.some(r => r.id === app.selectedRelationshipId)));
    await connect();
    check('建立後面板不停在婚姻線', await page.evaluate(() => app.selectedRelationshipId === null && !document.querySelector('#propertyContent textarea')));
    check('有「已建立關係」提示', (await status(page)).includes('已建立關係'), await status(page));
    await page.waitForTimeout(400);
    await connect();
    check('重複建立會說「此關係已存在」', (await status(page)).includes('已存在'), await status(page));
});
test('②刪除、復原、重做都有提示', async page => {
    await seedCouple(page);
    await clickWorld(page, 590, 540);
    await page.keyboard.press('Delete');
    check('刪除成員提示含姓名', (await status(page)).includes('已刪除「大寶」'), await status(page));
    await page.keyboard.press('Control+z');
    check('復原提示', (await status(page)).includes('已復原') && await page.evaluate(() => app.persons.length) === 3, await status(page));
    await page.keyboard.press('Control+y');
    check('重做提示', (await status(page)).includes('已重做'), await status(page));
    await page.keyboard.press('Control+z');
    await page.evaluate(() => app.setViewOption('deidentifyScreen', true));
    await clickWorld(page, 590, 540);
    await page.keyboard.press('Delete');
    check('去識別化時提示不露姓名', (await status(page)).includes('已刪除成員'), await status(page));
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
