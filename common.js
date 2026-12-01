// Google Analytics (本番ドメインのみ計測)
(function initAnalytics() {
  window.dataLayer = window.dataLayer || [];
  window.gtag = window.gtag || function(){ window.dataLayer.push(arguments); };
  if (location.hostname === 'takatowakuda.com' || location.hostname === 'www.takatowakuda.com') {
    if (!document.querySelector('script[src*="googletagmanager.com/gtag/js"]')) {
      const gs = document.createElement('script');
      gs.async = true;
      gs.src = 'https://www.googletagmanager.com/gtag/js?id=G-5XPYDMQ921';
      document.head.appendChild(gs);
      window.gtag('js', new Date());
      window.gtag('config', 'G-5XPYDMQ921');
    }
  }
})();

// 共通トースト通知
window.showToast = function showToast(message, type = 'info', duration = 3200) {
  const text = String(message ?? '').trim();
  if (!text) return;

  let container = document.getElementById('site-toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'site-toast-container';
    container.className = 'site-toast-container';
    container.setAttribute('aria-live', 'polite');
    (document.body || document.documentElement).appendChild(container);
  }

  const toast = document.createElement('div');
  toast.className = `site-toast is-${type}`;
  toast.setAttribute('role', type === 'error' ? 'alert' : 'status');
  toast.textContent = text;
  container.appendChild(toast);

  requestAnimationFrame(() => toast.classList.add('is-visible'));

  setTimeout(() => {
    toast.classList.remove('is-visible');
    setTimeout(() => {
      toast.remove();
      if (container.childElementCount === 0) container.remove();
    }, 220);
  }, duration);
};

function makeAutocomplete(input, getNames) {
  let panel = null, activeIdx = -1;

  function close() { panel?.remove(); panel = null; activeIdx = -1; }

  function pick(name) {
    input.value = name;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    close();
  }

  function open() {
    close();
    const q = input.value.trim().toLowerCase();
    const names = getNames();
    const list = q ? names.filter(n => n.toLowerCase().startsWith(q)) : names;
    if (!list.length) return;
    const rect = input.getBoundingClientRect();
    panel = document.createElement('div');
    panel.className = 'ac-list';
    panel.style.cssText = `position:fixed;top:${rect.bottom + 2}px;left:${rect.left}px;width:${rect.width}px`;
    list.forEach(name => {
      const item = document.createElement('div');
      item.className = 'ac-item';
      item.textContent = name;
      item.addEventListener('pointerdown', e => e.preventDefault());
      item.addEventListener('click', () => pick(name));
      panel.appendChild(item);
    });
    document.body.appendChild(panel);
  }

  input.addEventListener('focus', open);
  input.addEventListener('input', open);
  input.addEventListener('blur', () => setTimeout(close, 100));
  input.addEventListener('keydown', e => {
    if (!panel) return;
    const items = panel.querySelectorAll('.ac-item');
    if (!items.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); activeIdx = Math.min(activeIdx + 1, items.length - 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); activeIdx = Math.max(activeIdx - 1, 0); }
    else if (e.key === 'Enter' && activeIdx >= 0) { e.preventDefault(); pick(items[activeIdx].textContent); return; }
    else if (e.key === 'Escape') { close(); return; }
    else return;
    items.forEach((el, i) => el.classList.toggle('ac-active', i === activeIdx));
    items[activeIdx]?.scrollIntoView({ block: 'nearest' });
  });

  return { close, open };
}

document.addEventListener("DOMContentLoaded", () => {
  const path = location.pathname;
  const isRoot = path === "/" || path === "/index.html";
  const is404 = path === "/404.html" || document.title === "404 Not Found";
  const isFullscreenApp =
    path.startsWith("/jr-map") ||
    path.startsWith("/mahjong-table") ||
    path.startsWith("/timer");

  if (!isRoot && !is404 && !path.startsWith("/mahjong-table") && !document.querySelector(".back-fab")) {
    const btn = document.createElement("button");
    btn.className = "back-fab";
    btn.type = "button";
    btn.setAttribute("aria-label", "前のページに戻る");
    btn.innerHTML = `
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
        <path d="M15 18l-6-6 6-6"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"/>
      </svg>
    `;
    btn.addEventListener("click", () => {
      const parts = path.replace(/\/$/, "").split("/");
      parts.pop();
      location.href = parts.join("/") + "/" || "/";
    });

    document.body.appendChild(btn);
  }

  if (!isRoot && !is404 && !isFullscreenApp) {
    document.body.classList.add("has-site-footer");
    if (!document.querySelector(".site-footer")) {
      const footer = document.createElement("footer");
      footer.className = "site-footer";
      footer.innerHTML = `<p class="site-footer-copy">© 2026 Takato Wakuda</p>`;
      document.body.appendChild(footer);
    }
  }
});