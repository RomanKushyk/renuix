# Item card: one item, Replaced, and the history

The card every main flow ends on: how worn the item is, what exactly to fit, whether a spare is left, Replaced and its correction, and the replacements behind it; and the History tab, where those of the whole home are read. Colours are in [*Brand*](../brand/README.md); type, spacing, radius, icons and motion in [*Foundations*](../foundations/README.md); the sheet, the panel, the wear bar, the path, the history row, the undo message and the words of every refusal in [*Shared parts*](../shared-parts/README.md); the two shells in [*Navigation and Home*](../navigation-and-home/README.md).

The lists behind the card are specimens: Supplies and the rooms are designed in [*Supplies and rooms*](../supplies-and-rooms/README.md), the item's own form in [*Forms and organising*](../forms-and-organising/README.md).

## Renders

![The card, after the tap, the form and History at 360, light and dark](renders/phone.png)
![768: the card over the page, the form, History narrowed, light and dark](renders/768.png)
![1440, light: the docked card, after the tap, History](renders/1440-light.png)
![1440, dark](renders/1440-dark.png)
![Overdue, due soon, OK, no data, no spare, spares not tracked; at 360 in light, docked in dark](renders/conditions.png)
![Scrolled, the interval opened, all the replacements, two people, a path of five levels](renders/scrolled.png)
![The form with another product, with mistakes, for the first date; deleting an item, and one replacement](renders/forms.png)
![Loading, not arrived, gone, waiting, refused, not saved](renders/states.png)
![History: filters, grouping, a deleted item, two people, every empty and failed state, and a refused change](renders/history.png)
![The search in History on a phone, for phase 4](renders/search-phone.png)
![The search in History at 1440](renders/search-1440.png)
![Text at 200%, 360 wide](renders/text-200.png)
![In English](renders/english.png)

## Signed

Sizes are px on the web and dp or pt on a phone. Words are given in Ukrainian and in English.

### The order of the card

1. The path and the close button, then the name.
2. The percentage in big, the status at the right (at the left where there is no percentage), and the wear bar.
3. What is said about a change: waiting, refused or not saved.
4. The facts.
5. "Редагувати" / "Edit", a text button with `pencil`, across the width.
6. The history.
7. Replaced, pinned.

"Edit" stands over the history, because under it it would move down with every replacement.

### What stays in sight

- **Replaced is pinned to the bottom** of the sheet and of the panel, filled, with `check`, across the width. Around it: 12 above, 20 at the sides and below, in the colour of the surface it lies on.
- **The first line is pinned to the top,** with the close button in it. At rest it holds the path. Only the line is pinned: the levels that "Усі 5 рівнів" opens are content under it, and scroll away. Once the name has scrolled under it, the name takes the path's place, in row, and goes back when the name is in sight again. The copy is hidden from a screen reader, which has the heading.
- **A hairline** parts a pinned line from the content only while something is scrolled behind it.
- **What has focus is never hidden behind a pinned line:** the sheet's scroll padding is as tall as each of them, at any text size.
- **On a phone the undo message stands 16 above the pinned button,** not over it, while the card is open. On a wide window it keeps its place.

### The facts

A row each, parted by hairlines, padding 12: the label at the left, body and muted; the value at the right, body and 500.

| Row | Ukrainian | English | Value |
| --- | --- | --- | --- |
| due | До | Due | the date, in the data face |
| product | Що ставити | What to fit | brand and product, and under them the part number in the data face |
| spares | Запас | Spares | "2 шт." / "2" |
| shop | Де купити | Where to buy | a link named by the shop's address without `www.`, so it says where it leads |
| interval | Строк | Interval | "101 день" / "101 days", in whole days rounded up, with `chevron-down` of 16 |

- **What to fit is what Replaced will log:** the product of the newest replacement, or the item's own while it has none, or once it was changed in the item's form after that replacement (R-REPL-1, R-ITEM-5). Correcting a replacement from before that change, or logging one late, alters the history alone; one dated the day before the change may still count, since a date has no time zone.
- **A fact that was not entered has no row,** and spares that are not tracked have none either. The barcode is in the item's form, not here.
- **No spare:** the count gives way to `package-x` of 14 and "Немає" / "None", in ink and 600. It takes no colour: that is kept for wear. Where to buy is the row under it.
- **The interval is a button.** It opens a list under itself, small and muted, with 8 between the lines: "Базовий строк" / "Base interval" and its days, then each coefficient by its name with its factor, "× 0,7" / "× 0.7", in the data face. The arrow turns to `chevron-up`, and the button carries `aria-expanded`. With no coefficient there is nothing to open, so it is a plain row. What stands beside each name, the order and the total are since settled in [*Forms and organising*](../forms-and-organising/README.md), *What a coefficient takes away*.

