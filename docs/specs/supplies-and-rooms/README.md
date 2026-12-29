# Supplies and rooms: the list of the home, the rooms, and the levels inside them

The screens between the shell and the item card: Supplies, where every item of the home stands by urgency; Rooms, a card for each; a room, with everything in it; and the level of a place, a device or a part. Colours are in [*Brand*](../brand/README.md); type, spacing, radius, icons and motion in [*Foundations*](../foundations/README.md); the item row, the path, the empty card, the messages and the words of every refusal in [*Shared parts*](../shared-parts/README.md); the shells, the count in its circle and the panel's place in [*Navigation and Home*](../navigation-and-home/README.md); the card a row opens, and the form of filters in History, in [*Item card*](../item-card/README.md).

What "Add" opens is in [*Forms and organising*](../forms-and-organising/README.md). The photos in the pictures are samples: adding one is #20.

## Renders

![Supplies, Rooms, a room and a level at 360, light and dark](renders/phone.png)
![768, light](renders/768-light.png)
![768, dark](renders/768-dark.png)
![1440, light](renders/1440-light.png)
![1440, dark](renders/1440-dark.png)
![Supplies at 360: filtered, the form, the grouping, by room, no groups](renders/supplies.png)
![Supplies on a wide window: filtered, the form, an item open, just replaced](renders/supplies-wide.png)
![Room cards without photos, then with three, light and dark](renders/cards.png)
![Rooms at 360: one, twelve, a name of forty characters](renders/rooms.png)
![Rooms at 768 and 1440](renders/rooms-wide.png)
![A room with no items, one and forty; by place; a skipped way; five levels opened](renders/room.png)
![The states of the three screens at 360](renders/states-360.png)
![The states of the three screens at 768](renders/states-768.png)
![Text at 200%, 360 wide](renders/text-200.png)
![Text at 200% in a wide window](renders/text-200-wide.png)
![In English](renders/english.png)

## Signed

Sizes are px on the web and dp or pt on a phone. Words are given in Ukrainian and in English.

### Supplies

From the top: the title with Add, the filters and the grouping on one line, what is on under them, then the list. From 1200 the panel's place stands at the right.

**The four things it can show**

| Ukrainian | English | What it holds |
| --- | --- | --- |
| Усі | All | every item |
| Прострочено | Overdue | as Home counts it |
| За 30 днів | In 30 days | as Home counts it |
| Без запасу | No spare | as Home counts it |

- One of the four is always on, and it begins at All. Home's other three figures open Supplies with theirs on.
- "In 30 days" is not "Due soon": an item with a short interval can be due in 30 days and still be OK. So the two never share a word.
- **Each has its count in the data face, and the count follows the room that is filtered by:** it says what a press would show. Zero is shown as 0.

**The filters**

- **"Фільтри" / "Filters"** with `list-filter` of 16 opens the form of History, a sheet on a phone and the dialog from 768. The list changes as the fields do, and "Показати" / "Show" closes the form.
- **Below 768** the form has two selects: "Що показати" / "What to show", with the four as "Прострочено · 3", and "Кімната" / "Room", which begins at "Усі кімнати" / "All rooms".
- **From 768** the four stand in sight in one row before the button, and the form has only the room. The row is a group of radio buttons named "Показати" / "Show": 44 tall, radius 11, an edge line on card, the parts parted by nothing but their padding of 16. The one that is on has the 13% fill, in ink and 600; the others are muted. Hover, press and focus are those of a row of the sidebar.
- **What is on** stands under the buttons as History has it: a tag each, with `x` of 14, then the link "Скинути" / "Clear". All is no tag, and from 768 none of the four is, because the row already says it. "Clear" takes everything off at every width: the four go back to All, and the room to All rooms.

**The grouping**

A button at the right, with `rows-3` of 16 from 768 and `chevron-down` at every width, over a menu of three with `check` by the one in use.

