# Brand: the mark and the palette

Renuix is a product of its own on Quirenote's system. The type, the shape rules and the warm neutrals are shared; the mark, the accent and the status colours belong to Renuix alone. Colour on a screen is kept for what needs attention, with one green in reserve for success, so the brand itself wears none.

The app screens below are specimens. They carry the colours and settle no layout: each screen gets its own brief.

## Renders

![The app icons, the browser tab and the header lockup](renders/icons.png)
![Every token with its value, and the controls](renders/palette.png)
![The phone specimen, light and dark](renders/phone.png)
![The desktop specimen, light](renders/desktop-light.png)
![The desktop specimen, dark](renders/desktop-dark.png)

## Signed

### The mark

An "r" in two pieces: a tall stem that stays, and a loose part beside it that gets replaced. It is all fill in one colour, with nothing baked in: no shadow, gloss, bevel or second tone.

- **The form**, in a 120 box, [`mark.svg`](mark.svg):
  - the stem, `M39 26 H46 A7 7 0 0 1 53 33 V87 A7 7 0 0 1 46 94 H39 A7 7 0 0 1 32 87 V33 A7 7 0 0 1 39 26 Z`
  - the part, `M67 26 H83 A6 6 0 0 1 89 32 V34 A22 22 0 0 1 67 56 H66 A5 5 0 0 1 61 51 V32 A6 6 0 0 1 67 26 Z`
- **The 16 px form**, its own drawing on the 16 grid, in [`favicon.svg`](favicon.svg):
  - the stem, `M5 3 H6 A1 1 0 0 1 7 4 V12 A1 1 0 0 1 6 13 H5 A1 1 0 0 1 4 12 V4 A1 1 0 0 1 5 3 Z`
  - the part, `M9 3 H11 A1 1 0 0 1 12 4 A3 3 0 0 1 9 7 A1 1 0 0 1 8 6 V4 A1 1 0 0 1 9 3 Z`
- The 120 box is never cropped to the ink: the mark keeps its margin wherever it stands.

### Where the mark stands

| Site | Ground | Mark | Geometry |
| --- | --- | --- | --- |
| iOS icon, light | `#f8f5ef` | `#1c1a19` | [`icon-light.svg`](icon-light.svg): opaque, full-bleed and square; the system applies the mask |
| iOS icon, dark | `#201f22` | `#eceae7` | [`icon-dark.svg`](icon-dark.svg), the same geometry |
| iOS tinted | the system's | the system's | the same geometry, one tone |
| Android icon | `#f8f5ef` | `#1c1a19` | the mark 48 dp tall, its 120 box centred on the 108 dp canvas, inside the 66 dp safe zone |
| Android themed | the system's | the system's | `mark.svg` as the monochrome layer, the same size and place |
| Browser tab | `#f8f5ef` | `#1c1a19` | `favicon.svg`, a plate at r4; one file for light and dark browsers; 32 px is the same drawing doubled |
| In the app | accent | on accent | a plate, the 120 box filling its side; the corner is round(side × 0.26), by the shape system |

**The lockup** is the plate and the wordmark "renuix", lowercase Manrope 600 in ink with -0.01em tracking.

| Where | Plate | Corner | Gap | Wordmark |
| --- | --- | --- | --- | --- |
| The phone header | 28 | 7 | 10 | 16 |
| The desktop sidebar | 36 | 9 | 12 | 17 |