### The card by condition

| Condition | What differs |
| --- | --- |
| overdue, due soon, OK | the percentage, the status and the bar of *Shared parts* |
| no data | no percentage, bar or due date; the question of *Shared parts* and "Вказати дату" / "Set the date", secondary, across the width; no history section; Replaced works as always |
| no spare | the spares row, as above |
| spares not tracked | no spares row |

### After Replaced

- The bar runs to its new value, the due date and the spares change, and the new row stands first in the history. The card stays open at every width.
- **The button gives way to what was done:** `check` of 18 and "Замінено сьогодні" / "Replaced today", and at the right "Змінити" / "Change", secondary, with `pencil`. It opens the form of that replacement. So a second press cannot log a second replacement and take another spare.
- **Focus** goes to "Change" when Replaced had it, and back to Replaced after an undo.
- It stands there while the newest replacement is today's. Undo, deleting it, or moving it to an earlier day brings Replaced back.
- The message only undoes, as *Shared parts* has it. Later the same form opens from the row in the history.

### The form of a replacement

Titled "Змінити заміну" / "Change the replacement". A sheet on a phone and the dialog from 768.

| Field | Ukrainian | English | |
| --- | --- | --- | --- |
| date | Дата | Date | typed as `dd.MM.yyyy` in both languages, with `calendar-days` of 18 in a target of 44 inside the field's right edge; the button is there only where the browser can open its calendar |
| what was fitted | Що поставили | What was fitted | text, not a field, and under it the link "Поставили інше" / "Something else was fitted", which puts three fields in its place, filled with what was fitted: Марка / Brand, Назва / Name, Артикул / Part number. With none of the three known the link stands alone, as "Вказати, що поставили" / "Say what was fitted" |
| price | Ціна, ₴ | Price, ₴ | the sign of the home's currency, or of the one the price was entered in |
| note | Нотатка | Note | |

- "Зберегти" / "Save", filled, and under it "Видалити" / "Delete", a text button with `trash-2`, are pinned as Replaced is, with 12 under them.
- **Delete acts at once,** closes the form and leaves the message "Видалено: заміна 29.08.2026" / "Replacement of 29.08.2026 deleted", which waits as every delete does. The card is counted anew from the replacements that are left: the percentage, the status, the due date, what to fit and the spares.
- **Opened from the History tab,** the form has the item's name over its title, as a link to the item: Supplies, with its card open, at every width. That of a deleted item is text: "Мішок пилососа · річ видалено" / "Vacuum bag · item deleted".
- **The barcode is not in the form.** A brand, a name or a part number that is changed drops it, since it is the code of another product (*Barcode lookup*); a change of anything else keeps it (R-QR-9).
- **Closed with something typed,** the form is called by its replacement and the day it had: "Не збережено: заміна 29.08.2026" / "Replacement of 29.08.2026 not saved"; the first date by its title.
- **Refused at once,** the form stays open and says so over its fields, with "Спробувати ще раз" / "Try again", and focus goes there.
- **Focus** goes back to what opened the form. When that is gone: from "Change" to Replaced, from a row to the next one or else the one before, and from "Set the date" to the item's name. A row that its new date moved keeps it. The undo of a delete gives it to the row that came back.
- **The first date** of an item with no data has the date alone, empty, and Save, under "Остання заміна" / "Last replacement". It takes no spare.

| Mistake | Ukrainian | English |
| --- | --- | --- |
| no date, or not one | Вкажіть дату так: 22.12.2026. | Enter the date like this: 22.12.2026. |
| a day to come | Ця дата ще не настала. Вкажіть сьогоднішню або ранішу. | That day hasn't come yet. Enter today or an earlier one. |
| a price that is not a number | Вкажіть число, як-от 189,00 | Enter a number such as 189.00 |

The date in the example is always the same one: its day is past 12, so it cannot be read as a month. The day the replacement already had is never a mistake, though logged in an earlier time zone it may be the reader's tomorrow.

### The history in the item

