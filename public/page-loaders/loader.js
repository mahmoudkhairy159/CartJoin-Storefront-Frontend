// Each mounted loader keeps its design for the duration of that wait.
(() => {
  const directory = new URL('.', document.currentScript.src);
  const designs = ['sketch', 'parcel', 'rolling'];
  let previous;
  class CartJoinLoader extends HTMLElement {
    connectedCallback() {
      if (this.firstElementChild) return;
      const choices = designs.filter(design => design !== previous);
      previous = choices[Math.floor(Math.random() * choices.length)];
      const icon = new Image(56, 56);
      icon.alt = document.documentElement.lang.startsWith('ar') ? 'جارٍ التحميل' : 'Loading page';
      icon.src = new URL(previous + '.svg', directory).href;
      this.setAttribute('role', 'status');
      const picture = document.createElement('picture');
      const still = document.createElement('source');
      still.media = '(prefers-reduced-motion: reduce)';
      still.srcset = new URL('still.svg', directory).href;
      picture.append(still, icon);
      this.append(picture);
    }
  }
  customElements.define('cj-page-loader', CartJoinLoader);
  const emptyRoot = document.querySelector('app-root:empty');
  if (emptyRoot) emptyRoot.append(document.createElement('cj-page-loader'));
})();
