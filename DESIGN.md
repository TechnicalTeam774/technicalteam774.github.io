# Design rules: Kashier Financial Ops

The values live in `kit.css` as `--k-*` tokens. Pages use the token names, never raw colours.

**Colour**
- Deep green `--k-rail` is the frame: the side menu and the sign-in panel, in light and dark.
- Green `--k-primary` / `--k-accent` means "act here" or "work done": main buttons, links, filled day cells. Nothing else is green.
- Red, amber, blue and the ok green are states only (late, open, today, clear) and always come with a word.
- Text is at least 4.5:1 on every surface, `--k-ink-faint` included.

**Themes**
- A person picks a ready theme or their own colour in the look dialog (`tools/look.js`). `kit.js` turns every green to that hue at the same luminance, so contrast never changes.
- A new colour name in a page goes in `PAINT` in `kit.js`, or it stays green in the other themes. State colours, and bank and merchant colours, are left out on purpose.

**Type**
- IBM Plex Sans with IBM Plex Sans Arabic, real 400, 500 and 600 files for both scripts. Plex Mono for figures in tables.
- Body 14px, nothing under 12px. Page title 26, section 16, card title 14.5. No all-caps labels.

**Shape and space**
- Radius: panels 12, controls 8, day cells 3. Panels have a border and no drop shadow; only menus and toasts float.
- Gaps in steps of 4: 20 between panels on a computer, 16 on a phone.

**Adding files**
- Every tool adds files through `upload.js` (`UP.slot` for one kind of file, `UP.sorter` for one button that sends each file to its place) and reads them with `sheet-reader.js` (`READER.read`), never with SheetJS or `sheet.js` on the page itself: a large file would freeze it.
- A tool with its own palette maps the `--up-*` names of `upload.css` to its own in `:root`.
- What went wrong is said on the file's line or the tool's status line in words the person can act on (`UP.why`), never in an alert.

**Home page**
- Order: what needs work now, every tool once with its last 14 days, then today's figures and the log.
- A day cell is filled when work was recorded that day. Opening a tool does not count. Outlined cells are Friday and Saturday.

**Always**
- Arabic first (RTL). Lone figures and emails go in `<bdi dir="ltr">`, so they keep their order and still sit on the right.
- Check 390, 820 and 1440 px wide, light and dark, with no sideways scroll.
