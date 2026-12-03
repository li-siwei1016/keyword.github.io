/**
 * period.js - 经期记录
 * · 我方启用记录后，可标注「经期开始 / 结束」
 * · 根据历史周期推算：本次结束时间、下一次开始与结束时间
 * · 预测开始的前一天和当天：
 *     - 聊天界面 70% 概率触发对方「经期即将来临」提醒（每天最多一条）
 *     - 经期记录面板内 100% 显示提醒横幅
 * · 我方标注经期开始时，80% 概率触发对方的关心问候
 * · v14：日历支持点任意日期自主设置开始 / 结束（可跨月、可跨年、可为未来日期），
 *        参考西柚等经期 App 的选段体验；唯一限制：结束日期不能早于开始日期
 */

let periodData = { enabled: false, records: [] };   // records: [{ start:'YYYY-MM-DD', end:'YYYY-MM-DD'|null }]
let periodLoaded = false;
let periodTicker = null;
let periodEndTargetIndex = null;   // 正在「按日期改期」的记录下标，null = 自动选最近一条
let periodCalMonth = null;         // 'YYYY-MM'，可自由翻到任意月份
let periodSel = null;              // v14 日历选择状态：
                                   //   null
                                   //   { mode:'pending', rec }       已新建一条进行中记录，等待点结束
                                   //   { mode:'edit', rec, date }    选中已有记录中的某天，可改期 / 删除

const PERIOD_REMIND_TEXTS = [
    '快要到那几天了，记得提前备好红糖，这几天少吃凉的、注意保暖。',
    '姨妈快要来看你了，别熬夜，情绪不好的时候随时找我，我在的。',
    '这几天要多休息，别太累了，肚子不舒服一定要告诉我。',
    '快到那几天啦，提前把热水袋找出来，照顾好自己，好吗？'
];
const PERIOD_CARE_TEXTS = [
    '第一天要多休息，别碰凉水，多喝热水，想要什么吃的告诉我。',
    '肚子疼不疼？躺着休息一会儿，我陪着你。',
    '难受就说出来，别自己忍着，我在呢。',
    '这几天情绪可能不太好，随时来找我，我哪儿也不去。'
];

