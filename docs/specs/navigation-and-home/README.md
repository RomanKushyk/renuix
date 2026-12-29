# Navigation and Home: the two shells and the home's figures

What stands around every screen, and the one screen that is about the home itself: the sidebar with the four destinations and the rooms, the phone's header and tab bar, the change between the two at 768, the place of the item panel, and Home with its four figures. Colours are in [*Brand*](../brand/README.md); type, spacing, radius, icons, motion and the widths of the shells in [*Foundations*](../foundations/README.md); the counter, the item row, the sheets and the messages in [*Shared parts*](../shared-parts/README.md).

The lists, the room and the item in the pictures are specimens: Supplies and the rooms are designed in [*Supplies and rooms*](../supplies-and-rooms/README.md), the item and the History tab in [*Item card*](../item-card/README.md), settings in [*Sign-in and settings*](../sign-in-and-settings/README.md).

## Renders

![Supplies, a room and Home at 360, light and dark](renders/phone.png)
![768, light: Supplies, a room, Home, and an item open](renders/768-light.png)
![768, dark](renders/768-dark.png)
![1440, light: nothing open, an item open, Home](renders/1440-light.png)
![1440, dark](renders/1440-dark.png)
![The sidebar with one room, with twelve, and with a name of forty characters](renders/sidebar.png)
![The sidebar under the undo message, and in a low window](renders/sidebar-edges.png)
![Every state at 768](renders/states-768.png)
![Every state at 360](renders/states-360.png)
![Text at 200%, 360 wide](renders/text-200.png)

## Signed

Sizes are px on the web and dp or pt on a phone. Words are given in Ukrainian and in English.

### The four destinations

| | Ukrainian | English |
| --- | --- | --- |
| `package` | Запаси | Supplies |
| `door-open` | Кімнати | Rooms |
| `history` | Історія | History |
| `house` | Дім | Home |

- They keep this order in the sidebar and in the tab bar, and none is ever hidden or drawn as disabled. One with nothing in it says so on its own screen.
- **Hover, pressed and focus.** A row of the sidebar and a tab take the 4% veil on hover and when pressed, with no fade, as an item row does; the selected one keeps its own look. The focus outline of a row stands inside it, 3 from its edge, because the list that scrolls would cut one outside. A tab's stands inside too. The settings row on Home behaves as a counter does.
- Both are a `nav` named "Головна навігація" / "Main navigation", and the selected one carries `aria-current="page"`, or `"true"` while something inside it is open: a room under Rooms on a phone, the coefficients or the settings under Home.

### The sidebar

From 768. A card that stays in place while the page scrolls, 16 from the window's top and bottom. Its padding is 16 above and 12 at the sides. From the top: the lockup, 20 under it the four destinations, a hairline with 12 above and below it, the rooms.

- **The rooms have no visible heading.** "Кімнати" is already one of the four, so the list carries the name for a screen reader alone: "Кімнати" / "Rooms".
- **Only the rooms scroll,** so the four are always in sight. The list is never lower than three rows, or than all its rows when there are fewer. In a window too low for that the whole sidebar scrolls.
- **While the undo message is open,** which covers the sidebar's bottom, the list can be scrolled until its last room stands 8 above the message.

**A room's row** is a row of navigation, 44 tall: the name, and at its right the count of what is overdue in it.

- There is no icon, because a room has none in the data.
- A long name wraps, and the count stays on its first line.
- **The open room** is marked as a destination is: the 13% fill, its name in ink and 600, `aria-current="page"`. None of the four is selected then. (A level inside the room keeps it marked, with `"true"`: [*Supplies and rooms*](../supplies-and-rooms/README.md), *A level*.)

### The count

How many items are overdue, as a filled circle with the number in it.

| | |
| --- | --- |
| Circle | 20 across, in overdue |
| Number | label, 600, JetBrains Mono, in on accent |
| Past 99 | "99+", in a circle of 28 |
| Zero, or not known | no circle |

