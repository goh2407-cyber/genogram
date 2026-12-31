/**
 * StorageManager 類別 - 管理儲存與載入功能
 */
class StorageManager {
    constructor() {
        this.localStorageKey = 'genogram_autosave';
        this.currentFileHandle = null; // 記住當前開啟的檔案 handle
        this.currentFileName = null; // 記住當前檔案名稱
    }

    /**
     * 取得台灣時間字串（UTC+8）
     * @returns {string} 格式化的台灣時間字串
     */
    getTaiwanTimeString() {
        const now = new Date();
        const taiwanTime = new Date(now.getTime() + (8 * 60 * 60 * 1000));
        return taiwanTime.toISOString().replace('Z', '+08:00');
    }

    /**
     * 儲存檔案（如果有開啟的檔案，直接覆蓋；否則保存到 LocalStorage）
     * @param {Array<Person>} persons
     * @param {Array<Relationship>} relationships
     * @param {Array} households
     * @returns {Promise<boolean>} 是否成功儲存到檔案
     */
    async saveToFile(persons, relationships, households = [], lifeCircles = [], extra = {}) {
        // 也保存到 localStorage 作為備份
        this.autoSave(persons, relationships, households, lifeCircles, {}, extra);

        // 如果有開啟的檔案 handle，直接寫入
        if (this.currentFileHandle) {
            try {
                const data = {
                    version: '1.1',
                    createdAt: this.getTaiwanTimeString(),
                    persons: persons.map(p => p.toJSON()),
                    relationships: relationships.map(r => r.toJSON()),
                    households: households || [],
                    lifeCircles: lifeCircles || [],
                    ...(extra || {}) // [2-2] 文件 meta（標題/案號/繪製者），只在有值時存在
                };
                const jsonStr = JSON.stringify(data, null, 2);

                const writable = await this.currentFileHandle.createWritable();
                await writable.write(jsonStr);
                await writable.close();
                return true;
            } catch (err) {
                console.warn('儲存到檔案失敗:', err);
                return false;
            }
        }
        return false;
    }

    /**
     * 下載已保存的檔案
     * @param {Array<Person>} persons
     * @param {Array<Relationship>} relationships
     * @param {Array} households
     * @param {string} filename
     */
    async downloadFile(persons, relationships, households = [], lifeCircles = [], filename = 'genogram.json', extra = {}) {
        const data = {
            version: '1.1',
            createdAt: this.getTaiwanTimeString(),
            persons: persons.map(p => p.toJSON()),
            relationships: relationships.map(r => r.toJSON()),
            households: households || [],
            lifeCircles: lifeCircles || [],
            ...(extra || {}) // [2-2]
        };

        const jsonStr = JSON.stringify(data, null, 2);

        // 嘗試使用現代 File System Access API
        if (window.showSaveFilePicker) {
            try {
                const handle = await window.showSaveFilePicker({
                    suggestedName: filename,
                    types: [{
                        description: 'JSON 檔案',
                        accept: { 'application/json': ['.json'] }
                    }]
                });
                const writable = await handle.createWritable();
                await writable.write(jsonStr);
                await writable.close();

                // 建立連結：讓「儲存」按鈕之後可以直接寫入
                this.currentFileHandle = handle;
                this.currentFileName = handle.name;
                this.rememberRecentFile(handle); // [2-3]
                return true;
            } catch (err) {
                if (err.name === 'AbortError') return false; // 用戶取消
                // API 失敗，使用傳統方式
            }
        }

        // 傳統下載方式
        const blob = new Blob([jsonStr], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.style.display = 'none';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);

        this.currentFileName = filename;
        return true;
    }

