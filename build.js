// Turns content/ (text + images) and src/ (design) into the finished site in dist/.
// Run with: node build.js
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const dist = join(root, 'dist');
const readJson = (...path) => {
  const file = join(root, ...path);
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(`Could not read ${path.join('/')}: ${error.message}`);
  }
};
const esc = (value = '') =>
  String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const site = readJson('content', 'site.json');
const projects = site.projects.map((slug) => {
  if (/HOLD|PRIVATE/.test(slug)) throw new Error(`${slug} is marked HOLD or PRIVATE, so it can't be on the site.`);
  const project = { slug, ...readJson('content', 'projects', slug, 'project.json') };
  for (const tag of project.tags) {
    if (!site.filters.some((filter) => filter.tags.includes(tag))) throw new Error(`${slug} has the tag "${tag}", which no filter in site.json covers.`);
  }
  return project;
});

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });
cpSync(join(root, 'src'), dist, { recursive: true });

const missing = new Set();

// Copies a content file into dist/media and returns its address, or null if it isn't there yet.
function publish(folder, file) {
  const source = join(root, 'content', folder, file);
  if (!existsSync(source)) {
    missing.add(`content/${folder}/${file}`);
    return null;
  }
  const target = join('media', folder, file);
  mkdirSync(dirname(join(dist, target)), { recursive: true });
  cpSync(source, join(dist, target));
  return target.split(/[\\/]/).map(encodeURIComponent).join('/');
}

// One image or video, cropped the way Figma crops it. `crop` is the visible part of the
// image as [left, top, width, height], where 1 is the full width or height. It can reach
// past the image's edges, which leaves space around it.
// A file that isn't in the folder yet shows as a labelled grey box.
function media(folder, item, { lazy = true } = {}) {
  const src = publish(folder, item.file);
  if (!src) return `<div class="placeholder"><span>${esc(item.file)}</span></div>`;

  const style = [];
  if (item.crop) {
    const [left, top, width, height] = item.crop;
    const percent = (value) => `${+(value * 100).toFixed(3)}%`;
    style.push(
      `left:${percent(-left / width)}`,
      `top:${percent(-top / height)}`,
      `width:${percent(1 / width)}`,
      `height:${percent(1 / height)}`,
      'object-fit:fill',
    );
  }
  if (item.blend) style.push(`mix-blend-mode:${item.blend}`);
  const attributes = `class="media"${style.length ? ` style="${esc(style.join(';'))}"` : ''}`;

  if (/\.(mp4|webm)$/i.test(item.file)) {
    const poster = item.poster && publish(folder, item.poster);
    return `<video ${attributes} src="${src}"${poster ? ` poster="${poster}"` : ''} muted loop playsinline preload="none" aria-label="${esc(item.alt)}"></video>`;
  }
  return `<img ${attributes} src="${src}" alt="${esc(item.alt)}"${lazy ? ' loading="lazy"' : ''}>`;
}

// Positions are copied from the 1440 x 900 Figma frames: [x, y, width, height].
const place = ([x, y, w, h]) => `--x:${x};--y:${y};--w:${w}${h === undefined ? '' : `;--h:${h}`}`;

// Images that fill the slide area, or half of it, stretch to the edges of any screen.
// Everything else keeps its Figma position and scales with the window.
const SLIDE_TOP = 110;
const SLIDE_HEIGHT = 732;
function bleedSide({ box: [x, y, w, h], crop }) {
  const reachesTopAndBottom = Math.abs(y - SLIDE_TOP) <= 2 && h === SLIDE_HEIGHT;
  const [left, top, width, height] = crop ?? [0, 0, 1, 1];
  const fillsBox = left >= -0.01 && top >= -0.01 && left + width <= 1.01 && top + height <= 1.01;
  if (!reachesTopAndBottom || !fillsBox) return null;
  if (w === 1440) return 'full';
  if (w === 720) return x === 0 ? 'left' : 'right';
  return null;
}