| Ukrainian | English | What it gives |
| --- | --- | --- |
| За станом | By status | a group each for Overdue, Due soon, OK and No data, in that order. It begins so |
| За кімнатами | By room | a group for each room, in the order of the rooms |
| Без груп | No groups | one list |

- **In every group, and with none, the most urgent item is first** and one with no data is last: core's `supplies`.
- **A heading** stands 8 over its card, 16 in from its edge: the name in row, and at the right the count in body and muted. A group with nothing in it is not shown. Groups are 20 apart.
- **The heading of a room is a link to it,** with `chevron-right` of 16 after the name and the red circle before the count. The paths under it begin below the room. Both figures are of the rows under the heading, so with a filter on they count what is in sight.
- Where the row of four, "Filters" and the grouping do not fit on one line, the last two take a second.
- **The filters and the grouping are in the address.** Back goes through them, and to the same place in the list.

### After Replaced

- **The row stays where it is while its card is open,** with its new bar, even when it no longer belongs under its heading or among what is filtered. The counts change at once.
- **When the card is closed,** or another item is opened in its place, the row leaves, or stands in its new place. It closes up by its height in 220 and fades in 120, on *Foundations*' curves. With reduced motion it only fades.
- Focus goes back to the row's link, as after any card. When the row has left, or stands in another place, it goes to the row that took its place: the next one, or the one before when there is none, and with no rows left to the title.
- The same holds for every change made from the card, such as a first date or a corrected one, and in a room and on a level.

### Rooms

The title with Add, and a card for each room: one column below 768, two from 768, three from 1200. The gap is 8 on a phone and 12 from 768. They stand in the person's own order, the sidebar's: core's `sortKey`. Rooms has no place for the item panel, for nothing on it opens an item, so the cards take the width.

**The card.** Padding 16, radius 16, a hairline, no shadow. The picture at the left, 12 from two lines of text:

1. The name in row, and at the right the red circle with the number of overdue items.
2. How many items are in it, at any depth, small and muted: "14 речей" / "14 items", or "Речей немає" / "No items". At the right "Скоро 3" / "Due soon 3", small, 600 and in due soon, with `clock` of 14 and its number in the data face.

- Both figures are core's `roomBadge`. A zero is not shown.
- The name is the link, and its area covers the card. It is named as the room's row in the sidebar is: "Кухня, прострочено: 1" / "Kitchen, 1 overdue".
- A long name wraps, and the circle stays on its first line. Cards in one row are as tall as the tallest.
- Hover and press take the 4% veil, as an item row does.

**Without a photo,** which is how every room begins, the picture is a floor plan of an empty room: walls, a window, and a door standing open. It is hidden from a screen reader.

| | |
| --- | --- |
| The square | as tall as the two lines beside it, 46 on a phone and 42 from 768, so it grows with the text; radius 8 |
| Its ground | the 4% veil on card, with a line of 1 in 13% ink inside its edge |
| The plan | muted, round caps and joins, on a grid of 48 |
| Walls, 2.5 wide | `M18 38H10V10H17M31 10H38V38H30` |
| Window, 1.5 wide | `M17 8.75H31M17 11.25H31` |
| Door and its swing, 1.5 wide, at 70% | `M18 38V26A12 12 0 0 1 30 38` |

**With a photo,** the photo fills the same square, cut to it from its centre, under the same line, so a dark photo keeps its edge on a dark card. Nothing is written on it, and it has an empty `alt`, for the name stands beside it. A card is as tall with a photo as without.

**The badge against Brand.** The red circle stands as [*Navigation and Home*](../navigation-and-home/README.md) has it, with no icon and no word. "Due soon" has its icon, its word and its colour, and stands on card only. In both themes, at rest and under the 4% veil, the number on its red, "Due soon" and the item count pass 4.5:1, and the circle and the plan's walls and window pass 3:1. The door is lighter on purpose: the plan only decorates.

### A room

From the top: on a phone the way to Rooms, the title with Add, the grouping at the right, the list. From 1200 the panel's place stands beside it, as on Supplies.