- **It has no icon and no word beside it.** The name of its row or tab says what it counts: "Кухня, прострочено: 1" / "Kitchen, 1 overdue".
- It is the one round thing in the app, and *Foundations*' rule against capsules holds for the rest.
- The number stands on its own red, so the circle may stand on the 13% fill, where status text may not.
- A room counts everything in it, at any depth: core's `roomBadge`. What is due soon is not counted here.
- **On the Supplies tab** it counts the whole home and stands at the icon's top right corner: "Запаси, прострочено: 2" / "Supplies, 2 overdue". In the sidebar Supplies has none, because the rooms under it have theirs.

### The phone shell

Below 768.

- **The header is the screen's title,** 16 from the top of the page and 16 above what follows (on Home the home's name comes between them), and it scrolls with the page. There is no lockup in it. The alpha has no action there (since then it has Add, and a way up stands over the title of a room or a level: [*Supplies and rooms*](../supplies-and-rooms/README.md)); search and the scanner will stand at the right of the title's line.
- **The tab bar** has the page's colour, a hairline above it and padding 8, and the system's safe area under that. An icon of 22 stands 4 above its label. The selected tab is ink and 600, the others are muted.
- The page scrolls until its end is 16 clear of the bar, and what has focus is never hidden under it.
- **A new screen** begins at its top with focus on its title. Back returns to the same place in the list, with focus on the link that was followed, or on the title when that link is not in the screen itself: it is gone, or it stands in the sidebar or the tab bar.
- **An address the app does not know** keeps the sidebar and the tab bar. Its title is "Сторінку не знайдено" / "Page not found", and under it the empty card without a head: "Перевірте адресу або почніть із запасів." / "Check the address, or start from Supplies.", with the link "До запасів" / "Go to Supplies". A destination is selected when the address begins with its own.

### The change at 768

| Below 768 | From 768 |
| --- | --- |
| the tab bar | the four destinations in the sidebar |
| a room is open: the Rooms tab is selected | the room's row is selected |
| the count on the Supplies tab | a count on each room |
| the title alone | the lockup in the sidebar, the title over the page |

The address stays the same, so nothing that was open is lost. The open item is in it too, after the question mark: `/supplies?show=overdue&item=<id>`. An open item changes its shape as *Shared parts* has it. Between destinations the page changes as *Foundations*' screen does: forward to one that stands later in the order, back to an earlier one, with the rooms after the four. The sidebar and the tab bar stay still.

### The place of the item panel

| Window | With an item open | With none |
| --- | --- | --- |
| below 768 | a bottom sheet | nothing |
| 768 to 1199 | the panel over the page | nothing |
| 1200 and wider | the docked panel | its place, with one sentence |

- **The place** is as wide as the panel and as tall as the sidebar: a hairline and radius 16, with no fill. In its centre, in body and muted: "Оберіть річ зі списку, і тут буде її знос, запас та історія." / "Choose an item in the list to see its wear, spares and history here."
- So the list keeps its width when an item opens and closes.
- While the list has nothing to choose, because it is loading, empty or did not arrive, the place keeps its edge and has no words.
- Supplies and a room have this place. Home has none, since nothing on it opens an item, and its cards take the width. (Neither has the History tab: [*Item card*](../item-card/README.md), *The History tab*; nor Rooms, while a level has the place: [*Supplies and rooms*](../supplies-and-rooms/README.md).)

### Home

The title, the home's name 4 under it in small and muted, 16 under that the four figures, and 12 under them the way to settings.

| Figure | What it counts | What it opens |
| --- | --- | --- |
| Прострочено / Overdue | items past their due day | Supplies, with only those |
| За 30 днів / In 30 days | items due within 30 days, without the overdue ones | Supplies, with only those |
| Без запасу / No spare | items whose spares are counted and have run out, core's `hasNoSpare` | Supplies, with only those |
| Витрачено за 2026 / Spent in 2026 | the prices entered on this calendar year's replacements | History, with only this year's |

