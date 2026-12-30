# Foundations: type, space, shape, icons, motion

What every screen is built from besides colour: type, spacing, radius, icons, motion, elevation, the layout from a phone to a wide window, the look of an error, and the launch screen. The palette, the mark and their rules are in [*Brand*](../brand/README.md); this section adds names to them and changes no value.

The screens below are specimens. They carry the values and settle no layout: each screen gets its own brief.

## Renders

![The list at 360, light and dark](renders/phone.png)
![A form at 360 with an error, a failed save and Delete](renders/form.png)
![A menu and the undo bar over the list](renders/floating.png)
![A sheet over its scrim](renders/floating-sheet.png)
![768, light](renders/768-light.png)
![768, dark](renders/768-dark.png)
![An item open at 768, light and dark](renders/768-item-open.png)
![1440, light](renders/1440-light.png)
![1440, dark](renders/1440-dark.png)
![Text at 200%, 360 wide](renders/text-200.png)
![Type, spacing, radius, icons and the new colour names](renders/values.png)
![The launch screen on iOS and Android](renders/launch.png)

## Signed

Sizes are px on the web and dp or pt on a phone.

### Type

Two densities, one set of roles. Size / line height:

| Role | Below 768 | 768 and wider | Weight | Use |
| --- | --- | --- | --- | --- |
| title | 28 / 34 | 26 / 32 | 600, tracking -0.01em | the screen's name |
| head | 20 / 26 | 18 / 24 | 600 | the name on a sheet, a panel or a section |
| row | 17 / 22 | 15 / 20 | 600 | an item's name, its percentage, a button |
| body | 16 / 22 | 14 / 20 | 400; 500 for a value beside its label and a menu's row; 600 when selected or a link | prose, navigation in the sidebar |
| small | 14 / 20 | 13 / 18 | 400; 600 for a status or an error | path, part number, due date, field label |
| label | 12 / 16 | 12 / 16 | 400; 600 when selected | tab labels, captions under a figure |
| kpi | 24 / 30 | 24 / 30 | 600 | a counter |
| big | 32 / 40 | 32 / 40 | 600 | the one figure of an item |

- Manrope for prose, JetBrains Mono for data: figures, dates, part numbers.
- No text is smaller than 11. What is typed into a field is 16 below 768 and on any touch screen (`pointer: coarse`), or Safari on an iPhone zooms the page.
- Prose runs to 80 characters a line at most.

### Spacing

4, 8, 12, 16, 20, 24, 32, 48, and nothing between them. The screen's margin is 16, the gap between panes 20, the gap between cards 12, and 8 between counters on a phone. (The cards of rooms are 8 apart on a phone too: [*Supplies and rooms*](../supplies-and-rooms/README.md), *Rooms*.) An icon stands 8 from its word, or 12 in a menu, the sidebar and a message. The lockup keeps the gaps of *Brand*.

### Radius

| Thing | Radius |
| --- | --- |
| an object: plate, row, button, field, the undo bar | round(short side × 0.26): 28 → 7, 36 → 9, 44 → 11, 48 → 12 |
| a container that hugs its parts, such as a menu | the part's radius + the gap: 11 + 4 = 15 |
| a card, the sidebar, the item panel | 16 |
| a sheet | 24, on the corners that do not touch the screen's edge |
| a wear bar, 6 tall in a list and 8 in the item panel | 2 |