- A heading in row, "Історія" / "History", and the rows of *Shared parts* from edge to edge, newest first.
- **The last three,** and under them a button "Усі 12 замін" / "All 12 replacements", in body and 600 with `chevron-down`, which opens the rest in place and goes; focus moves to the first row it opened. With three or fewer there is no button.
- **A row names the product by its brand and part number.** Its name stands there only when there is no part number; the form has all three. The same in the History tab.
- **With one person in the home no row has a name.** Names come with the second member.
- **A replacement with no price** has nothing in the price's place, and takes a line less when it has no name or note either.

### The History tab

From the top: the title, the filters and the grouping on one line, what is on under them, then the list. It takes the width at every size: from 1200 there is no place for an item panel, because a row opens its replacement in a dialog and nothing here opens an item beside the list.

- **"Фільтри" / "Filters"** with `list-filter` of 16, and at the right **the grouping,** "За роками" / "By year" or "За місяцями" / "By month", with `rows-3` of 16 from 768 and `chevron-down` at every width. Both are 44 tall, radius 11, with an edge line on card.
- **The filters** are a form: Рік / Year, Кімната / Room, Річ / Item, each a select that begins at "Усі роки" / "All years", "Усі кімнати" / "All rooms", "Усі речі" / "All items". The list changes as they do, and "Показати" / "Show" closes the form. A room leaves only its own items to choose from. "Хто" / "Who", at "Усі люди" / "All people", comes with the second member. Rooms and items are those that have replacements in the history, deleted ones too. Years go from the newest, rooms in the person's own order with the deleted ones after them, items by name.
- **Two with one name are told apart,** in the select and in the tag, and only they: an item by its room, "Батарейка · Кухня" / "Battery · Kitchen", and a deleted one also by "річ видалено" / "item deleted"; a deleted room by "видалено" / "deleted". Two that are the same in this too, as two living items of one room are, still read alike.
- **A filter that no replacement is left under stays on,** so this year on its first day shows the empty card and its tag. One that names nothing in the home narrows nothing.
- **What is on** stands on a line of its own at every width: a tag each, on the 13% fill, 600, with `x` of 14, named "Прибрати: 2026" / "Remove: 2026"; then the link "Скинути" / "Clear". So "Filters" carries no number. A tag that is taken off gives focus to the one that took its place, else to the last one, else to "Filters"; "Clear" gives it to "Filters".
- **A select** is a field with `chevron-down` of 18. It opens a list as wide as itself, on a menu's surface with its rows, and `check` of 16 by the chosen one. Escape closes the list and leaves the form.
- **The grouping** opens a menu of two, with `check` by the one in use. It begins by year.
- **A group** has its heading in row, "2026" or "Серпень 2026" / "August 2026", and at the right what was paid in it, body and muted. The sum is of the rows in sight, exact, and leaves out those with no price; with no price in the group there is no sum, never a 0. A second currency stands under the first with a plus, as on Home. The rows of a group are one card. On a phone the date stands under the item's name, which takes the line.
- **The filters and the grouping are in the address,** so "Витрачено за 2026" on Home opens this tab with the year on, and the two sums are the same.

### A deleted item

- **Its replacements stay in History,** the name muted and crossed out, with "річ видалено" / "item deleted" in the small line, since a line through a word is not read out. Each still opens, and can be deleted by itself.
- **Deleting an item that has prices in its history asks one thing first,** in a sheet, or the dialog from 768: "Видалити «Мішок пилососа»?" / "Delete “Vacuum bag”?", "Заміни лишаться в історії закресленими." / "Its replacements stay in history, crossed out.", a checkbox "Також видалити з витрат 1 149 ₴" / "Also remove ₴1,149 from spending", with a second currency after a plus, then "Видалити" / "Delete", filled, and "Не видаляти" / "Keep it".
- **The box begins empty,** so what was spent stays spent. Ticked, the prices of those rows are crossed out too, and leave every sum, here and on Home. After such a price a screen reader hears "не у витратах" / "not in spending", which is not drawn.
- **With no price in its history** an item is deleted at once, with no question. The undo message follows either way, and undoing brings back the item, its rows and the sums.
- **The checkbox** is 20 (1.25 rem, so it grows with the text), radius 5, an edge line on page; ticked, it is accent with `check` of 14 in on accent. The whole line is its target, 44 tall.

### States

