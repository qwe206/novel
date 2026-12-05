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
        const directory = document.createElement('dialog');
        directory.id = 'nr-directory';
        directory.setAttribute('aria-label', '阅读目录');
        directory.innerHTML = '<header><h2>阅读目录</h2><button type="button" data-close>关闭</button></header><p>选择楼层，从该章第一页开始阅读。这里列出当前已加载的消息。</p><nav aria-label="章节列表"></nav>';
        body.append(directory);
        directory.querySelector('[data-close]').addEventListener('click', () => directory.close());
        function openDirectory() {
            cancelTurn();
            const list = messages();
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
            if (!directory.open) directory.showModal();
            directory.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
        }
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
            if (!rect.width) return;
            body.style.setProperty('--nr-native-width-ratio', String(rect.width / window.innerWidth));
            body.style.setProperty('--nr-native-left-ratio', String(rect.left / window.innerWidth));
        }
        const top = button('nr-top', '⌄', () => bar('top'));
        top.setAttribute('aria-label', '展开或收起顶部栏');
        const bottom = button('nr-bottom', '写下后续 · ⌃', () => bar('bottom'));
        const prev = button('nr-prev', '', () => turn(-1));
        prev.setAttribute('aria-label', '上一页');
        const next = button('nr-next', '', () => turn(1));
        next.setAttribute('aria-label', '下一页');
        const footer = document.createElement('div');
        footer.id = 'nr-footer'; footer.className = 'nr-ui'; body.append(footer);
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
            const target = messages()[Number(progress.value)];
            if (target) {
                chapters.textContent = `第 ${target.getAttribute('mesid')} 章`;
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
        body.append(chapterHeading);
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
            (which === 'top' ? top : bottom).setAttribute('aria-expanded', String(open));
            schedule();
        }
        function setEnabled(value) {
            cancelTurn();
            if (value) measureNativePanel();
            enabled = value; body.classList.toggle('nr-reading', value);
            body.classList.remove('nr-top-open', 'nr-bottom-open');
            if (value) sync();
            else {
                chat.querySelectorAll('.nr-active,.nr-tools').forEach(el => el.classList.remove('nr-active', 'nr-tools'));
                chat.querySelectorAll('.nr-viewport').forEach(wrapper => wrapper.replaceWith(...wrapper.childNodes));
                chat.querySelectorAll('.nr-versions').forEach(row => row.remove());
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
            progress.setAttribute('aria-valuetext', `第 ${active?.getAttribute('mesid') || 0} 章`);
            chapters.textContent = active ? `第 ${active.getAttribute('mesid')} 章` : '';
            counter.textContent = toolsOpen ? '消息操作 · 收起后继续阅读' : active ? `${page + 1} / ${pages()} 页` : '打开一段聊天开始阅读';
            prev.disabled = toolsOpen || (i <= 0 && page === 0);
            next.disabled = toolsOpen || !active || (i === list.length - 1 && page >= pages() - 1);
        }
        function cancelTurn() {
            if (!turning) return;
            const current = turning; turning = null;
            current.animation?.cancel(); current.layer.remove();
        }
        function paperSnapshot() {
            const source = viewport();
            if (!source) return null;
            const rect = source.getBoundingClientRect();
            if (!rect.width || !rect.height) return null;
            const layer = document.createElement('div');
            layer.className = 'nr-turn-layer'; layer.inert = true;
            layer.setAttribute('aria-hidden', 'true');
            Object.assign(layer.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
            const leaf = document.createElement('div'); leaf.className = 'nr-paper-leaf';
            const copy = source.cloneNode(true);
            // Freeze the actual rendered typography, including user theme overrides.
            const originals = [source, ...source.querySelectorAll('*')];
            const copies = [copy, ...copy.querySelectorAll('*')];
            originals.forEach((original, index) => {
                const clone = copies[index], computed = getComputedStyle(original);
                clone.removeAttribute('id');
                for (const attribute of [...clone.attributes]) {
                    if (attribute.name.startsWith('on')) clone.removeAttribute(attribute.name);
                }
                for (const property of ['display', 'box-sizing', 'width', 'height', 'margin', 'padding', 'font-family', 'font-size', 'font-weight', 'font-style', 'line-height', 'letter-spacing', 'color', 'background-color', 'text-align', 'text-indent', 'text-decoration', 'white-space', 'overflow-wrap', 'word-break', 'column-width', 'column-gap', 'column-fill', 'break-inside', 'border', 'list-style-type']) {
                    clone.style.setProperty(property, computed.getPropertyValue(property), 'important');
                }
            });
            copy.querySelectorAll('script,iframe,video,audio,object,embed').forEach(el => el.remove());
            copy.style.setProperty('overflow', 'hidden', 'important');
            leaf.append(copy); layer.append(leaf); body.append(layer);
            copy.scrollLeft = source.scrollLeft;
            return { layer, leaf };
        }
        function turn(direction) {
            if (!enabled || turning || active?.querySelector('textarea')) return;
            if (active?.classList.contains('nr-tools')) return;
            if (body.classList.contains('nr-top-open') || body.classList.contains('nr-bottom-open')) {
                body.classList.remove('nr-top-open', 'nr-bottom-open'); layout(); return;
            }
            const list = messages();
            const sameChapter = page + direction >= 0 && page + direction < pages();
            if (!sameChapter && !list[list.indexOf(active) + direction]) return;
            const mode = body.dataset.nrFlip || 'curl';
            const reduce = mode === 'none' || matchMedia('(prefers-reduced-motion: reduce)').matches;
            const before = !reduce && (direction > 0 || mode === 'slide' || mode === 'vertical') ? paperSnapshot() : null;
            if (page + direction >= 0 && page + direction < pages()) { page += direction; layout(); }
            else {
                const target = list[list.indexOf(active) + direction];
                if (target) select(target, direction < 0);
            }
            const snapshot = before || (!reduce ? paperSnapshot() : null);
            if (!snapshot) return;
            if (mode !== 'curl') {
                const vertical = mode === 'vertical';
                const distance = vertical ? snapshot.layer.clientHeight : snapshot.layer.clientWidth;
                const transform = amount => vertical ? `translate3d(0,${amount}px,0)` : `translate3d(${amount}px,0,0)`;
                const frames = mode === 'cover' && direction < 0
                    ? [{ transform: transform(-distance) }, { transform: transform(0) }]
                    : [{ transform: transform(0) }, { transform: transform(-direction * distance) }];
                const timing = { duration: 300, easing: 'cubic-bezier(.22,1,.36,1)', fill: 'both' };
                const animations = [snapshot.leaf.animate(frames, timing)];
                if (mode === 'slide' || vertical) animations.push(viewport().animate([
                    { transform: transform(direction * distance) }, { transform: transform(0) },
                ], timing));
                const current = { ...snapshot, animation: { cancel: () => animations.forEach(animation => animation.cancel()) } };
                turning = current;
                Promise.all(animations.map(animation => animation.finished)).catch(() => {}).finally(() => {
                    animations.forEach(animation => animation.cancel());
                    current.layer.remove(); if (turning === current) turning = null;
                });
                return;
            }
            const width = snapshot.layer.getBoundingClientRect().width;
            const mask = document.createElement('div'); mask.className = 'nr-curl-mask';
            snapshot.leaf.before(mask); mask.append(snapshot.leaf);
            const fold = document.createElement('div'); fold.className = 'nr-curl-fold';
            fold.innerHTML = '<div class="nr-curl-flap"></div><div class="nr-curl-shadow"></div>';
            snapshot.layer.append(fold);
            const flap = fold.firstElementChild;
            let request = 0;
            const current = { ...snapshot, animation: { cancel: () => cancelAnimationFrame(request) } };
            turning = current;
            const started = performance.now();
            function render(now) {
                const t = Math.min(1, (now - started) / 340);
                const eased = 1 - Math.pow(1 - t, 3);
                const x = Math.round(width * (direction > 0 ? 1 - eased : eased));
                const shift = x - width;
                mask.style.transform = 'translate3d(' + shift + 'px,0,0)';
                snapshot.leaf.style.transform = 'translate3d(' + (-shift) + 'px,0,0)';
                const progress = 1 - x / width;
                fold.style.opacity = progress <= .004 || progress >= .996 ? '0' : '1';
                fold.style.transform = 'translate3d(' + x + 'px,0,0)';
                const flapWidth = Math.min(width - x, Math.max(20, (width - x) * .36 + 14));
                flap.style.transform = 'scaleX(' + flapWidth / 100 + ')';
                if (t < 1) request = requestAnimationFrame(render);
                else { current.layer.remove(); if (turning === current) turning = null; }
            }
            render(started);
        }
        function sync() {
            frame = 0;
            if (!enabled) return;
            const list = messages();
            for (const mes of list) {
                syncVersions(mes);
                const text = mes.querySelector('.mes_text');
                if (text && !text.parentElement.classList.contains('nr-viewport')) {
                    const v = document.createElement('div'); v.className = 'nr-viewport';
                    text.before(v); v.append(text);
                }
                if (!mes.querySelector('.nr-tools-toggle')) {
                    const b = document.createElement('button'); b.type = 'button';
                    b.className = 'nr-tools-toggle'; b.textContent = '···';
                    b.setAttribute('aria-label', '回到原生界面查看本章信息与编辑');
                    b.title = '回到原生界面查看信息与编辑';
                    b.addEventListener('click', event => {
                        event.stopPropagation();
                        active = mes;
                        activeIndex = messages().indexOf(mes);
                        setEnabled(false);
                        // Let the native theme render its own message controls without reader CSS.
                        requestAnimationFrame(() => {
                            if (!mes.isConnected) return;
                            mes.scrollIntoView({ block: 'start', behavior: 'instant' });
                        });
                    });
                    mes.prepend(b);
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
        const context = window.SillyTavern?.getContext?.();
        for (const name of ['MESSAGE_SWIPED', 'MESSAGE_UPDATED', 'MESSAGE_DELETED', 'GENERATION_ENDED', 'CHAT_CHANGED']) {
            const event = context?.eventTypes?.[name];
            if (event) context.eventSource?.on(event, (messageId) => {
                if (name === 'CHAT_CHANGED') {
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
        const composer = document.querySelector('#send_form');
        if (composer) new ResizeObserver(schedule).observe(composer);
        window.addEventListener('resize', () => { cancelTurn(); schedule(); });
        chat.addEventListener('load', schedule, true);
        document.fonts?.ready.then(schedule);
        document.addEventListener('keydown', event => {
            if (document.querySelector('#nr-settings[open], #nr-directory[open]')) return;
            if (!enabled || event.target.closest('input,textarea,select,[contenteditable="true"],dialog,.popup') || event.ctrlKey || event.altKey || event.metaKey) return;
            if (event.key === 'Escape') { setEnabled(false); return; }
            if (body.classList.contains('nr-top-open') || body.classList.contains('nr-bottom-open')) return;
            if (['ArrowLeft', 'ArrowRight'].includes(event.key)) {
                event.preventDefault(); turn(event.key === 'ArrowLeft' ? -1 : 1);
            }
        });
        chat.addEventListener('click', event => {
            if (!enabled || active?.classList.contains('nr-tools') || event.target.closest('a,button,input,textarea,summary,select,video,audio,iframe,[contenteditable="true"]') || window.getSelection()?.toString()) return;
            const barsOpen = body.classList.contains('nr-top-open') || body.classList.contains('nr-bottom-open');
            body.classList.remove('nr-top-open', 'nr-bottom-open');
            top.setAttribute('aria-expanded', 'false');
            bottom.setAttribute('aria-expanded', 'false');
            schedule();
            if (barsOpen) return;
            const rect = chat.getBoundingClientRect();
            const vertical = (event.clientY - rect.top) / rect.height;
            if (vertical < .12) { bar('top'); return; }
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

