const KEY = 'novel-reader-appearance-v1';
const DEFAULTS = { paper: '#f3eddf', ink: '#39362f', hideEntry: false, fontUrl: '' };

export async function initializeSettings({ refresh, setReading, isReading, chat }) {
    let settings = { ...DEFAULTS };
    try { Object.assign(settings, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch {}
    let database;
    let fontFace;
    let backgroundUrl;
    let fontRevision = 0;
    const dialog = document.createElement('dialog');
    dialog.id = 'nr-settings';
    dialog.setAttribute('aria-labelledby', 'nr-settings-title');
    dialog.innerHTML = `
        <div class="nr-settings-head"><h2 id="nr-settings-title">阅读设置</h2><button type="button" data-action="close" aria-label="关闭设置">关闭</button></div>
        <div class="nr-color-fields"><label>纸张颜色<input type="color" name="paper"></label><label>文字颜色<input type="color" name="ink"></label></div>
        <label>背景图片<input type="file" name="background" accept="image/png,image/jpeg,image/webp,image/avif"></label>
        <button type="button" data-action="clear-background">移除背景图片</button>
        <label>字体文件链接<input type="url" name="fontUrl" placeholder="https://…/font.woff2"></label>
        <button type="button" data-action="load-font">使用链接字体</button>
        <label>从本地导入字体<input type="file" name="font" accept=".woff2,.woff,.ttf,.otf"></label>
        <button type="button" data-action="clear-font">恢复默认字体</button>
        <label class="nr-hide-entry"><input type="checkbox" name="hideEntry">隐藏聊天面板上的阅读入口</label>
        <p class="nr-settings-help">阅读时点书页中间唤出本面板。入口隐藏后，长按聊天正文 0.7 秒，或在 ST 扩展设置中打开「小说阅读设置」。电脑也可按 Alt+R。</p>
        <p class="nr-settings-status" role="status" aria-live="polite"></p>
        <button type="button" data-action="reading" class="nr-settings-primary">退出阅读</button>`;
    document.body.append(dialog);
    const field = name => dialog.querySelector(`[name="${name}"]`);
    const status = message => { dialog.querySelector('[role="status"]').textContent = message; };
    function save() {
        try { localStorage.setItem(KEY, JSON.stringify(settings)); }
        catch { status('浏览器未能保存设置，本次仍可使用。'); }
    }
    function apply() {
        document.body.style.setProperty('--nr-paper', settings.paper);
        document.body.style.setProperty('--nr-ink', settings.ink);
        document.body.classList.toggle('nr-entry-hidden', settings.hideEntry);
        refresh();
    }
    function open() {
        if (dialog.open) return;
        field('paper').value = settings.paper;
        field('ink').value = settings.ink;
        field('hideEntry').checked = settings.hideEntry;
        field('fontUrl').value = settings.fontUrl;
        dialog.querySelector('[data-action="reading"]').textContent = isReading() ? '退出阅读' : '进入阅读';
        dialog.showModal();
    }
    for (const name of ['paper', 'ink', 'hideEntry']) {
        field(name).addEventListener('input', () => {
            settings[name] = name === 'hideEntry' ? field(name).checked : field(name).value;
            save(); apply();
        });
    }
    async function asset(operation, key, value) {
        if (!database) throw new Error('浏览器不支持保存本地素材');
        return new Promise((resolve, reject) => {
            const tx = database.transaction('assets', operation === 'get' ? 'readonly' : 'readwrite');
            const store = tx.objectStore('assets');
            const request = operation === 'put' ? store.put(value, key) : store[operation](key);
            tx.oncomplete = () => resolve(request.result);
            tx.onerror = () => reject(tx.error);
            tx.onabort = () => reject(tx.error || new Error('保存中断'));
        });
    }
    async function loadFont(source) {
        const revision = ++fontRevision;
        const loaded = await new FontFace('NovelReaderCustom', source).load();
        if (revision !== fontRevision) return false;
        if (fontFace) document.fonts.delete(fontFace);
        fontFace = loaded;
        document.fonts.add(loaded);
        document.body.style.setProperty('--nr-font', '"NovelReaderCustom", serif');
        refresh(); return true;
    }
    async function setBackground(blob) {
        const url = URL.createObjectURL(blob);
        const probe = new Image();
        probe.src = url;
        try { await probe.decode(); } catch { URL.revokeObjectURL(url); throw new Error('图片无法读取'); }
        if (backgroundUrl) URL.revokeObjectURL(backgroundUrl);
        backgroundUrl = url;
        document.body.style.setProperty('--nr-background-image', `url("${url}")`);
    }
    async function run(action) {
        status('正在处理…');
        try { await action(); status('已应用并保存到当前浏览器。'); }
        catch (error) { status(`未能完成：${error.message || '请检查文件或链接。字体链接需允许跨域访问。'}`); }
    }
    field('font').addEventListener('change', () => run(async () => {
        const file = field('font').files[0];
        if (!file) return;
        if (file.size > 30 * 1024 * 1024) throw new Error('请选择 30MB 以内的字体文件');
        if (!await loadFont(await file.arrayBuffer())) return;
        await asset('put', 'font', file);
        settings.fontUrl = ''; field('fontUrl').value = ''; save();
    }));
    field('background').addEventListener('change', () => run(async () => {
        const file = field('background').files[0];
        if (!file) return;
        if (file.size > 15 * 1024 * 1024) throw new Error('请选择 15MB 以内的图片');
        await setBackground(file); await asset('put', 'background', file);
    }));
    dialog.addEventListener('click', event => {
        const action = event.target.closest('[data-action]')?.dataset.action;
        if (action === 'close') dialog.close();
        if (action === 'reading') { dialog.close(); setReading(!isReading()); }
        if (action === 'load-font') run(async () => {
            const url = new URL(field('fontUrl').value.trim());
            if (!['https:', 'http:'].includes(url.protocol)) throw new Error('请输入 HTTP 或 HTTPS 字体文件链接');
            if (!await loadFont(`url(${JSON.stringify(url.href)})`)) return;
            await asset('delete', 'font'); settings.fontUrl = url.href; save();
        });
        if (action === 'clear-font') run(async () => {
            ++fontRevision;
            if (fontFace) document.fonts.delete(fontFace);
            fontFace = null; document.body.style.removeProperty('--nr-font');
            settings.fontUrl = ''; field('fontUrl').value = ''; field('font').value = '';
            save(); refresh(); await asset('delete', 'font');
        });
        if (action === 'clear-background') run(async () => {
            document.body.style.removeProperty('--nr-background-image');
            if (backgroundUrl) URL.revokeObjectURL(backgroundUrl);
            backgroundUrl = null; field('background').value = '';
            await asset('delete', 'background');
        });
    });
    const settingsEntry = document.createElement('button');
    settingsEntry.type = 'button'; settingsEntry.textContent = '小说阅读设置';
    settingsEntry.className = 'menu_button'; settingsEntry.addEventListener('click', open);
    const mount = () => {
        const target = document.querySelector('#extensions_settings');
        if (target && !settingsEntry.isConnected) target.append(settingsEntry);
    };
    mount();
    const mountObserver = new MutationObserver(mount);
    mountObserver.observe(document.body, { childList: true, subtree: true });
    let timer;
    let start;
    let suppressClick = false;
    dialog.addEventListener('pointerdown', () => { suppressClick = false; });
    const cancelHold = () => { clearTimeout(timer); timer = null; };
    chat.addEventListener('pointerdown', event => {
        if (!settings.hideEntry || isReading() || !event.isPrimary || event.button !== 0
            || event.target.closest('a,button,input,textarea,select,[contenteditable="true"]')) return;
        start = { x: event.clientX, y: event.clientY };
        timer = setTimeout(() => {
            suppressClick = true;
            window.getSelection()?.removeAllRanges();
            open();
            setTimeout(() => { suppressClick = false; }, 500);
        }, 700);
    });
    chat.addEventListener('pointermove', event => {
        if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 12) cancelHold();
    });
    for (const name of ['pointerup', 'pointercancel', 'pointerleave']) chat.addEventListener(name, cancelHold);
    chat.addEventListener('click', event => {
        if (suppressClick) { suppressClick = false; event.preventDefault(); event.stopImmediatePropagation(); }
    }, true);
    document.addEventListener('keydown', event => {
        if (event.altKey && event.code === 'KeyR' && !event.target.closest('input,textarea,[contenteditable="true"]')) {
            event.preventDefault(); open();
        }
    });
    apply();
    // Make controls available even when persistent storage is unavailable.
    try {
        database = await new Promise((resolve, reject) => {
            const request = indexedDB.open('novel-reader-assets', 1);
            request.onupgradeneeded = () => request.result.createObjectStore('assets');
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
        const background = await asset('get', 'background');
        if (background) await setBackground(background);
        const font = await asset('get', 'font');
        if (font) await loadFont(await font.arrayBuffer());
        else if (settings.fontUrl) await loadFont(`url(${JSON.stringify(settings.fontUrl)})`);
    } catch (error) { status(`已使用默认素材：${error.message}`); }
    return { open };
}
