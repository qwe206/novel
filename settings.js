const KEY = 'novel-reader-appearance-v1';
const DEFAULTS = {
    paper: '#f3eddf', ink: '#39362f', hideEntry: false, hideFloat: false,
    fontSize: 18, lineHeight: 1.9, paragraphGap: .95,
    sideSpace: 28, topSpace: 24, bottomSpace: 24, flipMode: 'curl',
};
const SPACING = [
    ['fontSize', '字号', 12, 36, 1, 'px'],
    ['sideSpace', '左右边距', 12, 80, 2, 'px'],
    ['topSpace', '上边距', 4, 160, 2, 'px'],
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
    delete settings.fontUrl;
    document.body.style.removeProperty('--nr-font');
    let database;
    let backgrounds = [];
    let assetsReady = false;
    let busy = false;
    const dialog = document.createElement('dialog');
    dialog.id = 'nr-settings';
    dialog.setAttribute('aria-labelledby', 'nr-settings-title');
    dialog.innerHTML = `
        <div class="nr-settings-head"><h2 id="nr-settings-title">阅读设置</h2><button type="button" data-action="close" aria-label="关闭设置" class="nr-dialog-close"><span aria-hidden="true">×</span></button></div>
        <div class="nr-size-row"><span>字号</span><button type="button" data-size="-1" aria-label="减小字号">A−</button><output id="nr-font-size-value"></output><button type="button" data-size="1" aria-label="增大字号">A＋</button></div>
        <fieldset class="nr-setting-group"><legend>阅读配色</legend><div class="nr-palette-list">${PALETTES.map(([name, paper, ink], index) => `<button type="button" data-palette="${index}" style="--swatch-paper:${paper};--swatch-ink:${ink}" aria-pressed="false">${name}</button>`).join('')}</div></fieldset>
        <div class="nr-color-fields"><label>纸张颜色<input type="color" name="paper"></label><label>文字颜色<input type="color" name="ink"></label></div>
        <fieldset class="nr-setting-group"><legend>翻页方式</legend><div class="nr-flip-list">${[['curl','仿真'],['cover','覆盖'],['slide','平移'],['vertical','上下'],['none','无动画']].map(([mode,label]) => `<button type="button" data-flip="${mode}" aria-pressed="false">${label}</button>`).join('')}</div></fieldset>
        <details class="nr-spacing"><summary>间距与排版</summary>${SPACING.map(([name,label,min,max,step,unit]) => `<label>${label}<span class="nr-range-row"><input type="range" name="${name}" min="${min}" max="${max}" step="${step}"><output data-value="${name}"></output></span></label>`).join('')}<button type="button" data-action="reset-spacing">恢复默认排版</button></details>
        <fieldset class="nr-setting-group"><legend>背景预览 · <span id="nr-background-count">0 / 6</span></legend><div class="nr-background-list"></div><p class="nr-background-empty">导入喜欢的图片，最多保存六张。</p><div class="nr-background-actions"><button type="button" data-action="import-background">导入背景图片</button><button type="button" data-action="clear-background">移除选中图片</button></div></fieldset>
        <input type="file" name="background" accept="image/png,image/jpeg,image/webp,image/avif" hidden>

        <label class="nr-float-option"><input type="checkbox" name="hideFloat">隐藏悬浮球</label>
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
        field('hideFloat').checked = !!settings.hideFloat;
        floating.hidden = !!settings.hideFloat;
        positionFloat();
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

        dialog.querySelector('[data-action="reading"]').textContent = isReading() ? '退出阅读' : '进入阅读';
        dialog.showModal();
    }
    const floating = document.createElement('button');
    floating.id = 'nr-floating-settings'; floating.type = 'button';
    floating.setAttribute('aria-label', '打开阅读设置');
    floating.title = '阅读设置 · 可拖动';
    floating.innerHTML = '<span class="fa-solid fa-book-open" aria-hidden="true"></span>';
    document.body.append(floating);
    function floatBounds() {
        const panel = document.querySelector('#sheld');
        const rect = panel?.getBoundingClientRect();
        let left = rect?.left || 0, right = rect?.right || innerWidth;
        if (isReading()) {
            const style = document.body.style;
            left = innerWidth * Number(style.getPropertyValue('--nr-native-left-ratio') || 0);
            right = left + innerWidth * Number(style.getPropertyValue('--nr-native-width-ratio') || 1);
        }
        const viewport = window.visualViewport;
        const minX = Math.max(left, viewport?.offsetLeft || 0) + 8;
        const maxX = Math.max(minX, Math.min(right, (viewport?.offsetLeft || 0) + (viewport?.width || innerWidth)) - 52);
        const minY = (viewport?.offsetTop || 0) + 8;
        const maxY = Math.max(minY, minY + (viewport?.height || innerHeight) - 60);
        return { minX, maxX, minY, maxY };
    }
    function positionFloat() {
        const b = floatBounds();
        const x = Number.isFinite(settings.floatX) ? Math.max(0, Math.min(1, settings.floatX)) : 1;
        const y = Number.isFinite(settings.floatY) ? Math.max(0, Math.min(1, settings.floatY)) : .65;
        floating.style.left = `${b.minX + (b.maxX - b.minX) * x}px`;
        floating.style.top = `${b.minY + (b.maxY - b.minY) * y}px`;
    }
    let drag = null, moved = false;
    floating.addEventListener('pointerdown', event => {
        if (!event.isPrimary || event.button !== 0) return;
        moved = false;
        const rect = floating.getBoundingClientRect();
        drag = { id: event.pointerId, x: event.clientX, y: event.clientY, left: rect.left, top: rect.top };
        floating.setPointerCapture(event.pointerId);
    });
    floating.addEventListener('pointermove', event => {
        if (!drag || drag.id !== event.pointerId) return;
        const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
        if (Math.hypot(dx, dy) > 6) moved = true;
        if (!moved) return;
        const b = floatBounds();
        settings.floatX = Math.max(0, Math.min(1, (drag.left + dx - b.minX) / Math.max(1, b.maxX - b.minX)));
        settings.floatY = Math.max(0, Math.min(1, (drag.top + dy - b.minY) / Math.max(1, b.maxY - b.minY)));
        positionFloat();
    });
    for (const eventName of ['pointerup', 'pointercancel', 'lostpointercapture']) floating.addEventListener(eventName, () => {
        if (drag && moved) save();
        drag = null;
    });
    floating.addEventListener('click', event => {
        if (moved && event.detail !== 0) { moved = false; return; }
        open();
    });
    field('hideFloat').addEventListener('change', () => {
        settings.hideFloat = field('hideFloat').checked; save(); apply();
    });
    window.addEventListener('resize', positionFloat);
    window.visualViewport?.addEventListener('resize', positionFloat);
    window.visualViewport?.addEventListener('scroll', positionFloat);
    const panel = document.querySelector('#sheld');
    if (panel) new ResizeObserver(positionFloat).observe(panel);
    new MutationObserver(positionFloat).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    for (const name of ['paper', 'ink']) {
        field(name).addEventListener('input', () => {
            settings[name] = name === 'hideEntry' ? field(name).checked : field(name).value;
            save(); apply(); applyBackground();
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
    function renderBackgrounds() {
        const list = dialog.querySelector('.nr-background-list');
        list.replaceChildren(...backgrounds.map((item, index) => {
            const button = document.createElement('button');
            button.type = 'button'; button.className = 'nr-background-thumb';
            button.dataset.background = item.id;
            button.style.backgroundImage = `url("${item.url}")`;
            button.setAttribute('aria-pressed', String(settings.backgroundEnabled && settings.backgroundId === item.id));
            button.setAttribute('aria-label', `背景图片 ${index + 1}：${item.name}`);
            const label = document.createElement('small'); label.textContent = `图片 ${index + 1}`;
            button.append(label); return button;
        }));
        dialog.querySelector('#nr-background-count').textContent = `${backgrounds.length} / 6`;
        dialog.querySelector('.nr-background-empty').hidden = backgrounds.length > 0;
        dialog.querySelector('[data-action="import-background"]').disabled = !assetsReady || busy || backgrounds.length >= 6;
        dialog.querySelector('[data-action="clear-background"]').disabled = !assetsReady || busy || !backgrounds.some(x => x.id === settings.backgroundId);
    }
    function applyBackground() {
        const selected = backgrounds.find(x => x.id === settings.backgroundId);
        if (selected && settings.backgroundEnabled) document.body.style.setProperty('--nr-background-image', `url("${selected.url}")`);
        else document.body.style.removeProperty('--nr-background-image');
        renderBackgrounds();
    }
    async function prepareImage(item) {
        const url = URL.createObjectURL(item.blob);
        const probe = new Image(); probe.src = url;
        try { await probe.decode(); } catch { URL.revokeObjectURL(url); throw new Error('图片无法读取'); }
        return { ...item, url };
    }
    const persistImages = list => asset('put', 'backgrounds', list.map(({ id, name, blob }) => ({ id, name, blob })));
    async function run(action) {
        if (busy) return;
        busy = true; renderBackgrounds(); status('正在处理…');
        try { await action(); status('已应用并保存到当前浏览器。'); }
        catch (error) { status(`未能完成：${error.message || '请检查图片文件。'}`); }
        finally { busy = false; renderBackgrounds(); }
    }
    field('background').addEventListener('change', () => run(async () => {
        const file = field('background').files[0];
        if (!file) return;
        if (backgrounds.length >= 6) throw new Error('最多保存六张，请先移除一张图片');
        if (file.size > 15 * 1024 * 1024) throw new Error('请选择 15MB 以内的图片');
        const item = await prepareImage({ id: crypto.randomUUID(), name: file.name, blob: file });
        try { await persistImages([...backgrounds, item]); } catch (error) { URL.revokeObjectURL(item.url); throw error; }
        backgrounds.push(item); settings.backgroundId = item.id;
        settings.backgroundEnabled = true; save(); applyBackground();
    }));
    dialog.addEventListener('click', event => {
        const preset = event.target.closest('[data-palette],[data-flip],[data-size]');
        if (preset) {
            if (preset.dataset.palette !== undefined) {
                const [, paper, ink] = PALETTES[Number(preset.dataset.palette)];
                settings.paper = paper; settings.ink = ink;
                document.body.style.removeProperty('--nr-background-image');
                settings.backgroundEnabled = false;
                field('paper').value = paper; field('ink').value = ink;
            } else if (preset.dataset.flip) settings.flipMode = preset.dataset.flip;
            else settings.fontSize = Math.min(36, Math.max(12, settings.fontSize + Number(preset.dataset.size)));
            save(); apply(); applyBackground();
        }
        const action = event.target.closest('[data-action]')?.dataset.action;
        if (action === 'import-background') { field('background').value = ''; field('background').click(); }
        const selected = event.target.closest('[data-background]');
        if (selected && !busy) {
            settings.backgroundId = selected.dataset.background;
            settings.backgroundEnabled = true; save(); applyBackground();
        }
        if (action === 'reset-spacing') {
            for (const [name] of SPACING) settings[name] = DEFAULTS[name];
            save(); apply(); applyBackground();
        }
        if (action === 'close') dialog.close();
        if (action === 'reading') { dialog.close(); setReading(!isReading()); }
        if (action === 'clear-background') run(async () => {
            const removed = backgrounds.find(x => x.id === settings.backgroundId);
            const remaining = backgrounds.filter(x => x !== removed);
            await persistImages(remaining);
            backgrounds = remaining;
            if (removed) URL.revokeObjectURL(removed.url);
            settings.backgroundId = remaining[0]?.id || null;
            settings.backgroundEnabled = remaining.length > 0; save(); applyBackground();
        });
    });
    const settingsContainer = document.createElement('div');
    settingsContainer.id = 'nr-extension-container';
    const settingsEntry = document.createElement('button');
    settingsEntry.id = 'nr-extension-button';
    settingsEntry.type = 'button';
    settingsEntry.className = 'menu_button';
    settingsEntry.innerHTML = '<span class="fa-solid fa-book-open" aria-hidden="true"></span><span>小说阅读设置</span>';
    settingsEntry.addEventListener('click', open);
    settingsContainer.append(settingsEntry);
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
        if (target && !settingsContainer.isConnected) target.append(settingsContainer);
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
    apply(); renderBackgrounds();
    // Make controls available even when persistent storage is unavailable.
    try {
        database = await new Promise((resolve, reject) => {
            const request = indexedDB.open('novel-reader-assets', 1);
            request.onupgradeneeded = () => request.result.createObjectStore('assets');
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
        let saved = await asset('get', 'backgrounds');
        if (!saved) {
            const legacy = await asset('get', 'background');
            saved = legacy ? [{ id: crypto.randomUUID(), name: '原有背景', blob: legacy }] : [];
            await persistImages(saved);
            if (legacy) { settings.backgroundId = saved[0].id; save(); await asset('delete', 'background'); }
        }
        for (const item of saved.slice(0, 6)) backgrounds.push(await prepareImage(item));
        assetsReady = true; applyBackground();
        await asset('delete', 'font');
    } catch (error) { status(`已使用默认素材：${error.message}`); }
    return { open };
}

