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

test('③範例家庭用正式的「結婚」線型、成員在輩分列上', async page => {
    await page.click('#emptyStateSampleBtn');
    const r = await page.evaluate(() => ({
        types: app.relationships.filter(r => ['s_m1', 's_m2', 's_m3'].includes(r.id)).map(r => r.type).join(),
        named: app.relationships.every(r => Relationship.getTypeName(r.type) !== r.type),
        onRow: app.persons.every(p => (p.y - GenogramApp.GRID.ORIGIN_Y) % GenogramApp.GRID.CELL_HEIGHT === 0)
    }));
    check('三對都是 married、名稱是中文、都在輩分列', r.types === 'married,married,married' && r.named && r.onRow, JSON.stringify(r));
});
test('③變更關係類型後面板與提示同步', async page => {
    await seedCouple(page);
    await clickWorld(page, 580, 420);
    await page.click('#propertyContent >> text=變更類型');
    await page.waitForTimeout(150);
    await page.click('#relationshipModal .relationship-type-group:not(.recent-relationship-group) [data-type=divorced]');
    const name = await page.evaluate(() => document.getElementById('relationshipTypeName')?.textContent);
    check('面板顯示離婚', name === '離婚', name);
    check('提示說明改了什麼', (await status(page)).includes('改為「離婚」'), await status(page));
});
test('③拖曳提示符合實際動作', async page => {
    await seedCouple(page);
    await page.evaluate(() => { app.households = [{ id: 'h1', ids: app.persons.map(p => p.id), label: '', notes: '' }]; app.render(); });
    await clickWorld(page, 580, 420);
    check('點同住圈內的線不說正在拖曳', !(await status(page)).includes('正在拖曳'), await status(page));
    const drag = async (x, y, dx, dy) => { const s = await toScreen(page, x, y); await page.mouse.move(s.x, s.y); await page.mouse.down(); await page.mouse.move(s.x + dx, s.y + dy, { steps: 8 }); await page.mouse.up(); };
    await drag(590, 540, 60, 0);
    check('水平拖曳不報輩分改變', !/輩/.test(await status(page)), await status(page));
    await drag(650, 540, 0, 120);
    check('往下跨一列才提示', (await status(page)).includes('已往下移 1 輩'), await status(page));
});

test('④檔名再長也不會蓋住未儲存的 ●', async page => {
    await seed(page);
    for (const w of [1181, 1280, 1440, 1920]) {
        await page.setViewportSize({ width: w, height: 900 });
        const r = await page.evaluate(() => {
            app.storage.getOpenFileName = () => '王小明家系圖_第三次家訪_2026-12-31.json';
            app.isDirty = true; app.updateDocumentTitle();
            const dot = document.getElementById('documentDirty').getBoundingClientRect(), dock = document.getElementById('canvasToolDock').getBoundingClientRect();
            return { dot: dot.right, width: dot.width, dock: dock.left };
        });
        check(`${w}px：● 在工具列左邊`, r.width > 0 && r.dot <= r.dock, JSON.stringify(r));
    }
});
test('④沒有寫進檔案的 Ctrl+S 用警示色；日期填錯在欄位旁說明', async page => {
    await seed(page);
    await page.keyboard.press('Control+s');
    await page.waitForTimeout(100);
    check('存檔提示是警示', await page.evaluate(() => document.getElementById('statusBar').classList.contains('warning')), await status(page));
    await clickWorld(page, 530, 420);
    await page.fill('#personBirthDate', '1985-06'); await page.keyboard.press('Tab');
    await page.fill('#personBirthDate', '六月'); await page.keyboard.press('Tab');
    const err = await page.evaluate(() => document.getElementById('personBirthDateError')?.textContent || '');
    check('欄位旁有說明與目前採用值', err.includes('74年6月') && err.includes('1985-06。'), err);
    await page.fill('#personBirthDate', '1985-06'); await page.keyboard.press('Tab');
    check('改對後說明消失', await page.evaluate(() => !document.getElementById('personBirthDateError')));
});

