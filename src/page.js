// Moving between pages without reloading: the next page is fetched ahead of time, the old one
// fades into the background color, and the new one is put in its place, fades in and drifts up.
// Opened straight from a folder (file://), where fetching isn't allowed, links load normally.
// Loaded in the head, so a page starts out covered.
{
  const LEAVE_TIME = 250; // same as .is-leaving in styles.css
  const LONGEST_WAIT = 600; // for images still loading
  const state = document.documentElement.classList;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const canSwap = location.protocol !== 'file:';
  const wait = (time) => new Promise((resolve) => setTimeout(resolve, time));
  if (!reducedMotion.matches) state.add('is-arriving');

  // Tablets and sideways phones get the desktop layout, scaled down. Computers ignore this.
  const phone = matchMedia('(max-width: 700px)'); // same as in styles.css
  const upright = matchMedia('(orientation: portrait)');
  function setScale() {
    const isPhone = Math.min(screen.width, screen.height) < 600 && upright.matches;
    document.querySelector('meta[name=viewport]').content = `width=${isPhone ? 'device-width' : 1280}`;
  }
  setScale();
  upright.addEventListener('change', setScale);
  // The two layouts work differently, so the page starts over when it switches.
  phone.addEventListener('change', () => (canSwap ? go(location.href, false) : location.reload()));

  if (canSwap) history.scrollRestoration = 'manual';

  let leaving; // tells the current page's script to stop when the page is replaced
  let latest = 0; // the most recent move, so a quicker second click wins

  const pages = new Map();
  function fetchPage(address) {
    const key = address.split('#')[0];
    if (!pages.has(key)) {
      const page = fetch(key).then((response) => {
        if (!response.ok) throw new Error(`${response.status} for ${key}`);
        return response.text();
      });
      page.catch(() => pages.delete(key));
      pages.set(key, page);
    }
    return pages.get(key);
  }

  const loaded = (el) => new Promise((resolve) => {
    if (el.complete || el.readyState >= 2) return resolve();
    for (const type of ['load', 'loadeddata', 'error']) el.addEventListener(type, resolve, { once: true });
  });
  const onScreen = (el) => {
    const box = el.getBoundingClientRect();
    return box.width > 0 && box.bottom > 0 && box.top < innerHeight;
  };

  async function arrive(project) {
    leaving = new AbortController();
    if (document.body.matches('.index')) startIndex(leaving.signal, project);
    if (document.body.matches('.project')) (phone.matches ? startPhoneProject : startProject)(leaving.signal);
    if (canSwap) {
      fetchPage(location.href).catch(() => {}); // for coming back here
      for (const link of document.querySelectorAll('a[href]')) {
        if (!staysOnSite(link)) continue;
        if (link.matches('.card a')) link.addEventListener('pointerenter', () => fetchPage(link.href).catch(() => {}));
        else fetchPage(link.href).catch(() => {});
      }
    }
    const images = [...document.querySelectorAll('.media')].filter(onScreen);
    await Promise.race([Promise.all(images.map(loaded)), wait(LONGEST_WAIT)]);
    // Two frames, so the covered page is drawn once and there is something to fade from.
    requestAnimationFrame(() => requestAnimationFrame(() => state.remove('is-arriving')));
  }

  async function go(address, isNew) {
    const move = ++latest;
    // The project to come back to stays out of the address: the preview on claude.ai reacts to it.
    const [path, project = ''] = address.split('#');
    if (!reducedMotion.matches) state.add('is-leaving');
    const faded = wait(reducedMotion.matches ? 0 : LEAVE_TIME);
    if (!canSwap) {
      await faded;
      location.href = address;
      return;
    }
    try {
      const [html] = await Promise.all([fetchPage(address), faded]);
      if (move !== latest) return;
      const next = new DOMParser().parseFromString(html, 'text/html');
      leaving.abort();
      if (isNew) history.pushState(null, '', path);
      if (!reducedMotion.matches) state.add('is-arriving');
      state.remove('is-leaving');
      document.title = next.title;
      document.body.replaceWith(document.adoptNode(next.body));
      scrollTo(0, 0);
      arrive(decodeURIComponent(project));
    } catch {
      if (move !== latest) return;
      if (isNew) location.href = address;
      else location.reload();
    }
  }

  const staysOnSite = (link) => !link.target && !/^(#|[a-z]+:)/i.test(link.getAttribute('href'));

  addEventListener('DOMContentLoaded', () => arrive(decodeURIComponent(location.hash.slice(1))));
  document.addEventListener('click', (event) => {
    const link = event.target.closest('a[href]');
    if (!link || event.defaultPrevented || !staysOnSite(link)) return;
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return; // opening a new tab
    event.preventDefault();
    go(link.href, true);
  });
  // Makes casual saving of images and videos harder. It can't stop screenshots or downloads.
  for (const type of ['contextmenu', 'dragstart']) {
    document.addEventListener(type, (event) => { if (event.target.closest?.('.card-image, .slides')) event.preventDefault(); });
  }
  if (canSwap) addEventListener('popstate', () => go(location.href, false));
  // The Back button can bring a page back as it was left, which is covered.
  addEventListener('pageshow', (event) => { if (event.persisted) state.remove('is-leaving'); });
}