(The phone's header has since lost its lockup: [*Navigation and Home*](../navigation-and-home/README.md), *The phone shell*. The phone size stays for a screen outside the shell.)

### The palette

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| page | `#efeae2` | `#111110` | the ground of every screen |
| card | `#f8f5ef` | `#19181a` | cards, lists, the sidebar |
| panel | `#e7e0d5` | `#201f22` | an inset fill |
| hairline | `#ddd5c8` | `#2a282c` | borders, dividers, the track of a wear bar |
| ink | `#1c1a19` | `#eceae7` | text |
| muted | `#5e5955` | `#a3a19e` | secondary text, the OK label |
| accent | `#1c1a19` | `#eceae7` | primary buttons, links, selection, focus, the plate |
| on accent | `#f8f5ef` | `#1c1a19` | text and icons on an accent or success fill (and the number on an overdue fill: [*Navigation and Home*](../navigation-and-home/README.md), *The count*) |
| OK bar | `#847e77` | `#6e6a68` | the wear bar while nothing is due |
| due soon | `#8e5e01` | `#e5b15b` | bar, label and icon |
| overdue | `#7f2828` | `#d8796f` | bar, label, icon and the overdue count (and errors, under their own name: [*Foundations*](../foundations/README.md), *Colour names*) |
| success | `#217766` | `#87c7ae` | reserved for confirming that an action worked; nothing uses it yet (since then the undo message after Replaced does: [*Shared parts*](../shared-parts/README.md), *Undo message*) |

The accent has ink's values and its own name, so the two can part later without a search through the code.

### The rules

- **Colour is for attention.** OK is neutral. Only due soon and overdue colour a wear bar, and success never does. (Google's G on its sign-in button keeps its own colours, as Google asks: [*Sign-in and settings*](../sign-in-and-settings/README.md), *The ways in*.)
- **A status is never colour alone.** It always has its word and an icon beside the bar (WCAG 2.2, 1.4.1). (The count of what is overdue is a number in a filled circle, with neither: [*Navigation and Home*](../navigation-and-home/README.md), *The count*.)
- **Ink looks like text, so a control needs a second sign:** a link is underlined and 600; a secondary button is filled with 13% accent over the card; a selected navigation row has the same fill, and its label is ink and 600 beside muted neighbours; focus is a 2 px accent outline, 2 px away.
- **Contrast:** text at least 4.5:1 (WCAG 2.2, 1.4.3). Wear bars, the focus outline and any edge a control is recognised by, at least 3:1 against the page or card around them (1.4.11). A secondary button is recognised by its label, so its faint fill is not such an edge. The OK bar is below 3:1 against its own track, so the wear is always printed beside the bar as a percentage.
- **Where status may stand:** status and success text and wear bars stand on page or card only. They fall short on the 13% fill, and due soon and success text also on the light panel. A selected row that shows wear is therefore not marked with that fill; its screen's brief settles how (since settled in [*Shared parts*](../shared-parts/README.md), *Item row*). (*Foundations*, *Colour names*, adds one ground: a floating surface, in both themes. The count of what is overdue may stand on the 13% fill, since its number has a ground of its own: [*Navigation and Home*](../navigation-and-home/README.md).)
- **Separation:** due soon, overdue, the accent and the OK bar stay at least 10 apart from each other, and success at least 10 from due soon and overdue. The measure is OKLab distance × 100, the smallest across normal vision and full protanopia, deuteranopia and tritanopia (Machado et al.). The 10 is this project's threshold, not a standard. In light, success and the OK bar do not pass it, one more reason success is never a wear state.

## Rejected

**Relation to Quirenote**
- *A visible sibling, a letter on the bronze plate:* side by side the two icons differ by one small letter, and bronze is almost the colour of due soon.
- *Wholly its own, on cool neutrals:* a second set of neutrals to keep, and cool grey is the common look of a utility app.

**The mark's form**
- *Nested bands around a part:* three pieces are too many for 16 px.
- *A cartridge seated in its holder:* reads as a stamp, a lamp or a chess piece.
- *Three layers, one sliding out:* close to a menu glyph.
- *A house, or a plain progress ring:* the house is the commonest shape among the category's icons, and both together are the icon of *Renewal: Home Keeper*, a competitor with a similar name.

**Status colours**
- *OK in green:* colour on every row, so overdue stands out less, and green comes close to due soon and overdue for a colour-blind eye.
- *One accent bar, red only when overdue:* due soon is easy to miss, and the accent would mean both "button" and "wear".

**The accent**
- *Bronze:* it is Quirenote's, and close to due soon.
- *Dark plum:* close to HomeZada's colour, and lilac in dark.
- *Deep ink-blue:* the category's most crowded hue, and a common light blue in dark.
- *Petrol:* leads to Renuity, a home-remodelling company with a similar name.

**The mark in material**
- *The loose part in a second tone:* it fades at 16 px, and tinted and themed icons drop it.
- *A sand icon ground:* it holds its edge better in a light browser tab, at the price of a colour used nowhere else. The bone plate is faint there, and that is accepted: the mark still shows.
- *An ink, teal, dark green or blue icon ground:* they lead to MyDyson and Renuzit, Renuity, Renewal, and the crowd.
- *The bare mark beside the name:* reads as "r renuix".

**The success green**
- *Fir, `#367458` / `#97ccae`:* just under the separation rule in light.
- *Quirenote's green, `#286439` / `#86b98f`:* in light it is almost overdue to a colour-blind eye.

## Settled by research

- **Own mark on a shared system.** [Omni](https://omnigroup.com/blog/unified-app-icon-style) shares the construction of its icons and gives each app its own emblem. [Google](https://workspaceupdates.googleblog.com/2026/05/introducing-fresh-visual-identity-for-Google-Workspace-app-icons.html) moved its icons to a "more distinct identity" per app.
- **Few filled shapes, the first letter allowed.** Apple, [App icons](https://developer.apple.com/design/human-interface-guidelines/app-icons).
- **The safe zone.** Android, [Adaptive icons](https://developer.android.com/develop/ui/compose/system/icon_design_adaptive).
- **One meaning per colour.** Apple, [Color](https://developer.apple.com/design/human-interface-guidelines/color): "Avoid using the same color to mean different things".
- **Grey for normal, colour for the abnormal.** Practice of industrial control displays, read in a secondary source: [control.com on ISA-101](https://control.com/technical-articles/going-gray/).
- **Green for success.** [IBM Carbon](https://carbondesignsystem.com/patterns/status-indicator-pattern/) and [GitHub Primer](https://primer.style/product/getting-started/foundations/color-usage/) both give green that role.
- **A monochrome interface makes colour count.** [Shopify Polaris](https://github.com/Shopify/polaris-react-archive/blob/main/polaris.shopify.com/content/design/colors/index.mdx): "elements that incorporate color gain heightened visual impact and prominence".

## Not decided here

The splash screen (since settled in [*Foundations*](../foundations/README.md), *The launch screen*), the layout of any screen, the red badge on a room card (the count in the sidebar and on a tab since settled in [*Navigation and Home*](../navigation-and-home/README.md); the card in [*Supplies and rooms*](../supplies-and-rooms/README.md)), how a selected row with a wear bar is marked (since settled in [*Shared parts*](../shared-parts/README.md), *Item row*), illustrations and store artwork.