test('⑤關係文字的箭頭與圖一致', async page => {
    const r = await page.evaluate(() => ({
        both: ['close', 'conflict', 'hostile', 'distant', 'cutoff'].filter(t => Relationship.isDirectional(t)),
        oneWay: ['violence', 'abuse', 'neglect', 'controlling', 'admiration', 'focused'].filter(t => !Relationship.isDirectional(t))
    }));
    check('對等關係沒有箭頭、施受關係有箭頭', !r.both.length && !r.oneWay.length, JSON.stringify(r));
    await page.click('#emptyStateSampleBtn');
    await page.click('#listTab');
    const text = await page.evaluate(() => { document.querySelectorAll('#listPanel button').forEach(b => { if (b.textContent.startsWith('關係')) b.click(); }); return document.querySelector('#listPanel .list-items').innerText; });
    check('清單寫成「小華 ↔ 小明」', text.includes('小華 ↔ 小明'), text.slice(0, 200));
});
test('⑤PDF 有壓縮；Ctrl+P 只印家系圖且遵守畫面去識別化', async page => {
    await page.evaluate(() => { window.showSaveFilePicker = undefined; });
    await page.click('#emptyStateSampleBtn');
    await page.click('#exportBtn');
    await page.click('#exportModal [data-format=pdf]');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#exportConfirmBtn')]);
    const size = require('fs').statSync(await dl.path()).size;
    check('PDF 小於 1 MB', size < 1024 * 1024, String(size));
    const drawn = deid => page.evaluate(deid => {
        app.setViewOption('deidentifyScreen', deid);
        const texts = [], raw = CanvasRenderingContext2D.prototype.fillText;
        CanvasRenderingContext2D.prototype.fillText = function (t, ...a) { texts.push(String(t)); return raw.call(this, t, ...a); };
        window.dispatchEvent(new Event('beforeprint'));
        CanvasRenderingContext2D.prototype.fillText = raw;
        const ok = !!document.getElementById('printSheet') && document.body.classList.contains('has-print-sheet');
        return { ok, texts: texts.join('|') };
    }, deid);
    const normal = await drawn(false);
    await page.emulateMedia({ media: 'print' });
    const vis = await page.evaluate(() => [...document.body.children].filter(e => getComputedStyle(e).display !== 'none').map(e => e.id));
    check('列印時只剩家系圖', normal.ok && normal.texts.includes('小華') && vis.join() === 'printSheet', JSON.stringify(vis));
    await page.emulateMedia({ media: 'screen' });
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    check('列印後復原', await page.evaluate(() => !document.getElementById('printSheet') && !document.body.classList.contains('has-print-sheet')));
    const deid = await drawn(true);
    check('畫面去識別化時列印不含姓名', deid.ok && !deid.texts.includes('小華') && deid.texts.includes('案主'), deid.texts.slice(0, 200));
});

test('⑥純鍵盤可以放好第一位成員', async page => {
    await page.keyboard.press('n');
    await page.waitForFunction(() => document.activeElement.classList.contains('gender-btn'));
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => app.placementSession);
    const before = await page.evaluate(() => app.placementSession.candidate.x);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    const r = await page.evaluate(() => ({ n: app.persons.length, x: app.persons[0]?.x, step: GenogramApp.GRID.CELL_WIDTH }));
    check('方向鍵移一格、Enter 放下', r.n === 1 && r.x === before + r.step, JSON.stringify({ before, ...r }));
});
test('⑥連點兩下快速鈕不會誤選視窗裡的選項', async page => {
    await seedCouple(page);
    await clickWorld(page, 590, 540);
    const b = await page.evaluate(() => { const b = app.canvas.getQuickButtonLayout(app.persons[2]).find(b => b.type === 'partner'); return { x: b.x, y: b.y }; });
    const s = await toScreen(page, b.x, b.y);
    await page.mouse.dblclick(s.x, s.y, { delay: 20 });
    await page.waitForTimeout(200);
    check('視窗仍開著、沒有選到東西', await page.evaluate(() => !document.getElementById('genderModal').hidden && !app.placementSession));
});
test('⑥矮螢幕的提示膠囊不壓在縮放列與成員上', async page => {
    await page.click('#emptyStateSampleBtn');
    for (const [w, h] of [[1366, 640], [1100, 640], [1280, 600]]) {
        await page.setViewportSize({ width: w, height: h });
        await page.waitForTimeout(350);
        const r = await page.evaluate(() => {
            app.updateStatus('這是虛構的範例家庭，可以點選、拖曳、修改；不要了按「清空畫布」', 'info');
            const s = document.getElementById('statusBar').getBoundingClientRect(), z = document.getElementById('zoomIn').parentElement.getBoundingClientRect(), c = document.getElementById('canvasContainer').getBoundingClientRect();
            return { overlap: s.left < z.right && s.right > z.left && s.top < z.bottom && s.bottom > z.top, fromBottom: c.bottom - s.top, inside: s.right <= c.right };
        });
        check(`${w}x${h}`, !r.overlap && r.inside && r.fromBottom <= 76, JSON.stringify(r));
    }
});

