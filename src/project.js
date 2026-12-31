// Project page: a looping slideshow, moved by the side arrows, the dots, the left and right
// keys, a click anywhere on a slide, or a swipe. On phones, each group of images is a slide. Started by page.js, which ends `signal` when the page is replaced.
function startProject(signal) {
  const MOVE_TIME = 700;
  const frameArea = document.querySelector('.slides');
  const isPhone = matchMedia('(max-width: 700px)').matches; // same as in styles.css
  const slides = [...document.querySelectorAll(isPhone ? '.group' : '.slide')];
  if (isPhone) {
    for (const slide of document.querySelectorAll('.slide')) slide.hidden = false;
    document.querySelector('.dots').innerHTML = slides
      .map((_, i) => `<button type="button" aria-label="Slide ${i + 1} of ${slides.length}"></button>`)
      .join('');
  }
  const dots = [...document.querySelectorAll('.dots button')];
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const count = slides.length;
  const wrap = (i) => ((i % count) + count) % count;

  // Both keep counting past the last slide, so the loop always moves in the direction asked for.
  let target = 0;
  let position = 0;
  let frame = 0;

  // Places every slide relative to the current position, the short way around the loop.
  const details = document.querySelector('.details');
  function draw() {
    const fromFirst = Math.abs(wrap(position + count / 2) - count / 2);
    details.style.setProperty('--from-first', Math.min(1, fromFirst).toFixed(3));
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
    const isNew = next !== target || !frame;
    target = next;
    const current = wrap(target);
    dots.forEach((dot, i) => {
      if (i === current) dot.setAttribute('aria-current', 'true');
      else dot.removeAttribute('aria-current');
    });
    if (isNew) replay(); // not after a swipe that was let go too early
    // Load the slides on either side now, so they appear at once.
    for (const i of [wrap(current - 1), wrap(current + 1)]) {
      for (const image of slides[i].querySelectorAll('img')) {
        image.loading = 'eager';
        image.decode().catch(() => {});
      }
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

  let justSwiped = false; // some browsers also send a click after a swipe
  for (const button of document.querySelectorAll('[data-step]')) {
    button.addEventListener('click', () => { if (!justSwiped) show(target + Number(button.dataset.step)); });
  }
  dots.forEach((dot, i) => {
    dot.addEventListener('click', () => {
      if (i !== wrap(target)) show(target + i - wrap(target));
    });
  });
  frameArea.addEventListener('click', () => {
    if (!justSwiped && getSelection().isCollapsed) show(target + 1); // not when someone is selecting text
  });
  // Swiping: the slides follow the finger, then settle on the nearest one or the one flicked to.
  // CSS leaves up and down movements to the browser.
  let swipe = null;
  for (const area of [frameArea, ...document.querySelectorAll('.side-arrow')]) {
    area.addEventListener('pointerdown', (event) => {
      if (event.pointerType === 'mouse' || !event.isPrimary) return;
      swipe = { x: event.clientX, from: position, isMoving: false, points: [] };
    });
    area.addEventListener('pointermove', (event) => {
      if (!swipe || !event.isPrimary) return;
      const across = event.clientX - swipe.x;
      if (!swipe.isMoving) {
        if (Math.abs(across) < 8) return;
        swipe.isMoving = true;
        swipe.x = event.clientX; // so the slide doesn't jump
        area.setPointerCapture(event.pointerId);
        cancelAnimationFrame(frame);
        frameArea.classList.add('is-moving');
        return;
      }
      swipe.points = [...swipe.points, { x: event.clientX, time: event.timeStamp }].slice(-5);
      position = swipe.from - Math.max(-1, Math.min(1, across / frameArea.clientWidth));
      draw();
    });
    const release = () => {
      if (swipe?.isMoving) {
        const [first, last] = [swipe.points[0], swipe.points.at(-1)];
        const speed = first && last.time > first.time ? (last.x - first.x) / (last.time - first.time) : 0; // pixels per millisecond
        const moved = position - swipe.from;
        let next = Math.round(position);
        if (Math.abs(speed) > 0.3 && speed * moved < 0) next = moved > 0 ? Math.ceil(position) : Math.floor(position);
        justSwiped = true;
        setTimeout(() => { justSwiped = false; }, 50);
        show(next);
      }
      swipe = null;
    };
    area.addEventListener('pointerup', release);
    area.addEventListener('pointercancel', release);
  }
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
