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

function slideContent(slide, folder, first) {
  const bleeds = [];
  const placed = [];
  for (const item of slide.media) {
    const html = media(folder, item, { lazy: !first });
    const side = bleedSide(item);
    if (side) {
      bleeds.push(`<div class="bleed bleed-${side}"><div class="bleed-frame" style="--ratio:${item.box[2] / item.box[3]}">${html}</div></div>`);
    } else {
      placed.push(`<figure class="placed" style="${place(item.box)}">${html}</figure>`);
    }
  }
  for (const block of slide.text ?? []) {
    placed.push(`<div class="text${block.align ? ` align-${block.align}` : ''}${block.color ? ` color-${block.color}` : ''}${block.anchor ? ` anchor-${block.anchor}` : ''}" style="${place(block.box)}">
${block.title ? `<h2 class="strong">${esc(block.title)}</h2>` : ''}
${block.body ? `<p class="body">${esc(block.body).replace(/\n/g, '<br>')}</p>` : ''}
${block.role ? `<p class="light">${esc(block.role)}</p>` : ''}
</div>`);
  }
  for (const caption of slide.captions ?? []) {
    placed.push(`<p class="caption${caption.style ? ` ${caption.style}` : ''}${caption.color ? ` color-${caption.color}` : ''}" style="${place(caption.box)}">${esc(caption.text)}</p>`);
  }
  return `${bleeds.join('\n')}
<div class="canvas">
${placed.join('\n')}
</div>`;
}

const copyright = `© ${esc(site.name)} ${new Date().getFullYear()}`;

function page({ title, bodyClass, main, home = 'index.html' }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<!-- Phone and tablet layouts come later. Until then, small screens show the desktop layout scaled down. -->
<meta name="viewport" content="width=1280">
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
