(() => {
    'use strict';
    const boot = () => {
        const chat = document.querySelector('#chat');
        if (!chat || document.querySelector('#nr-toggle')) return;
        let enabled = false, active = null, page = 0, frame = 0;
        let turning = null;
        const body = document.body;
        const messages = () => [...chat.querySelectorAll('.mes[mesid]')];
        function button(id, label, action, parent = body) {
            const el = document.createElement('button');
            el.id = id; el.type = 'button'; el.textContent = label;
            el.className = 'nr-ui'; el.addEventListener('click', action);
            parent.append(el); return el;
        }
        const toggle = button('nr-toggle', '书 · 阅读', () => setEnabled(!enabled));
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
        function bar(which) {
            cancelTurn();
            const open = body.classList.toggle(`nr-${which}-open`);
            (which === 'top' ? top : bottom).setAttribute('aria-expanded', String(open));
            schedule();
        }
        function setEnabled(value) {
            cancelTurn();
            enabled = value; body.classList.toggle('nr-reading', value);
            body.classList.remove('nr-top-open', 'nr-bottom-open');
            toggle.textContent = value ? '退出阅读' : '书 · 阅读';
            toggle.setAttribute('aria-pressed', String(value));
            if (value) sync();
            else chat.querySelectorAll('.nr-active,.nr-tools').forEach(el => el.classList.remove('nr-active', 'nr-tools'));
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
            const v = viewport();
            const toolsOpen = active?.classList.contains('nr-tools');
            const composer = document.querySelector('#send_form');
            const reserve = 0;
            chat.style.setProperty('--nr-composer-space', `${reserve}px`);
            if (v) {
                v.style.setProperty('--nr-width', `${v.clientWidth}px`);
                if (!toolsOpen) {
                    page = Math.max(0, Math.min(page, pages() - 1));
                    v.scrollLeft = page * (v.clientWidth + 40);
                }
            }
            const list = messages(), i = list.indexOf(active);
            chapters.textContent = active ? `第 ${Number(active.getAttribute('mesid')) + 1} 章` : '';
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
            const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
            const before = !reduce && direction > 0 ? paperSnapshot() : null;
            if (page + direction >= 0 && page + direction < pages()) { page += direction; layout(); }
            else {
                const target = list[list.indexOf(active) + direction];
                if (target) select(target, direction < 0);
            }
            const snapshot = before || (!reduce ? paperSnapshot() : null);
            if (!snapshot) return;
            const flat = { transform: 'rotateY(0deg) skewY(0deg)', filter: 'brightness(1)', boxShadow: '0 0 0 rgba(40,28,12,0)' };
            const folded = { transform: 'rotateY(-89.5deg) skewY(-3deg)', filter: 'brightness(.86)', boxShadow: '24px 10px 28px rgba(40,28,12,.18)' };
            const animation = snapshot.leaf.animate(direction > 0 ? [flat, folded] : [folded, flat], {
                duration: 520, easing: 'cubic-bezier(.45,.05,.3,1)', fill: 'both',
            });
            const current = { ...snapshot, animation }; turning = current;
            animation.finished.catch(() => {}).finally(() => {
                current.layer.remove(); if (turning === current) turning = null;
            });
        }
        function sync() {
            frame = 0;
            if (!enabled) return;
            const list = messages();
            for (const mes of list) {
                const text = mes.querySelector('.mes_text');
                if (text && !text.parentElement.classList.contains('nr-viewport')) {
                    const v = document.createElement('div'); v.className = 'nr-viewport';
                    text.before(v); v.append(text);
                }
                if (!mes.querySelector('.nr-tools-toggle')) {
                    const b = document.createElement('button'); b.type = 'button';
                    b.className = 'nr-tools-toggle'; b.textContent = '···';
                    b.setAttribute('aria-label', '本章信息与消息操作'); b.setAttribute('aria-expanded', 'false');
                    b.addEventListener('click', () => {
                        cancelTurn();
                        if (mes.classList.contains('nr-tools') && mes.querySelector('textarea')) return;
                        b.setAttribute('aria-expanded', String(mes.classList.toggle('nr-tools')));
                        requestAnimationFrame(layout);
                    });
                    mes.prepend(b);
                }
            }
            if (!list.includes(active)) select(list[0] || null);
            else { active.classList.add('nr-active'); layout(); }
        }
        const schedule = () => { if (enabled && !frame) frame = requestAnimationFrame(sync); };
        new MutationObserver(schedule).observe(chat, { childList: true, subtree: true, characterData: true });
        new ResizeObserver(schedule).observe(chat);
        const composer = document.querySelector('#send_form');
        if (composer) new ResizeObserver(schedule).observe(composer);
        window.addEventListener('resize', () => { cancelTurn(); schedule(); });
        chat.addEventListener('load', schedule, true);
        document.fonts?.ready.then(schedule);
        document.addEventListener('keydown', event => {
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
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
    else boot();
})();