- **Everything in the room is in one list,** at any depth, with the path below the room as the grey line (R-TREE-5).
- **On a phone** a link "Кімнати" / "Rooms" with `corner-left-up` of 16 stands over the title, small and muted, in a line 44 tall. From 768 there is nothing over the title: the sidebar marks the room.
- **The grouping** is Supplies' button with "За місцями" / "By place" in place of "By room". It begins by status. There are no filters.

**By place**

- Each place, device or part directly in the room, or on the level, has a heading, in the order core's `children` gives them, with everything inside it under it. The heading is that of a room on Supplies: a link that opens it, the red circle, the count.
- A row under it has the path below what the heading names.
- Items that stand directly in the room come last, under "У самій кімнаті" / "In the room itself". On a level it is "Просто тут" / "Right here".
- An empty place keeps its heading, with "Речей немає" / "No items" where the count would be, and no card.
- **A room with places but no items** is shown by place at once, with no grouping button, for by status it would show nothing and the places could not be reached.

### A level

A place, a device or a part, with everything inside it. It is a room's screen with two differences.

- **Over the title stands the path of the item card,** from the room down to the level above: whole where it fits on one line, and where it does not, the parent and "Усі 5 рівнів" / "All 5 levels", which opens them in place. It wraps only where *Shared parts* lets it: at 200%, and when two levels do not fit shortened either. There is no other way back beside it.
- **The sidebar still marks the room,** as open, with `aria-current="true"`. The room's own screen has `"page"`. On a phone the Rooms tab is selected on both.

### A level that is skipped

A place, a device or a part that holds one thing opens that thing (R-TREE-4).

- **A room is never skipped,** however little is in it, and neither is the Rooms screen with one room.
- **The heading names the whole way,** "Шафа › Тумба › **Зволожувач**" / "Closet › Nightstand › **Humidifier**": what is skipped muted and 400, what opens as any other heading.
- **One that comes down to a single item,** at once or through others, opens that item's card. Its heading has its own name alone, and the levels between stand in the item's row.
- **A step of a path opens its own level,** skipped or not (R-TREE-3), or nothing could ever be added to it.

### Add

It stands on the title's line at the right, on the first line of a long title.

| Screen | Ukrainian | English |
| --- | --- | --- |
| Supplies | Додати річ | Add an item |
| Rooms | Додати кімнату | Add a room |
| a room, a level | Додати | Add |

- **Below 768** `plus` of 18 alone in a target of 44, its edge 4 from the window's, named by the words of the table.
- **From 768** a secondary button with `plus` of 16 and the words, 44 tall, radius 11.
- **It is not there** while the empty card has its own button for the same, and while there is nothing to add to: loading, the rooms did not arrive, no access, gone. Without the history alone it stays.

### States

| State | Supplies | Rooms | A room or a level |
| --- | --- | --- | --- |
| the first load, after its quiet second | the three rows of *Shared parts*, with no filters | three cards: the square and two lines | the three rows, and a shape in place of the title |
| nothing in it yet | "Тут будуть ваші запаси" / "Your supplies will be here" of *Shared parts*; with no rooms, the sentence and the button of Home's | "Тут будуть ваші кімнати" / "Your rooms will be here", the same sentence, filled "Додати кімнату" / "Add a room" | "Тут ще нічого немає" / "Nothing here yet", the sentence of *Shared parts*, filled "Додати" / "Add" |
| nothing overdue, with only Overdue on | "Прострочених немає" / "Nothing is overdue" of *Shared parts*, with the item whose due date is the nearest, the more worn of two on one day; with no due date in the home the sentence is left out | | |
| nothing under the other filters | "Таких речей немає" / "No such items", "Приберіть один із фільтрів, щоб побачити більше." / "Remove a filter to see more.", secondary "Скинути фільтри" / "Clear the filters" | | |
| did not arrive | "Не завантажено." and "Спробувати ще раз" of *Navigation and Home* | the same | the same, titled "Місце" / "Place" |
| the rooms arrived, the history did not | the same message in place of the list, with no filters and no grouping | the same message over the cards, which have no circle and no "Due soon" | under its own name, the same message in place of the list, with no grouping |
| a refresh failed | "Не оновлено." over the filters; the list stays | over the cards | over the grouping |
| offline | the line of *Shared parts* in the same place, or alone under the title when nothing has arrived | the same | the same |
| no access to the home | the refusal of *Navigation and Home*, alone | the same | the same, titled "Місце" / "Place" |
| gone: deleted elsewhere, or a wrong address | | | titled "Місце" / "Place", "Цього місця вже немає." / "This place is no longer here." as a failed action, and the link "До кімнат" / "Go to Rooms" |
| a change waits, or was refused | under the item's row, in the words of *Shared parts* | under the two lines of the room's card | under the item's row; one of a place on a card under its heading, or under the title with its name when the list is not by place; one of the open level itself under the title |

