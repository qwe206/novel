(() => {
    'use strict';
    const boot = () => {
        const chat = document.querySelector('#chat');
        if (!chat || document.querySelector('#nr-footer')) return;
        let enabled = false, active = null, page = 0, frame = 0;
        let turning = null;
        let activeIndex = 0;
        const versionIds = new WeakMap();
        function syncVersions(mes) {
            const context = window.SillyTavern?.getContext?.();
            const message = context?.chat?.[Number(mes.getAttribute('mesid'))];
            if (!message || message.is_user || message.is_system) {
                mes.querySelector('.nr-versions')?.remove();
                return;
            }
            const version = message.swipe_id ?? 0;
            if (versionIds.has(mes) && versionIds.get(mes) !== version && mes === active) {
                cancelTurn(); page = 0;
            }
            versionIds.set(mes, version);
            let row = mes.querySelector('.nr-versions');
            if (!row) {
                row = document.createElement('div'); row.className = 'nr-versions';
                const label = document.createElement('span'); label.className = 'nr-version-label';
                row.append(label);
                for (const [direction, caption] of [['left', '上一版本'], ['right', '下一版本 / 生成']]) {
                    const control = document.createElement('button'); control.type = 'button';
                    control.textContent = caption;
                    control.dataset.direction = direction;
                    control.addEventListener('click', event => {
                        event.stopPropagation();
                        const native = mes.querySelector('.swipe_' + direction);
                        if (!native || mes.querySelector('textarea') || !native.getClientRects().length) return;
                        cancelTurn(); page = 0;
                        native.click(); schedule();
                    });
                    row.append(control);
                }
                mes.querySelector('.mes_block')?.prepend(row);
            }
            const label = row.querySelector('.nr-version-label');
            const caption = `回复版本 ${version + 1} / ${Math.max(1, message.swipes?.length || 0)}`;
            if (label.textContent !== caption) label.textContent = caption;
            for (const control of row.querySelectorAll('button')) {
                const native = mes.querySelector('.swipe_' + control.dataset.direction);
                control.disabled = !!mes.querySelector('textarea') || !native || !native.getClientRects().length
                    || getComputedStyle(native).visibility === 'hidden'
                    || native.classList.contains('disabled')
                    || (control.dataset.direction === 'left' && version === 0);
            }
        }
        const body = document.body;
        const messages = () => [...chat.querySelectorAll('.mes[mesid]')];
        const info = document.createElement('dialog');
        info.id = 'nr-message-info';
        info.setAttribute('aria-labelledby', 'nr-info-title');
        info.innerHTML = '<header><h2 id="nr-info-title">消息信息</h2><button type="button" aria-label="关闭消息信息" class="nr-dialog-close"><span aria-hidden="true">×</span></button></header><dl><div><dt>计时</dt><dd data-timer>暂无数据</dd></div><div><dt>Token 数</dt><dd data-tokens>暂无数据</dd></div></dl><h3>思维链 <small data-state></small></h3><div class="nr-reasoning-content" tabindex="0" role="region" aria-label="思维链内容"></div>';
        body.append(info);
        let infoMessage = null, infoTimer = null;
        const write = (element, text) => { if (element.textContent !== text) element.textContent = text; };
        function refreshInfo() {
            if (!info.open || !enabled || !infoMessage?.isConnected) { info.close(); return; }
            const message = window.SillyTavern?.getContext?.()?.chat?.[Number(infoMessage.getAttribute('mesid'))];
            const timer = infoMessage.querySelector('.mes_timer');
            let timerText = timer?.textContent?.trim();
            if (!timerText && message?.gen_started && message?.gen_finished) {
                const elapsed = new Date(message.gen_finished) - new Date(message.gen_started);
                if (Number.isFinite(elapsed) && elapsed >= 0) timerText = `${(elapsed / 1000).toFixed(1)} 秒`;
            }
            write(info.querySelector('[data-timer]'), timerText || '暂无数据');
            const tokens = infoMessage.querySelector('.tokenCounterDisplay')?.textContent?.trim();
            write(info.querySelector('[data-tokens]'), tokens || (message?.extra?.token_count != null ? String(message.extra.token_count) : '暂无数据'));
            const thinking = infoMessage.dataset.reasoningState === 'thinking';
            write(info.querySelector('[data-state]'), thinking ? '正在输出…' : '');
            // Read only reasoning exposed by ST; never copy themed markup or controls.
            const nativeText = infoMessage.querySelector('.mes_reasoning')?.textContent;
            const reasoning = nativeText?.trim() || message?.extra?.reasoning || '';
            const content = info.querySelector('.nr-reasoning-content');
            const follow = content.scrollHeight - content.clientHeight - content.scrollTop < 32;
            write(content, String(reasoning || (thinking ? '等待思维链内容…' : '此回复暂无可显示的思维链。')));
            if (follow) content.scrollTop = content.scrollHeight;
        }
        info.querySelector('button').addEventListener('click', () => info.close());
        info.addEventListener('close', () => { clearInterval(infoTimer); infoTimer = null; infoMessage = null; });
        function openInfo(mes) {
            cancelTurn(); infoMessage = mes;
            if (!info.open) info.showModal();
            info.querySelector('.nr-reasoning-content').scrollTop = 0;
            refreshInfo();
            clearInterval(infoTimer);
            infoTimer = setInterval(refreshInfo, 200);
        }
        function totalChapters(list = messages()) {
            const ctxLen = window.SillyTavern?.getContext?.()?.chat?.length || 0;
            const maxFloor = list.reduce((max, el) => Math.max(max, (Number(el.getAttribute('mesid')) || 0) + 1), 0);
            return Math.max(list.length, ctxLen, maxFloor);
        }
        function formatChapterLabel(mes, list = messages()) {
            if (!mes) return '';
            return `第 ${mes.getAttribute('mesid')} 章 / 共 ${totalChapters(list)} 章`;
        }
        const directory = document.createElement('dialog');
        directory.id = 'nr-directory';
        directory.setAttribute('aria-label', '阅读目录');
        directory.innerHTML = '<header><h2>阅读目录 <small data-directory-total></small></h2><button type="button" data-close aria-label="关闭目录" class="nr-dialog-close"><span aria-hidden="true">×</span></button></header><p data-directory-summary>选择楼层，从该章第一页开始阅读。</p><button type="button" data-load-earlier>加载更早的消息</button><p data-load-status role="status"></p><nav aria-label="章节列表"></nav>';
        body.append(directory);
        directory.querySelector('[data-close]').addEventListener('click', () => directory.close());
        const directoryTotal = directory.querySelector('[data-directory-total]');
        const directorySummary = directory.querySelector('[data-directory-summary]');
        const loadEarlier = directory.querySelector('[data-load-earlier]');
        const loadStatus = directory.querySelector('[data-load-status]');
        let loadingEarlier = false, loadTimeout = null, directorySignature = '';
        const loadedSignature = () => messages().map(m => m.getAttribute('mesid')).join(',');
        function updateLoadControl() {
            const native = chat.querySelector('#show_more_messages');
            loadEarlier.disabled = loadingEarlier || !native || native.matches(':disabled,[aria-disabled="true"],.disabled');
            loadEarlier.textContent = loadingEarlier ? '正在加载…' : native ? '加载更早的消息' : '没有更早的消息可加载';
        }
        function renderDirectory() {
            const list = messages();
            const total = totalChapters(list);
            directoryTotal.textContent = total ? `共 ${total} 章` : '';
            directorySummary.textContent = !list.length
                ? '打开一段聊天后即可查看目录。'
                : list.length < total
                    ? `共 ${total} 章（当前已加载 ${list.length} 章），选择楼层从第一页开始阅读。`
                    : `共 ${total} 章，选择楼层从该章第一页开始阅读。`;
            const links = list.map(mes => {
                const entry = document.createElement('button'); entry.type = 'button';
                const heading = document.createElement('strong');
                heading.textContent = `${mes.getAttribute('mesid')} · ${mes.getAttribute('ch_name') || mes.querySelector('.name_text')?.textContent || '消息'}`;
                const excerpt = document.createElement('span');
                excerpt.textContent = (mes.querySelector('.mes_text')?.textContent || '暂无正文').replace(/\s+/g, ' ').trim().slice(0, 90);
                entry.append(heading, excerpt);
                if (mes === active && enabled) entry.setAttribute('aria-current', 'page');
                entry.addEventListener('click', () => {
                    directory.close();
                    if (!mes.isConnected) return;
                    if (!enabled) setEnabled(true);
                    body.classList.remove('nr-top-open', 'nr-bottom-open');
                    select(mes);
                });
                return entry;
            });
            directory.querySelector('nav').replaceChildren(...links);
            if (!links.length) directory.querySelector('nav').textContent = '打开一段聊天后即可查看目录。';
            directorySignature = loadedSignature();
            updateLoadControl();
        }
        function openDirectory() {
            cancelTurn();
            renderDirectory();
            if (!directory.open) directory.showModal();
            directory.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
        }
        loadEarlier.addEventListener('click', () => {
            const native = chat.querySelector('#show_more_messages');
            if (loadingEarlier || !native || loadEarlier.disabled) return;
            loadingEarlier = true;
            const before = messages().length;
            loadStatus.textContent = '正在调用 ST 加载更早的消息…';
            updateLoadControl();
            // Native click preserves ST's configured batch size and its own events.
            native.click();
            const finish = () => {
                loadingEarlier = false; clearTimeout(loadTimeout); loadTimeout = null;
                renderDirectory();
                const added = messages().length - before;
                loadStatus.textContent = added > 0 ? `已加载 ${added} 条更早的消息。` : '暂未加载到更多消息，可以稍后重试。';
                schedule();
            };
            if (messages().length !== before) finish();
            else loadTimeout = setTimeout(finish, 5000);
        });
        new MutationObserver(() => {
            if (!directory.open) return;
            const signature = loadedSignature();
            if (signature !== directorySignature) {
                const scroll = directory.scrollTop;
                if (loadingEarlier) {
                    loadingEarlier = false; clearTimeout(loadTimeout); loadTimeout = null;
                    loadStatus.textContent = '已更新已加载的楼层。';
                }
                renderDirectory(); directory.scrollTop = scroll;
            } else updateLoadControl();
        }).observe(chat, { childList: true });
        directory.addEventListener('close', () => {
            clearTimeout(loadTimeout); loadTimeout = null; loadingEarlier = false;
            loadStatus.textContent = '';
        });
        function button(id, label, action, parent = body) {
            const el = document.createElement('button');
            el.id = id; el.type = 'button'; el.textContent = label;
            el.className = 'nr-ui'; el.addEventListener('click', action);
            parent.append(el); return el;
        }
        const nativePanel = document.querySelector('#sheld');
        function measureNativePanel() {
            if (enabled || !nativePanel) return;
            const rect = nativePanel.getBoundingClientRect();
            if (!rect.width || !window.innerWidth) return;
            const widthRatio = Math.min(1, Math.max(0.25, rect.width / window.innerWidth));
            const leftRatio = Math.max(0, Math.min(1 - widthRatio, rect.left / window.innerWidth));
            body.style.setProperty('--nr-native-width-ratio', String(widthRatio));
            body.style.setProperty('--nr-native-left-ratio', String(leftRatio));
        }
        const top = button('nr-top', '', () => bar('top'));
        top.setAttribute('aria-label', '展开或收起顶部栏');
        const bottom = button('nr-bottom', '', () => bar('bottom'));
        bottom.setAttribute('aria-label', '展开底部输入栏');
        const prev = button('nr-prev', '', () => turn(-1));
        prev.setAttribute('aria-label', '上一页');
        const next = button('nr-next', '', () => turn(1));
        next.setAttribute('aria-label', '下一页');
        const composerDock = document.createElement('div');
        composerDock.id = 'nr-composer-dock';
        const footer = document.createElement('div');
        footer.id = 'nr-footer'; footer.className = 'nr-ui';
        composerDock.append(footer);
        body.append(composerDock);
        const chapters = document.createElement('span');
        footer.append(chapters);
        const counter = document.createElement('span'); footer.append(counter);
        const directoryButton = document.createElement('button');
        directoryButton.type = 'button'; directoryButton.textContent = '目录';
        directoryButton.id = 'nr-directory-button'; directoryButton.addEventListener('click', openDirectory);
        const progress = document.createElement('input');
        progress.type = 'range'; progress.id = 'nr-chapter-progress'; progress.min = '0'; progress.step = '1';
        progress.setAttribute('aria-label', '选择章节楼层');
        footer.append(directoryButton, progress);
        let seeking = false;
        progress.addEventListener('input', () => {
            seeking = true;
            const list = messages();
            const target = list[Number(progress.value)];
            if (target) {
                chapters.textContent = formatChapterLabel(target, list);
                progress.setAttribute('aria-valuetext', chapters.textContent);
            }
        });
        progress.addEventListener('change', () => {
            seeking = false; cancelTurn();
            const target = messages()[Number(progress.value)];
            if (target) select(target);
        });
        progress.addEventListener('blur', () => { seeking = false; layout(); });
        const chapterHeading = document.createElement('div');
        chapterHeading.id = 'nr-chapter-heading';
        chapterHeading.className = 'nr-ui';
        const readingHeader = document.createElement('div');
        readingHeader.id = 'nr-reading-header';
        const infoButton = document.createElement('button');
        infoButton.type = 'button'; infoButton.id = 'nr-header-info';
        infoButton.setAttribute('aria-label', '查看计时、Token 数与思维链');
        infoButton.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>';
        infoButton.addEventListener('click', event => { event.stopPropagation(); if (active) openInfo(active); });
        readingHeader.append(chapterHeading, infoButton); chat.prepend(readingHeader);
        function updateChapterHeading() {
            if (!active) { chapterHeading.textContent = ''; return; }
            const context = window.SillyTavern?.getContext?.();
            const character = context?.characters?.[context.characterId];
            const cardName = character?.name || character?.data?.name || context?.name2
                || messages().find(message => message.getAttribute('is_user') !== 'true')?.getAttribute('ch_name')
                || active.getAttribute('ch_name') || '';
            const floor = active.getAttribute('mesid');
            chapterHeading.textContent = `${floor} ${cardName}`.trim();
            chapterHeading.title = chapterHeading.textContent;
        }
        function bar(which) {
            cancelTurn();
            const open = body.classList.toggle(`nr-${which}-open`);
            if (which === 'bottom') layout();
            (which === 'top' ? top : bottom).setAttribute('aria-expanded', String(open));
            schedule();
        }
        function clearFixed(el) {
            if (!el) return;
            for (const prop of ['width', 'left', 'right', 'top', 'bottom', 'height']) {
                el.style.removeProperty(prop);
            }
        }
        function setEnabled(value) {
            cancelTurn();
            if (value) measureNativePanel();
            enabled = value; body.classList.toggle('nr-reading', value);
            body.classList.remove('nr-top-open', 'nr-bottom-open');
            if (!value && info.open) info.close();
            if (value) sync();
            else {
                clearFixed(document.querySelector('#form_sheld'));
                chat.querySelectorAll('.nr-active,.nr-tools').forEach(el => el.classList.remove('nr-active', 'nr-tools'));
                chat.querySelectorAll('.nr-viewport').forEach(wrapper => wrapper.replaceWith(...wrapper.childNodes));
                chat.querySelectorAll('.nr-versions').forEach(row => row.remove());
                chat.querySelectorAll('.nr-page-block').forEach(el => el.classList.remove('nr-page-block'));
            }
        }
        function select(el, last = false) {
            active?.classList.remove('nr-active', 'nr-tools');
            active = el; page = 0;
            active?.classList.add('nr-active');
            if (last) {
                layout();
                page = pages() - 1;
            }
            layout();
        }
        function viewport() { return active?.querySelector('.nr-viewport'); }
        function pages() {
            const v = viewport();
            return v ? Math.max(1, Math.ceil((v.scrollWidth + 39) / (v.clientWidth + 40))) : 1;
        }
        function placeFixed(el, left, topPos, width) {
            if (width != null) el.style.setProperty('width', `${width}px`, 'important');
            el.style.setProperty('left', `${left}px`, 'important');
            el.style.setProperty('right', 'auto', 'important');
            el.style.setProperty('top', `${topPos}px`, 'important');
            el.style.setProperty('bottom', 'auto', 'important');
            const actual = el.getBoundingClientRect();
            if (actual.width || actual.height) {
                const dx = actual.left - left, dy = actual.top - topPos;
                if (Math.abs(dx) > 0.5) el.style.setProperty('left', `${left - dx}px`, 'important');
                if (Math.abs(dy) > 0.5) el.style.setProperty('top', `${topPos - dy}px`, 'important');
            }
        }
        function positionControls() {
            if (!enabled) return;
            const vv = window.visualViewport;
            const viewLeft = vv?.offsetLeft || 0;
            const viewTop = vv?.offsetTop || 0;
            const viewWidth = vv?.width || innerWidth;
            const viewHeight = vv?.height || innerHeight;
            const mobile = innerWidth <= 768;
            const rawWidthRatio = Number(body.style.getPropertyValue('--nr-native-width-ratio') || 1);
            const rawLeftRatio = Number(body.style.getPropertyValue('--nr-native-left-ratio') || 0);
            const panelWidth = mobile ? viewWidth : Math.min(viewWidth, Math.max(280, viewWidth * rawWidthRatio));
            const panelLeft = mobile ? viewLeft : viewLeft + Math.max(0, Math.min(viewWidth - panelWidth, viewWidth * rawLeftRatio));
            if (!body.classList.contains('nr-top-open')) {
                const nativeHeight = Math.max(...['#top-bar', '#top-settings-holder'].map(selector =>
                    document.querySelector(selector)?.getBoundingClientRect().height || 0));
                const stripHeight = Math.max(48, Math.min(96, nativeHeight));
                body.style.setProperty('--nr-native-top-height', `${stripHeight}px`);
                top.style.setProperty('height', `${stripHeight}px`, 'important');
                placeFixed(top, viewLeft, viewTop, viewWidth);
            }
            const formSheld = document.querySelector('#form_sheld');
            body.style.setProperty('--nr-visible-bottom', `${Math.max(0, innerHeight - viewTop - viewHeight)}px`);
            if (body.classList.contains('nr-bottom-open')) {
                let formTop = viewTop + viewHeight;
                if (formSheld) {
                    formSheld.style.setProperty('width', `${panelWidth}px`, 'important');
                    const formHeight = formSheld.getBoundingClientRect().height;
                    formTop = Math.max(viewTop + 56, viewTop + viewHeight - formHeight);
                    placeFixed(formSheld, panelLeft, formTop, panelWidth);
                }
                composerDock.style.setProperty('width', `${panelWidth}px`, 'important');
                const dockHeight = composerDock.getBoundingClientRect().height;
                const dockTop = Math.max(viewTop + 8, formTop - dockHeight);
                placeFixed(composerDock, panelLeft, dockTop, panelWidth);
            } else {
                clearFixed(formSheld);
                const bottomHeight = 56;
                bottom.style.setProperty('height', `${bottomHeight}px`, 'important');
                placeFixed(bottom, panelLeft, Math.max(viewTop + 48, viewTop + viewHeight - bottomHeight), panelWidth);
            }
        }
        function layout() {
            if (!enabled) return;
            updateChapterHeading();
            const v = viewport();
            const toolsOpen = active?.classList.contains('nr-tools');
            const composer = document.querySelector('#send_form');
            const reserve = 0;
            chat.style.setProperty('--nr-composer-space', `${reserve}px`);
            const composerHeight = body.classList.contains('nr-bottom-open') && composer
                ? composer.getBoundingClientRect().height : 0;
            body.style.setProperty('--nr-composer-height', `${composerHeight}px`);
            if (v) {
                v.style.setProperty('--nr-width', `${v.clientWidth}px`);
                if (!toolsOpen) {
                    page = Math.max(0, Math.min(page, pages() - 1));
                    v.scrollLeft = page * (v.clientWidth + 40);
                }
            }
            const list = messages(), i = list.indexOf(active);
            if (i >= 0) activeIndex = i;
            progress.max = String(Math.max(0, list.length - 1));
            progress.disabled = list.length < 2 || !!active?.querySelector('textarea');
            if (!seeking) progress.value = String(Math.max(0, i));
            progress.setAttribute('aria-valuetext', formatChapterLabel(active, list) || '第 0 章');
            chapters.textContent = formatChapterLabel(active, list);
            counter.textContent = toolsOpen ? '消息操作 · 收起后继续阅读' : active ? `${page + 1} / ${pages()} 页` : '打开一段聊天开始阅读';
            prev.disabled = toolsOpen || (i <= 0 && page === 0);
            next.disabled = toolsOpen || !active || (i === list.length - 1 && page >= pages() - 1);
            positionControls();
        }
        function cancelTurn() {
            body.classList.remove('nr-curling');
            if (!turning) return;
            const current = turning; turning = null;
            current.animation?.cancel(); current.layer.remove(); current.rollback?.();
        }
        function stripIdsAndHandlers(root) {
            for (const el of [root, ...root.querySelectorAll('*')]) {
                el.removeAttribute('id');
                for (const attr of [...el.attributes]) {
                    if (attr.name.startsWith('on')) el.removeAttribute(attr.name);
                }
            }
        }
        // Browsing contexts and custom elements cannot be cloned as a painted frame.
        // Never mount a second live instance just to animate it.
        function needsLivePage(message) {
            const content = message?.querySelector('.mes_text');
            return !!content?.querySelector('iframe,video,audio,object,embed,svg')
                || [...(content?.querySelectorAll('*') || [])].some(el => el.localName.includes('-') || el.shadowRoot);
        }
        let snapshotSerial = 0;
        function copySnapshotState(original, clone, layer) {
            const sources = [original, ...original.querySelectorAll('*')];
            const copies = [clone, ...clone.querySelectorAll('*')];
            const scrolls = [];
            const rules = [];
            const serial = ++snapshotSerial;
            sources.forEach((source, i) => {
                const target = copies[i];
                // These nodes keep their place in the tree, but must not execute or
                // inject a second global stylesheet when the snapshot is mounted.
                if (source.matches('script,style,link')) {
                    target.textContent = '';
                    target.removeAttribute('href');
                    target.removeAttribute('src');
                    if (source.matches('script')) target.type = 'application/x-nr-snapshot';
                    return;
                }
                // Only decorated content needs computed styles; plain prose stays cheap.
                const content = source.closest('.mes_text');
                const decorated = source.closest('[id], [style], .nr-page-block, table, pre, canvas, input, select, textarea, details');
                if (content && decorated && content.contains(decorated)) {
                    const style = getComputedStyle(source);
                    for (const property of style) target.style.setProperty(property, style.getPropertyValue(property), 'important');
                    target.style.setProperty('animation', 'none', 'important');
                    target.style.setProperty('transition', 'none', 'important');
                    const key = `${serial}-${i}`;
                    target.dataset.nrSnapshotNode = key;
                    for (const pseudo of ['::before', '::after']) {
                        const painted = getComputedStyle(source, pseudo);
                        if (painted.content === 'none' || painted.content === 'normal') continue;
                        const declarations = document.createElement('span').style;
                        for (const property of painted) declarations.setProperty(property, painted.getPropertyValue(property), 'important');
                        declarations.setProperty('animation', 'none', 'important');
                        declarations.setProperty('transition', 'none', 'important');
                        rules.push(`[data-nr-snapshot-node="${key}"]${pseudo}{${declarations.cssText}}`);
                    }
                }
                if (source instanceof HTMLCanvasElement) {
                    try { target.getContext('2d')?.drawImage(source, 0, 0); } catch { /* Empty/unavailable drawing buffer. */ }
                }
                if (source instanceof HTMLInputElement) { target.value = source.value; target.checked = source.checked; }
                if (source instanceof HTMLTextAreaElement) target.value = source.value;
                if (source instanceof HTMLOptionElement) target.selected = source.selected;
                if (source instanceof HTMLImageElement && source.currentSrc) {
                    target.removeAttribute('srcset'); target.removeAttribute('sizes');
                    target.src = source.currentSrc; target.loading = 'eager';
                }
                if (source.scrollLeft || source.scrollTop) scrolls.push({ target, left: source.scrollLeft, top: source.scrollTop });
            });
            if (rules.length) {
                const style = document.createElement('style'); style.textContent = rules.join('\n'); layer.append(style);
            }
            return scrolls;
        }
        function paperSnapshot() {
            const source = viewport();
            if (!source || !active) return null;
            const rect = chat.getBoundingClientRect();
            if (!rect.width || !rect.height) return null;
            const layer = document.createElement('div');
            layer.className = 'nr-turn-layer'; layer.inert = true;
            layer.setAttribute('aria-hidden', 'true');
            Object.assign(layer.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
            const leaf = document.createElement('div'); leaf.className = 'nr-paper-leaf';
            const pageClone = document.createElement('div'); pageClone.className = 'nr-chat-clone';
            const headerClone = readingHeader.cloneNode(true);
            headerClone.className = 'nr-reading-header-clone';
            const headingEl = headerClone.querySelector('#nr-chapter-heading');
            if (headingEl) headingEl.className = 'nr-chapter-heading-clone';
            const infoEl = headerClone.querySelector('#nr-header-info');
            if (infoEl) infoEl.className = 'nr-header-info-clone';
            stripIdsAndHandlers(headerClone);
            const mesClone = active.cloneNode(true);
            const scrolls = copySnapshotState(active, mesClone, leaf);
            stripIdsAndHandlers(mesClone);
            pageClone.append(headerClone, mesClone);
            leaf.append(pageClone); layer.append(leaf); body.append(layer);
            const clonedViewport = mesClone.querySelector('.nr-viewport');
            const scrollLeft = source.scrollLeft;
            if (clonedViewport) clonedViewport.scrollLeft = scrollLeft;
            return { layer, leaf, clonedViewport, scrollLeft, scrolls };
        }
        // Re-parenting a node resets the scroll offset of every scroller inside it,
        // so the snapshot's page position must be restored after the final DOM is assembled.
        function restoreSnapshotScroll(...snapshots) {
            for (const snap of snapshots) {
                for (const entry of snap?.scrolls || []) {
                    entry.target.scrollLeft = entry.left; entry.target.scrollTop = entry.top;
                }
                if (snap?.clonedViewport) snap.clonedViewport.scrollLeft = snap.scrollLeft;
            }
        }
        const easeInOut = t => t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        function turn(direction, interactive = false) {
            if (!enabled || turning || active?.querySelector('textarea')) return;
            if (active?.classList.contains('nr-tools')) return;
            if (body.classList.contains('nr-top-open') || body.classList.contains('nr-bottom-open')) {
                body.classList.remove('nr-top-open', 'nr-bottom-open'); layout(); return;
            }
            const list = messages();
            const sameChapter = page + direction >= 0 && page + direction < pages();
            if (!sameChapter && !list[list.indexOf(active) + direction]) return;
            const original = { active, page };
            const mode = body.dataset.nrFlip || 'curl';
            const destination = sameChapter ? active : list[list.indexOf(active) + direction];
            const reduce = mode === 'none' || matchMedia('(prefers-reduced-motion: reduce)').matches
                || needsLivePage(active) || needsLivePage(destination);
            const before = !reduce ? paperSnapshot() : null;
            if (page + direction >= 0 && page + direction < pages()) { page += direction; layout(); }
            else {
                const target = list[list.indexOf(active) + direction];
                if (target) select(target, direction < 0);
            }
            if (reduce || !before) { before?.layer.remove(); return; }
            let paint;
            let snapshot = before;
            if (mode !== 'curl') {
                const after = paperSnapshot();
                if (!after) { before.layer.remove(); return; }
                const vertical = mode === 'vertical';
                const distance = vertical ? after.layer.clientHeight : after.layer.clientWidth;
                const move = amount => vertical ? `translate3d(0,${amount.toFixed(2)}px,0)` : `translate3d(${amount.toFixed(2)}px,0,0)`;
                if (mode === 'cover') {
                    if (direction > 0) {
                        after.layer.prepend(before.leaf);
                        after.leaf.before(before.leaf);
                        // Keep after.leaf beneath before.leaf
                        after.layer.replaceChildren(after.leaf, before.leaf);
                        before.leaf.classList.add('nr-cover-leaf');
                        paint = eased => {
                            const c = Math.max(0, Math.min(1, eased));
                            before.leaf.style.transform = move(-c * distance);
                        };
                    } else {
                        after.layer.replaceChildren(before.leaf, after.leaf);
                        after.leaf.classList.add('nr-cover-leaf');
                        paint = eased => {
                            const c = Math.max(0, Math.min(1, eased));
                            after.leaf.style.transform = move((c - 1) * distance);
                        };
                    }
                } else {
                    after.layer.replaceChildren(before.leaf, after.leaf);
                    paint = eased => {
                        const c = Math.max(0, Math.min(1, eased));
                        before.leaf.style.transform = move(-direction * c * distance);
                        after.leaf.style.transform = move(direction * (1 - c) * distance);
                    };
                }
                before.layer.remove();
                snapshot = after;
                restoreSnapshotScroll(before, after);
            } else {
                if (direction < 0) {
                    const after = paperSnapshot();
                    if (after) {
                        after.layer.prepend(before.leaf);
                        before.layer.remove();
                        snapshot = after;
                    }
                }
                const width = snapshot.layer.getBoundingClientRect().width;
                const mask = document.createElement('div'); mask.className = 'nr-curl-mask';
                snapshot.leaf.before(mask); mask.append(snapshot.leaf);
                restoreSnapshotScroll(before, snapshot);
                const fold = document.createElement('div'); fold.className = 'nr-curl-fold';
                fold.innerHTML = '<div class="nr-curl-back-shadow"></div><div class="nr-curl-flap"></div><div class="nr-curl-shadow"></div>';
                snapshot.layer.append(fold);
                const [backShadow, flap, castShadow] = fold.children;
                const maxFlap = Math.min(180, width * .32);
                paint = eased => {
                    const clamped = Math.max(0, Math.min(1, eased));
                    const x = width * (direction > 0 ? 1 - clamped : clamped);
                    const shift = x - width;
                    mask.style.transform = `translate3d(${shift.toFixed(2)}px,0,0)`;
                    snapshot.leaf.style.transform = `translate3d(${(-shift).toFixed(2)}px,0,0)`;
                    const arch = Math.sin(Math.PI * clamped);
                    fold.style.opacity = clamped <= .002 || clamped >= .998 ? '0' : '1';
                    fold.style.transform = `translate3d(${x.toFixed(2)}px,0,0)`;
                    const flapWidth = Math.max(2, Math.min(width - x, maxFlap * Math.pow(arch, .75)));
                    flap.style.transform = `scaleX(${(flapWidth / 100).toFixed(4)})`;
                    backShadow.style.transform = `translate3d(${(-flapWidth).toFixed(2)}px,0,0)`;
                    const shade = Math.min(1, arch * 1.35).toFixed(3);
                    backShadow.style.opacity = shade;
                    castShadow.style.opacity = shade;
                };
            }
            let request = 0;
            const current = { ...snapshot, animation: { cancel: () => cancelAnimationFrame(request) } };
            turning = current;
            const started = performance.now();
            const totalDuration = mode === 'curl' ? 380 : 300;
            function render(now) {
                const t = Math.min(1, (now - started) / totalDuration);
                paint(easeInOut(t));
                if (t < 1) request = requestAnimationFrame(render);
                else { current.layer.remove(); if (turning === current) turning = null; }
            }
            if (interactive) {
                current.rollback = () => {
                    if (original.active?.isConnected) { select(original.active); page = original.page; layout(); }
                };
                current.dragTo = paint;
                current.finish = (from, commit) => {
                    const targetVal = commit ? 1 : 0;
                    const duration = Math.max(140, Math.round(150 + 190 * Math.abs(targetVal - from)));
                    const begin = performance.now();
                    const animate = now => {
                        const t = Math.min(1, (now - begin) / duration);
                        paint(from + (targetVal - from) * (1 - Math.pow(1 - t, 2.4)));
                        if (t < 1) request = requestAnimationFrame(animate);
                        else {
                            body.classList.remove('nr-curling');
                            if (!commit) current.rollback();
                            current.rollback = null;
                            current.layer.remove();
                            if (turning === current) turning = null;
                        }
                    };
                    request = requestAnimationFrame(animate);
                };
                paint(0);
            } else render(started);
        }
        let drag = null, suppressTapUntil = 0;
        for (const type of ['touchstart', 'touchend']) {
            chat.addEventListener(type, event => {
                if (enabled && !active?.classList.contains('nr-tools')
                    && !event.target.closest('button,a,input,textarea,select,summary')) {
                    event.stopPropagation();
                }
            }, { passive: true });
        }
        chat.addEventListener('touchmove', event => {
            if (!enabled || active?.classList.contains('nr-tools')) return;
            event.stopPropagation();
            if (drag?.direction && event.cancelable) event.preventDefault();
        }, { passive: false });
        chat.addEventListener('pointerdown', event => {
            if (!enabled || turning || !event.isPrimary
                || (event.pointerType === 'mouse' && event.button !== 0)
                || active?.classList.contains('nr-tools')
                || body.classList.contains('nr-top-open') || body.classList.contains('nr-bottom-open')
                || event.target.closest('button,a,input,textarea,select,summary,iframe,[contenteditable="true"]')) return;
            const rect = chat.getBoundingClientRect();
            if (!rect.width || !rect.height) return;
            const now = performance.now();
            const reduce = (body.dataset.nrFlip || 'curl') === 'none' || matchMedia('(prefers-reduced-motion: reduce)').matches;
            drag = { id: event.pointerId, x: event.clientX, y: event.clientY, lastX: event.clientX, lastTime: now, velocity: 0, width: Math.max(200, rect.width * .82), value: 0, reduce };
        });
        chat.addEventListener('pointermove', event => {
            if (!drag || drag.id !== event.pointerId) return;
            const dx = event.clientX - drag.x;
            const dy = event.clientY - drag.y;
            if (!drag.direction) {
                if (Math.abs(dy) > Math.abs(dx) * 1.8 && Math.abs(dy) > 22) { drag = null; return; }
                if (Math.abs(dx) < 8) return;
                drag.direction = dx < 0 ? 1 : -1;
                window.getSelection()?.removeAllRanges();
                body.classList.add('nr-curling');
                if (!drag.reduce) {
                    turn(drag.direction, true);
                    if (!turning?.dragTo) { body.classList.remove('nr-curling'); drag = null; return; }
                }
                try { chat.setPointerCapture(event.pointerId); } catch {}
            }
            const now = performance.now();
            const dt = now - drag.lastTime;
            if (dt > 4) {
                drag.velocity = -(event.clientX - drag.lastX) * drag.direction / dt;
                drag.lastX = event.clientX;
                drag.lastTime = now;
            }
            drag.value = Math.max(0, Math.min(1, -dx * drag.direction / drag.width));
            turning?.dragTo?.(drag.value);
            if (event.cancelable) event.preventDefault();
        });
        function finishDrag(event) {
            if (!drag || drag.id !== event.pointerId) return;
            if (drag.direction) {
                suppressTapUntil = performance.now() + 80;
                const flick = performance.now() - drag.lastTime < 90 && drag.velocity >= .3 && drag.value >= .04;
                const commit = event.type === 'pointerup' && (drag.value >= .18 || flick);
                if (drag.reduce) {
                    body.classList.remove('nr-curling');
                    if (commit) turn(drag.direction, false);
                } else {
                    turning?.finish?.(drag.value, commit);
                }
            } else {
                body.classList.remove('nr-curling');
            }
            drag = null;
        }
        chat.addEventListener('pointerup', finishDrag);
        chat.addEventListener('pointercancel', finishDrag);

        function sync() {
            frame = 0;
            if (!enabled) return;
            if (!readingHeader.isConnected || readingHeader.parentElement !== chat) chat.prepend(readingHeader);
            const list = messages();
            for (const mes of list) {
                syncVersions(mes);
                const text = mes.querySelector('.mes_text');
                if (text && !text.parentElement.classList.contains('nr-viewport')) {
                    const v = document.createElement('div'); v.className = 'nr-viewport';
                    text.before(v); v.append(text);
                }
                // Let styled text containers fragment into columns instead of clipping a tall flex/grid box.
                for (const block of text?.querySelectorAll('div,section,article,blockquote,pre,table,details') || []) {
                    block.classList.add('nr-page-block');
                }
            }

            if (!list.includes(active)) {
                cancelTurn();
                select(list[Math.min(activeIndex, list.length - 1)] || null);
            }
            else { active.classList.add('nr-active'); layout(); }
        }
        const schedule = () => { if (enabled && !frame) frame = requestAnimationFrame(sync); };
        if (nativePanel) new ResizeObserver(measureNativePanel).observe(nativePanel);
        new ResizeObserver(schedule).observe(composerDock);
        new MutationObserver(schedule).observe(body, { attributes: true, attributeFilter: ['class'] });
        const context = window.SillyTavern?.getContext?.();
        for (const name of ['MESSAGE_SWIPED', 'MESSAGE_UPDATED', 'MESSAGE_DELETED', 'GENERATION_ENDED', 'CHAT_CHANGED']) {
            const event = context?.eventTypes?.[name];
            if (event) context.eventSource?.on(event, (messageId) => {
                if (name === 'CHAT_CHANGED') {
                    if (info.open) info.close();
                    if (directory.open) directory.close();
                    cancelTurn(); active?.classList.remove('nr-active', 'nr-tools');
                    active = null; activeIndex = 0; page = 0;
                    body.classList.remove('nr-top-open', 'nr-bottom-open');
                } else if ((name === 'MESSAGE_SWIPED' || name === 'MESSAGE_UPDATED')
                    && Number(active?.getAttribute('mesid')) === Number(messageId)) {
                    cancelTurn(); page = 0;
                }
                schedule();
            });
        }
        new MutationObserver(schedule).observe(chat, { childList: true, subtree: true, characterData: true });
        new ResizeObserver(schedule).observe(chat);
        const formSheld = document.querySelector('#form_sheld');
        if (formSheld) new ResizeObserver(schedule).observe(formSheld);
        const composer = document.querySelector('#send_form');
        if (composer) new ResizeObserver(schedule).observe(composer);
        window.visualViewport?.addEventListener('scroll', positionControls);
        // Keyboard handling: freeze the reading box while an input is focused so the
        // soft keyboard opening/closing never re-paginates the text underneath.
        let baseHeight = 0, baseWidth = 0, kbLocked = false, kbTimer = null, kbTries = 0;
        const currentHeight = () => Math.max(window.innerHeight, window.visualViewport?.height || 0);
        const isEditable = el => !!el?.matches?.('input,textarea,select,[contenteditable="true"]')
            && !el.closest('#nr-settings,#nr-directory,#nr-message-info');
        function measureBase() {
            if (kbLocked) return;
            baseHeight = currentHeight(); baseWidth = window.innerWidth;
        }
        function lockKeyboard() {
            if (!enabled) return;
            clearTimeout(kbTimer); kbTimer = null; kbTries = 0;
            if (!kbLocked) {
                if (!baseHeight || window.innerWidth !== baseWidth) measureBase();
                body.style.setProperty('--nr-locked-height', `${baseHeight}px`);
                body.classList.add('nr-kb-lock');
                kbLocked = true;
            }
        }
        function unlockKeyboard() {
            clearTimeout(kbTimer); kbTimer = null;
            if (!kbLocked) return;
            kbLocked = false;
            body.classList.remove('nr-kb-lock');
            measureBase();
            schedule();
        }
        function tryUnlockKeyboard() {
            kbTimer = null;
            if (!kbLocked || isEditable(document.activeElement)) return;
            const restored = window.innerWidth !== baseWidth || currentHeight() >= baseHeight - 80 || ++kbTries > 12;
            if (restored) unlockKeyboard();
            else kbTimer = setTimeout(tryUnlockKeyboard, 150);
        }
        document.addEventListener('focusin', event => { if (isEditable(event.target)) lockKeyboard(); });
        document.addEventListener('focusout', () => {
            if (!kbLocked) return;
            clearTimeout(kbTimer); kbTries = 0;
            kbTimer = setTimeout(tryUnlockKeyboard, 250);
        });
        const onViewportResize = () => {
            if (kbLocked) {
                positionControls();
                if (!isEditable(document.activeElement) && (window.innerWidth !== baseWidth || currentHeight() >= baseHeight - 80)) unlockKeyboard();
                return;
            }
            measureBase(); cancelTurn(); schedule();
        };
        window.visualViewport?.addEventListener('resize', onViewportResize);
        window.addEventListener('resize', onViewportResize);
        measureBase();
        chat.addEventListener('load', schedule, true);
        document.fonts?.ready.then(schedule);
        document.addEventListener('keydown', event => {
            if (document.querySelector('#nr-settings[open], #nr-directory[open], #nr-message-info[open]')) return;
            if (!enabled || event.target.closest('input,textarea,select,[contenteditable="true"],dialog,.popup') || event.ctrlKey || event.altKey || event.metaKey) return;
            if (event.key === 'Escape') { setEnabled(false); return; }
            if (body.classList.contains('nr-top-open') || body.classList.contains('nr-bottom-open')) return;
            if (['ArrowLeft', 'ArrowRight'].includes(event.key)) {
                event.preventDefault(); turn(event.key === 'ArrowLeft' ? -1 : 1);
            }
        });
        chat.addEventListener('click', event => {
            if (performance.now() < suppressTapUntil || event.target.closest('#nr-reading-header') || event.clientY < readingHeader.getBoundingClientRect().bottom) return;
            if (!enabled || active?.classList.contains('nr-tools') || event.target.closest('#show_more_messages,a,button,input,textarea,summary,select,video,audio,iframe,[contenteditable="true"]') || window.getSelection()?.toString()) return;
            const barsOpen = body.classList.contains('nr-top-open') || body.classList.contains('nr-bottom-open');
            body.classList.remove('nr-top-open', 'nr-bottom-open');
            top.setAttribute('aria-expanded', 'false');
            bottom.setAttribute('aria-expanded', 'false');
            schedule();
            if (barsOpen) return;
            const rect = chat.getBoundingClientRect();
            const vertical = (event.clientY - rect.top) / rect.height;
            if (vertical > .88) { bar('bottom'); return; }
            const fraction = (event.clientX - rect.left) / rect.width;
            if (fraction < .35) turn(-1);
            else if (fraction > .65) turn(1);
        });
        import('./settings.js').then(module => module.initializeSettings({
            refresh: () => { cancelTurn(); schedule(); },
            setReading: setEnabled,
            isReading: () => enabled,
            chat,
        })).catch(error => {
            console.error('[Novel Reader] 阅读设置加载失败', error);
        });
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
    else boot();
})();