- **Each is the counter of *Shared parts*,** all four of one size. Overdue is red from 1 up, and the rest is always ink.
- **They stand four in a row where the cards have 40rem, two by two from 20rem, and one under another below that.** It is their own width that decides, not the window's, so at 768 they stand two by two. The gap between them is 12, and 8 below 768.
- **The sum is in whole units,** written by the language's own currency format; History has the exact prices. The home's currency leads, or, when nothing was paid in it, the one that was. Any other stands under it in body, with a plus, "+ 35 €", and is never converted. A sum that would round to 0 keeps its decimals, "0,40 ₴" / "₴0.40", because 0 is for nothing paid. Two currencies with one sign are told apart by the language's longer one: "$120" and "+ CA$35", "120 USD" and "+ 35 CAD".
- **Nothing replaced this year is a true 0,** and so are prices that were all taken out of the spending when their items were deleted. Replaced with no price entered is not, also beside prices that were taken out: the card has a dash, "—", over "Немає цін за 2026" / "No prices in 2026". It opens the same list, where the prices can be added, and is named by those words alone: a screen reader may skip a dash.
- **Settings** is a row on a card, 48 tall, padding 12: `settings` of 18, the word in body and 500, and `chevron-right` of 18, muted, at the right. The whole row is the link. It stands there in every state of Home.

### States

| State | Home | The rooms in the sidebar | The count on the Supplies tab |
| --- | --- | --- | --- |
| the first load, after its quiet second | shapes of the home's name and the four cards | three shapes | none |
| no items | the empty card in place of the figures | as usual, without counts | none |
| no rooms, so no items | the same card, asking for a room | a row "Додати кімнату" / "Add a room" with `plus` | none |
| nothing arrived | the message in place of the figures | none, and no hairline | none |
| the rooms arrived, the history or the home did not | the same message | as usual, without counts | none |
| the history arrived, the rooms did not | the same message | none, and no hairline | none |
| a refresh failed | the message above the figures, which stay | as they were | as it was |
| no access to the home | the refusal in place of the figures | none, and no hairline | none |
| offline | the line of *Shared parts* above the figures, or in their place when none has arrived | as they were | as it was |

- **A figure that is not known is never shown as 0,** and has no card of its own. Without the history every item reads as "no data", so none of the four figures is known.
- **The message** is the failed action of *Foundations* on a card, an `alert`: "**Не завантажено.** Сервер не відповідає." / "**Not loaded.** The server isn't responding." and "Спробувати ще раз" / "Try again". When older figures stay under it, it begins "**Не оновлено.**" / "**Not updated.**" When the session has ended (`auth.sessionExpired`), the same first sentence is followed by the words and the link *Shared parts* gives that key, because trying again would not help.
- **The refusal** is `api.notAMember`, with the words and the link *Shared parts* gives it, the sentence in error. The API answers with it for a home that does not exist, too.
- **The empty card** is the "nothing yet" of *Shared parts*. With no rooms its sentence is "Спершу додайте кімнату, а потім речі у неї." / "Add a room first, then the items in it." and its button "Додати кімнату" / "Add a room".
- The home's name is not shown until it has arrived.

### Reduced motion and text at 200%

*Foundations*' rules hold: the loading shapes stand still, and the page fades in place. At 200% a window narrower than 1536 takes the phone shell. The figures go by their own width, as above, so at 360 they stand one under another. In the tab bar the count stops growing at 150%, as the labels do, at 30 across. The arrow in the settings row does not grow, so that the word fits beside it.

## Rejected

**The rooms among the four**
- *Under a heading of their own:* the word "Кімнати" stands twice, one above the other.
- *Nested under Rooms:* History and Home move down with every room, and with twelve Home is out of sight.
- *Rooms last, heading its own list:* the order is no longer the phone's.

**A room's row**
- *The name alone:* what is overdue is a press away.
- *What is due soon as well:* two numbers on a narrow row, and the calmer one takes attention from the other.
- *The count with the overdue triangle:* the number alone in a circle is enough.
- *The accent line for the open room, or for every row of the sidebar:* a second mark for what the fill already says.

**The phone's header**
- *The lockup on every screen:* a line of its own with nothing to do in it.
- *The lockup on Home alone:* its title stands lower than the other three, so it jumps between tabs.
- *No count on the Supplies tab:* from the other three tabs nothing says that something is overdue.