- **Without the history no wear is known,** and every item would read as "no data". So no list, count or badge is made from it.
- The sidebar is as *Navigation and Home* has it in each state. Where the name is not known, the sidebar marks Rooms and none of the rooms, and on a phone the link to Rooms stands over the title.

### Reduced motion and text at 200%

*Foundations*' rules hold. The filters and the grouping take a line each, "Due soon" drops under the item count, and the picture on a room's card grows with its two lines. At 200% a window narrower than 1536 has one column and the form with both selects.

## Rejected

**The list on Supplies**
- *One list to begin with:* nothing says where the overdue ones end.
- *What needs you, then the rest:* items with no date hide at the end of "the rest".

**The filters on Supplies**
- *The three figures of Home over the list:* the same cards twice, one tab apart.
- *Only a tag, when one comes from Home:* the other two are reached only from Home.
- *One button that says what is shown, beside the grouping:* it cannot filter by room. *The room as a button of its own from 768:* two forms to build, beside a sidebar that lists the rooms.

**After Replaced**
- *The row leaves at once:* the card stays open with no row beside it, and the list moves under the eye.
- *It leaves at the next visit:* the count says 2 and the list shows 3 for as long as one stays.

**The room's card**
- *Rows on one card:* on a wide window the count stands far from its name.
- *A taller card that names the most urgent item:* Supplies over again, and half as many rooms on a phone.
- *The item count alone:* half of what R-TREE-2 asks for. *The next due date:* a date on nearly every card, most of them calm.

**The picture**
- *At the right:* the red circles no longer stand in line. *Across the top:* two rooms on a phone's screen.
- *Nothing where there is no photo:* the names begin at two places in one column.
- *The icon of Rooms:* the same sign as the tab. *The first letter:* Коридор, Комора and Кабінет are all К.
- *An empty room drawn from the front, straight down, or at an angle:* busy, like a picture frame, or like the parcel of Supplies.

**The places in a room**
- *Rows over the list:* with eight places the first overdue item is at the bottom of a phone's screen.
- *Rows after the items:* with forty items nobody gets to them.

**The way up**
- *The parent alone on a phone:* five presses from the fifth level to the room, where the item card needs two.
- *The path under the title:* the item card has it over.

**A skipped level**
- *The place's own name:* one presses "Closet", and "Humidifier" opens.
- *What opens, with the way under it:* a line taller than the other headings, and the closet is hard to find.

**Add**
- *With its word on a phone:* the heaviest thing on the screen.
- *Floating over the list:* it covers the dates of the row under it, and the undo message has to stand over it.

## Settled by research

