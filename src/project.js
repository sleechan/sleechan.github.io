// Project page: a looping slideshow, moved by the side arrows, the dots, the left and right
// keys, or a click anywhere on a slide. Started by page.js, which ends `signal` when the page is replaced.
function startProject(signal) {
  const MOVE_TIME = 700;
  const frameArea = document.querySelector('.slides');
  const slides = [...document.querySelectorAll('.slide')];
  const dots = [...document.querySelectorAll('.dots button')];
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const count = slides.length;
  const wrap = (i) => ((i % count) + count) % count;

  // Both keep counting past the last slide, so the loop always moves in the direction asked for.
  let target = 0;
  let position = 0;
  let frame = 0;

  // Places every slide relative to the current position, the short way around the loop.
  function draw() {
    slides.forEach((slide, i) => {
      const offset = wrap(i - position + count / 2) - count / 2;
      slide.hidden = Math.abs(offset) >= 1;
      slide.style.setProperty('--offset', offset.toFixed(5));
      slide.style.setProperty('--away', Math.abs(offset).toFixed(5));
      if (slide.hidden && i !== wrap(target)) {
        for (const video of slide.querySelectorAll('video')) {
          video.pause();
          if (video.currentTime) video.currentTime = 0; // ready to replay next time
        }
      }
    });
  }

  // Videos start over each time their slide comes up.
  function replay() {
    for (const video of slides[wrap(target)].querySelectorAll('video')) {
      if (video.currentTime) video.currentTime = 0;
      video.play().catch(() => {});
    }
  }

  function show(next) {
    cancelAnimationFrame(frame);
    target = next;
    const current = wrap(target);
    dots.forEach((dot, i) => {
      if (i === current) dot.setAttribute('aria-current', 'true');
      else dot.removeAttribute('aria-current');
    });
    replay();
    // Load the slides on either side now, so they appear at once.
    for (const i of [wrap(current - 1), wrap(current + 1)]) {
      for (const image of slides[i].querySelectorAll('img')) image.loading = 'eager';
      for (const video of slides[i].querySelectorAll('video')) video.preload = 'auto';
    }

    const from = position;
    const start = performance.now();
    const tick = (now) => {
      const progress = reducedMotion.matches ? 1 : Math.min(1, Math.max(0, now - start) / MOVE_TIME);
      position = progress === 1 ? target : from + (target - from) * (1 - (1 - progress) ** 4);
      frameArea.classList.toggle('is-moving', progress < 1);
      draw();
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    tick(start);
  }

  for (const button of document.querySelectorAll('[data-step]')) {
    button.addEventListener('click', () => show(target + Number(button.dataset.step)));
  }
  dots.forEach((dot, i) => {
    dot.addEventListener('click', () => {
      if (i !== wrap(target)) show(target + i - wrap(target));
    });
  });
  frameArea.addEventListener('click', () => {
    if (getSelection().isCollapsed) show(target + 1); // not when someone is selecting text
  });
  // Swiping, on tablets and sideways phones
  let touch = null;
  frameArea.addEventListener('touchstart', (event) => { touch = event.touches.length === 1 ? event.touches[0] : null; }, { passive: true });
  frameArea.addEventListener('touchend', (event) => {
    if (!touch) return;
    const across = event.changedTouches[0].clientX - touch.clientX;
    const down = event.changedTouches[0].clientY - touch.clientY;
    if (Math.abs(across) > 40 && Math.abs(across) > Math.abs(down)) show(target - Math.sign(across));
  });
  // A mouse click shouldn't leave an outline on a button when the arrow keys are used next.
  addEventListener('click', (event) => { if (event.detail) event.target.closest('button')?.blur(); }, { signal });
  addEventListener('keydown', (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key === 'ArrowRight') show(target + 1);
    if (event.key === 'ArrowLeft') show(target - 1);
  }, { signal });

  // The browser's Back button can bring this page back as it was left.
  addEventListener('pageshow', (event) => { if (event.persisted) replay(); }, { signal });
  signal.addEventListener('abort', () => cancelAnimationFrame(frame));

  // The copyright line and "Next project" show while the mouse moves, and for a moment after.
  const AWAKE_TIME = 1500;
  let timer = 0;
  let last = '';
  addEventListener('pointermove', (event) => {
    const spot = `${event.clientX},${event.clientY}`;
    if (spot === last) return; // browsers also send this when the page moves under a still mouse
    last = spot;
    document.body.classList.add('is-awake');
    clearTimeout(timer);
    timer = setTimeout(() => document.body.classList.remove('is-awake'), AWAKE_TIME);
  }, { signal });
  signal.addEventListener('abort', () => clearTimeout(timer));

  show(0);
}

// The same page on a phone: swiping is the browser's own sideways scrolling, one group at a time.
// A tap goes to the next one, and the dots go to any of them.
function startPhoneProject(signal) {
  const frameArea = document.querySelector('.slides');
  const groups = [...document.querySelectorAll('.group')];
  const dotList = document.querySelector('.dots');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  for (const slide of document.querySelectorAll('.slide')) slide.hidden = false;

  dotList.innerHTML = groups.map((_, i) => `<button type="button" aria-label="Image ${i + 1} of ${groups.length}"></button>`).join('');
  const dots = [...dotList.children];
  let current = -1;

  const show = (i) => frameArea.scrollTo({ left: i * frameArea.clientWidth, behavior: reducedMotion.matches ? 'auto' : 'smooth' });

  function update() {
    const position = frameArea.scrollLeft / frameArea.clientWidth;
    groups.forEach((group, i) => group.style.setProperty('--away', Math.min(1, Math.abs(i - position)).toFixed(3)));
    const nearest = Math.max(0, Math.min(groups.length - 1, Math.round(position)));
    if (nearest === current) return;
    current = nearest;
    dots.forEach((dot, i) => {
      if (i === current) dot.setAttribute('aria-current', 'true');
      else dot.removeAttribute('aria-current');
    });
    groups.forEach((group, i) => {
      for (const video of group.querySelectorAll('video')) {
        video.pause();
        if (video.currentTime) video.currentTime = 0;
        if (i === current) video.play().catch(() => {}); // refused in Low Power Mode, which leaves the still
        else if (Math.abs(i - current) === 1) video.preload = 'metadata';
      }
      if (Math.abs(i - current) <= 1) for (const image of group.querySelectorAll('img')) image.loading = 'eager';
    });
  }

  frameArea.addEventListener('scroll', update, { passive: true });
  frameArea.addEventListener('click', () => {
    if (getSelection().isCollapsed) show((current + 1) % groups.length);
  });
  dots.forEach((dot, i) => dot.addEventListener('click', () => show(i)));
  addEventListener('resize', update, { signal });
  addEventListener('pageshow', (event) => { if (event.persisted) { current = -1; update(); } }, { signal });
  update();
}