| State | The card | The History tab |
| --- | --- | --- |
| the first load, after its quiet second | shapes of the path, the name, the percentage, the bar and four facts; no buttons but the close one | three rows of two lines, with no filters |
| did not arrive | titled "Річ" / "Item", with "Не завантажено." and "Спробувати ще раз" of *Navigation and Home* | the same message, with no filters |
| older data stays, and a refresh failed | nothing on the card: the list says "Не оновлено." once | "Не оновлено." on a card over the filters |
| no access to the home | no card: the refusal of *Navigation and Home* stands in the list's place | the refusal, with no filters |
| gone: deleted elsewhere, or a wrong address | titled the same, "Цієї речі вже немає." / "This item is no longer here." as a failed action, and the link "До запасів" / "Go to Supplies" | |
| offline | the line is the list's, not the card's | the line of *Shared parts* over the filters |
| a change waits, was refused or was not saved | under the bar, or under the status where there is none, in the words of *Shared parts*; a refused Replaced has the button back | a change made from here: a card over the filters, under the item's name, as *Shared parts* has it where no item is in sight to stand on; a living item's own card says it too. So does an edit, a delete or an undo of a replacement made on a card: a deleted item has none to say it |
| nothing yet | no history section | no filters; "Тут буде історія замін" / "Your replacements will be here", "Натисніть «Замінено» на картці речі, і заміна з'явиться тут." / "Press Replaced on an item, and it will show here.", secondary "До запасів" / "Go to Supplies" |
| nothing under these filters | | "Таких замін немає" / "No such replacements", "Приберіть один із фільтрів, щоб побачити більше." / "Remove a filter to see more.", secondary "Скинути фільтри" / "Clear the filters" |

### The search in History