- **Groups by status, overdue first, undated last.** [Donetick](https://github.com/donetick/frontend/blob/main/src/utils/Chores.jsx) groups so, and offers other groupings beside it. [Todoist](https://www.todoist.com/help/articles/default-sorting-order-in-todoist-mqmgerY7) puts what has no date last.
- **No group begins closed.** Nielsen Norman Group, [Accordions](https://www.nngroup.com/articles/accordions-on-desktop/): what is hidden may be missed.
- **What is on, in sight.** Baymard, [Applied filters](https://baymard.com/blog/how-to-design-applied-filters): people "don't always consciously choose all filters that are currently applied". **Back returns through it:** Baymard, [The back button](https://baymard.com/blog/back-button-expectations).
- **All as one of the four, and a menu where they do not fit.** Primer, [Segmented control](https://primer.style/product/components/segmented-control/guidelines/): "there should be a segment that shows the full list". Apple, [Pop-up buttons](https://developer.apple.com/design/human-interface-guidelines/pop-up-buttons): for "mutually exclusive options". **Counts as filters:** [Grocy](https://github.com/grocy/grocy/blob/master/views/stockoverview.blade.php).
- **The row that waits for its card.** GitLab's [To-Do list](https://gitlab.com/gitlab-org/gitlab/-/blob/master/app/assets/javascripts/todos/components/todos_app.vue) lets a finished row go only when the pointer has left the list. Its [issue 501440](https://gitlab.com/gitlab-org/gitlab/-/work_items/501440) argues against leaving it for good: that "leaves the UI in an unclear state".
- **Rooms as cards, in the person's order.** [Homebox](https://github.com/sysadminsmedia/homebox/blob/main/frontend/components/Location/Card.vue) and [Home Assistant](https://github.com/home-assistant/frontend/blob/dev/src/panels/lovelace/cards/hui-area-card.ts) lay them out as cards. Home Assistant and [Homey](https://homey.app/en-gb/news/introducing-sortable-zones/) both gave up the alphabet for an order of one's own. Against cards: Nielsen Norman Group, [Cards](https://www.nngroup.com/articles/cards-component/), "less scannable than lists"; so a card here is as low as a row.
- **The picture at the left.** [Ajax](https://ajax.systems/support/posts/how-to-configure-a-space/) has it there. Nielsen Norman Group, [Mobile list thumbnails](https://www.nngroup.com/articles/mobile-list-thumbnail/), puts it at the right where some rows have none; here every room has one.
- **No words on a photo.** WCAG 2.2, [F83](https://www.w3.org/WAI/WCAG22/Techniques/failures/F83).
- **The loudest status leads.** IBM Carbon, [Status indicators](https://carbondesignsystem.com/patterns/status-indicator-pattern/): "use the highest-attention color to represent the group".
- **Places beside a flat urgent list.** No product was found that has both. VS Code puts [folders first](https://github.com/microsoft/vscode/blob/main/src/vs/workbench/contrib/files/browser/files.contribution.ts), Homebox [after the items](https://github.com/sysadminsmedia/homebox/blob/main/frontend/pages/location/%5Bid%5D/index/index.vue).
- **A path or a way back, never both.** GOV.UK, [Back link](https://design-system.service.gov.uk/components/back-link/). **A path that does not wrap on a phone:** Nielsen Norman Group, [Breadcrumbs](https://www.nngroup.com/articles/breadcrumbs/). **The parent on a narrow screen:** Primer, [Page header](https://primer.style/product/components/page-header/guidelines/).
- **What is skipped, in grey.** GitHub, [Folder jumping](https://github.blog/news-insights/product-news/folder-jumping/). **Never the first level:** VS Code's [compact folders](https://github.com/microsoft/vscode/blob/main/src/vs/workbench/contrib/files/browser/views/explorerViewer.ts) leave the root's own children as they are.
- **`aria-current` on the room from below it.** GOV.UK, [Service navigation](https://design-system.service.gov.uk/components/service-navigation/): "true" on the section, "page" on the page itself.
- **Add at the right of the title.** Apple, [Toolbars](https://developer.apple.com/design/human-interface-guidelines/toolbars): "Only specify one primary action, and put it on the trailing side of the toolbar". Homebox has the icon alone on a phone.

## Not decided here

What Add opens, what it offers inside a room or a level, moving, reordering, renaming and deleting, and where a refused change to a place or a device itself is shown: since settled in [*Forms and organising*](../forms-and-organising/README.md). Adding a photo, and who may (#20, and the PRD's open question *Photos on Free*); what a photo looks like while it loads. Search and collections (#20). The native variants (#20).
