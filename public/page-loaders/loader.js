// One quiet, tenant-neutral loader: a single pulsing hairline with a
// status label. Mounted into an empty <app-root> until Angular renders.
(() => {
  class PageLoader extends HTMLElement {
    connectedCallback() {
      if (this.firstElementChild) return;
      this.setAttribute('role', 'status');
      this.setAttribute(
        'aria-label',
        document.documentElement.lang.startsWith('ar') ? 'جارٍ التحميل' : 'Loading page',
      );
      this.append(document.createElement('span'));
    }
  }
  customElements.define('cj-page-loader', PageLoader);
  const emptyRoot = document.querySelector('app-root:empty');
  if (emptyRoot) emptyRoot.append(document.createElement('cj-page-loader'));
})();
