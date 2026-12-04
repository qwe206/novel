(() => {
    'use strict';
    const boot = () => {
        const chat = document.querySelector('#chat');
        if (!chat || document.querySelector('#nr-toggle')) return;
        let enabled = false, active = null, page = 0, frame = 0;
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
        const prev = button('nr-prev', '‹', () => turn(-1));
        prev.setAttribute('aria-label', '上一页');
        const next = button('nr-next', '›', () => turn(1));
        next.setAttribute('aria-label', '下一页');
        const footer = document.createElement('div');
        footer.id = 'nr-footer'; footer.className = 'nr-ui'; body.append(footer);
        const chapters = document.createElement('select');
        chapters.setAttribute('aria-label', '选择章节'); footer.append(chapters);
        const counter = document.createElement('span'); footer.append(counter);
        chapters.addEventListener('change', () => select(messages()[Number(chapters.value)]));
        function bar(which) {
            const open = body.classList.toggle(`nr-${which}-open`);
            (which === 'top' ? top : bottom).setAttribute('aria-expanded', String(open));
        }
        function setEnabled(value) {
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
            if (last) page = pages() - 1;
            layout();
        }
        function viewport() { return active?.querySelector('.nr-viewport'); }
        function pages() {
            const v = viewport();
            return v ? Math.max(1, Math.round((v.scrollWidth + 40) / (v.clientWidth + 40))) : 1;
        }
        function layout() {
            if (!enabled) return;
            const v = viewport();
            if (v) {
                v.style.setProperty('--nr-width', `${v.clientWidth}px`);
                page = Math.max(0, Math.min(page, pages() - 1));
                v.scrollLeft = page * (v.clientWidth + 40);
            }
            const list = messages(), i = list.indexOf(active);
            chapters.value = String(i);
            counter.textContent = active ? `${page + 1} / ${pages()} 页` : '打开一段聊天开始阅读';
            prev.disabled = i <= 0 && page === 0;
            next.disabled = !active || (i === list.length - 1 && page >= pages() - 1);
        }
        function turn(direction) {
            if (!enabled || active?.querySelector('textarea')) return;
            if (active?.classList.contains('nr-tools')) return;
            if (page + direction >= 0 && page + direction < pages()) { page += direction; layout(); }
            else {
                const list = messages(), target = list[list.indexOf(active) + direction];
                if (target) select(target, direction < 0);
            }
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
                        b.setAttribute('aria-expanded', String(mes.classList.toggle('nr-tools')));
                        requestAnimationFrame(layout);
                    });
                    mes.prepend(b);
                }
            }
            const signature = list.map(m => m.getAttribute('mesid')).join(',');
            if (chapters.dataset.signature !== signature) {
                chapters.replaceChildren(...list.map((m, i) => {
                    const option = document.createElement('option'); option.value = String(i);
                    option.textContent = `第 ${Number(m.getAttribute('mesid')) + 1} 章`; return option;
                }));
                chapters.dataset.signature = signature;
            }
            if (!list.includes(active)) select(list[0] || null);
            else layout();
        }
        const schedule = () => { if (enabled && !frame) frame = requestAnimationFrame(sync); };
        new MutationObserver(schedule).observe(chat, { childList: true, subtree: true, characterData: true });
        new ResizeObserver(schedule).observe(chat);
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
            if (!enabled || !event.target.closest('.mes_text') || event.target.closest('a,button,input,textarea,summary') || window.getSelection()?.toString()) return;
            body.classList.remove('nr-top-open', 'nr-bottom-open');
        });
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
    else boot();
})();
