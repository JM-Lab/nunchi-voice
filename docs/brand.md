# Brand

How Nunchi Voice looks: the name, the logo and the color. Anything new that is drawn or colored follows this page.

## The name

*Nunchi* (눈치) is Korean for reading the room: knowing when to speak and when to stop. A voice agent has to get that right.

## The logo: a one-eyed dokkaebi

<img src="logo.svg" alt="The logo: a white flame with one eye glancing sideways and a mouth of five sound bars, on deep green" width="96" height="96">

The character is a **one-eyed dokkaebi** (외눈 도깨비). A dokkaebi is a spirit of Korean folktales, often called a goblin in English. It is drawn in the shape of a **dokkaebi-bul** (도깨비불), the ghost flame that shows a dokkaebi is near.

- **The eye glances sideways.** It is reading the room, which is what *nunchi* means.
- **The mouth is five sound bars.** It speaks, and in voice mode the bars move with the model's voice.

The name of the character is written as it sounds, `dokkaebi`, with the meaning after it. It is a dokkaebi, not just a flame with an eye.

It is a sibling of the logo of [MCP Inspector Web](https://github.com/JM-Lab/mcp-inspector-web/blob/main/docs/brand.md), which is a dokkaebi bangmangi (도깨비방망이), the club a dokkaebi carries.

| File | Use |
| --- | --- |
| `docs/logo.svg` | 48px and larger: the README, a site header, an app icon |
| `docs/logo-small.svg` | 32px and smaller: a larger flame and eye, one sparkle, no mouth |
| `src/favicon.svg` | The tab icon of the page, the same drawing as the small logo |
| `src/badges/try.svg`, `src/badges/try-small.svg` | The badge the share window copies, served from the npm package. Its words and size stay as they are, since it is in other people's READMEs. |

How it is drawn:

- **White on the accent color, nothing else.** No outline, no gradient, no second color.
- **One eye, looking to the right.** No second eye, no eyebrow.
- **No horns.**
- **Four-pointed sparkles** stand away from the flame, a large one at the top left and a small one at the bottom right, as on the club of MCP Inspector Web.

## Color

| Name | Light | Dark | Use |
| --- | --- | --- | --- |
| Accent, noerok (뇌록) | `#1f6253` | `#74c4a6` | The logo, links, the focus ring, what is picked, and the model's voice |

Noerok is the deep green that dancheong, the painting on Korean wooden buildings, uses as its ground. In the code it is `--accent` at the top of `src/style.css`, and a host page changes it with `--nunchi-accent`. A new color is a new variable there, in light and in dark.

## Icons

Icons are line drawings on a 24 by 24 grid: stroke 2, round ends, no fill, in the color of the text around them. They are all in `src/ui/icons.js`. A button that is only an icon has its name for screen readers and as a tooltip.

## Pictures in the README

`npm run screenshots` takes them again, in light and in dark, after the screen or the color changes.