    /**
     * [Bug Fix #9] 資料遷移與相容性處理
     * @param {Object} data 原始 JSON 數據
     * @returns {Object} 遷移後的標準數據
     */
    migrate(data) {
        if (!data) return null;

        // 確保基本結構存在
        const result = {
            version: data.version || '0.1', // 預設舊版本
            persons: Array.isArray(data.persons) ? data.persons : [],
            relationships: Array.isArray(data.relationships) ? data.relationships : [],
            households: Array.isArray(data.households) ? data.households : [],
            lifeCircles: Array.isArray(data.lifeCircles) ? data.lifeCircles : []
        };
        // [2-2] 文件 meta（標題/案號/繪製者）原樣帶過，不然三條檔案開啟路徑都會把它丟掉
        if (data.meta && typeof data.meta === 'object') result.meta = data.meta;
        if (Array.isArray(data.events)) result.events = data.events; // 重大事件（選填）
        if (data.eventsLayout && typeof data.eventsLayout === 'object') result.eventsLayout = data.eventsLayout;
        if (Number.isFinite(data.layoutSpacing)) result.layoutSpacing = data.layoutSpacing;
        if (Number.isFinite(data.textScale)) result.textScale = data.textScale;

        // 這裡可以根據版本進行具體欄位轉換
        // 例如：0.1 -> 1.0 的轉換邏輯
        if (result.version === '0.1') {
            console.log('正在從版本 0.1 遷移數據...');
            // 補齊缺失的預設值 (例如：medical)
            result.persons.forEach(p => {
                if (!p.medical) p.medical = {};
            });
            result.version = '1.0';
        }
        // [R4] 1.0 → 1.1：純版號標記（routeMode/routeLift/birthDate/lifeCircles/meta 等新欄位皆為選填，舊檔直接相容）
        if (result.version === '1.0') result.version = '1.1';
        // [R4] 比本程式新的版本：先提醒，欄位仍盡量讀；使用者存檔後看不懂的欄位會遺失
        const known = ['0.1', '1.0', '1.1'];
        const srcVersion = String(data.version || '0.1');
        result.sourceVersion = srcVersion; // [R4b] 來源版號：< 1.1 的檔案親子方向未必正確，載入時允許用 Y 推斷
        this.lastLoadNotice = known.includes(srcVersion)
            ? null
            : `這個檔案是較新版本（${srcVersion}）建立的，本程式可能讀不到其中的新欄位；存檔後那些欄位會遺失。`;

        return result;
    }

    /**
     * 從檔案載入 (傳統方式)
     */
    loadFromFile(file) {
        this.currentFileHandle = null;
        this.currentFileName = file.name;

        return new Promise((resolve, reject) => {
            const reader = new FileReader();

            reader.onload = (e) => {
                try {
                    let data = JSON.parse(e.target.result);

                    // 執行遷移邏輯
                    data = this.migrate(data);

                    if (!data || data.persons.length === 0) {
                        // 如果完全空的，也算成功但給警告
                        console.warn('載入的檔案不含有效人物數據');
                    }

                    const persons = data.persons.map(p => Person.fromJSON(p));
                    const relationships = data.relationships.map(r => Relationship.fromJSON(r));
                    const households = data.households || [];
                    const lifeCircles = data.lifeCircles || [];

                    resolve({ persons, relationships, households, lifeCircles, meta: data.meta || null, events: data.events || [], eventsLayout: data.eventsLayout || null, layoutSpacing: data.layoutSpacing ?? null, textScale: data.textScale ?? null });
                } catch (err) {
                    reject(new Error('檔案解析失敗，請確認檔案格式是否正確: ' + err.message));
                }
            };

            reader.onerror = () => reject(new Error('讀取檔案過程中發生錯誤'));
            reader.readAsText(file);
        });
    }