function pEsc(str) {
    return String(str == null ? '' : str)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function todayISO() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function addDaysISO(iso, n) {
    const d = new Date(iso + 'T00:00:00');
    d.setDate(d.getDate() + n);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function diffDays(a, b) {
    return Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 86400000);
}

function fmtMD(iso) {
    if (!iso) return '–';
    const p = iso.split('-');
    return parseInt(p[1], 10) + '月' + parseInt(p[2], 10) + '日';
}

/* 跨月 / 跨年时显示完整年份，避免只显示「3月5日」造成歧义 */
function fmtFull(iso) {
    if (!iso) return '–';
    const p = iso.split('-');
    return p[0] + '年' + parseInt(p[1], 10) + '月' + parseInt(p[2], 10) + '日';
}

/* 允许任意日期设开始后，数组不再天然有序；每次写入统一按 start 升序 */
function sortPeriodRecords() {
    periodData.records.sort((a, b) => String(a.start).localeCompare(String(b.start)));
}

/* 找到覆盖某个日期的记录（区间含首尾；未结束的记录视为 [start, start]） */
function findRecordAt(iso) {
    return periodData.records.find(r => iso >= r.start && iso <= (r.end || r.start)) || null;
}

/* ---------------- 存取 ---------------- */
async function loadPeriodData() {
    if (typeof SESSION_ID === 'undefined' || !SESSION_ID) {
        if (typeof window.__waitSession === 'function') window.__waitSession(loadPeriodData);
        return;
    }
    try {
        const saved = await localforage.getItem(getStorageKey('period'));
        if (saved && typeof saved === 'object') {
            periodData = {
                enabled: !!saved.enabled,
                records: Array.isArray(saved.records) ? saved.records.filter(r => r && r.start) : []
            };
            sortPeriodRecords();
        }
    } catch (e) {
        console.warn('[period] 读取失败', e);
    }
    periodLoaded = true;
}

function savePeriodData() {
    try {
        localforage.setItem(getStorageKey('period'), periodData);
    } catch (e) {
        console.warn('[period] 保存失败', e);
    }
}

/* ---------------- 推算 ---------------- */
function predictPeriod() {
    const starts = periodData.records.map(r => r.start).sort();
    if (!starts.length) return null;

    const lastStart = starts[starts.length - 1];

    // 平均周期长度（相邻两次开始的间隔）
    const gaps = [];
    for (let i = 1; i < starts.length; i++) {
        const g = diffDays(starts[i - 1], starts[i]);
        if (g >= 15 && g <= 60) gaps.push(g);
    }
    const cycle = gaps.length
        ? Math.min(45, Math.max(21, Math.round(gaps.reduce((a, b) => a + b, 0) / gaps.length)))
        : 28;

    // 平均经期天数（标注过结束的记录）
    const durs = periodData.records
        .filter(r => r.end)
        .map(r => diffDays(r.start, r.end) + 1)
        .filter(d => d >= 2 && d <= 12);
    const duration = durs.length
        ? Math.min(10, Math.max(3, Math.round(durs.reduce((a, b) => a + b, 0) / durs.length)))
        : 5;

    const lastRecord = periodData.records.find(r => r.start === lastStart);
    const thisEnd = (lastRecord && lastRecord.end) || addDaysISO(lastStart, duration - 1);
    const nextStart = addDaysISO(lastStart, cycle);
    const nextEnd = addDaysISO(nextStart, duration - 1);

    return { lastStart, cycle, duration, thisEnd, nextStart, nextEnd };
}

/* 距下一次经期开始的天数（负数 = 已过期） */
function daysUntilNextStart(pred) {
    if (!pred) return null;
    return diffDays(todayISO(), pred.nextStart);
}

/* ---------------- 对方发消息 ---------------- */
function periodPartnerSay(text, delay) {
    setTimeout(() => {
        addMessage({
            id: Date.now() + Math.random(),
            sender: (settings && settings.partnerName) || '对方',
            text,
            timestamp: new Date(),
            status: 'received',
            favorited: false,
            note: null,
            type: 'normal'
        });
        if (typeof playSound === 'function') playSound('message');
        if (typeof window._sendPartnerNotification === 'function') {
            window._sendPartnerNotification((settings && settings.partnerName) || '对方', text);
        }
    }, delay);
}

function pickText(arr) {
    return arr[Math.floor(Math.random() * arr.length)];
}

/* ---------------- 提醒判定 ---------------- */
function checkPeriodReminders() {
    if (!periodLoaded || !periodData.enabled || !periodData.records.length) return false;
    const pred = predictPeriod();
    if (!pred) return false;

    const days = daysUntilNextStart(pred);
    // 前一天（days=1）或当天（days=0）触发
    if (days !== 1 && days !== 0) return false;

    // 面板横幅：100% 提醒
    updatePeriodBanner(true);

    // 聊天提醒：70% 概率，每天最多一条
    const guardKey = 'period_remind_' + todayISO();
    if (localStorage.getItem(guardKey)) return false;
    if (Math.random() < 0.7) {
        localStorage.setItem(guardKey, '1');
        periodPartnerSay(pickText(PERIOD_REMIND_TEXTS), 3000 + Math.random() * 6000);
        return true;
    }
    return false;
}

function updatePeriodBanner(force) {
    const banner = document.getElementById('period-banner');
    const text = document.getElementById('period-banner-text');
    if (!banner || !text) return;
    const pred = predictPeriod();
    const days = pred ? daysUntilNextStart(pred) : null;
    const near = pred && periodData.enabled && (days === 1 || days === 0);
    if (near || force === true) {
        banner.style.display = 'flex';
        text.textContent = days === 0
            ? '经期今天到来了，记得休息好、注意保暖。'
            : '经期预计明天来临，提前做好准备，照顾好自己。';
    } else {
        banner.style.display = 'none';
    }
}

/* ---------------- 面板 ---------------- */
function renderPeriodPredict() {
    const box = document.getElementById('period-predict');
    if (!box) return;
    const pred = predictPeriod();
    if (!pred) {
        box.innerHTML = `
            <div class="pp-cell"><div class="pp-label">本次结束</div><div class="pp-value" style="color:var(--text-secondary);">待记录</div><div class="pp-sub">先标注一次开始</div></div>
            <div class="pp-cell"><div class="pp-label">下次开始</div><div class="pp-value" style="color:var(--text-secondary);">–</div><div class="pp-sub"></div></div>
            <div class="pp-cell"><div class="pp-label">下次结束</div><div class="pp-value" style="color:var(--text-secondary);">–</div><div class="pp-sub"></div></div>`;
        return;
    }
    // v15：一旦我方开始本次正式记录，预测记录（含预测卡片）隐藏
    if (periodCurrentStarted(pred)) {
        box.innerHTML = `
            <div class="pp-cell"><div class="pp-label">本次记录</div><div class="pp-value" style="color:#e05a9a;">已开始</div><div class="pp-sub">正式记录中</div></div>
            <div class="pp-cell"><div class="pp-label">预测记录</div><div class="pp-value" style="color:var(--text-secondary);">已隐藏</div><div class="pp-sub">本次开始后不显示</div></div>
            <div class="pp-cell"><div class="pp-label">周期</div><div class="pp-value">${pred.cycle} 天</div><div class="pp-sub">平均经期约 ${pred.duration} 天</div></div>`;
        return;
    }
    const days = daysUntilNextStart(pred);
    const sub = days === null ? '' :
        (days > 1 ? `还有 ${days} 天` : days === 1 ? '就在明天' : days === 0 ? '今天' : `已过 ${-days} 天`);
    box.innerHTML = `
        <div class="pp-cell"><div class="pp-label">本次结束</div><div class="pp-value">${fmtMD(pred.thisEnd)}</div><div class="pp-sub">周期约 ${pred.cycle} 天</div></div>
        <div class="pp-cell"><div class="pp-label">下次开始</div><div class="pp-value">${fmtMD(pred.nextStart)}</div><div class="pp-sub">${sub}</div></div>
        <div class="pp-cell"><div class="pp-label">下次结束</div><div class="pp-value">${fmtMD(pred.nextEnd)}</div><div class="pp-sub">约 ${pred.duration} 天</div></div>`;
}

function renderPeriodList() {
    const list = document.getElementById('period-list');
    const count = document.getElementById('period-count');
    if (!list) return;
    if (count) count.textContent = periodData.records.length;
    if (!periodData.records.length) {
        list.innerHTML = `<div class="ad-empty">还没有记录</div>`;
        return;
    }
    list.innerHTML = periodData.records
        .map((r, i) => ({ r, i }))
        .sort((a, b) => b.r.start.localeCompare(a.r.start))
        .map(({ r, i }) => `
        <div class="period-item">
            <span class="pi-dot${r.end ? ' ended' : ''}"></span>
            <span class="pi-text">${fmtMD(r.start)} 开始${r.end ? ' · ' + fmtMD(r.end) + ' 结束' : ' · 进行中'}</span>
            <span class="pi-tag">${r.end ? (diffDays(r.start, r.end) + 1) + ' 天' : '记录中'}</span>
            <button class="pi-open" data-pi-open="${i}" title="在日历上编辑这条记录">编辑</button>
            <button class="pi-edit" data-pi="${i}" title="按日期修改结束日">改期</button>
        </div>`).join('');
}

function renderPeriodPanel() {
    const toggle = document.getElementById('period-enabled');
    if (toggle) toggle.checked = !!periodData.enabled;
    const dateInput = document.getElementById('period-end-date');
    if (dateInput && !dateInput.value) dateInput.value = todayISO();
    renderPeriodPredict();
    renderPeriodList();
    renderPeriodCalendar();
    renderPeriodSelection();
    updatePeriodBanner(false);
}

/* 把结束日期输入框与提示对齐到指定记录（不再钳制未来日期） */
function focusPeriodEndDate(idx) {
    const dateInput = document.getElementById('period-end-date');
    const hint = document.getElementById('period-end-hint');
    if (idx === null || !periodData.records[idx]) {
        periodEndTargetIndex = null;
        if (hint) hint.textContent = '可选任意日期（可跨月、可为未来日期），仅限制结束日期不能早于开始日期。';
        return;
    }
    periodEndTargetIndex = idx;
    const r = periodData.records[idx];
    if (dateInput) {
        dateInput.value = r.end || r.start;
        try { dateInput.focus(); } catch (e) {}
    }
    if (hint) hint.textContent = `正在设置 ${fmtFull(r.start)} 开始这条记录的结束日期，选好后点「应用结束日期」。`;
    if (typeof showNotification === 'function') showNotification('已选中该记录，请选择结束日期', 'info', 1600);
}

/* ---------------- 日历视图 ---------------- */
/* v15：本次正式经期是否已开始（进行中 / 最近一次开始就在本次经期天数内）。
   一旦开始，日历上的浅绿色预测记录消失，只保留正式记录。 */
function periodCurrentStarted(pred) {
    if (!pred || !periodData.records.length) return false;
    const sorted = [...periodData.records].sort((a, b) => a.start.localeCompare(b.start));
    const latest = sorted[sorted.length - 1];
    if (!latest) return false;
    if (!latest.end) return true;                       // 进行中：本次正式记录已开始
    const d = diffDays(latest.start, todayISO());
    return d >= 0 && d <= pred.duration + 3;            // 刚开始几天内也算本次已开始
}

function periodRangeSet(pred) {
    // 汇总所有需要标注的日期段 {start,end,kind}
    const ranges = [];
    periodData.records.forEach(r => {
        if (r.end) ranges.push({ start: r.start, end: r.end, kind: 'recorded' });
        else ranges.push({ start: r.start, end: r.start, kind: 'recorded' });
    });
    const p = pred;
    // v15：预测段仅在「尚未开始本次正式记录」时出现；开始后整段消失
    if (p && !periodCurrentStarted(p)) {
        ranges.push({ start: p.nextStart, end: p.nextEnd, kind: 'predict-next' });
    }
    return ranges;
}

function renderPeriodCalendar() {
    const grid = document.getElementById('period-calendar-grid');
    const titleEl = document.getElementById('period-cal-title');
    if (!grid) return;

    const now = new Date();
    if (!periodCalMonth) periodCalMonth = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0');
    const [yStr, mStr] = periodCalMonth.split('-');
    const y = Number(yStr), m = Number(mStr);
    if (titleEl) titleEl.textContent = `${y} 年 ${m} 月`;

    const pred = predictPeriod();
    const ranges = periodData.enabled ? periodRangeSet(pred) : [];
    const today = todayISO();

    const firstDay = new Date(y, m - 1, 1);
    const daysInMonth = new Date(y, m, 0).getDate();
    const startWeek = firstDay.getDay();

    // 生成 date->kind 标注表（区间可跨月、可跨年，逐日展开后按当前月过滤显示）
    const marks = {};
    ranges.forEach(r => {
        let cur = r.start;
        let guard = 0;
        while (cur <= r.end && guard++ < 400) {
            if (cur.startsWith(periodCalMonth)) {
                marks[cur] = marks[cur] || { recorded: false, predict: false, isStart: false, isEnd: false };
                if (r.kind === 'recorded') marks[cur].recorded = true;
                else marks[cur].predict = true;
                if (cur === r.start) marks[cur].isStart = true;
                if (cur === r.end) marks[cur].isEnd = true;
            }
            cur = addDaysISO(cur, 1);
        }
    });

    // v14：等待点结束的起点 / 正在编辑的选中日
    const selStart = (periodSel && periodSel.mode === 'pending') ? periodSel.rec.start : null;
    const selDate  = (periodSel && periodSel.mode === 'edit') ? periodSel.date : null;

    let html = '';
    for (let i = 0; i < startWeek; i++) html += '<span class="pcal-cell empty" aria-hidden="true"></span>';
    for (let d = 1; d <= daysInMonth; d++) {
        const iso = `${periodCalMonth}-${String(d).padStart(2, '0')}`;
        const mk = marks[iso];
        let cls = 'pcal-cell';
        if (mk) {
            if (mk.recorded) cls += ' pcal-recorded';
            else if (mk.predict) cls += ' pcal-predict';
            if (mk.isStart) cls += ' pcal-start pcal-range-first';
            if (mk.isEnd) cls += ' pcal-range-last';
        }
        if (iso === today) cls += ' pcal-today';
        if (selStart && iso === selStart) cls += ' pcal-sel-start';
        if (selDate && iso === selDate) cls += ' pcal-sel';
        html += `<span class="${cls}" data-date="${iso}" title="${iso}"><em>${d}</em></span>`;
    }
    grid.innerHTML = html;
}

function shiftPeriodMonth(delta) {
    const [yStr, mStr] = (periodCalMonth || todayISO().slice(0, 7)).split('-').map(Number);
    const d = new Date(yStr, mStr - 1 + delta, 1);
    periodCalMonth = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
    renderPeriodCalendar();
    renderPeriodSelection();   // 选择状态跨月保留，提示文字不变
}

function gotoPeriodThisMonth() {
    const d = new Date();
    periodCalMonth = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
    renderPeriodCalendar();
    renderPeriodSelection();
}

/* ---------------- v14：日历点选交互 ---------------- */
function renderPeriodSelection() {
    const text = document.getElementById('period-cal-sel-text');
    const acts = document.getElementById('period-cal-sel-actions');
    if (!text || !acts) return;
    if (!periodSel) {
        text.textContent = '点日历上的任意日期标记经期开始，再点一天标记结束；可左右翻月跨月选择。';
        acts.innerHTML = '<button class="pcal-sel-btn" data-pact="tip" type="button">查看说明</button>';
        return;
    }
    if (periodSel.mode === 'pending') {
        text.textContent = '已标记 ' + fmtFull(periodSel.rec.start) + ' 开始 · 请点结束日期（可翻月，须不早于开始）';
        acts.innerHTML = '<button class="pcal-sel-btn" data-pact="cancel" type="button">取消选择</button>'
                       + '<button class="pcal-sel-btn primary" data-pact="end-today" type="button">今天结束</button>';
        return;
    }
    const r = periodSel.rec;
    const range = r.end ? (fmtMD(r.start) + ' – ' + fmtMD(r.end)) : (fmtMD(r.start) + ' 开始 · 进行中');
    text.textContent = '已选中 ' + fmtFull(periodSel.date) + '（' + range + '），可修改开始或结束';
    acts.innerHTML = '<button class="pcal-sel-btn" data-pact="set-start" type="button">设为开始</button>'
                   + '<button class="pcal-sel-btn primary" data-pact="set-end" type="button">设为结束</button>'
                   + '<button class="pcal-sel-btn danger" data-pact="delete" type="button">删除</button>'
                   + '<button class="pcal-sel-btn" data-pact="cancel" type="button">取消</button>';
}

/* 统一提交：排序 → 保存 → 全量重绘 → 提示 */
function commitPeriodChange(msg) {
    sortPeriodRecords();
    savePeriodData();
    renderPeriodPredict();
    renderPeriodCalendar();
    renderPeriodList();
    renderPeriodSelection();
    updatePeriodBanner(false);
    if (msg) showNotification(msg, 'success');
}

function onPeriodDayClick(iso) {
    if (!periodData.enabled) {
        showNotification('请先启用经期记录', 'warning');
        return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || '')) return;

    /* 已有待结束的起点：第二次点击 = 设结束（唯一限制：不能早于开始） */
    if (periodSel && periodSel.mode === 'pending') {
        const start = periodSel.rec.start;
        if (diffDays(start, iso) < 0) {
            showNotification('结束日期不能早于开始日期（' + fmtFull(start) + '）', 'error');
            return;
        }
        periodSel.rec.end = iso;
        periodSel = null;
        periodEndTargetIndex = null;
        commitPeriodChange('已将 ' + fmtMD(start) + ' 开始的经期结束日期设为 ' + fmtMD(iso));
        return;
    }

    /* 点在已有记录上 → 进入编辑模式（可改开始 / 结束 / 删除） */
    const hit = findRecordAt(iso);
    if (hit) {
        periodSel = { mode: 'edit', rec: hit, date: iso };
        periodEndTargetIndex = periodData.records.indexOf(hit);
        renderPeriodCalendar();
        renderPeriodSelection();
        showNotification('已选中 ' + fmtMD(hit.start) + ' 开始的记录，可修改开始 / 结束', 'info', 1600);
        return;
    }

    /* 点在空白日期 → 标记新经期的开始，等待再点一天设结束 */
    const rec = { start: iso, end: null };
    periodData.records.push(rec);
    periodSel = { mode: 'pending', rec: rec };
    periodEndTargetIndex = null;
    commitPeriodChange('');
    showNotification('已标记 ' + fmtFull(iso) + ' 为经期开始，请再点一天设置结束（可翻月）', 'success', 2800);

    // 80% 概率触发对方关心问候
    if (Math.random() < 0.8) {
        periodPartnerSay(pickText(PERIOD_CARE_TEXTS), 2500 + Math.random() * 5000);
    }
}

