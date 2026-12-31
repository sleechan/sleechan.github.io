// Projects index: filters, scrolling that snaps from project to project, and the side title
// that follows the scroll or the mouse. Started by page.js, which ends `signal` when the page is replaced.
function startIndex(signal, linked) {
  const cards = [...document.querySelectorAll('.card')];
  const buttons = [...document.querySelectorAll('[data-filter]')];
  const titles = new Map([...document.querySelectorAll('[data-title]')].map((el) => [el.dataset.title, el]));
  const list = document.querySelector('.titles ol');
  const toTop = document.querySelector('.to-top');
  // Remembered while someone goes into a project or the About page and back.
  const remember = (key, value) => { try { sessionStorage.setItem(key, value); } catch {} };
  const recall = (key) => { try { return sessionStorage.getItem(key); } catch { return null; } };
  let active = ''; // the tags of the filter that is on, or '' for all projects
  let pointed = null;

  const visibleCards = () => cards.filter((card) => !card.hidden);
  // How far a card's center is from the middle of the window. Negative means above it.
  function offset(card) {
    const box = card.getBoundingClientRect();
    return box.top + box.height / 2 - innerHeight / 2;
  }
  const closest = (list) => list.reduce((a, b) => (Math.abs(offset(b)) < Math.abs(offset(a)) ? b : a));

  function updateCurrent() {
    const visible = visibleCards();
    const spacing = visible.length > 1 ? offset(visible[1]) - offset(visible[0]) : innerHeight;
    for (const card of visible) {
      const near = Math.max(0, 1 - Math.abs(offset(card)) / spacing);
      card.style.setProperty('--focus', (near * near * (3 - 2 * near)).toFixed(4));
    }

    const main = closest(visible);
    toTop.classList.toggle('is-shown', visible.indexOf(main) >= 2);
    const current = pointed ?? main;
    let row = 0;
    for (const [slug, title] of titles) {
      title.classList.toggle('is-current', slug === current.id);
      if (slug === current.id) list.style.setProperty('--current', row);
      if (!title.hidden) row += 1;
    }
  }

  // Moves to a project. CSS keeps the page snapped in place, so that is off during the move.
  const MOVE_TIME = 700;
  const root = document.documentElement;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let frame = 0;
  let destination = null;

  function stopMoving() {
    cancelAnimationFrame(frame);
    destination = null;
    root.style.scrollSnapType = '';
  }
  function moveTo(card) {
    stopMoving();
    const from = scrollY;
    const distance = offset(card);
    if (reducedMotion.matches) return scrollTo(0, from + distance);
    destination = card;
    root.style.scrollSnapType = 'none';
    const start = performance.now();
    const tick = (now) => {
      const progress = Math.min(1, Math.max(0, now - start) / MOVE_TIME);
      scrollTo(0, from + distance * (1 - (1 - progress) ** 4));
      if (progress < 1) frame = requestAnimationFrame(tick);
      else stopMoving();
    };
    frame = requestAnimationFrame(tick);
  }
  function step(direction) {
    const visible = visibleCards();
    const from = visible.indexOf(destination ?? closest(visible));
    const next = visible[from + direction];
    if (next) moveTo(next);
  }

  // One flick of the wheel or trackpad moves one project. A trackpad keeps sending smaller and
  // smaller movements after the fingers lift, so within a gesture only steady or growing ones count.
  const STEP_PAUSE = 350;
  const GESTURE_GAP = 150;
  const MIN_DISTANCE = 30;
  let recent = [];
  let travelled = 0;
  let steppedInGesture = false;
  let lastWheel = 0;
  let lastStep = -Infinity;
  const average = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;

  addEventListener('wheel', (event) => {
    if (event.ctrlKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return; // zooming or sideways
    event.preventDefault();
    const now = performance.now();
    const delta = event.deltaY * (event.deltaMode === 1 ? 40 : event.deltaMode === 2 ? innerHeight : 1);
    if (now - lastWheel > GESTURE_GAP || delta * travelled < 0) {
      recent = [];
      travelled = 0;
      steppedInGesture = false;
    }
    lastWheel = now;
    recent = [...recent, Math.abs(delta)].slice(-8);
    if (now - lastStep < STEP_PAUSE && steppedInGesture) return;

    travelled += delta;
    const wheelNotch = Math.abs(delta) >= 50 && recent.at(-2) === Math.abs(delta);
    const steady = recent.length === 8 && average(recent) > 4 && average(recent.slice(4)) >= 0.95 * average(recent.slice(0, 4));
    if (Math.abs(travelled) < MIN_DISTANCE || (steppedInGesture && !wheelNotch && !steady)) return;
    step(Math.sign(delta));
    lastStep = now;
    steppedInGesture = true;
    travelled = Math.sign(delta); // keeps the direction
  }, { passive: false, signal });

  addEventListener('keydown', (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const visible = visibleCards();
    const actions = {
      ArrowDown: () => step(1),
      ArrowUp: () => step(-1),
      PageDown: () => step(1),
      PageUp: () => step(-1),
      Home: () => moveTo(visible[0]),
      End: () => moveTo(visible.at(-1)),
    };
    if (!event.target.closest('button')) actions[' '] = () => step(event.shiftKey ? -1 : 1);
    if (!actions[event.key]) return;
    event.preventDefault();
    actions[event.key]();
  }, { signal });
  addEventListener('pointerdown', stopMoving, { signal });
  signal.addEventListener('abort', stopMoving);

  function applyFilters() {
    for (const button of buttons) {
      button.setAttribute('aria-pressed', button.dataset.filter === active);
    }
    for (const card of cards) {
      card.hidden = active !== '' && !card.dataset.tags.split('|').some((tag) => active.split('|').includes(tag));
      titles.get(card.id).hidden = card.hidden;
    }
    pointed = null;
    updateCurrent();
  }

  // On phones, the filters open from a button that shows which one is on.
  const filters = document.querySelector('.filters');
  const toggle = document.querySelector('.filter-toggle');
  function openFilters(open) {
    filters.classList.toggle('is-open', open);
    toggle.setAttribute('aria-expanded', open);
    const on = buttons.find((button) => button.dataset.filter === active);
    toggle.innerHTML = open ? 'Close' : `Filter: ${on.innerHTML}`;
  }
  toggle.addEventListener('click', () => openFilters(!filters.classList.contains('is-open')));
  addEventListener('keydown', (event) => { if (event.key === 'Escape') openFilters(false); }, { signal });

  function choose(filter) {
    active = filter;
    applyFilters();
    openFilters(false);
  }

  for (const button of buttons) {
    button.addEventListener('click', (event) => {
      if (event.detail) button.blur(); // a mouse click shouldn't leave an outline when the arrow keys are used next
      stopMoving();
      // Pressing the filter that is already on goes back to all projects.
      choose(button.dataset.filter === active ? '' : button.dataset.filter);
      scrollTo(0, 0);
      updateCurrent();
    });
  }

  for (const card of cards) {
    const image = card.querySelector('a');
    // Only a mouse that moves counts, not a project scrolling past a still mouse.
    image.addEventListener('mousemove', () => {
      if (pointed === card || destination) return;
      pointed = card;
      updateCurrent();
    });
    image.addEventListener('mouseleave', () => { pointed = null; updateCurrent(); });
  }

  toTop.addEventListener('click', (event) => {
    if (event.detail) toTop.blur();
    moveTo(visibleCards()[0]);
  });

  // On this page, the name goes to the first project.
  document.querySelector('.nav a').addEventListener('click', (event) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey) return; // opening a new tab
    event.preventDefault();
    moveTo(visibleCards()[0]);
  });

  addEventListener('scroll', () => { pointed = null; updateCurrent(); }, { passive: true, signal });
  addEventListener('resize', updateCurrent, { signal });

  // With All on, come back to the project you came from, or else to the one that was in the
  // middle when you left. After leaving with a filter on, start again from the top, with All on.
  history.scrollRestoration = 'manual';
  applyFilters();
  const place = recall('portfolio-place'); // '' after leaving with a filter on
  // The address can name a project (`linked`). That is used once, so it can't override a later place.
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  const find = (id) => cards.find((card) => card.id === id);
  const target = place === '' ? null : find(linked) ?? find(place);
  if (target) target.scrollIntoView({ block: 'center' });
  else scrollTo(0, 0);
  updateCurrent();

  const savePlace = () => remember('portfolio-place', active ? '' : closest(visibleCards()).id);
  signal.addEventListener('abort', savePlace);
  addEventListener('pagehide', savePlace, { signal });
  // The browser's Back button can bring the page back exactly as it was left.
  addEventListener('pageshow', (event) => {
    if (!event.persisted || !active) return;
    stopMoving();
    choose('');
    scrollTo(0, 0);
    updateCurrent();
  }, { signal });
}
