# Channel-Hub design rules

Read this before you change `web/src/style.css` or the pages in `web/src/`. It is short on purpose. If a change needs something this file does not cover, add the rule here first, then build it.

## Reference

**ErsatzTV** (ersatztv.org, the self-hosted live TV channel server). Channel-Hub does the same job for the same people, so it should feel familiar to them. Values below come from the dark theme in its source, `MainLayout.razor` in github.com/ErsatzTV/ErsatzTV (read 2026-12-20): black app bar `#121212`, side menu and panels `#1f1f1f`, page `#272727`. Its greens and teal are not used.

- A black bar on top with the name on the left and M3U and XMLTV links on the right.
- A side menu in groups: Channels, Media, System.
- Dark gray panels with a title and a line under it. Tables do most of the work.
- Green means on: the current page, on now, running. Main buttons and links are blue, like our own icon.

What we change on purpose:

- Main buttons are our own blue `#2f62c9`, with white text above 4.5:1.
- Buttons are in sentence case, not capitals.
- We use Roboto if it is installed, else the system font. Nothing is loaded from other sites.
- No logo, icons, main color or wording from the reference. Dark only, as before.

## Colors

| Name | Value | Use |
|---|---|---|
| `--bar` | `#121212` | Top bar. |
| `--panel` | `#1f1f1f` | Side menu, cards. |
| `--bg` | `#272727` | Page. |
| `--field` | `#161616` | Inputs, code, boxes inside a card. |
| `--border` / `--control` | `#3a3a3a` / `#8a8a8a` | Lines / input and quiet button lines. |
| `--text` / `--muted` | `#e9e9e9` / `#b8b8b8` | Text / labels and hints. |
| `--cta` | `#2f62c9` | Main buttons, checkboxes. |
| `--green` | `#4cc38a` | Current page, channel numbers, running, field focus. |
| `--accent` | `#8ab4ff` | Links and keyboard focus. |
| `--bad` | `#ff8a80` | Errors and Delete. |
| `--bumper` | `#4a3300` | Bumpers in the guide. |

## Fonts

- Card titles 1.25rem, weight 500. Section titles 1rem. Body 0.925rem, labels 0.85rem. Channel numbers and times use tabular numbers.

## Spacing and shape

- Corners are 4px everywhere. Cards and the top bar have one soft shadow.
- Top bar 52px, side menu 220px, page up to 1200px.
- Below 800px the side menu becomes a row that scrolls sideways under the bar. Tables and the guide scroll inside their card; the page never does.

## Panels

- `.card` with an `h2` first; the line under the title comes with it. A card in a card is a `--field` box.
- The Channels page starts with the list of channels. The create forms follow.
- TV guide: time marks every 30 minutes on top, channel names stay put on the left, what is on now is green, bumpers are brown.

## Tables

- Put every table in `.table-wrap`. Header in `--muted`, one line between rows, light hover.
- Buttons go in the last cell with class `actions`, on the right.
- An empty table says so in one row.

## Forms and buttons

- Main button blue, one per form. `secondary` has a gray line. `danger` is red text without a line.
- A link that looks like a button is `<a className="button">`, never a button inside a link.
- Labels sit above fields. A checkbox uses `label.check`.

## Tags

- Status is a word in color: green for running and available, red for failed and not found.

## Words in the UI

- Name things as IPTV players do: channel, guide, playlist, stream. Say what a setting needs, such as "needs a bumper source".

## Do not

- Do not bring back blue.
- Do not use solid red buttons.
- Do not write color values in the pages; use the names above or a class.