function onPeriodSelAction(act) {
    if (act === 'tip') {
        showNotification('点日期 = 经期开始，再点一天 = 经期结束；点已有记录可改期；不限制月份，仅结束须不早于开始', 'info', 4200);
        return;
    }
    if (act === 'cancel') {
        periodSel = null;
        periodEndTargetIndex = null;
        renderPeriodCalendar();
        renderPeriodSelection();
        return;
    }
    if (!periodSel || !periodSel.rec) return;
    const rec = periodSel.rec;
    const date = periodSel.mode === 'edit' ? periodSel.date : todayISO();

    if (act === 'end-today') {
        if (diffDays(rec.start, todayISO()) < 0) {
            showNotification('结束日期不能早于开始日期（' + fmtFull(rec.start) + '）', 'error');
            return;
        }
        rec.end = todayISO();
        periodSel = null;
        periodEndTargetIndex = null;
        commitPeriodChange('已将 ' + fmtMD(rec.start) + ' 开始的经期结束日期设为今天');
        return;
    }
    if (act === 'set-start') {
        // 保证 start 唯一（predictPeriod 依赖它定位最后一条记录）
        if (periodData.records.some(r => r !== rec && r.start === date)) {
            showNotification('该日期已有另一条经期记录，请直接选中那条修改', 'error');
            return;
        }
        rec.start = date;
        if (rec.end && diffDays(rec.start, rec.end) < 0) rec.end = rec.start;
        periodSel = null;
        periodEndTargetIndex = null;
        commitPeriodChange('已将经期开始日期改为 ' + fmtFull(date));
        return;
    }
    if (act === 'set-end') {
        if (diffDays(rec.start, date) < 0) {
            showNotification('结束日期不能早于开始日期（' + fmtFull(rec.start) + '）', 'error');
            return;
        }
        rec.end = date;
        periodSel = null;
        periodEndTargetIndex = null;
        commitPeriodChange('已将经期结束日期设为 ' + fmtFull(date));
        return;
    }
    if (act === 'delete') {
        const idx = periodData.records.indexOf(rec);
        if (idx >= 0) periodData.records.splice(idx, 1);
        periodSel = null;
        periodEndTargetIndex = null;
        commitPeriodChange('已删除该条经期记录');
    }
}