// On a phone, each group of a slide becomes its own screen to swipe to. Images that sit above
// each other share a group. A caption joins the group it is centered on, and text joins the first.
function phoneGroups({ media, text = [], captions = [] }) {
  const right = ({ box }) => box[0] + box[2];
  const center = ({ box }) => box[0] + box[2] / 2;
  let groups = [];
  for (const item of [...media].sort((a, b) => a.box[0] - b.box[0])) {
    const last = groups.at(-1);
    if (last && item.box[0] < last.end - 5) {
      last.media.push(item);
      last.end = Math.max(last.end, right(item));
    } else {
      groups.push({ media: [item], captions: [], text: [], start: item.box[0], end: right(item) });
    }
  }
  const groupOf = (item) => groups.find((g) => center(item) >= g.start && center(item) <= g.end);
  // One caption for a whole row of images keeps them together.
  const together = captions.length === 1 && (groups.length > 2 || !groupOf(captions[0]));
  if (together) groups = [{ media: [...media], captions: [], text: [], together }];
  for (const caption of captions) (together ? groups[0] : groupOf(caption)).captions.push(caption);
  groups[0].text.push(...text);
  return groups;
}

// The shape (width / height) of a .webp file, read from its first bytes. A video uses its poster.
function shapeOf(folder, item) {
  const file = [item.poster, item.file].find((name) => name && /\.webp$/i.test(name));
  const path = file && join(root, 'content', folder, file);
  if (!path || !existsSync(path)) return null;
  const bytes = readFileSync(path);
  const format = bytes.toString('latin1', 12, 16);
  if (format === 'VP8X') return (bytes.readUIntLE(24, 3) + 1) / (bytes.readUIntLE(27, 3) + 1);
  if (format === 'VP8 ') return (bytes.readUInt16LE(26) & 0x3fff) / (bytes.readUInt16LE(28) & 0x3fff);
  if (format !== 'VP8L') return null;
  const bits = bytes.readUInt32LE(21);
  return ((bits & 0x3fff) + 1) / (((bits >> 14) & 0x3fff) + 1);
}

// How much of an image a phone shows. Horizontal images and videos show whole, without their Figma
// crop, unless it picks out a thin slice or `"phone": "cropped"` says that it hides something. Others keep their crop, but lose any empty
// space around the image. Returns the shape and where the image sits in it.
function phoneCrop(folder, item) {
  const { box: [, , w, h], crop: [left, top, width, height] = [0, 0, 1, 1] } = item;
  let [l, t] = [Math.max(left, 0), Math.max(top, 0)];
  let [across, down] = [Math.min(left + width, 1) - l, Math.min(top + height, 1) - t];
  let ratio = (w * across / width) / (h * down / height);
  const shape = shapeOf(folder, item);
  if (shape > 1.02 && across * down > 0.3 && item.phone !== 'cropped') {
    [l, t, across, down] = [0, 0, 1, 1];
    ratio = shape;
  }
  const percent = (value) => `${+(value * 100).toFixed(3)}%`;
  return {
    ratio,
    style: `--shape:${ratio.toFixed(4)};--left:${percent(-l / across)};--top:${percent(-t / down)};--across:${percent(1 / across)};--down:${percent(1 / down)}`,
  };
}

// Works out the order, the number of images side by side and the largest size that fits on a phone.
// `rows` is the height of all rows of images, for images 1 wide. `lines` is a guess at the text height.
function phoneLayout(group, folder) {
  const items = [...group.media, ...group.captions].sort((a, b) => a.box[1] - b.box[1] || a.box[0] - b.box[0]);
  const layout = new Map();
  let rows = 0;
  let lines = 0;
  const small = group.together && group.media.every((item) => item.box[2] < 400);
  for (const kind of [group.media, group.captions]) {
    for (const item of kind) {
      const row = small && kind === group.media ? 2 : kind.filter((other) => Math.abs(other.box[1] - item.box[1]) <= 3).length;
      layout.set(item, `--order:${items.indexOf(item)};--span:${12 / row}`);
      if (kind === group.media) rows += 1 / phoneCrop(folder, item).ratio / row;
      else lines += 2 / row;
    }
  }
  if (small) {
    rows = Math.ceil(group.media.length / 2) / phoneCrop(folder, group.media[0]).ratio / 2;
    const last = items.filter((item) => group.media.includes(item)).at(-1);
    if (group.media.length % 2) layout.set(last, `${layout.get(last)};--column:4`); // centered on its own row
  }
  // The space above each row: the same as between columns in a grid of matching images, a little more
  // around captions, and the most where a caption ends one diagram and the next one starts.
  const isImage = (item) => group.media.includes(item);
  const isGrid = group.media.every((item) => Math.abs(phoneCrop(folder, item).ratio - phoneCrop(folder, group.media[0]).ratio) < 0.05);
  let space = 0;
  items.forEach((item, i) => {
    const before = items[i - 1];
    if (before && Math.abs(before.box[1] - item.box[1]) > 3) {
      const isNext = isImage(item) && !isImage(before);
      space = isNext ? 32 : isImage(item) && isGrid ? 0 : 6;
      if (isNext) lines += 2;
    }
    layout.set(item, `${layout.get(item)};--above:${space}px`);
  });
  for (const { title, body, role } of group.text) {
    lines += 1.5 + (title ? Math.ceil(title.length / 34) : 0) + Math.ceil((body ?? '').length / 48) * 1.4 + (role ? 1 + Math.ceil(role.length / 36) : 0);
  }
  return { layout, rows, lines };
}