    /**
     * 使用 File System Access API 開啟檔案（可以記住 handle 以便後續存檔）
     * @returns {Promise<{persons: Array, relationships: Array, households: Array}|null>}
     */
    async openFileWithPicker() {
        if (!window.showOpenFilePicker) {
            return null;
        }

        try {
            const [handle] = await window.showOpenFilePicker({
                types: [{
                    description: 'JSON 檔案',
                    accept: { 'application/json': ['.json'] }
                }],
                multiple: false
            });

            const file = await handle.getFile();
            const content = await file.text();
            let data = JSON.parse(content);

            // [Bug Fix #9] 執行遷移邏輯
            data = this.migrate(data);

            if (!data) {
                throw new Error('無效的檔案格式');
            }

            // 記住 handle 以便後續存檔
            this.currentFileHandle = handle;
            this.currentFileName = file.name;
            this.rememberRecentFile(handle); // [2-3] 進最近檔案（非同步，失敗不影響載入）

            const persons = data.persons.map(p => Person.fromJSON(p));
            const relationships = data.relationships.map(r => Relationship.fromJSON(r));
            const households = data.households || [];
            const lifeCircles = data.lifeCircles || [];

            return { persons, relationships, households, lifeCircles, meta: data.meta || null, events: data.events || [], eventsLayout: data.eventsLayout || null, layoutSpacing: data.layoutSpacing ?? null, textScale: data.textScale ?? null };
        } catch (err) {
            if (err.name === 'AbortError') {
                return null; // 用戶取消
            }
            throw new Error('無法載入檔案: ' + err.message);
        }
    }

    // ===================================================================
    // [2-3] 最近檔案：FileSystemFileHandle 可結構化複製，存 IndexedDB；重整後可直接重開並寫回。
    // 只存 handle 與檔名，不存個案內容。清除本機暫存時一併清空。
    // ===================================================================
    static RECENT_DB = 'genogram-files';
    static RECENT_STORE = 'recent';
    static RECENT_MAX = 8;

    _openRecentDb() {
        return new Promise(resolve => {
            try {
                if (typeof indexedDB === 'undefined') return resolve(null);
                const req = indexedDB.open(StorageManager.RECENT_DB, 1);
                req.onupgradeneeded = () => {
                    const db = req.result;
                    if (!db.objectStoreNames.contains(StorageManager.RECENT_STORE)) {
                        db.createObjectStore(StorageManager.RECENT_STORE, { keyPath: 'name' });
                    }
                };
                req.onsuccess = () => resolve(req.result);
                req.onerror = () => resolve(null);
                req.onblocked = () => resolve(null);
            } catch (_) {
                resolve(null);
            }
        });
    }

    _recentTx(mode, fn) {
        return this._openRecentDb().then(db => {
            if (!db) return null;
            return new Promise(resolve => {
                let out = null;
                try {
                    const tx = db.transaction(StorageManager.RECENT_STORE, mode);
                    const store = tx.objectStore(StorageManager.RECENT_STORE);
                    const req = fn(store);
                    if (req && 'onsuccess' in req) req.onsuccess = () => { out = req.result; };
                    tx.oncomplete = () => { db.close(); resolve(out); };
                    tx.onerror = () => { db.close(); resolve(null); };
                    tx.onabort = () => { db.close(); resolve(null); };
                } catch (_) {
                    db.close();
                    resolve(null);
                }
            });
        });
    }

    /** @returns {Promise<Array<{name:string, handle:any, openedAt:number}>>} 最近開啟優先 */
    async listRecentFiles() {
        const rows = await this._recentTx('readonly', store => store.getAll());
        return (Array.isArray(rows) ? rows : [])
            .filter(r => r && typeof r.name === 'string')
            .sort((a, b) => (b.openedAt || 0) - (a.openedAt || 0));
    }

    async rememberRecentFile(handle) {
        if (!handle || typeof handle.name !== 'string') return;
        try {
            await this._recentTx('readwrite', store => store.put({ name: handle.name, handle, openedAt: Date.now() }));
            const rows = await this.listRecentFiles();
            const extra = rows.slice(StorageManager.RECENT_MAX);
            for (const row of extra) await this.forgetRecentFile(row.name);
        } catch (err) {
            console.warn('記錄最近檔案失敗:', err);
        }
    }

    async forgetRecentFile(name) {
        await this._recentTx('readwrite', store => store.delete(name));
    }

    async clearRecentFiles() {
        await this._recentTx('readwrite', store => store.clear());
    }