/* 历史记录「编辑」：跳到该记录所在月份并进入编辑模式 */
function openPeriodRecordInCalendar(idx) {
    const r = periodData.records[idx];
    if (!r) return;
    periodCalMonth = r.start.slice(0, 7);
    periodSel = { mode: 'edit', rec: r, date: r.start };
    periodEndTargetIndex = idx;
    renderPeriodCalendar();
    renderPeriodSelection();
    const grid = document.getElementById('period-calendar-grid');
    if (grid && typeof grid.scrollIntoView === 'function') {
        try { grid.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (e) {}
    }
}

async function openPeriodPanel() {
    if (!periodLoaded) await loadPeriodData();
    periodSel = null;
    periodEndTargetIndex = null;
    renderPeriodPanel();
    hideModal(document.getElementById('advanced-modal'));
    showModal(document.getElementById('period-modal'));
    checkPeriodReminders();
}

/* ---------------- 操作 ---------------- */
function markPeriodStart() {
    if (!periodData.enabled) {
        showNotification('请先启用经期记录', 'warning');
        return;
    }
    const today = todayISO();
    const last = periodData.records[periodData.records.length - 1];
    if (last && last.start === today && !last.end) {
        showNotification('今天已经标注过开始了', 'info');
        return;
    }
    periodData.records.push({ start: today, end: null });
    periodEndTargetIndex = null;
    periodSel = null;
    if (periodData.records.length > 36) periodData.records = periodData.records.slice(-36);
    commitPeriodChange('已记录经期开始');

    // 80% 概率触发对方关心问候
    if (Math.random() < 0.8) {
        periodPartnerSay(pickText(PERIOD_CARE_TEXTS), 2500 + Math.random() * 5000);
    }
}

/* 标注本次结束（今天）：保留原按钮，内部走统一的按日期结束逻辑 */
function markPeriodEnd() {
    markPeriodEndOnDate(todayISO());
}

/* v14：按任意日期结束 / 改期
   · 不限制月份，也不限制是否为未来日期
   · 唯一限制：结束日期不能早于该记录的开始日期
   · 默认作用于最近一条进行中的记录；点历史记录「改期」可修改任意一条 */
function markPeriodEndOnDate(dateISO) {
    if (!periodData.enabled) {
        showNotification('请先启用经期记录', 'warning');
        return false;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateISO || '')) {
        showNotification('请先选择有效的结束日期', 'error');
        return false;
    }
    if (!periodData.records.length) {
        showNotification('还没有经期记录，请先标注开始', 'warning');
        return false;
    }

    let idx;
    if (periodEndTargetIndex !== null && periodData.records[periodEndTargetIndex]) {
        idx = periodEndTargetIndex;
    } else {
        // 优先最近一条未结束记录；否则允许给最近一条历史记录改期
        for (let i = periodData.records.length - 1; i >= 0; i--) {
            if (!periodData.records[i].end) { idx = i; break; }
        }
        if (idx === undefined) idx = periodData.records.length - 1;
    }

    const r = periodData.records[idx];
    if (diffDays(r.start, dateISO) < 0) {
        showNotification('结束日期不能早于开始日期（' + fmtFull(r.start) + '）', 'error');
        return false;
    }

    r.end = dateISO;
    periodEndTargetIndex = null;
    periodSel = null;
    commitPeriodChange('已将 ' + fmtMD(r.start) + ' 开始的经期结束日期设为 ' + fmtMD(dateISO));
    const hint = document.getElementById('period-end-hint');
    if (hint) hint.textContent = '可选任意日期（可跨月、可为未来日期），仅限制结束日期不能早于开始日期。';
    return true;
}