test('⑦跨過現任的前段婚姻，年份文字不與現任那段疊字', async page => {
    await seed(page, [{ x: 410, y: 300, gender: 'female', name: '甲' }, { x: 590, y: 300, gender: 'male', name: '乙' }, { x: 770, y: 300, gender: 'male', name: '丙' }]);
    const r = await page.evaluate(() => {
        const [a, b, c] = app.persons;
        app.relationships.push(new Relationship({ fromPersonId: c.id, toPersonId: a.id, type: 'divorced', date: '1990 離婚' }),
            new Relationship({ fromPersonId: a.id, toPersonId: b.id, type: 'married', date: '1993 結婚' }));
        app._dataVersion++; app.render();
        return app.relationships.map(r => app.canvas.textLabelBoxes.get('rel:' + r.id).bounds);
    });
    const [d, m] = r;
    check('兩段文字不重疊', d.left >= m.right || d.right <= m.left || d.top >= m.bottom || d.bottom <= m.top, JSON.stringify(r));
});
test('⑦剛建立的同住圈，面板同步顯示；面板標題列高度固定', async page => {
    await page.setViewportSize({ width: 1366, height: 640 });
    await seedCouple(page);
    const top = () => page.evaluate(() => document.querySelector('.inspector-tabs').getBoundingClientRect().top);
    const empty = await top();
    await clickWorld(page, 590, 540);
    check('有無內容標題列不跳動', Math.abs(empty - await top()) < 0.5, `${empty} → ${await top()}`);
    await page.keyboard.press('h');
    await page.keyboard.press('Enter');
    const r = await page.evaluate(() => ({ sel: !!app.selectedHouseholdId, text: document.getElementById('propertyContent').innerText }));
    check('面板顯示同住圈內容', r.sel && !r.text.includes('點選成員、關係線'), JSON.stringify(r));
    const icons = await page.evaluate(() => [...document.querySelectorAll('.zoom-btn svg')].map(s => s.getBoundingClientRect().width));
    check('縮放列圖示同大小', new Set(icons).size === 1, icons.join());
});

