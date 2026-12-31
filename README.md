# Portfolio site

A small static site. Text and images live in `content/`, the design lives in `src/`, and `node build.js` turns them into the finished site in `dist/`. It needs [Node](https://nodejs.org) 18 or newer and nothing else.

To look at it, open `dist/index.html` in a browser. It works without a server or Wi-Fi.

## Changing content

| To change | Edit |
| --- | --- |
| Name, filters, project order, About page | `content/site.json` |
| A project's details, tags, cover, text and slides | `content/projects/<project>/project.json` |
| Images and videos | Put the files beside that `project.json` |
| CV | `content/about/samantha-lee-chan-cv.pdf` (keep this name when replacing it) |
| Colors, fonts, margins | The top of `src/styles.css` |
| How pages fade in and out | "Page transitions" in `src/styles.css`, and `src/page.js` |
| How much the main project grows and how faded the others are | `--main-scale` and `--faded` at the top of `src/styles.css` |

- A project appears only if its folder name is in the `projects` list in `site.json`. The list sets the order.
- An image that isn't in the folder yet shows as a grey box with its file name, and the build lists it.
- `shortTitle` is the name on the projects page, if it differs from the project's own page.
- A project's `tags` show beside its cover. In `site.json`, each filter has a `label` and the `tags` it covers. A filter can hold its own `filters`, which show indented below it.

## Slides

Each slide has a list of `media`, plus optional `text` and `captions`. Positions are copied straight from the 1440 x 900 Figma frames and scale with the window.

- `"box": [138, 202, 380, 460]` is the X, Y, width and height that Figma shows for the item. Text and captions leave out the height.
- `"crop": [0, 0.1, 1, 0.8]` picks the visible part of an image: left, top, width and height, where 1 is the whole image. This example hides the top and bottom tenth. Leave `crop` out to center the image and fill the box.
- `"blend": "normal"` turns off Multiply for one image. Every image uses Multiply unless it says otherwise.
- `"color": "white"` or `"overlay"` makes text light, for use over an image.
- `"anchor": "bottom"` makes a text block end at its Y position instead of starting there, to line it up with the bottom of an image.
- `"alt"` describes the image for people who can't see it.

An image that fills the slide area, or exactly half of it, stretches to the edges of any window.

An `.mp4` works anywhere an image does. It loops silently while its slide is showing. `"poster": "still.webp"` sets the picture shown while it loads.

The slide dots and the "Next project" link work themselves out.

## Phones

A phone held upright gets its own layout, made from the same content, so there is nothing extra to fill in. A slide's images are split into groups that people swipe through: images above each other stay together, captions follow their images, and text goes under the first image. Horizontal images and videos show whole on a phone, without their crop. If the crop hides something, such as a slide title or a page number, add `"phone": "cropped"` to that image to keep it. The styles are at the end of `src/styles.css`. Tablets and sideways phones show the desktop layout, scaled down.

## Publishing

Every change to the `main` branch rebuilds the site and puts it live at https://sleechan.github.io within a few minutes. The Actions tab on GitHub shows each run.

## Private work

This repo is public once the site is live, and Git keeps every file ever committed. Never add unannounced or confidential work, even briefly. Files and folders with `HOLD` or `PRIVATE` in the name are ignored by Git as a safety net.