function slideContent(slide, folder, first) {
  return phoneGroups(slide).map((group) => {
    const { layout, rows, lines } = phoneLayout(group, folder);
    const bleeds = [];
    const placed = [];
    for (const item of group.media) {
      const html = media(folder, item, { lazy: !first });
      const side = bleedSide(item);
      const { style } = phoneCrop(folder, item);
      if (side) {
        bleeds.push(`<div class="bleed bleed-${side}" style="${layout.get(item)};${style}"><div class="bleed-frame" style="--ratio:${item.box[2] / item.box[3]}">${html}</div></div>`);
      } else {
        placed.push(`<figure class="placed" style="${place(item.box)};${layout.get(item)};${style}">${html}</figure>`);
      }
    }
    for (const block of group.text) {
      placed.push(`<div class="text${block.align ? ` align-${block.align}` : ''}${block.color ? ` color-${block.color}` : ''}${block.anchor ? ` anchor-${block.anchor}` : ''}" style="${place(block.box)}">
${block.title ? `<h2 class="strong">${esc(block.title)}</h2>` : ''}
${block.body ? `<p class="body">${esc(block.body).replace(/\n/g, ' <br>')}</p>` : ''}
${block.role ? `<p class="light">${esc(block.role)}</p>` : ''}
</div>`);
    }
    for (const caption of group.captions) {
      placed.push(`<p class="caption${caption.style ? ` ${caption.style}` : ''}${caption.color ? ` color-${caption.color}` : ''}" style="${place(caption.box)};${layout.get(caption)}">${esc(caption.text)}</p>`);
    }
    const kind = `${group.text.length ? ' has-text' : ''}${bleeds.length ? ' has-bleed' : ''}`;
    return `<div class="group${kind}" style="--rows:${rows.toFixed(4)};--lines:${lines.toFixed(1)}">
${[...bleeds, ...placed].join('\n')}
</div>`;
  }).join('\n');
}

const copyright = `© ${esc(site.name)} ${new Date().getFullYear()}`;

