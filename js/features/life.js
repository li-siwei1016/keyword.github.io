/**
 * life.js - TA 的生活
 * 记录梦角每天「何时 · 何地 · 做了什么」：
 * · 每天按时间槽生成一段生活轨迹（按日期做种，同一天固定不变；今天只显示已过去的时段）
 * · 合并真实发生的摸鱼记录（slackingLog）与当日心情
 * · 支持手动「记一笔」补充记录，按天分组的时间线弹窗展示
 */
(function () {
    const LIFE_KEY = 'partnerLifeCustom_v1';

    /* ---------------- 一天的生活时间槽 ---------------- */
    const SLOTS = [
        { t: '07:20', places: ['卧室', '窗边'], acts: ['慢悠悠地醒来，伸了个懒腰', '被晨光叫醒，赖了会儿床'] },
        { t: '08:10', places: ['餐桌', '厨房'], acts: ['吃了早餐，顺手泡了杯热茶', '简单做了点早饭，边吃边看窗外'] },
        { t: '09:30', places: ['书桌前', '书房'], acts: ['翻了几页喜欢的书', '整理了会儿笔记，写了几行字'] },
        { t: '11:00', places: ['阳台', '窗台'], acts: ['给花浇了水，晒了会儿太阳', '站在窗边发呆，听了一会儿风'] },
        { t: '12:30', places: ['厨房', '餐桌'], acts: ['给自己做了午饭', '慢条斯理地吃了午饭'] },
        { t: '14:00', places: ['沙发', '飘窗'], acts: ['靠着打了个盹', '窝着听了几首歌'] },
        { t: '15:30', places: ['咖啡厅', '书桌前'], acts: ['点了杯拿铁，坐了一会儿', '泡了杯咖啡，继续看资料'] },
        { t: '17:00', places: ['公园', '楼下'], acts: ['出去散了散步', '沿着小路慢慢走了走'] },
        { t: '19:00', places: ['餐桌', '厨房'], acts: ['吃了晚饭，收拾好碗筷', '做了简单的晚饭'] },
        { t: '20:30', places: ['书桌', '沙发'], acts: ['写了几行日记', '看了会儿喜欢的剧'] },
        { t: '22:00', places: ['床头', '沙发'], acts: ['窝着读了一会儿书', '刷了刷手机，回了几条消息'] },
        { t: '23:10', places: ['卧室', '床头'], acts: ['洗漱完，准备休息啦', '关了灯，跟今天说晚安'] }
    ];

    function pad(n) { return String(n).padStart(2, '0'); }
    function dateStr(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
    function hhmm(ms) { const d = new Date(ms); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }

    // 以日期做种的伪随机（保证同一天多次打开内容一致）
    function seeded(seed) {
        let s = 0;
        for (let i = 0; i < seed.length; i++) s = (s * 31 + seed.charCodeAt(i)) >>> 0;
        return function () {
            s = (s * 1664525 + 1013904223) >>> 0;
            return s / 4294967296;
        };
    }
    function pick(arr, rnd) { return arr[Math.floor(rnd() * arr.length) % arr.length]; }

    function generatedFor(date) {
        const rnd = seeded('life-' + date);
        return SLOTS.map(sl => ({
            time: sl.t,
            place: pick(sl.places, rnd),
            act: pick(sl.acts, rnd),
            kind: 'routine'
        }));
    }

    /* ---------------- 手动记录 ---------------- */
    function readCustom() {
        try {
            let key = LIFE_KEY;
            try { if (typeof getStorageKey === 'function') key = getStorageKey('partnerLifeCustom'); } catch (e) {}
            const v = JSON.parse(localStorage.getItem(key) || '{}');
            return (v && typeof v === 'object') ? v : {};
        } catch (e) { return {}; }
    }
    function writeCustom(obj) {
        try {
            let key = LIFE_KEY;
            try { if (typeof getStorageKey === 'function') key = getStorageKey('partnerLifeCustom'); } catch (e) {}
            localStorage.setItem(key, JSON.stringify(obj));
        } catch (e) {}
    }

    function esc(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    /* ---------------- 汇总某一天的事件 ---------------- */
    function eventsFor(date) {
        const isToday = date === dateStr(new Date());
        const nowMin = (() => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); })();
        const list = generatedFor(date).filter(e => {
            if (!isToday) return true;
            const [h, m] = e.time.split(':').map(Number);
            return h * 60 + m <= nowMin;
        });

        // 真实摸鱼记录
        try {
            const log = (typeof window.getSlackingLog === 'function') ? window.getSlackingLog() : [];
            log.forEach(r => {
                if (dateStr(new Date(r.time || Date.now())) !== date) return;
                const place = (r.place || '').trim();
                const act = (r.act || '').trim();
                list.push({
                    time: hhmm(r.time || Date.now()),
                    place: place || '外面',
                    act: act ? `偷偷摸鱼 · ${act}` : (r.text || '摸鱼了一会儿'),
                    kind: 'slack'
                });
            });
        } catch (e) {}

        // 当日心情（作为一条心情小记）
        try {
            const entry = (window.moodData || {})[date] || {};
            if (entry.partner) {
                let label = '';
                try {
                    let opts = [];
                    if (typeof getAllMoodOptions === 'function') opts = getAllMoodOptions();
                    else if (typeof MOOD_OPTIONS !== 'undefined') opts = MOOD_OPTIONS;
                    const o = opts.find(x => x.key === entry.partner);
                    label = o ? `${o.kaomoji} ${o.label}` : String(entry.partner);
                } catch (err) {}
                if (label) list.push({ time: '21:00', place: '心情', act: '今天是 ' + label + ' 的一天', kind: 'mood' });
            }
        } catch (e) {}

        // 手动记录
        const custom = readCustom()[date] || [];
        custom.forEach(c => list.push({ time: c.time, place: c.place, act: c.act, kind: 'custom', id: c.id }));

        list.sort((a, b) => a.time.localeCompare(b.time));
        return list;
    }

    /* ---------------- 弹窗渲染 ---------------- */
    let activeDate = null;
    let modalBound = false;

    function dayLabel(date) {
        const today = dateStr(new Date());
        const y = new Date(); y.setDate(y.getDate() - 1);
        if (date === today) return '今天';
        if (date === dateStr(y)) return '昨天';
        const [yy, mm, dd] = date.split('-');
        return Number(mm) + '月' + Number(dd) + '日';
    }

    function renderTabs() {
        const tabs = document.getElementById('life-tabs');
        if (!tabs) return;
        const days = [];
        for (let i = 0; i < 7; i++) {
            const d = new Date(); d.setDate(d.getDate() - i);
            days.push(dateStr(d));
        }
        tabs.innerHTML = days.map(d =>
            `<button class="life-tab${d === activeDate ? ' active' : ''}" data-date="${d}">${dayLabel(d)}</button>`
        ).join('');
    }

    function renderTimeline() {
        const box = document.getElementById('life-timeline');
        if (!box || !activeDate) return;
        const events = eventsFor(activeDate);
        if (!events.length) {
            box.innerHTML = `<div class="life-empty">这一天还没有生活记录<br><span style="font-size:11px;opacity:.7;">等 Ta 慢慢把日子填满，也可以在下方记一笔</span></div>`;
            return;
        }
        const pName = (typeof settings !== 'undefined' && settings.partnerName) || 'Ta';
        let html = `<div class="life-day-title">${dayLabel(activeDate)} · ${pName}的生活</div>`;
        events.forEach(ev => {
            const tag = ev.kind === 'slack' ? '☕' : (ev.kind === 'mood' ? '💭' : (ev.kind === 'custom' ? '✎' : ''));
            html += `<div class="life-event">
                <div class="life-time">${esc(ev.time)}</div>
                <div class="life-dot"></div>
                <div class="life-body">
                    <div class="life-place">${esc(ev.place)} ${tag}</div>
                    <div class="life-act">${esc(ev.act)}</div>
                </div>
            </div>`;
        });
        html += `<button class="life-add-btn" id="life-add-btn"><i class="fas fa-pen"></i> 记一笔</button>`;
        box.innerHTML = html;
    }

    function openLifeModal(date) {
        const modal = document.getElementById('life-modal');
        if (!modal) return;
        activeDate = date || dateStr(new Date());
        bindModal();
        renderTabs();
        renderTimeline();
        showModal(modal);
    }

    function bindModal() {
        if (modalBound) return;
        modalBound = true;
        const modal = document.getElementById('life-modal');
        const tabs = document.getElementById('life-tabs');
        const closeBtn = document.getElementById('close-life-modal');
        if (closeBtn) closeBtn.addEventListener('click', () => hideModal(modal));
        if (tabs) tabs.addEventListener('click', (e) => {
            const btn = e.target.closest('.life-tab');
            if (!btn) return;
            activeDate = btn.dataset.date;
            renderTabs();
            renderTimeline();
        });
        // 手动「记一笔」：在时间线底部加一行输入
        const box = document.getElementById('life-timeline');
        if (box) {
            box.addEventListener('click', (e) => {
                const addBtn = e.target.closest('#life-add-btn');
                if (addBtn) { showAddForm(); return; }
                const saveBtn = e.target.closest('#life-save-btn');
                if (saveBtn) saveCustom();
                const cancelBtn = e.target.closest('#life-cancel-btn');
                if (cancelBtn) renderTimeline();
            });
        }
    }

    function showAddForm() {
        const box = document.getElementById('life-timeline');
        if (!box) return;
        const form = document.createElement('div');
        form.className = 'life-add-form';
        form.innerHTML = `
            <div class="life-add-row"><span>地点</span><input id="life-place-input" type="text" placeholder="例如：图书馆" maxlength="16"></div>
            <div class="life-add-row"><span>做了什么</span><input id="life-act-input" type="text" placeholder="例如：看了一下午的书" maxlength="40"></div>
            <div class="life-add-actions">
                <button class="modal-btn modal-btn-secondary" id="life-cancel-btn">取消</button>
                <button class="modal-btn modal-btn-primary" id="life-save-btn">记下</button>
            </div>`;
        box.appendChild(form);
        form.scrollIntoView({ block: 'nearest' });
        const inp = document.getElementById('life-place-input');
        if (inp) inp.focus();
    }

    function saveCustom() {
        const p = (document.getElementById('life-place-input') || {}).value || '';
        const a = (document.getElementById('life-act-input') || {}).value || '';
        if (!p.trim() || !a.trim()) {
            if (typeof showNotification === 'function') showNotification('地点和内容都要填哦', 'warning');
            return;
        }
        const all = readCustom();
        if (!Array.isArray(all[activeDate])) all[activeDate] = [];
        all[activeDate].push({
            id: Date.now() + Math.random(),
            time: hhmm(Date.now()),
            place: p.trim(),
            act: a.trim()
        });
        writeCustom(all);
        renderTimeline();
        if (typeof showNotification === 'function') showNotification('记下啦 ✎', 'success', 1500);
    }

    window.openLifeModal = openLifeModal;
})();