A control that grows because its label wraps keeps the radius of its one-line height. There are no capsules. (One thing is round, the count of what is overdue: [*Navigation and Home*](../navigation-and-home/README.md), *The count*. A room's picture is 8: [*Supplies and rooms*](../supplies-and-rooms/README.md).)

### Controls

Buttons and fields are 48 tall, rows of navigation 44, and every target is at least 44 × 44, so icons side by side in the header stand 44 apart, centre to centre. These heights are minimums, so text can grow them. (The buttons over a list, filters, grouping and Add, are 44: [*Item card*](../item-card/README.md), *The History tab*; [*Supplies and rooms*](../supplies-and-rooms/README.md), *Add*.) A field on the page is filled with card.

### Icons

[Lucide](https://lucide.dev), outline only. The line is 1.5 wide at every size in the table, not a share of the icon: `strokeWidth={1.5}` with `absoluteStrokeWidth`. Lucide reads `size` as a number for this, so it is never given in `rem`: that silently draws a thinner line.

| Size | Where |
| --- | --- |
| 12 | between the steps of a path |
| 14 | in a line of small text, such as a status |
| 16 | beside a field's error (and in the buttons over a list, from 768 in Add: [*Supplies and rooms*](../supplies-and-rooms/README.md)) |
| 18 | in a button, a menu, the sidebar, a message |
| 22 | alone: the header, the tab bar (Add beside a title on a phone is 18: [*Supplies and rooms*](../supplies-and-rooms/README.md), *Add*) |

Set so far: overdue `triangle-alert`, due soon `clock`, OK `circle-check`, error `circle-alert`, Replaced `check`, Delete `trash-2`, Supplies `package`, Rooms `door-open`, History `history`, Home `house`, scan `scan-line`, search `search`, a step of a path `chevron-right`, Edit `pencil`, Add `plus`, Undo `undo-2`. (More since: [*Item card*](../item-card/README.md), [*Forms and organising*](../forms-and-organising/README.md).)

### Colour names

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| error | `#7f2828` | `#d8796f` | a field in error, its message, a failed action |
| edge | `#847e77` | `#6e6a68` | the 1 px border of a field |
| floating | `#f8f5ef` | `#201f22` | menu, sheet, undo bar, a panel over the page |
| scrim | `rgba(0,0,0,.5)` | `rgba(0,0,0,.64)` | the page behind a sheet or a panel |

Every value but the scrim is one the palette already has: error is overdue's, edge is the OK bar's, floating is card in light and panel in dark. Each has its own name, so it can part from its twin later without a search through the code.

- **An error** is a 2 px error border, and under the field its message: the icon and the words in error, 600. A failed action says so on a card: the icon and the first sentence in error, the rest in ink, and a link to try again.
- **Error and overdue share one red.** The word and the icon tell them apart: overdue has the triangle and stands beside a wear bar, an error has the circle and says what to do. The rest of *Brand*'s rules hold for error as they do for overdue.
- **Delete is ink with its icon.** It is a text button, or a row in a menu, and never the filled one. It happens at once and the undo bar offers it back, so there is no confirm dialog. What undo cannot bring back, such as an account, is settled by that screen's brief. (One question has a filled Delete: an item with prices in its history, [*Item card*](../item-card/README.md), *A deleted item*. Since then a passkey's has one too, as undo cannot bring it back: [*Sign-in and settings*](../sign-in-and-settings/README.md), *The account*.)
- **Status, success and error text and wear bars may stand on a floating surface** in both themes, and so may a field's edge: in dark, the panel value carries them all at the contrast *Brand* asks for. An inset panel in light still may not.

### Elevation

- A card is flat: its own colour and a hairline, no shadow.
- What floats takes the floating colour and a hairline. In light it casts one shadow, `0 4px 16px rgba(60,40,20,.12)`. In dark it casts none; the lighter surface lifts it.
- A sheet, or a panel over the page, stands on the scrim. A menu and the undo bar do not.

### Motion

| What | In | Out | Movement |
| --- | --- | --- | --- |
| a press of a button | 120 | 120 | scale to 0.97, opacity to 0.88 |
| a part: the undo bar, a menu, a word that changes, a thing that changes its place in an order | 220 | 120 | the undo bar rises 16 and fades in, and goes back the same way; a thing slides from where it stood to where it stands; the others fade |
| a screen | 220 | 90 | slides 32 and fades in, from the right going forward and from the left going back; the old one only fades |
| a sheet, a panel over the page | 260 | 220 | its own height or width and its distance from the edge, so none of it is left on screen; the scrim fades with it |
| a wear bar | 400 | | to its new value |

Times are in ms. Movement enters on `cubic-bezier(.22,1,.36,1)` and leaves on `cubic-bezier(.4,0,1,1)`; opacity uses `ease-out`, except on a screen that leaves, which keeps the leaving curve. The docked item panel does not move: its content changes as a part does.

**Reduced motion:** nothing travels, scales or grows. Everything above fades in place in 120 ms, a press changes opacity only, and a wear bar is at its new value at once.

### Layout

| Window | Shell | An open item |
| --- | --- | --- |
| below 768 | one column, margin 16, the tab bar | a bottom sheet |
| 768 to 1199 | the sidebar, 216, and one column | a panel over the page, 360 wide, at the right, 16 from the edges |
| 1200 and wider | the sidebar, the list and the item panel (Home has no panel: [*Navigation and Home*](../navigation-and-home/README.md)) | docked, 360 wide |
| wider than 1440 | the same, capped at 1440 with its margins and centred | docked |

### Text at 200%

- **Text and what is measured by it are in `rem` on the web:** sizes, line heights, the two breakpoints (48rem and 75rem), the widths of the sidebar and the item panel, and the cap (90rem). So when the browser's own text size is 200%, every window narrower than 1536 takes the phone layout without a rule of its own. A text size set in CSS on the page's root would not do that, so there is none. Spacing, radius and hairlines stay in px.
- **A phone follows the system's text size** through the same roles, and past 200% by the same rules. Spacing stays.
- **Nothing is cut, shortened or put in a smaller size to fit,** with the one exception below. What stands at the right of a line drops under what is at its left; counters side by side stack; fields, rows and buttons grow; a sheet scrolls.
- **An icon in a line of text grows with the text, its line included:** on the web the drawn icon is scaled in CSS, on a phone both its size and its line are multiplied by the font scale. The icons of the header and the tab bar, and the lockup, do not.
- **Tab labels stop at 150%, the one exception.** At 200% the four Ukrainian labels touch each other at 360. The app sets `maxFontSizeMultiplier`, the web `min(0.75rem, 18px)`; zooming the page still enlarges them there. (Two more since: the count on a tab stops with its label, and the arrow of the settings row does not grow: [*Navigation and Home*](../navigation-and-home/README.md).)

### The launch screen

| | Light | Dark |
| --- | --- | --- |
| iOS | page, and nothing else | page, and nothing else |
| Android, the ground | page | page |
| Android, the icon | a disc of `#f8f5ef`, the mark in `#1c1a19` | a disc of `#201f22`, the mark in `#eceae7` |

The disc is 160 dp across, centred. The mark takes two thirds of its height, as it does in the launcher icon. No wordmark, no slogan.

## Rejected

**Type**
- *Quirenote's scale everywhere, 13 px body:* right for a desk, small for a phone held at arm's length.
- *One 15 px scale everywhere:* too large for a dense desktop list, still under the phone's own default.

**The wide window**
- *Content fills it:* a name and its percentage end up a screen apart.
- *The list capped, the panel beside it, spare width at the right:* lopsided.

**An error**
- *Ink alone:* easy to pass over.
- *Plum, berry, violet, blue, raspberry:* each is a new hue on a screen that keeps colour for wear. Blue also reads as a tip, and raspberry and berry fall short of *Brand*'s separation rule.
- *A brighter red beside overdue's:* two reds on one screen, and one red to a colour-blind eye. No red passes the separation rule against overdue.
- *A solid block joined to the field, or a rule down its side with the message above:* heavy, and a layout of its own for one state.

**Delete**
- *In red:* red would mean a third thing.

**Icons**
- *One stroke in Lucide's 24 grid, 1.5, 1.75 or 2, so the line shrinks with the icon:* the small status icon is thinner than the word beside it, or the tab bar is heavy.

**Elevation**
- *No shadow at all:* in light, a menu reads as part of the list.
- *A shadow under every card:* every card asks for attention.
- *A 32% scrim:* in dark the page behind hardly changes and still looks active.

**Motion**
- *150 and 200 ms:* crisp rather than soft.
- *A spring:* it needs a sampled curve on the web, so the app and the web can drift apart.

## Settled by research

- **Type.** Apple, [Typography](https://developer.apple.com/design/human-interface-guidelines/typography): 17 pt by default and 11 at the least on iOS, 13 by default on macOS. Material 3, `TypeScaleTokens`: body 16 / 24 and 14 / 20.
- **Text at 200%.** WCAG 2.2, [1.4.4](https://www.w3.org/WAI/WCAG22/Understanding/resize-text.html). Lines of 80 characters: [1.4.8](https://www.w3.org/WAI/WCAG22/Understanding/visual-presentation.html), level AAA and taken by choice.
- **An error in words, not in colour alone.** WCAG 2.2, [3.3.1](https://www.w3.org/WAI/WCAG22/Understanding/error-identification.html) and [1.4.1](https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html).
- **Icon weight follows the text beside it.** Apple, [Icons](https://developer.apple.com/design/human-interface-guidelines/icons).
- **Dark surfaces rise by getting lighter.** Apple, [Dark Mode](https://developer.apple.com/design/human-interface-guidelines/dark-mode).
- **1200 for three panes, 360 for a panel.** Android, [Window size classes](https://developer.android.com/develop/ui/compose/layouts/adaptive/use-window-size-classes), and the defaults of Material's pane scaffold.
- **Length of a movement.** Nielsen Norman Group, [Animation duration](https://www.nngroup.com/articles/animation-duration/). Turning it off: WCAG 2.2, [2.3.3](https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions.html).
- **A quiet launch screen.** Apple, [Launching](https://developer.apple.com/design/human-interface-guidelines/launching). The disc and its place: Android, [Splash screens](https://developer.android.com/develop/ui/views/launch/splash-screen).

## Not decided here

The states of a control (hover, pressed, disabled, loading) the fill of a field on a card or a floating surface, the form a sheet takes at 768 and wider, and the empty, offline and refused states: since settled in [*Shared parts*](../shared-parts/README.md). The icon for Move: the specimen borrows the one of Rooms. The layout of any screen (the two shells, the panel's place with nothing open, and Home: since settled in [*Navigation and Home*](../navigation-and-home/README.md)). Illustrations.