    /**
     * 由最近檔案清單開啟：確認/請求權限（需使用者手勢）→ 讀檔 → 遷移 → 連結 handle。
     * @returns {Promise<{persons, relationships, households, lifeCircles, meta}|null>} null = 使用者拒絕權限
     */
    async openRecentFile(entry) {
        const handle = entry && entry.handle;
        if (!handle) throw new Error('此紀錄沒有可用的檔案存取權');
        let permission = 'granted';
        if (typeof handle.queryPermission === 'function') {
            permission = await handle.queryPermission({ mode: 'readwrite' });
            if (permission !== 'granted' && typeof handle.requestPermission === 'function') {
                permission = await handle.requestPermission({ mode: 'readwrite' });
            }
        }
        if (permission !== 'granted') return null;
        const file = await handle.getFile();
        let data = JSON.parse(await file.text());
        data = this.migrate(data);
        if (!data) throw new Error('無效的檔案格式');
        this.currentFileHandle = handle;
        this.currentFileName = file.name || handle.name;
        this.rememberRecentFile(handle);
        return {
            persons: data.persons.map(p => Person.fromJSON(p)),
            relationships: data.relationships.map(r => Relationship.fromJSON(r)),
            households: data.households || [],
            lifeCircles: data.lifeCircles || [],
            meta: data.meta || null,
            events: data.events || [],
            eventsLayout: data.eventsLayout || null,
            layoutSpacing: data.layoutSpacing ?? null, textScale: data.textScale ?? null
        };
    }

    /**
     * [2-3] 清除這台電腦上的個案痕跡：瀏覽器暫存 + 最近檔案清單 + 目前檔案連結。
     * 不刪使用者磁碟上的 JSON 檔。
     */
    async clearLocalData() {
        this.clearAutoSave();
        this.clearOpenFile();
        await this.clearRecentFiles();
    }

    /**
     * 檢查是否有開啟的檔案可以直接儲存
     * @returns {boolean}
     */
    hasOpenFile() {
        return this.currentFileHandle !== null;
    }

    /**
     * 取得目前開啟的檔案名稱
     * @returns {string|null}
     */
    getOpenFileName() {
        return this.currentFileName;
    }

    /**
     * 清除目前開啟的檔案 handle
     */
    clearOpenFile() {
        this.currentFileHandle = null;
        this.currentFileName = null;
    }

    /**
     * 儲存到 LocalStorage（自動儲存）
     * @param {Array<Person>} persons
     * @param {Array<Relationship>} relationships
     * @param {Array} households
     * @param {Object} options - 額外視圖選項
     */
    autoSave(persons, relationships, households = [], lifeCircles = [], options = {}, extra = {}) {
        try {
            const data = {
                version: '1.1',
                savedAt: this.getTaiwanTimeString(),
                persons: persons.map(p => p.toJSON()),
                relationships: relationships.map(r => r.toJSON()),
                households: households || [],
                lifeCircles: lifeCircles || [],
                filename: this.currentFileName, // 紀錄檔名
                view: options || {}, // 儲存縮放與位移
                ...(extra || {}) // [2-2] 文件 meta
            };
            localStorage.setItem(this.localStorageKey, JSON.stringify(data));
        } catch (err) {
            console.warn('自動儲存失敗:', err);
        }
    }

    /**
     * 從 LocalStorage 載入（恢復自動儲存）
     * @returns {{persons: Array, relationships: Array, households: Array}|null}
     */
    loadAutoSave() {
        try {
            const saved = localStorage.getItem(this.localStorageKey);
            if (!saved) return null;

            const data = JSON.parse(saved);
            if (!data.persons || !data.relationships) return null;

            const persons = data.persons.map(p => Person.fromJSON(p));
            const relationships = data.relationships.map(r => Relationship.fromJSON(r));
            const households = data.households || [];
            const lifeCircles = data.lifeCircles || [];
            const view = data.view || null;
            this.currentFileName = data.filename || null; // 還原檔名

            return { persons, relationships, households, lifeCircles, view, filename: this.currentFileName, savedAt: data.savedAt, meta: data.meta || null,
                events: data.events || [],
                eventsLayout: data.eventsLayout || null,
                layoutSpacing: data.layoutSpacing ?? null, textScale: data.textScale ?? null,
                sourceVersion: String(data.version || '0.1') }; // [R4b]
        } catch (err) {
            console.warn('載入自動儲存失敗:', err);
            return null;
        }
    }