**The panel's place with nothing open**
- *The list takes the room:* it changes width with every item opened.
- *The place left bare:* the page leans to one side.

**Home**
- *Overdue on a large card, the other three under it:* three cards share a phone's width, and a busy year's sum touches its edge.
- *The next replacements under the figures:* Supplies over again, one tab away.
- *Settings as a gear beside the title:* an icon without a word, and later a third one beside search and the scanner.
- *The sum as plain text:* one card of four that looks the same and does nothing.

**What is not known, and what is empty**
- *Four dashes under the message:* cards that say nothing and look as if they open something.
- *0 ₴ when no price was entered:* reads as if the parts were free.
- *Four zeros when there are no items, alone or over the empty card:* no next step, or the longest page at the emptiest moment.
- *Nothing, or a sentence, where the rooms would be:* silence, or words without an action.

## Settled by research

- **The same order at two widths.** WCAG 2.2, [3.2.3](https://www.w3.org/WAI/WCAG22/Understanding/consistent-navigation.html), by analogy: it speaks of pages, not of widths.
- **Lists a person makes, under the fixed ones.** Vikunja and Outline both keep the fixed destinations above them, and in Outline only the list scrolls. Apple, [Sidebars](https://developer.apple.com/design/human-interface-guidelines/sidebars): nothing critical at the bottom.
- **The selected row** carries `aria-current`: Primer, [NavList](https://primer.style/product/components/nav-list/).
- **A tab is never hidden or disabled, and a badge is for what is critical.** Apple, [Tab bars](https://developer.apple.com/design/human-interface-guidelines/tab-bars).
- **The title as the header.** Apple, [Toolbars](https://developer.apple.com/design/human-interface-guidelines/toolbars): "Use a large title to help people stay oriented". [Branding](https://developer.apple.com/design/human-interface-guidelines/branding), on an element that only shows the brand: "less room for the content people care about".
- **Focus not hidden by the tab bar.** WCAG 2.2, [2.4.11](https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html).
- **Words in the empty pane.** Android, [Canonical layouts](https://developer.android.com/develop/ui/compose/layouts/adaptive/canonical-layouts): "the list and a placeholder detail pane are shown".
- **Figures that open their lists.** In Grocy overdue, due soon and below the minimum each filter the table; Shopify's [metrics card](https://shopify.dev/docs/api/app-home/patterns/compositions/metrics-card) links every figure. **Few of them:** IBM Carbon, [Dashboards](https://carbondesignsystem.com/data-visualization/dashboards/).
- **Unknown is not zero.** UK Government Analysis Function, [Symbols in tables](https://analysisfunction.civilservice.gov.uk/policy-store/symbols-in-tables-definitions-and-help/): 0 "should only be used when a data point is a true zero". Primer, [Degraded experiences](https://primer.style/product/ui-patterns/degraded-experiences/): "default to hiding the number".
- **The empty card in place of the figures.** IBM Carbon, [Empty states](https://carbondesignsystem.com/patterns/empty-states-pattern/): it should "replace the element that would ordinarily show". Nielsen Norman Group, [Empty states](https://www.nngroup.com/articles/empty-state-interface-design/): "direct pathways for getting started with key tasks".

## Not decided here

How Supplies shows that it is narrowed to one figure, the order of the rooms, what stands above a room's title, and what the sidebar marks while a level inside a room is open: since settled in [*Supplies and rooms*](../supplies-and-rooms/README.md). How History is narrowed to a year, whether the replacements of a deleted item stay in it, and so in the sum, and what stands in the panel's place there: since settled in [*Item card*](../item-card/README.md). The same place on the Rooms screen, and the count on a room card: since settled there too. Where a room or an item added from Home or the sidebar is shown while it waits, or when it was refused: since settled in [*Forms and organising*](../forms-and-organising/README.md), *After Save*. What stands when a person has no home yet, and what the settings row opens: since settled in [*Sign-in and settings*](../sign-in-and-settings/README.md). Search, and the scanner's own screens.