Built in phase 4, with the search over all items (#20). Until then its place is empty, and nothing else moves when it comes.

- **On a phone** an icon alone, `search` of 18 in a target of 44 beside "Filters", named "Пошук" / "Search". A press opens the field on a line of its own over the filters, with focus in it; `x` clears and closes it.
- **From 768** the field is always open, between the filters and the grouping, as wide as they leave it.
- The hint is "Назва, марка, артикул, місяць" / "Name, brand, part number, month", and "Пошук" / "Search" from 768 to 1199, where the longer one does not fit.
- **It looks in** the item's name, the brand, the product, the part number, the room and the levels under it, the note, the price, and the date as "2025", "серпень", "08.2026" or "29.08". Every word typed has to be found, so "aquafilter 2025" narrows by both.
- The rows and the sums change as the person types. It works together with the filters and is in the address. Nothing found is the empty card of *Shared parts*.

### Motion

| What | How |
| --- | --- |
| the interval, the rest of the history | open by their height and fade in, 220 in and 120 out, on *Foundations*' curves |
| the pinned button and what replaces it, the path and the name | fade, as a word that changes |
| the bar after Replaced | 400, to its new value |

**Reduced motion:** all of it fades in place in 120, and the bar is at its value at once.

### Text at 200%

*Foundations*' rules hold. The value of a fact drops under its label, the grouping under the filters, and the pinned lines grow with their text.

## Rejected

**Where Replaced stands**
- *Under the wear bar:* it comes before the product and the spares, and scrolls out of sight.
- *After the facts:* its place moves with how much is known about the item.

**The interval**
- *The sum in one line, "180 × 0,7 × 0,8":* the numbers have no names.
- *The same with the names:* it breaks over two lines and more.
- *The list always open:* the tallest, and the history starts below the first screen.

**No spare**
- *With a sentence:* two lines that say the same every time.
- *Over the button:* it speaks at the tap, when the part is usually in hand.

**After Replaced**
- *"Change" in the message, beside Undo:* gone after 5 seconds, and three lines tall on a phone.
- *The new row as the only way in:* on a phone it lies under the message, and the filled button invites a second press.
- *The sheet closes:* the new date and spares are out of sight.
- *Every field in a row in the form:* the price and the note are below a phone's first screen.

**The history in the item**
- *All of it:* a part changed every month never lets the card end.
- *The last one, and a link to the tab:* it leaves the item, and one row cannot show how the price changed.
- *The top of the card scrolls away, or keeps only the path:* no close button, or no word on which item this is.

**The History tab**
- *A select for each filter, in sight:* two lines on a phone with nothing on.
- *The years in sight, the rest behind a button:* two places to look, and the years outgrow 360.
- *One list with no headings:* where a year ends is seen only by reading the dates.
- *The grouping as an icon, or inside the filters:* it does not say what it does, or where it is.
- *The item of the pressed row at the right:* a correction takes one press more, and only there. *The place kept empty:* a quarter of the window that nothing fills.

**A deleted item**
- *Its replacements go with it:* throwing out a vacuum cleaner changes what the year cost.
- *The checkbox in the undo message:* three controls in one message, and the next change closes it.

**The search**
- *Inside the filters:* on a phone the sheet hides the rows that change. *A field always in sight on a phone:* a line more on every visit.

## Settled by research

- **The pinned action.** KLM, [Bottom sheet](https://design.klm.com/latest/components/bottom-sheet/usage-BbiVuOqR): header and footer pinned, the middle scrolls. Primer, [Dialog](https://primer.style/product/components/dialog/guidelines/): a divider when the content overflows. WCAG 2.2, [2.4.11](https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html), for focus under it.
- **The name in the top line.** Apple, [Toolbars](https://developer.apple.com/design/human-interface-guidelines/toolbars): a large title "transitions to a standard title as people begin scrolling". Nielsen Norman Group, [Bottom sheets](https://www.nngroup.com/articles/bottom-sheet/): a visible close button at the top.
- **The interval behind a tap.** GOV.UK, [Details](https://design-system.service.gov.uk/components/details/): for "information that only some users will need". W3C, [Disclosure](https://www.w3.org/WAI/ARIA/apg/patterns/disclosure/).
- **A warning without colour.** WCAG 2.2, [1.4.1](https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html); Nielsen Norman Group, [Indicators](https://www.nngroup.com/articles/indicators-validations-notifications/): an icon or a heavier type marks an element.
- **The button that turns into what was done.** Vikunja does so with a task's Done. GOV.UK, [Button](https://design-system.service.gov.uk/components/button/), on people who press twice and send twice. Android, [Snackbar](https://developer.android.com/reference/kotlin/androidx/compose/material3/Snackbar.composable): "a single action".
- **A typed date.** GOV.UK, [Dates](https://design-system.service.gov.uk/patterns/dates/): never a calendar alone. The browser's own date field follows the browser's language, so it cannot promise `dd.MM.yyyy` (MDN, [input type="date"](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/input/date)). Safari on an iPhone cannot open its calendar from a button (MDN's compatibility data for `showPicker`).
- **A few rows, then all.** IBM Carbon, [Loading](https://carbondesignsystem.com/patterns/loading-pattern/), *Load more*.
- **What is on, in sight and removable.** Baymard, [Applied filters](https://baymard.com/blog/how-to-design-applied-filters); IBM Carbon, [Filtering](https://carbondesignsystem.com/patterns/filtering/), which asks for a number on a closed filter: the tags say more.
- **The order in a filter.** Microsoft, [Drop-down lists](https://learn.microsoft.com/en-us/windows/win32/uxguide/ctrl-drop): "Sort names in alphabetical order, numbers in numeric order", with All first. Nielsen Norman Group, [Alphabetical sorting](https://www.nngroup.com/articles/alphabetical-sorting-must-mostly-die/): an order the things already have comes before it.
- **Two with one name.** VS Code adds "the distinguishing sections of each file's path" to tabs of one name alone (`workbench.editor.labelFormat`).
- **A crossed-out price in words.** Web Axe, [Strikethrough](https://webaxe.org/?p=3505): of six screen reader setups only NVDA and TalkBack said the element. Cloud Four, [The price is…which?](https://cloudfour.com/thinks/the-price-is-which/): visually hidden text beside it.
- **The grouping.** Apple, [Pop-up buttons](https://developer.apple.com/design/human-interface-guidelines/pop-up-buttons): for "mutually exclusive options". GitHub Projects puts the sum in each group's heading.
- **What was spent outlives the item.** Snipe-IT keeps deleted assets in its log, and in Actual a closed account keeps its transactions; Grocy and Homebox delete the log with the item. **The question first:** Apple, [Action sheets](https://developer.apple.com/design/human-interface-guidelines/action-sheets), "to offer choices related to an intentional action"; WordPress asks what to do with a deleted user's content.
- **The search.** Actual matches names, notes, amounts and dates in one field. Nielsen Norman Group, [The magnifying-glass icon](https://www.nngroup.com/articles/magnifying-glass-icon/): alone it suits a phone, and is hard to notice on a wide window. Apple, [Search fields](https://developer.apple.com/design/human-interface-guidelines/search-fields): results as the person types.

## Not decided here

The item's own form, and where Delete stands in it; deleting a room or a device that holds items with prices; the words for an interval that its coefficients make unusually short or long: since settled in [*Forms and organising*](../forms-and-organising/README.md). How a deleted record comes back (#54). The native variants, and the scanner (#20). Who did it, until a second member can join.
