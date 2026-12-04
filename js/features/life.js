/**
 * life.js - TA 的生活
 * 记录梦角每天「何时 · 何地 · 做了什么」：
 * · v16：每天按「每日主题 + 12 个时间槽 + 主题专属事件 + 随机小插曲」生成，内容尽量多样化
 * · v16：随机种子加入设备盐 / 当前角色档案 / 会话 id，不同登录设备与账号呈现略有不同
 * · 同一天多次打开内容保持一致；今天只显示已经过去的时段
 * · 合并真实摸鱼记录（slackingLog）、当日心情与手动「记一笔」
 * · 心情由 mood.js 在每天零点刷新，刷新时会回调 window._lifeRefresh()
 */
(function () {
    const LIFE_KEY = 'partnerLifeCustom_v1';

    /* ---------------- 一天的生活时间槽 ----------------
       v16：每个槽的地点与事件池都扩充到 5 条以上，配合主题与随机小插曲，
       保证「同一天内容稳定、不同天/不同设备内容明显不同」。 */
    const SLOTS = [
        { t: '07:20', places: ['卧室', '窗边', '阳台', '被窝里', '洗漱台前'],
          acts: ['慢悠悠地醒来，伸了个懒腰', '被晨光叫醒，赖了会儿床', '听了一会儿窗外的鸟叫才起身', '把闹钟按掉又眯了五分钟', '对着镜子发了会儿呆'] },
        { t: '08:10', places: ['餐桌', '厨房', '窗边小桌', '楼下早餐店', '客厅'],
          acts: ['吃了早餐，顺手泡了杯热茶', '简单做了点早饭，边吃边看窗外', '烤了片吐司，配了点果酱', '煮了杯牛奶，慢慢喝完', '出门买了豆浆和包子'] },
        { t: '09:30', places: ['书桌前', '书房', '图书馆', '靠窗的座位', '咖啡厅角落'],
          acts: ['翻了几页喜欢的书', '整理了会儿笔记，写了几行字', '把待办清单重新排了一遍', '查了点感兴趣的小知识', '抄了几句喜欢的句子'] },
        { t: '11:00', places: ['阳台', '窗台', '楼下花园', '小区长椅', '走廊'],
          acts: ['给花浇了水，晒了会儿太阳', '站在窗边发呆，听了一会儿风', '把晾好的衣服收进来', '给绿植擦了擦叶子', '看了一会儿楼下经过的人和猫'] },
        { t: '12:30', places: ['厨房', '餐桌', '小饭馆', '便利店', '公司茶水间'],
          acts: ['给自己做了午饭', '慢条斯理地吃了午饭', '煮了碗面，加了颗蛋', '和外带回来的饭一起看了集剧', '随便吃了点，顺便补了杯水'] },
        { t: '14:00', places: ['沙发', '飘窗', '懒人椅', '阳台藤椅', '床边'],
          acts: ['靠着打了个盹', '窝着听了几首歌', '翻了翻旧照片', '把手机调成静音发了会儿呆', '盖着薄毯看了半本书'] },
        { t: '15:30', places: ['咖啡厅', '书桌前', '街角小店', '公园长椅', '便利店门口'],
          acts: ['点了杯拿铁，坐了一会儿', '泡了杯咖啡，继续看资料', '买了块小蛋糕当作奖励', '在纸上随手画了几笔', '给路过的小店拍了张照片'] },
        { t: '17:00', places: ['公园', '楼下', '河堤步道', '街心花园', '回家的路上'],
          acts: ['出去散了散步', '沿着小路慢慢走了走', '顺路去超市挑了点水果', '看了一场很好看的晚霞', '绕了远路，只为多走一会儿'] },
        { t: '19:00', places: ['餐桌', '厨房', '小餐馆', '客厅茶几', '阳台'],
          acts: ['吃了晚饭，收拾好碗筷', '做了简单的晚饭', '煮了热汤，慢慢喝完', '一边吃饭一边听播客', '把明天的便当也一并备好'] },
        { t: '20:30', places: ['书桌', '沙发', '床边', '地毯上', '窗台'],
          acts: ['写了几行日记', '看了会儿喜欢的剧', '和你聊了会儿今天的事', '挑了部老电影重看', '把明天想做的事记下来'] },
        { t: '22:00', places: ['床头', '沙发', '浴室', '书桌前', '飘窗'],
          acts: ['窝着读了一会儿书', '刷了刷手机，回了几条消息', '泡了个热水脚', '把房间收拾整齐', '听了几首安静的歌'] },
        { t: '23:10', places: ['卧室', '床头', '窗边', '被窝里', '书桌上'],
          acts: ['洗漱完，准备休息啦', '关了灯，跟今天说晚安', '给手机充上电，定了明天的闹钟', '又想起一件小事，记在了便签上', '缩在被窝里，慢慢有了困意'] }
    ];

    /* ---------------- v16：每日主题 ----------------
       每天随机挑一个主题，影响一部分地点选择与专属事件，让「今天」和「昨天」气质不同。 */
    const THEMES = [
        { name: '晴朗慢生活', places: ['阳台', '窗边', '小公园', '河堤', '天台'],
          bonus: [
              { time: '10:40', place: '阳台', act: '把被子抱出去晒了晒，闻起来有太阳的味道' },
              { time: '16:20', place: '小公园', act: '找了张长椅坐下，看云慢慢飘过去' }
          ] },
        { name: '细雨宅家日', places: ['卧室', '书桌前', '飘窗', '厨房', '沙发'],
          bonus: [
              { time: '10:20', place: '飘窗', act: '雨敲着玻璃，抱着杯子听了很久' },
              { time: '18:40', place: '厨房', act: '煮了热可可，顺便把明天的伞找了出来' }
          ] },
        { name: '出门溜达日', places: ['街角小店', '书店', '地铁站', '公园', '市集'],
          bonus: [
              { time: '11:20', place: '书店', act: '在书架间逛了很久，最后什么也没买' },
              { time: '16:50', place: '市集', act: '挑了一小束花带回家' }
          ] },
        { name: '认真忙碌日', places: ['书桌前', '书房', '会议室', '图书馆', '工位'],
          bonus: [
              { time: '10:10', place: '书桌前', act: '把堆着的事一件件划掉' },
              { time: '21:10', place: '书房', act: '伸了个懒腰，终于把今天收了尾' }
          ] },
        { name: '有点小馋', places: ['厨房', '甜品店', '便利店', '餐桌', '街边小摊'],
          bonus: [
              { time: '10:50', place: '甜品店', act: '对着橱窗犹豫了半天，还是买了那块蛋糕' },
              { time: '15:10', place: '厨房', act: '试了个新食谱，卖相一般但味道不错' }
          ] },
        { name: '整理收纳日', places: ['衣柜前', '书桌', '书架', '阳台', '储物间'],
          bonus: [
              { time: '10:30', place: '书架', act: '把书重新排了一遍，翻出一张旧票根' },
              { time: '16:40', place: '衣柜前', act: '换了个摆法，房间看着亮堂了些' }
          ] },
        { name: '惦记着你', places: ['书桌前', '窗边', '床头', '手机旁', '阳台'],
          bonus: [
              { time: '13:40', place: '书桌前', act: '写了半条消息，又删掉重写了一遍' },
              { time: '21:30', place: '窗边', act: '看了看手机，想着你今天过得怎么样' }
          ] },
        { name: '偷得半日闲', places: ['沙发', '飘窗', '地毯上', '浴缸边', '阳台藤椅'],
          bonus: [
              { time: '10:05', place: '沙发', act: '什么也不做，安安静静待了一上午' },
              { time: '18:20', place: '阳台藤椅', act: '看天色一点点暗下来，没开灯' }
          ] }
    ];

    /* ---------------- v16：随机小插曲 ----------------
       每天从池里抽 2~4 条不重复插入，让记录不总是按部就班。 */
    const EXTRA_EVENTS = [
        { time: '09:05', place: '门口', act: '出门前又折回来拿落下的钥匙' },
        { time: '10:45', place: '楼下', act: '遇见一只很亲人的小猫，蹲下来摸了会儿' },
        { time: '11:35', place: '信箱旁', act: '收到一封手写的小卡片，反复看了两遍' },
        { time: '13:20', place: '窗边', act: '忽然下了一阵太阳雨，站着看了一会儿' },
        { time: '14:45', place: '书桌前', act: '把一首歌单曲循环了好几遍' },
        { time: '15:05', place: '便利店', act: '买了瓶新的气泡水，顺手带了颗糖' },
        { time: '16:15', place: '楼梯间', act: '在转角碰到邻居，聊了两句天气' },
        { time: '17:40', place: '回家路上', act: '绕去花店看了一眼，今天没买' },
        { time: '18:35', place: '厨房', act: '发现冰箱里还剩一点水果，做了杯果茶' },
        { time: '19:45', place: '客厅', act: '把灯调暗，安安静静听了张老唱片' },
        { time: '20:10', place: '书桌', act: '翻出去年的一张照片，笑了很久' },
        { time: '21:40', place: '床头', act: '想起一件很小的好事，记在了便签上' },
        { time: '22:35', place: '窗边', act: '看了一会儿楼下的路灯，忘了时间' },
        { time: '23:40', place: '被窝里', act: '悄悄把明天的闹钟往前调了五分钟' }
    ];

    function pad(n) { return String(n).padStart(2, '0'); }
    function dateStr(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
    function hhmm(ms) { const d = new Date(ms); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }

    /* v16：设备 / 账号 / 会话标识
       · _dgUserSalt：每个安装生成一次并持久化（与 features.js 每日公告共用）
       · __currentProfileId：对象管理里的当前角色档案
       · SESSION_ID / location.hash：当前会话
       同一天同一设备内容稳定；换设备或换账号后，种子不同 => 记录略有不同。 */
    function deviceSeed() {
        const parts = [];
        try {
            let salt = localStorage.getItem('_dgUserSalt');
            if (!salt) {
                salt = String(Math.floor(Math.random() * 999983) + 1);
                localStorage.setItem('_dgUserSalt', salt);
            }
            parts.push(salt);
        } catch (e) { parts.push('nosalt'); }
        try {
            parts.push(String(window.__currentProfileId ||
                localStorage.getItem('CHAT_APP_V3_currentProfile') || 'default'));
        } catch (e) { parts.push('default'); }
        try {
            parts.push(String(typeof SESSION_ID !== 'undefined' && SESSION_ID
                ? SESSION_ID : (window.location.hash || 'nosession')));
        } catch (e) { parts.push('nosession'); }
        return parts.join('|');
    }

    // 字符串哈希 + LCG 伪随机（保证同一天、同一设备多次打开内容一致）
    function seeded(seed) {
        let s = 0;
        for (let i = 0; i < seed.length; i++) s = (s * 31 + seed.charCodeAt(i)) >>> 0;
        return function () {
            s = (s * 1664525 + 1013904223) >>> 0;
            return s / 4294967296;
        };
    }
    function pick(arr, rnd) { return arr[Math.floor(rnd() * arr.length) % arr.length]; }

    // 时间轻微浮动（±0~18 分钟），让每天的作息不完全一样
    function shiftTime(t, rnd) {
        const [h, m] = t.split(':').map(Number);
        let total = h * 60 + m + Math.floor(rnd() * 37) - 18;
        if (total < 0) total = 0;
        if (total > 1439) total = 1439;
        return pad(Math.floor(total / 60)) + ':' + pad(total % 60);
    }

    function generatedFor(date) {
        const rnd = seeded('life-v16-' + date + '|' + deviceSeed());
        const theme = pick(THEMES, rnd);
        const list = SLOTS.map(sl => {
            let place = pick(sl.places, rnd);
            if (rnd() < 0.34) place = pick(theme.places, rnd);   // 主题偏好地点
            return {
                time: shiftTime(sl.t, rnd),
                place: place,
                act: pick(sl.acts, rnd),
                kind: 'routine'
            };
        });

        // 主题专属事件
        theme.bonus.forEach(b => {
            list.push({ time: shiftTime(b.time, rnd), place: b.place, act: b.act, kind: 'extra' });
        });

        // 随机小插曲：2~4 条，互不重复
        const pool = EXTRA_EVENTS.slice();
        const extraCount = 2 + Math.floor(rnd() * 3);
        for (let i = 0; i < extraCount && pool.length; i++) {
            const idx = Math.floor(rnd() * pool.length);
            const e = pool.splice(idx, 1)[0];
            list.push({ time: shiftTime(e.time, rnd), place: e.place, act: e.act, kind: 'extra' });
        }
        return { events: list, theme: theme.name };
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
        const gen = generatedFor(date);
        const list = gen.events.filter(e => {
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

        // 当日心情（v16：mood.js 每天零点刷新后这里会拿到新一天的心情）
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
        return { events: list, theme: gen.theme };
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
        const result = eventsFor(activeDate);
        const events = result.events;
        if (!events.length) {
            box.innerHTML = `<div class="life-empty">这一天还没有生活记录<br><span style="font-size:11px;opacity:.7;">等 Ta 慢慢把日子填满，也可以在下方记一笔</span></div>`;
            return;
        }
        const pName = (typeof settings !== 'undefined' && settings.partnerName) || 'Ta';
        let html = `<div class="life-day-title">${dayLabel(activeDate)} · ${pName}的生活<span class="life-theme-tag">${esc(result.theme)}</span></div>`;
        events.forEach(ev => {
            const tag = ev.kind === 'slack' ? '☕' : (ev.kind === 'mood' ? '💭' : (ev.kind === 'custom' ? '✎' : (ev.kind === 'extra' ? '✧' : '')));
            html += `<div class="life-event${ev.kind === 'extra' ? ' life-extra' : ''}">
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

    /* v16：零点刷新钩子 —— mood.js 跨天时调用，把时间线切到新的一天并重渲染 */
    window._lifeRefresh = function () {
        activeDate = dateStr(new Date());
        try { renderTabs(); renderTimeline(); } catch (e) {}
        return { date: activeDate, theme: generatedFor(activeDate).theme };
    };

    /* v16：供设置/验证读取，方便确认「多元化」与「账号差异」 */
    window._lifeDeviceSeed = deviceSeed;
    window._lifeEventsFor = function (date) { return eventsFor(date || dateStr(new Date())); };
    window._lifeThemeFor = function (date) { return generatedFor(date || dateStr(new Date())).theme; };
})();
