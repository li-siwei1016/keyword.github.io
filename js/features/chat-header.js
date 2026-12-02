/**
 * chat-header.js - 聊天页顶部栏：固定常驻显示
 * · 顶栏始终固定在聊天页面顶部，不随消息滚动而滑动，也不需要长按唤出
 * · 保留 setChatHeaderCollapsed / toggleChatHeader 接口，供新手引导等旧代码安全调用
 *   （调用后始终保证顶栏可见，不再折叠）
 */
(function () {
    function setHeaderCollapsed(collapsed) {
        // 顶栏常驻：无论传入何值，都移除折叠状态，保证始终可见
        document.body.classList.remove('chat-header-collapsed');
    }
    function toggleHeader() {
        // 常驻模式下无需切换，仅确保顶栏可见
        setHeaderCollapsed(false);
    }

    function boot() {
        setHeaderCollapsed(false);
        // 兜底：清理历史版本可能残留的一次性长按提示气泡
        const oldTip = document.getElementById('chat-header-tip');
        if (oldTip) oldTip.remove();
        // 顶栏改为常驻固定后，默认保持清晰可读；
        // 仅在用户从未在「设置 → 顶栏始终清晰」配置过时生效，已保存的偏好不覆盖
        try {
            if (localStorage.getItem('headerAlwaysClear') === null) {
                localStorage.setItem('headerAlwaysClear', 'true');
                const st = document.getElementById('header-clear-override');
                if (st) st.textContent = '.header { opacity: 1 !important; }';
            }
        } catch (e) {}
    }

    window.toggleChatHeader = toggleHeader;
    window.setChatHeaderCollapsed = setHeaderCollapsed;

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }
})();