/* ---------------- 初始化 ---------------- */
function initPeriodModule() {
    const entry = document.getElementById('period-function');
    if (entry && !entry.dataset.periodBound) {
        entry.dataset.periodBound = '1';
        entry.addEventListener('click', openPeriodPanel);
    }

    const closeBtn = document.getElementById('close-period');
    if (closeBtn && !closeBtn.dataset.periodBound) {
        closeBtn.dataset.periodBound = '1';
        closeBtn.addEventListener('click', () => hideModal(document.getElementById('period-modal')));
    }

    const toggle = document.getElementById('period-enabled');
    if (toggle && !toggle.dataset.periodBound) {
        toggle.dataset.periodBound = '1';
        toggle.addEventListener('change', () => {
            periodData.enabled = toggle.checked;
            savePeriodData();
            updatePeriodBanner(false);
            renderPeriodCalendar();
            renderPeriodPredict();
            if (toggle.checked) {
                showNotification('经期记录已启用', 'success');
                checkPeriodReminders();
            }
        });
    }

    const startBtn = document.getElementById('period-mark-start');
    if (startBtn && !startBtn.dataset.periodBound) {
        startBtn.dataset.periodBound = '1';
        startBtn.addEventListener('click', markPeriodStart);
    }

    const endBtn = document.getElementById('period-mark-end');
    if (endBtn && !endBtn.dataset.periodBound) {
        endBtn.dataset.periodBound = '1';
        endBtn.addEventListener('click', markPeriodEnd);
    }

    // v14：按日期直接设置结束日（无 max 限制，可选未来 / 任意月份）
    const endCustomBtn = document.getElementById('period-mark-end-date');
    const endDateInput = document.getElementById('period-end-date');
    if (endCustomBtn && endDateInput && !endCustomBtn.dataset.periodBound) {
        endCustomBtn.dataset.periodBound = '1';
        if (!endDateInput.value) endDateInput.value = todayISO();
        endCustomBtn.addEventListener('click', () => markPeriodEndOnDate(endDateInput.value));
    }

    // 历史记录：改期（聚焦日期框） / 编辑（跳到日历）
    const listEl = document.getElementById('period-list');
    if (listEl && !listEl.dataset.periodBound) {
        listEl.dataset.periodBound = '1';
        listEl.addEventListener('click', (e) => {
            const openBtn = e.target.closest('.pi-open');
            if (openBtn) { openPeriodRecordInCalendar(parseInt(openBtn.dataset.piOpen, 10)); return; }
            const btn = e.target.closest('.pi-edit');
            if (btn) focusPeriodEndDate(parseInt(btn.dataset.pi, 10));
        });
    }

    // v14：日历单元格点击（容器级事件委托，重绘后仍生效）
    const calGrid = document.getElementById('period-calendar-grid');
    if (calGrid && !calGrid.dataset.periodBound) {
        calGrid.dataset.periodBound = '1';
        calGrid.addEventListener('click', (e) => {
            const cell = e.target.closest('.pcal-cell[data-date]');
            if (cell) onPeriodDayClick(cell.dataset.date);
        });
    }
    const selBox = document.getElementById('period-cal-selection');
    if (selBox && !selBox.dataset.periodBound) {
        selBox.dataset.periodBound = '1';
        selBox.addEventListener('click', (e) => {
            const btn = e.target.closest('[data-pact]');
            if (btn) onPeriodSelAction(btn.dataset.pact);
        });
    }

    const prevBtn = document.getElementById('period-cal-prev');
    if (prevBtn && !prevBtn.dataset.periodBound) {
        prevBtn.dataset.periodBound = '1';
        prevBtn.addEventListener('click', () => shiftPeriodMonth(-1));
    }
    const nextBtn = document.getElementById('period-cal-next');
    if (nextBtn && !nextBtn.dataset.periodBound) {
        nextBtn.dataset.periodBound = '1';
        nextBtn.addEventListener('click', () => shiftPeriodMonth(1));
    }
    const todayBtn = document.getElementById('period-cal-today');
    if (todayBtn && !todayBtn.dataset.periodBound) {
        todayBtn.dataset.periodBound = '1';
        todayBtn.addEventListener('click', gotoPeriodThisMonth);
    }

    const clearBtn = document.getElementById('period-clear');
    if (clearBtn && !clearBtn.dataset.periodBound) {
        clearBtn.dataset.periodBound = '1';
        clearBtn.addEventListener('click', () => {
            if (!periodData.records.length) return;
            if (!confirm('清空全部经期记录？推算结果也会一并清除。')) return;
            periodData.records = [];
            periodEndTargetIndex = null;
            periodSel = null;
            savePeriodData();
            renderPeriodPanel();
        });
    }

    // 启动后加载数据并做一次提醒判定；之后每 30 分钟复核一次（跨天触发）
    loadPeriodData().then(() => {
        renderPeriodPanel();
        setTimeout(checkPeriodReminders, 6000);
    });
    if (!periodTicker) {
        periodTicker = setInterval(() => { if (!document.hidden) checkPeriodReminders(); }, 30 * 60 * 1000);
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initPeriodModule);
} else {
    initPeriodModule();
}

window.initPeriodModule = initPeriodModule;
window.openPeriodPanel = openPeriodPanel;
window.markPeriodEndOnDate = markPeriodEndOnDate;
window.focusPeriodEndDate = focusPeriodEndDate;
window.openPeriodRecordInCalendar = openPeriodRecordInCalendar;
window.onPeriodDayClick = onPeriodDayClick;
