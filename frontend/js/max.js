/* Интеграция с мессенджером MAX (MAX Bridge).

   Подключается скриптом https://st.max.ru/js/max-web-app.js (см. index.html).
   Скрипт создаёт window.WebApp и вне MAX, поэтому «внутри ли мы MAX»
   определяем по platform/initData (см. isMAX). Вне мини-приложения все
   методы ниже безопасно ничего не делают — приложение работает как сайт. */

const maxApp = {
  /** Запущены ли мы внутри мини-приложения MAX.

      Скрипт Bridge определяет window.WebApp и в обычном браузере,
      поэтому ориентируемся на platform/initData — их MAX передаёт только
      при запуске мини-приложения (через hash URL). */
  get isMAX() {
    try {
      const wb = window.WebApp;
      return Boolean(wb && (wb.platform || wb.initData));
    } catch (_) {
      return false;
    }
  },

  /** Пользователь MAX из initDataUnsafe (id, first_name, …) или null */
  user() {
    try {
      return window.WebApp?.initDataUnsafe?.user ?? null;
    } catch (_) {
      return null;
    }
  },

  /**
   * Тактильная обратная связь (только в мобильном MAX).
   * kind: 'soft' | 'light' | 'medium' | 'heavy' | 'rigid' — impactOccurred,
   *       'success' | 'error' | 'warning' — notificationOccurred,
   *       'selection' — selectionChanged.
   */
  haptic(kind = "light") {
    if (!this.isMAX) return;
    try {
      const h = window.WebApp?.HapticFeedback;
      if (!h) return;
      let res;
      if (kind === "selection") res = h.selectionChanged();
      else if (["success", "error", "warning"].includes(kind))
        res = h.notificationOccurred(kind);
      else res = h.impactOccurred(kind);
      res?.catch?.(() => {});
    } catch (_) { /* вибрация недоступна — игнорируем */ }
  },

  /** Открыть ссылку: в MAX — через Bridge (внешний браузер), иначе — обычным способом */
  openLink(url) {
    if (this.isMAX) {
      try {
        if (window.WebApp?.openLink) {
          window.WebApp.openLink(url)?.catch?.(() => {});
          return;
        }
      } catch (_) { /* fallthrough */ }
    }
    window.open(url, "_blank", "noopener,noreferrer");
  },
};

/* Кнопка «Назад» в шапке MAX: закрывает открытую шторку.
   Вызывается из app.js после загрузки DOM. */
function maxInit() {
  if (!maxApp.isMAX) return;
  try {
    const bb = window.WebApp?.BackButton;
    if (!bb) return;
    bb.onClick(() => {
      const sheet = document.querySelector("#sheet");
      if (sheet?.classList.contains("open")) closeSheet();
    });
  } catch (_) { /* Bridge недоступен */ }
}

/* Показать/скрыть кнопку «Назад» при открытии/закрытии шторки */
function maxBack(show) {
  if (!maxApp.isMAX) return;
  try {
    const bb = window.WebApp?.BackButton;
    if (!bb) return;
    if (show) bb.show();
    else bb.hide();
  } catch (_) { /* Bridge недоступен */ }
}