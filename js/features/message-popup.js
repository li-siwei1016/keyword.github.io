/**
 * message-popup.js - 全场景新消息弹窗（参考微信消息横幅）
 * · 所有聊天消息统一走 addMessage()，core.js 会把「对方消息」转交给 _onIncomingPartnerMessage
 * · v17：仅在「聊天页面前台」时不弹消息弹窗；主页面 / 朋友圈全屏页 / 设置 /
 *        任意弹窗等其它所有页面照常弹出；红点由 home.js 照常记录
 * · v16：弹窗去掉叉号，仅保留「上滑划走 / 点击跳转 / 自动消失」三种关闭方式
 * · v15：页面切到后台（退出网址、切到手机其它页面）时立即发浏览器系统通知，
 *        同时入队，回到前台后依次补弹应用内横幅
 * · v15：横幅支持「上滑划走」手势（拖动跟随 + 阈值 dismiss + 回弹 + 防误触点击）
 * · 点击弹窗默认回到聊天并清除未读红点；info.onClick 可自定义点击行为
 */
(function () {
    'use strict';

    var QUEUE_LIMIT = 5;
    var STACK_LIMIT = 3;
    var pending = [];          // 标签页隐藏期间攒下的消息
    var live = [];             // 当前屏幕上的弹窗节点
    var seq = 0;

    function partnerName() {
        try {
            if (typeof settings !== 'undefined' && settings && settings.partnerName) return String(settings.partnerName);
        } catch (e) {}
        var el = document.getElementById('partner-name');
        return (el && el.textContent && el.textContent.trim()) || '梦角';
    }

    function partnerAvatar() {
        try {
            var img = document.querySelector('#partner-avatar img');
            if (img && img.getAttribute('src')) return img.getAttribute('src');
        } catch (e) {}
        return '';
    }

    function messagePreview(msg) {
        if (!msg) return '发来了一条消息';
        if (msg.image) return '[图片] ' + (msg.text || '');
        if (msg.type === 'redpacket') return '[红包] ' + (msg.text || '给你发了一个红包');
        if (msg.type === 'call-event') return (msg.text || '通话记录');
        var t = String(msg.text == null ? '' : msg.text).replace(/\s+/g, ' ').trim();
        if (!t) return '发来了一条消息';
        return t.length > 70 ? t.slice(0, 70) + '…' : t;
    }

    /* 浏览器系统通知：页面在后台 / 已退出网址到手机其它页面时也能收到 */
    function fireSystemNotification(info) {
        try {
            if (!('Notification' in window)) return;
            if (Notification.permission !== 'granted') return;
            // 与 data.js 的 _sendPartnerNotification 共享去重，避免同一条消息弹两次
            var key = String(info && info.name || '') + '|' + String(info && info.text || '');
            var now = Date.now();
            if (window.__lastSystemNotif && window.__lastSystemNotif.key === key &&
                now - window.__lastSystemNotif.at < 1500) return;
            window.__lastSystemNotif = { key: key, at: now };

            var icon = (info && info.avatar) ||
                ((document.querySelector('#partner-avatar img') || {}).src || undefined);
            var n = new Notification((info && info.name) || '传讯', {
                body: (info && info.text) || '对方发来了消息',
                icon: icon,
                tag: 'partner-msg-' + now,
                renotify: true
            });
            n.onclick = function () {
                try { window.focus(); } catch (e) {}
                try { n.close(); } catch (e) {}
                try { goToChat(); } catch (e) {}
            };
            setTimeout(function () { try { n.close(); } catch (e) {} }, 9000);
        } catch (e) {}
    }

    function anyVisibleModal() {
        try {
            return Array.prototype.some.call(document.querySelectorAll('.modal'), function (m) {
                var cs = getComputedStyle(m);
                return cs.display !== 'none' && cs.visibility !== 'hidden' && parseFloat(cs.opacity || '1') > 0;
            });
        } catch (e) { return false; }
    }

    /* v16：是否处于主页面。优先用 home.js 暴露的状态，再用 DOM 实际显示兜底 */
    function isHomeOpenNow() {
        try { if (window.isHomeOpen && window.isHomeOpen()) return true; } catch (e) {}
        try {
            var hp = document.getElementById('home-page');
            if (hp && getComputedStyle(hp).display !== 'none') return true;
        } catch (e) {}
        return false;
    }

    /* v17：是否处于「聊天页面前台」。
       仅当页面可见、且没有主页面 / 朋友圈全屏页 / 任意弹窗覆盖时，才算聊天页前台。
       该状态下不弹消息弹窗；其它所有页面都弹。 */
    function isChatForeground() {
        if (document.hidden || document.visibilityState === 'hidden') return false;
        // 主页面（home.js 状态优先，DOM 实际显示兜底）
        try { if (window.isHomeOpen && window.isHomeOpen()) return false; } catch (e) {}
        try {
            var hp = document.getElementById('home-page');
            if (hp && getComputedStyle(hp).display !== 'none') return false;
        } catch (e) {}
        // 朋友圈全屏页：.moments-page 不是 .modal，需单独判断
        try {
            var mm = document.getElementById('moments-modal');
            if (mm && getComputedStyle(mm).display !== 'none') return false;
        } catch (e) {}
        // 任意可见弹窗（设置 / 字卡库 / TA 的生活 / TA 的手机 / 经期 …）
        return !anyVisibleModal();
    }

    function goToChat() {
        try { if (window.hideHomePage) window.hideHomePage(); } catch (e) {}
        try { if (window.clearChatUnread) window.clearChatUnread(); } catch (e) {}
        // 朋友圈面板有自己的打开状态，优先走它的关闭按钮
        try {
            const mm = document.getElementById('moments-modal');
            const mb = document.getElementById('close-moments');
            if (mm && mb && getComputedStyle(mm).display !== 'none') mb.click();
        } catch (e) {}
        try {
            Array.prototype.forEach.call(document.querySelectorAll('.modal'), function (m) {
                if (getComputedStyle(m).display === 'none') return;
                if (typeof window.hideModal === 'function') {
                    try { window.hideModal(m); } catch (e) { m.style.display = 'none'; }
                } else {
                    m.style.display = 'none';
                }
            });
        } catch (e) {}
        try {
            const cc = document.getElementById('chat-container');
            if (cc) requestAnimationFrame(function () { cc.scrollTop = cc.scrollHeight; });
        } catch (e) {}
        dismissAll();
    }

    function dismiss(node) {
        // v15：无论节点是否还在 DOM 中，都必须先从 live 队列移除，
        // 否则 showPartnerMessagePopup 的 while(live.length >= STACK_LIMIT) 会死循环
        var i = live.indexOf(node);
        if (i >= 0) live.splice(i, 1);
        if (!node || !node.parentNode) { relayout(); return; }
        node.classList.add('mpop-hiding');
        setTimeout(function () { if (node.parentNode) node.parentNode.removeChild(node); }, 240);
        relayout();
    }

    function dismissAll() {
        live.slice().forEach(dismiss);
    }

    // v15：层级基数提升，确保盖过启动声明、设置弹层与所有 JS 注入遮罩 —— 任何界面都能看到
    function relayout() {
        live.forEach(function (node, i) {
            node.style.top = (12 + i * 84) + 'px';
            node.style.zIndex = String(1000000 + i);
        });
    }

    function esc(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    /**
     * 弹出一条类微信消息弹窗
     * @param {{name:string, text:string, avatar:string, ts:number, onClick?:Function}} info
     */
    function showPartnerMessagePopup(info) {
        info = info || {};
        var host = document.body;
        if (!host) return null;

        // v17：仅在聊天页面前台不弹消息弹窗（红点仍会记录）；
        // 主页面 / 朋友圈 / 任意弹窗等其它页面照常弹出
        if (isChatForeground()) return null;

        // 同屏最多 3 条，超出时移除最旧的一条（带迭代保护，杜绝意外死循环）
        var guard = 0;
        while (live.length >= STACK_LIMIT && guard++ < 12) dismiss(live[0]);

        var node = document.createElement('div');
        node.className = 'mpop-banner';
        node.id = 'mpop-banner-' + (++seq);
        node.setAttribute('role', 'button');
        node.setAttribute('tabindex', '0');
        var av = info.avatar
            ? '<img class="mpop-av-img" src="' + esc(info.avatar) + '" alt="">'
            : '<i class="fas fa-user-circle mpop-av-icon"></i>';
        node.innerHTML =
            '<div class="mpop-av">' + av + '</div>' +
            '<div class="mpop-body">' +
                '<div class="mpop-line1"><span class="mpop-name">' + esc(info.name || '梦角') + '</span>' +
                '<span class="mpop-time">现在</span></div>' +
                '<div class="mpop-text">' + esc(info.text || '发来了一条消息') + '</div>' +
            '</div>' +
            '<div class="mpop-side">' +
                '<span class="mpop-badge">1</span>' +
            '</div>' +
            '<span class="mpop-swipe-tip">上滑关闭</span>';

        host.appendChild(node);
        live.push(node);
        relayout();

        var timer = setTimeout(function () { dismiss(node); }, 6500);

        function activate() {
            // 上滑划走后浏览器会补发一次 click，屏蔽掉，避免误跳转
            if (node.dataset.swiped === '1') { node.dataset.swiped = ''; return; }
            clearTimeout(timer);
            if (typeof info.onClick === 'function') {
                try { info.onClick(); } catch (e) {}
                dismissAll();
                return;
            }
            goToChat();
        }

        node.addEventListener('click', function () { activate(); });
        node.addEventListener('keydown', function (e) {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activate(); }
        });
        // 鼠标悬停时暂停自动消失
        node.addEventListener('mouseenter', function () { clearTimeout(timer); });
        node.addEventListener('mouseleave', function () { timer = setTimeout(function () { dismiss(node); }, 2500); });

        /* ---------------- v15：上滑划走手势（Pointer Events，鼠标/触摸通用） ---------------- */
        var dragging = false, startY = 0, lastDy = 0, moved = false;
        function pointY(e) {
            if (typeof e.clientY === 'number') return e.clientY;
            if (e.touches && e.touches.length) return e.touches[0].clientY;
            if (e.changedTouches && e.changedTouches.length) return e.changedTouches[0].clientY;
            return 0;
        }
        node.addEventListener('pointerdown', function (e) {
            dragging = true; moved = false; lastDy = 0;
            startY = pointY(e);
            clearTimeout(timer);
            node.classList.remove('mpop-snapback');
            node.classList.add('mpop-dragging');
            try { node.setPointerCapture && node.setPointerCapture(e.pointerId); } catch (err) {}
        });
        node.addEventListener('pointermove', function (e) {
            if (!dragging) return;
            var dy = pointY(e) - startY;
            if (dy > 0) dy = dy * 0.25;              // 下滑给一点阻尼，不跟手
            lastDy = dy;
            if (Math.abs(dy) > 6) moved = true;
            node.style.transform = 'translateX(-50%) translateY(' + dy + 'px)';
            node.style.opacity = String(Math.max(0.35, 1 - Math.abs(Math.min(0, dy)) / 150));
            if (e.cancelable) e.preventDefault();
        });
        function endDrag() {
            if (!dragging) return;
            dragging = false;
            node.classList.remove('mpop-dragging');
            if (lastDy <= -48) {
                // 划走：向上飞出并移除
                node.dataset.swiped = '1';
                node.classList.add('mpop-swiped');
                node.style.transform = 'translateX(-50%) translateY(-130px)';
                node.style.opacity = '0';
                clearTimeout(timer);
                var i = live.indexOf(node);
                if (i >= 0) live.splice(i, 1);
                relayout();
                setTimeout(function () { if (node.parentNode) node.parentNode.removeChild(node); }, 260);
            } else {
                // 回弹
                node.classList.add('mpop-snapback');
                node.style.transform = 'translateX(-50%) translateY(0)';
                node.style.opacity = '1';
                timer = setTimeout(function () { dismiss(node); }, 2600);
            }
        }
        node.addEventListener('pointerup', endDrag);
        node.addEventListener('pointercancel', endDrag);
        node.addEventListener('lostpointercapture', endDrag);
        // 触摸兜底：部分移动浏览器在 pointer 事件被取消时仍需收尾
        node.addEventListener('touchend', function () { if (dragging) endDrag(); });

        return node;
    }

    function buildInfo(msg) {
        return {
            name: partnerName(),
            text: messagePreview(msg),
            avatar: partnerAvatar(),
            ts: Date.now()
        };
    }

    /**
     * 由 core.js addMessage 调用：收到一条对方消息
     * 未读红点在 core.js / home.js 中处理，这里只负责全场景弹窗与系统通知
     */
    window._onIncomingPartnerMessage = function (msg) {
        var info = buildInfo(msg);
        if (document.hidden || document.visibilityState === 'hidden') {
            // 已退出网址 / 切到手机其它页面：立即发系统通知，同时入队等回前台补弹
            fireSystemNotification(info);
            pending.push(info);
            if (pending.length > QUEUE_LIMIT) pending.shift();
            return;
        }
        // v17：仅聊天页前台不弹（拦截放在 showPartnerMessagePopup 里，两个入口都覆盖），
        // 主页面 / 朋友圈全屏页 / 其它弹窗界面照常弹出
        showPartnerMessagePopup(info);
    };

    // 标签页从后台回到前台：把攒下的消息依次弹出
    document.addEventListener('visibilitychange', function () {
        if (document.visibilityState !== 'visible' || !pending.length) return;
        var items = pending.splice(0);
        setTimeout(function () {
            items.slice(-STACK_LIMIT).forEach(function (it, i) {
                setTimeout(function () { showPartnerMessagePopup(it); }, i * 380);
            });
        }, 320);
    });

    // 兜底：若 core.js 在模块加载前就收到过消息，补处理一遍
    try {
        var early = window.__pendingPartnerMsgHooks;
        if (Array.isArray(early) && early.length) {
            early.forEach(function (m) { window._onIncomingPartnerMessage(m); });
            window.__pendingPartnerMsgHooks = [];
        }
    } catch (e) {}

    window.showPartnerMessagePopup = showPartnerMessagePopup;
    window.isChatForeground = isChatForeground;
    window.isChatPageForeground = isChatForeground;   // v17：语义化别名，供验证/外部使用
    window.isHomeOpenNow = isHomeOpenNow;
    window._flushPartnerMsgPopups = function () {
        var items = pending.splice(0);
        items.slice(-STACK_LIMIT).forEach(function (it) { showPartnerMessagePopup(it); });
        return items.length;
    };
    // 供外部（朋友圈回复等）发一条带自定义跳转的提醒
    window.showPartnerNotice = function (name, text, onClick) {
        return showPartnerMessagePopup({
            name: name || partnerName(),
            text: text || '回复了你',
            avatar: partnerAvatar(),
            ts: Date.now(),
            onClick: onClick || null
        });
    };
})();
