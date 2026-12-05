const KEY = 'novel-reader-appearance-v1';
const DEFAULTS = {
    paper: '#f3eddf', ink: '#39362f', hideEntry: false, fontUrl: '',
    fontSize: 18, lineHeight: 1.9, paragraphGap: .95,
    sideSpace: 28, topSpace: 24, bottomSpace: 24, flipMode: 'curl',
};
const SPACING = [
    ['fontSize', '字号', 12, 36, 1, 'px'],
    ['sideSpace', '左右边距', 12, 80, 2, 'px'],
    ['topSpace', '上边距', 12, 100, 2, 'px'],
    ['bottomSpace', '下边距', 12, 100, 2, 'px'],
    ['lineHeight', '行高', 1.2, 2.8, .1, '倍'],
    ['paragraphGap', '段间距', 0, 2, .05, 'em'],
];
const PALETTES = [
    ['米白', '#e5dfd4', '#39362f'], ['暖黄', '#d8cdae', '#42382b'],
    ['浅绿', '#d3dcc2', '#303b2c'], ['灰蓝', '#d0d6dc', '#303944'],
    ['夜间', '#24211c', '#c8c0af'],
];

export async function initializeSettings({ refresh, setReading, isReading, chat }) {
    let settings = { ...DEFAULTS };
    try { Object.assign(settings, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch {}
    for (const [name, , min, max] of SPACING) {
        settings[name] = Number.isFinite(Number(settings[name]))
            ? Math.min(max, Math.max(min, Number(settings[name]))) : DEFAULTS[name];
    }
    if (!['curl', 'cover', 'slide', 'vertical', 'none'].includes(settings.flipMode)) settings.flipMode = 'curl';
    let database;
    let fontFace;
    let backgroundUrl;
    let fontRevision = 0;
    const dialog = document.createElement('dialog');
    dialog.id = 'nr-settings';
    dialog.setAttribute('aria-labelledby', 'nr-settings-title');
    dialog.innerHTML = `
        <div class="nr-settings-head"><h2 id="nr-settings-title">阅读设置</h2><button type="button" data-action="close" aria-label="关闭设置">关闭</button></div>
        <div class="nr-size-row"><span>字号</span><button type="button" data-size="-1" aria-label="减小字号">A−</button><output id="nr-font-size-value"></output><button type="button" data-size="1" aria-label="增大字号">A＋</button></div>
        <fieldset class="nr-setting-group"><legend>阅读配色</legend><div class="nr-palette-list">${PALETTES.map(([name, paper, ink], index) => `<button type="button" data-palette="${index}" style="--swatch-paper:${paper};--swatch-ink:${ink}" aria-pressed="false">${name}</button>`).join('')}</div></fieldset>
        <div class="nr-color-fields"><label>纸张颜色<input type="color" name="paper"></label><label>文字颜色<input type="color" name="ink"></label></div>
        <fieldset class="nr-setting-group"><legend>翻页方式</legend><div class="nr-flip-list">${[['curl','仿真'],['cover','覆盖'],['slide','平移'],['vertical','上下'],['none','无动画']].map(([mode,label]) => `<button type="button" data-flip="${mode}" aria-pressed="false">${label}</button>`).join('')}</div></fieldset>
        <details class="nr-spacing"><summary>间距与排版</summary>${SPACING.map(([name,label,min,max,step,unit]) => `<label>${label}<span class="nr-range-row"><input type="range" name="${name}" min="${min}" max="${max}" step="${step}"><output data-value="${name}"></output></span></label>`).join('')}<button type="button" data-action="reset-spacing">恢复默认排版</button></details>
        <label>背景图片<input type="file" name="background" accept="image/png,image/jpeg,image/webp,image/avif"></label>
        <button type="button" data-action="clear-background">移除背景图片</button>
        <label>字体文件链接<input type="url" name="fontUrl" placeholder="https://…/font.woff2"></label>
        <button type="button" data-action="load-font">使用链接字体</button>
        <label>从本地导入字体<input type="file" name="font" accept=".woff2,.woff,.ttf,.otf"></label>
        <button type="button" data-action="clear-font">恢复默认字体</button>

        <p class="nr-settings-help">点击输入栏的魔法棒，在菜单中选择「阅读设置」。阅读时先点书页底部唤出输入栏。进入与退出阅读均在本面板操作。</p>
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
        for (const [name, variable, unit] of [
            ['fontSize', '--nr-font-size', 'px'], ['lineHeight', '--nr-line-height', ''],
            ['paragraphGap', '--nr-paragraph-gap', 'em'], ['sideSpace', '--nr-side-space', 'px'],
            ['topSpace', '--nr-top-space', 'px'], ['bottomSpace', '--nr-bottom-space', 'px'],
        ]) document.body.style.setProperty(variable, settings[name] + unit);
        document.body.dataset.nrFlip = settings.flipMode;
        updateControls();
        refresh();
    }
    function updateControls() {
        dialog.querySelector('#nr-font-size-value').textContent = settings.fontSize;
        for (const [name, , , , , unit] of SPACING) {
            field(name).value = settings[name];
            dialog.querySelector(`[data-value="${name}"]`).textContent = `${settings[name]} ${unit}`;
        }
        for (const control of dialog.querySelectorAll('[data-flip]')) {
            control.setAttribute('aria-pressed', String(control.dataset.flip === settings.flipMode));
        }
        for (const control of dialog.querySelectorAll('[data-palette]')) {
            const [, paper, ink] = PALETTES[Number(control.dataset.palette)];
            control.setAttribute('aria-pressed', String(paper === settings.paper && ink === settings.ink));
        }
    }
    for (const [name] of SPACING) {
        field(name).addEventListener('input', () => { settings[name] = Number(field(name).value); save(); apply(); });
    }
    function open() {
        if (dialog.open) return;
        field('paper').value = settings.paper;
        field('ink').value = settings.ink;

        field('fontUrl').value = settings.fontUrl;
        dialog.querySelector('[data-action="reading"]').textContent = isReading() ? '退出阅读' : '进入阅读';
        dialog.showModal();
    }
    for (const name of ['paper', 'ink']) {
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
        const preset = event.target.closest('[data-palette],[data-flip],[data-size]');
        if (preset) {
            if (preset.dataset.palette !== undefined) {
                const [, paper, ink] = PALETTES[Number(preset.dataset.palette)];
                settings.paper = paper; settings.ink = ink;
                field('paper').value = paper; field('ink').value = ink;
            } else if (preset.dataset.flip) settings.flipMode = preset.dataset.flip;
            else settings.fontSize = Math.min(36, Math.max(12, settings.fontSize + Number(preset.dataset.size)));
            save(); apply();
        }
        const action = event.target.closest('[data-action]')?.dataset.action;
        if (action === 'reset-spacing') {
            for (const [name] of SPACING) settings[name] = DEFAULTS[name];
            save(); apply();
        }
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
    const wandEntry = document.createElement('div');
    wandEntry.id = 'nr-wand-settings';
    wandEntry.setAttribute('role', 'button');
    wandEntry.tabIndex = 0;
    wandEntry.className = 'list-group-item flex-container flexGap5';
    wandEntry.innerHTML = '<div class="fa-solid fa-book-open extensionsMenuExtensionButton" aria-hidden="true"></div><span>阅读设置</span>';
    wandEntry.addEventListener('click', open);
    wandEntry.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault(); wandEntry.click();
        }
    });
    const mount = () => {
        const target = document.querySelector('#extensions_settings');
        if (target && !settingsEntry.isConnected) target.append(settingsEntry);
        const menu = document.querySelector('#extensionsMenu');
        if (menu && !wandEntry.isConnected) menu.append(wandEntry);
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