test('去識別化頁首與 Word 都不含案號、繪製者', async page => {
    await page.click('#emptyStateSampleBtn');
    const r = await page.evaluate(async () => {
        app.setDocumentMeta({ title: '王小明 家系圖', caseId: 'A-2026-0123', author: '林社工' });
        const h = app.deidentifyHeader({ title: '王小明 家系圖', caseId: 'A-2026-0123', author: '林社工', date: '2026-12-31' });
        return app.canvas._exportHeaderMetaLine(h);
    });
    check('頁首只剩日期與版本標示', r.includes('2026-12-31') && !/A-2026|林社工/.test(r), r);
    for (const deid of [true, false]) {
        const [dl] = await Promise.all([page.waitForEvent('download'), page.evaluate(d => app.exportDOCX(true, true, null, d, false), deid)]);
        const JSZipLike = require('zlib'), buf = require('fs').readFileSync(await dl.path());
        // 直接走 zip 中央目錄取 word/document.xml
        let xml = '', p = buf.lastIndexOf(Buffer.from('504b0506', 'hex')), n = buf.readUInt16LE(p + 10), o = buf.readUInt32LE(p + 16);
        while (n--) {
            const nl = buf.readUInt16LE(o + 28), name = buf.toString('utf8', o + 46, o + 46 + nl), lo = buf.readUInt32LE(o + 42), cs = buf.readUInt32LE(o + 20);
            if (name === 'word/document.xml') { const st = lo + 30 + buf.readUInt16LE(lo + 26) + buf.readUInt16LE(lo + 28), d = buf.subarray(st, st + cs); xml = (buf.readUInt16LE(o + 10) ? JSZipLike.inflateRawSync(d) : d).toString('utf8'); }
            o += 46 + nl + buf.readUInt16LE(o + 30) + buf.readUInt16LE(o + 32);
        }
        const has = /A-2026-0123/.test(xml) && /林社工/.test(xml);
        check(deid ? 'Word 去識別化版沒有案號與繪製者' : '對照：一般 Word 仍有案號與繪製者', xml.length > 500 && (deid ? !/A-2026|林社工|王小明/.test(xml) : has), String(xml.length));
    }
});
test('再婚的新伴侶預設在外側，移動滑鼠仍以滑鼠為準', async page => {
    await page.click('#emptyStateSampleBtn');
    const at = (id, extra = []) => page.evaluate(([id, extra]) => {
        extra.forEach(o => app.persons.push(new Person(o))); app._syncPersonMap(); app._dataVersion++;
        return app.getPlacementCandidate({ kind: 'partner', basePersonId: id }).x;
    }, [id, extra]);
    check('爸爸（媽媽在右）→ 左側外', await at('s_dad') === 290);
    check('媽媽（爸爸在左）→ 右側外', await at('s_mom') === 770);
    check('左側有手足擋著、兩側隔的人一樣多 → 仍在沒有伴侶的那側', await at('s_dad', [{ id: 'bro', x: 290, y: 300, gender: 'male' }]) === 170);
    check('沒有伴侶的人 → 右邊一格', await at('s_c2') === 710);
    const moved = await page.evaluate(() => { app.beginQuickRelativePlacement(app.personMap.get('s_dad'), 'partner', 'female', { relationshipType: 'married' }); app.updatePlacement(530, 300); return app.placementSession.candidate.x; });
    check('滑鼠移到中間仍可放中間', moved === 530, String(moved));
});
test('出生年月接受民國年', async page => {
    const r = await page.evaluate(() => Object.fromEntries(['74年6月', '民國74年6月15日', '民國 74 年', '74/6', '74.6.15', '74', '105-3', '７４年６月', '9年5月', '民國9年', '1985年6月', '1985', '9', '9/6', '74年13月', '300年', '740615', '六月', ''].map(s => [s, Person.parseDateInput(s).value])));
    const want = { '74年6月': '1985-06', '民國74年6月15日': '1985-06-15', '民國 74 年': '1985', '74/6': '1985-06', '74.6.15': '1985-06-15', '74': '1985', '105-3': '2016-03', '７４年６月': '1985-06', '9年5月': '1920-05', '民國9年': '1920', '1985年6月': '1985-06', '1985': '1985', '9': null, '9/6': null, '74年13月': null, '300年': null, '740615': null, '六月': null, '': null };
    const bad = Object.keys(want).filter(k => r[k] !== want[k]);
    check('換算正確、看不懂的不猜', !bad.length, bad.map(k => `${k}→${r[k]}`).join('；'));
    await seed(page); await clickWorld(page, 530, 420);
    await page.fill('#personBirthDate', '74年6月'); await page.keyboard.press('Tab');
    const ui = await page.evaluate(() => ({ field: document.getElementById('personBirthDate').value, data: app.persons[0].birthDate, age: document.getElementById('personAge').value }));
    check('欄位與資料都換成西元、年齡算出來、有提示', ui.field === '1985-06' && ui.data === '1985-06' && Number(ui.age) >= 41 && (await status(page)).includes('民國 74 年'), JSON.stringify(ui) + await status(page));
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
