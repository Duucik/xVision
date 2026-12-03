// Apply the saved palette before the document paints, including newly opened coach frames.
(() => {
  function apply(value) {
    const theme = value === 'light' || value === 'evening' ? value : 'dark';
    document.documentElement.dataset.theme = theme;
    for (const button of document.querySelectorAll('[data-ui-theme]')) {
      button.setAttribute('aria-pressed', String(button.dataset.uiTheme === theme));
    }
  }

  if (window.parent !== window) {
    window.addEventListener('message', event => {
      if (event.source === window.parent && event.data?.type === 'coach-theme') apply(event.data.theme);
    });
  }
  apply(window.api?.getUiTheme?.());
  document.addEventListener('DOMContentLoaded', () => apply(document.documentElement.dataset.theme));
  window.api?.onUiTheme?.(apply);
})();