function page({ title, bodyClass, main, home = 'index.html' }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<!-- For phones held upright. page.js switches tablets and sideways phones to the desktop layout, scaled down. -->
<meta name="viewport" content="width=device-width">
<title>${esc(title)}</title>
<meta name="description" content="${esc(site.description)}">
<link rel="icon" href="data:,">
<link rel="stylesheet" href="styles.css">
<script src="page.js"></script>
<script src="index.js" defer></script>
<script src="project.js" defer></script>
</head>
<body class="${bodyClass}">
<header class="nav strong">
<a href="${home}">${esc(site.name)}</a>
<a href="about.html">About/contact</a>
</header>
${main}
</body>
</html>
`;
}

function indexPage() {
  const filterList = (filters) => filters
    .map(({ label, tags, filters: inner }) => `<li><button type="button" class="body" data-filter="${esc(tags.join('|'))}" aria-pressed="${tags.length === 0}">${esc(label)}</button>${inner ? `\n<ul>\n${filterList(inner)}\n</ul>\n` : ''}</li>`)
    .join('\n');
  const shortTitle = (p) => esc(p.shortTitle ?? p.title);
  const titles = projects.map((p) => `<li data-title="${esc(p.slug)}">${shortTitle(p)}</li>`).join('\n');
  const cards = projects
    .map((p, i) => `<article class="card" id="${esc(p.slug)}" data-tags="${esc(p.tags.join('|'))}">
<a class="card-image" href="${esc(encodeURIComponent(p.slug))}.html" aria-label="${esc(p.title)}">${media(`projects/${p.slug}`, p.cover, { lazy: i > 1 })}</a>
<p class="card-label"><span class="strong">${shortTitle(p)}</span><span class="light color-muted">${esc(p.tags.join(' / '))}</span></p>
</article>`)
    .join('\n');

  return page({
    title: site.name,
    bodyClass: 'index',
    main: `<section class="filters" aria-labelledby="filter-heading">
<h2 class="side-heading light" id="filter-heading">Filter by discipline</h2>
<button type="button" class="filter-toggle" aria-expanded="false">Filter: <span>All</span></button>
<ul>
${filterList([{ label: 'All', tags: [] }, ...site.filters])}
</ul>
</section>
<main class="cards">
${cards}
</main>
<p class="side-heading side-heading-right light" aria-hidden="true">Project</p>
<div class="titles" aria-hidden="true">
<ol>
${titles}
</ol>
</div>
<button type="button" class="to-top">Back to top <svg viewBox="0 0 10 6" aria-hidden="true"><path d="m1 5 4-4 4 4"/></svg></button>
<footer class="light color-muted">${copyright}</footer>`,
  });
}

function projectPage(project, index) {
  const next = projects[(index + 1) % projects.length];
  const folder = `projects/${project.slug}`;
  const total = project.slides.length;
  const slides = project.slides
    .map((slide, i) => `<section class="slide" aria-label="Slide ${i + 1} of ${total}"${i ? ' hidden' : ''}>
${slideContent(slide, folder, i === 0)}
</section>`)
    .join('\n');

  return page({
    title: `${project.title} | ${site.name}`,
    bodyClass: 'project',
    home: `index.html#${esc(encodeURIComponent(project.slug))}`, // back to this project's place in the column
    main: `<div class="details">
<h1 class="strong">${esc(project.title)}</h1>
<p>${esc(project.firm)}</p>
<p>${esc(project.type)}</p>
<p>${esc(project.location)}</p>
<p>${esc(project.date)}</p>
</div>
<main class="slides">
${slides}
</main>
<button type="button" class="side-arrow side-arrow-left" data-step="-1" aria-label="Previous slide"><svg viewBox="0 0 10 18" aria-hidden="true"><path d="M9 1 1 9l8 8"/></svg></button>
<button type="button" class="side-arrow side-arrow-right" data-step="1" aria-label="Next slide"><svg viewBox="0 0 10 18" aria-hidden="true"><path d="m1 1 8 8-8 8"/></svg></button>
<div class="controls">
<p class="light color-muted">${copyright}</p>
<div class="dots">
${project.slides.map((_, i) => `<button type="button" aria-label="Slide ${i + 1} of ${total}"${i ? '' : ' aria-current="true"'}></button>`).join('\n')}
</div>
<a href="${esc(encodeURIComponent(next.slug))}.html">Next project →</a>
</div>`,
  });
}

function aboutPage() {
  const { heading, paragraphs, email, links } = site.about;
  const linkList = links
    .map(({ label, url, file }) => {
      const href = url || (file && publish('about', file));
      if (!href && !file) missing.add(`the ${label} address in content/site.json`);
      return href ? `<a href="${esc(href)}" target="_blank" rel="noopener">${esc(label)}</a>` : `<span>${esc(label)}</span>`;
    })
    .join('\n');

  return page({
    title: `About | ${site.name}`,
    bodyClass: 'about',
    main: `<main>
<div class="about-intro">
<h1 class="strong">${esc(heading)}</h1>
${paragraphs.map((p) => `<p class="body">${esc(p)}</p>`).join('\n')}
</div>
<div class="about-contact">
<h2 class="strong">Contact</h2>
<p class="body"><a href="mailto:${esc(email)}">${esc(email)}</a></p>
<p class="links">${linkList}</p>
</div>
</main>
<footer class="light color-muted">${copyright}</footer>`,
  });
}

writeFileSync(join(dist, 'index.html'), indexPage());
writeFileSync(join(dist, 'about.html'), aboutPage());
projects.forEach((project, i) => writeFileSync(join(dist, `${project.slug}.html`), projectPage(project, i)));

console.log(`Built ${projects.length} projects into dist/.`);
if (missing.size) console.log(`${missing.size} files not added yet:\n  ${[...missing].join('\n  ')}`);
