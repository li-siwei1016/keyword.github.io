/**
 * message-popup.js - 后台新消息弹窗（参考微信消息横幅）
 * · 所有聊天消息统一走 addMessage()，core.js 会把「对方消息」转交给 _onIncomingPartnerMessage
 * · 页面处于后台 / 主页 / 其它弹窗覆盖聊天页时，弹出类微信消息弹窗
 * · 浏览器标签页真正隐藏时先入队，回到前台后再依次弹出
 * · 点击弹窗直接回到聊天并清除未读红点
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

    function anyVisibleModal() {
        try {
            return Array.prototype.some.call(document.querySelectorAll('.modal'), function (m) {
                var cs = getComputedStyle(m);
                return cs.display !== 'none' && cs.visibility !== 'hidden' && parseFloat(cs.opacity || '1') > 0;
            });
        } catch (e) { return false; }
    }

    // 聊天界面是否正在前台（没有被主页 / 弹窗 / 标签页隐藏遮挡）
    function isChatForeground() {
        if (document.hidden || document.visibilityState === 'hidden') return false;
        try { if (window.isHomeOpen && window.isHomeOpen()) return false; } catch (e) {}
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
        if (!node || !node.parentNode) return;
        node.classList.add('mpop-hiding');
        setTimeout(function () { if (node.parentNode) node.parentNode.removeChild(node); }, 240);
        var i = live.indexOf(node);
        if (i >= 0) live.splice(i, 1);
        relayout();
    }

    function dismissAll() {
        live.slice().forEach(dismiss);
    }

    function relayout() {
        live.forEach(function (node, i) {
            node.style.top = (12 + i * 84) + 'px';
            node.style.zIndex = String(12000 + i);
        });
    }

    function esc(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    /**
     * 弹出一条类微信消息弹窗
     * @param {{name:string, text:string, avatar:string, ts:number}} info
     */
    function showPartnerMessagePopup(info) {
        info = info || {};
        var host = document.body;
        if (!host) return null;

        // 同屏最多 3 条，超出时移除最旧的一条
        while (live.length >= STACK_LIMIT) dismiss(live[0]);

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
                '<button class="mpop-close" type="button" title="关闭"><i class="fas fa-xmark"></i></button>' +
            '</div>';

        host.appendChild(node);
        live.push(node);
        relayout();

        var timer = setTimeout(function () { dismiss(node); }, 6500);
        node.addEventListener('click', function (e) {
            if (e.target.closest('.mpop-close')) { clearTimeout(timer); dismiss(node); return; }
            clearTimeout(timer);
            goToChat();
        });
        node.addEventListener('keydown', function (e) {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); clearTimeout(timer); goToChat(); }
        });
        // 鼠标悬停时暂停自动消失
        node.addEventListener('mouseenter', function () { clearTimeout(timer); });
        node.addEventListener('mouseleave', function () { timer = setTimeout(function () { dismiss(node); }, 2500); });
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
     * 未读红点在 core.js / home.js 中处理，这里只负责后台弹窗
     */
    window._onIncomingPartnerMessage = function (msg) {
        var info = buildInfo(msg);
        if (document.hidden || document.visibilityState === 'hidden') {
            pending.push(info);
            if (pending.length > QUEUE_LIMIT) pending.shift();
            return;
        }
        // 聊天页正在前台 → 用户能直接看到，不弹浮层；否则弹出微信式横幅
        if (isChatForeground()) return;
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
    window._flushPartnerMsgPopups = function () {
        var items = pending.splice(0);
        items.slice(-STACK_LIMIT).forEach(function (it) { showPartnerMessagePopup(it); });
        return items.length;
    };
})();