    /**
     * 清除自動儲存
     */
    clearAutoSave() {
        localStorage.removeItem(this.localStorageKey);
    }

    /**
     * 匯出 PNG 圖片
     * @param {string} dataUrl - Canvas 的 dataURL
     * @param {string} filename
     */
    exportPNG(dataUrl, filename = 'genogram.png') {
        if (!dataUrl) {
            throw new Error('沒有內容可匯出');
            return;
        }

        const a = document.createElement('a');
        a.href = dataUrl;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
    }

    /**
     * 匯出 JPEG 圖片
     * @param {string} dataUrl - Canvas 的 dataURL
     * @param {string} filename
     */
    exportJPEG(dataUrl, filename = 'genogram.jpg') {
        if (!dataUrl) {
            throw new Error('沒有內容可匯出');
            return;
        }

        const a = document.createElement('a');
        a.href = dataUrl;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
    }

    /**
     * 匯出 SVG 圖片
     * @param {string} svgContent - SVG 內容字串
     * @param {string} filename
     */
    exportSVG(svgContent, filename = 'genogram.svg') {
        if (!svgContent) {
            throw new Error('沒有內容可匯出');
            return;
        }

        const blob = new Blob([svgContent], { type: 'image/svg+xml' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }

    /**
     * 匯出 PDF 文件
     * @param {string} dataUrl - 圖片的 dataURL
     * @param {number} width - 圖片寬度
     * @param {number} height - 圖片高度
     * @param {string} filename
     */
    exportPDF(dataUrl, width, height, filename = 'genogram.pdf', options = {}) {
        if (!dataUrl) {
            throw new Error('沒有內容可匯出');
            return;
        }

        // 檢查 jsPDF 是否已載入
        if (typeof window.jspdf === 'undefined') {
            throw new Error('PDF 匯出模組尚未載入，請稍後再試');
            return;
        }

        const { jsPDF } = window.jspdf;

        // [2-2] 紙張 / 方向：預設 A4、依圖片比例自動決定方向；可由匯出對話框指定 A3 或強制直橫
        const format = ['a4', 'a3'].includes(options.format) ? options.format : 'a4';
        const orientation = options.orientation === 'l' || options.orientation === 'p'
            ? options.orientation
            : (width > height ? 'l' : 'p');

        // 建立 PDF，使用 mm 單位
        const pdf = new jsPDF({
            orientation: orientation,
            unit: 'mm',
            format
        });

        // 取得 PDF 頁面尺寸
        const pageWidth = pdf.internal.pageSize.getWidth();
        const pageHeight = pdf.internal.pageSize.getHeight();

        // 計算縮放比例以適應頁面
        const scale = Math.min(pageWidth / width, pageHeight / height) * 0.95;
        const scaledWidth = width * scale;
        const scaledHeight = height * scale;

        // 置中
        const x = (pageWidth - scaledWidth) / 2;
        const y = (pageHeight - scaledHeight) / 2;

        // FAST = 無損壓縮；不壓縮時一張 A4 就要 6–7 MB，寄信與上傳系統都不方便
        pdf.addImage(dataUrl, 'PNG', x, y, scaledWidth, scaledHeight, undefined, 'FAST');
        pdf.save(filename);
    }

    /**
     * 匯出 JSON 資料備份
     * @param {Array<Person>} persons
     * @param {Array<Relationship>} relationships
     * @param {Array} households
     * @param {Array} lifeCircles
     * @param {string} filename
     */
    exportDataJSON(persons, relationships, households = [], lifeCircles = [], filename = 'genogram_backup.json', extra = {}) {
        const data = {
            version: '1.1',
            exportedAt: this.getTaiwanTimeString(),
            persons: persons.map(p => p.toJSON()),
            relationships: relationships.map(r => r.toJSON()),
            households: households || [],
            lifeCircles: lifeCircles || [],
            ...(extra || {}) // [2-2]
        };

        const jsonStr = JSON.stringify(data, null, 2);
        const blob = new Blob([jsonStr], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }
}


