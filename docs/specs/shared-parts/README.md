# Shared parts: controls, rows, sheets, messages and their states

The parts that recur on every screen, and how each looks in every state it can be in: button, link, field, status label, wear bar, item row, path, counter, history row, sheet and panel, undo message, and the empty, loading, offline, waiting, refused and failed states. Colours and their rules are in [*Brand*](../brand/README.md); type, spacing, radius, icons and motion in [*Foundations*](../foundations/README.md).

The screens below are specimens. They carry the parts and settle no layout: each screen gets its own brief.

## Renders

![The list at 360, light and dark](renders/phone.png)
![An item at 360, its path closed and open](renders/item.png)
![An item with no data](renders/item-no-data.png)
![History in an item and in the History tab](renders/history.png)
![Offline, waiting, refused and failed](renders/messages.png)
![Loading](renders/loading.png)
![The three empty states, in Ukrainian and in English](renders/empty.png)
![768, light: the days overdue on hover, undo after a delete](renders/768-light.png)
![768, dark: a form over an open item](renders/768-form-dark.png)
![1440, light](renders/1440-light.png)
![1440, dark](renders/1440-dark.png)
![Button, link and field in every state](renders/controls.png)
![Counter, wear bar and item row in every state](renders/counter-bar-row.png)
![Path, close button and history row in every state](renders/path-close-rows.png)
![Text at 200%, 360 wide](renders/text-200.png)

## Signed

Sizes are px on the web and dp or pt on a phone. A veil is ink mixed into the ground it lies on: 4% means `color-mix(in srgb, ink 4%, ground)`. Words are given in Ukrainian and in English.

### States of a control

| Part | Hover | Pressed | Focus | Busy |
| --- | --- | --- | --- | --- |
| filled button | 88% accent, 12% on accent | scale 0.97, opacity 0.88 | 2 px accent outline, 2 away | spinner |
| secondary button | the veil goes from 13% to 18% | the same | the same | spinner |
| text button, an icon alone | 8% veil | the same | the same | spinner |
| link | its underline goes from 1.5 to 2 | opacity 0.88 | the outline, 4 away | |
| field | 4% veil | | the outline, 2 away | read-only |
| counter | 4% veil | scale 0.97, opacity 0.88 | the outline, 2 away | |
| item row, history row | 4% veil | the hover veil, no fade | the outline inside the row, 3 from its edge | |
| a step of a path | muted turns ink | opacity 0.88 | the outline, 2 away | |
| "All 5 levels" | underlined | opacity 0.88 | the outline, 2 away | |

- **Hover is for a pointer that can hover** (`hover: hover`). Nothing is said by hover alone.
- **4% is the most a row with wear can take.** At 5% the OK bar falls below 3:1 in dark. A pressed row does not fade, because at 0.88 due soon and the OK bar fall short.
- **Nothing is ever drawn as disabled.** A button whose form is not complete looks and works as usual: pressed, it marks each field that is missing something, says what, and moves focus to the first.
- **Busy** puts a spinner (`loader-circle`, 18, one turn a second) in the icon's place, or in the label's when there is no icon. The width stays, the accessible name stays, and a second press does nothing. While a form saves, its fields keep their look and are read-only.

### Button and link

A button is named by its label; an icon alone has an `aria-label`. One filled button at most on a surface. A link is ink, 600 and underlined, 44 tall to the touch.

### Field

- The label stands above, small and muted, 8 from the field, and is its `<label>`. There is no placeholder in its place.
- **The fill on a card or a floating surface is page**, with the 1 px edge, in both themes. On the page itself it is card, as *Foundations* has it.
- **Invalid:** the 2 px error border, and under the field the icon and what to do, such as "Вкажіть назву" / "Enter a name". It carries `aria-invalid`, and the message is its description.

### Status label

An icon of 14 and a word, small and 600, in the colour of the status. It is text, so it has no hover, focus or pressed state.

| Status | Icon | Words |
| --- | --- | --- |
| no data | `circle-dashed`, muted | Немає даних / No data |
| OK | `circle-check`, muted | У нормі / OK |
| due soon | `clock` | Скоро / Due soon |
| overdue | `triangle-alert` | Прострочено / Overdue |

### Wear bar

| State | The bar |
| --- | --- |
| no data | none |
| OK | the OK bar's colour on the hairline track, as long as the percentage |
| due soon, 100% included | the same in due soon |
| overdue, so past 100% | full, in overdue, split by a 2 px gap that shows the ground |

- **Past 100% the bar is the whole time in use, and the gap stands at the due day:** 100 ÷ wear of the length. What is right of the gap is overdue. Neither side is shorter than 4, so the gap can be seen at 101% and at 1,235%. Status, colour and the split come from core's `status` and `share`, never from the printed figure: on its first day an overdue item can print 100%.
- **The true percentage is always printed beside it,** 340% as 340%. It is written by the language's own number format, which puts no space before the sign in either language.
- **No data has no bar,** because an empty one looks like 0%, an item replaced today. In a row, "Вкажіть дату заміни" / "Set the replacement date" stands where the due date would. The item itself asks "Коли цю частину міняли востаннє? Від цієї дати рахується знос." / "When was this part last replaced? Its wear is counted from that date.", with a secondary button "Вказати дату" / "Set the date".
- **For a screen reader** it is a `meter` named "Знос" / "Wear", from 0 to 100. `aria-valuenow` is held at 100 and `aria-valuetext` tells the truth: "72% зношено, до 14.03.2027" / "72% worn, due 14.03.2027", and past the day "340% зношено, прострочено на 876 днів" / "340% worn, overdue by 876 days". With no data there is no meter, since one must have a value.

### Item row

Name and percentage; path and part number; the bar; status and due date. Padding 16, and the line between rows runs from edge to edge.

- **The days overdue** show on hover and on keyboard focus, in a small floating label above the due date: "Прострочено на 876 днів" / "Overdue by 876 days". They are counted from core's `overdueOn`, that day included, so the first is 1. Radius 8, padding 8 and 12, its right edge on the date's. It stays while the pointer is on the row or on the label, and Escape hides it. A finger has no hover, so the item itself says the days, beside its percentage.
- **The open row** has a 4 px accent line at its leading edge, 16 short of the top and the bottom, over the 4% veil, and carries `aria-current="true"`. The line is the sign; the veil alone is too faint to be one.
- **The item's name is the link,** and its area covers the row. So the link has a short name, and the meter, the path and the dates are read on their own. The label with the days is the link's description.

### Path

- **In a row it is text:** small and muted, with `chevron-right` of 12 between the steps. It wraps between two levels, never inside one that fits on a line.
- **In an item it is navigation.** A path that fits on one line is shown whole, and each step is a link to its level. (Over the title of a level too: [*Supplies and rooms*](../supplies-and-rooms/README.md), *A level*.)
- **One that does not fit** shows the parent, with `corner-left-up` of 16 before it, and a button "Усі 5 рівнів" / "All 5 levels" with a chevron. It opens the levels in place, from the room down: one a line, 44 high, each 16 further in and marked `corner-down-right`. Every one is a link.
- It is a `nav` named "Шлях" / "Path", around an ordered list. The button carries `aria-expanded`.

### Counter

The figure over its caption, on a card. It is a link to the list it counts, named by both: "Прострочено, 2" / "Overdue, 2". Overdue is red from 1 up; zero is ink, as every other figure is.

### History row

- **What was replaced leads.** Inside an item that is the product that was fitted, and with none named, "Замінено" / "Replaced". In the History tab it is the item, and the product stands under it. (Which words of the product: [*Item card*](../item-card/README.md), *The history in the item*.)
- The date is at the right, body and muted. Under them, small and muted: the person at the left, the price at the right, and the note on a line of its own. What was not entered takes no space.
- What leads is the button that opens the replacement to change it, named by it and the date, and its area covers the row, as the link does in an item row. So the person, the price and the note are read on their own.
- JetBrains Mono as Google Fonts serves it has no ₴, so the sign is set in Manrope, and the web loads Manrope's `cyrillic-ext` subset for it.

### Sheet, panel and dialog

| Window | An item | A form |
| --- | --- | --- |
| below 768 | a bottom sheet | a bottom sheet |
| 768 to 1199 | the panel over the page | a dialog in the centre, 480 wide |
| 1200 and wider | the docked panel | the same dialog |

- **The dialog** is a floating surface with radius 24 and padding 20, on the scrim. It rises 16 and fades in, at a sheet's times. When it opens over an item's panel there is one scrim, above the panel, never two.
- **Over the keyboard of a phone** each of them but the docked panel stands in what is seen of the window. Its pinned button is on the keyboard, the rest scrolls, and what has the focus is brought into sight, a search with its list. Where too little is seen for the button and a field, as on a phone on its side, the button scrolls with the rest.
- **The close button** is `x` of 18 in a target of 44, at the right of the first line, on every sheet, panel and dialog: "Закрити" / "Close". Escape closes them too, and so does a press on the scrim.
- All but the docked panel are modal: `role="dialog"`, `aria-modal`, named by their heading, with focus kept inside. Focus goes to the first field of a form, or to the name of an item, and back to what opened it on closing. The docked panel is a region named by the item. When the window grows or shrinks past 1200 with a form open over an item, the item changes its shape once the form is closed.

### Undo message

| | After Replaced | After a delete |
| --- | --- | --- |
| Words | "Замінено: Картридж осмосу, ступінь 1" / "Osmosis cartridge, stage 1 replaced" | "Видалено: Мішок пилососа" / "Vacuum bag deleted" |
| Sign | `check`, 18, in success | none |
| Stays | 5 seconds | until it is closed or the next change is made |
| Close button | no | yes |

- **A name that a person typed is never bent or put in lower case.** Ukrainian therefore has it after a colon, since "замінено" asks for another case.
- **Place:** on a phone 16 from the sides and above the tab bar; from 768 in the bottom left corner, 16 from the edges and 400 wide, or 360 while a panel lies over the page, so that it never covers it. On a phone it lies over a sheet's last button, so the sheet can be scrolled until that button is clear of it. (Over an item's card, whose button is pinned, it stands above that button: [*Item card*](../item-card/README.md), *What stays in sight*.)
- **The 5 seconds wait** while the message is hovered or focused, or the tab is hidden. Replaced has a second way back, its row in history. A delete has none, so it has no time limit.
- The action is "Повернути" / "Undo". The message is a `status`, so it is announced without taking focus, and Alt + T moves focus to it. While a sheet, a panel or a dialog is open, the message belongs to it for the keyboard and a screen reader.
- **Refused at once,** the undo of a delete says so in the message itself, "Не вдалося повернути." / "Couldn't undo." with the reason, and "Спробувати ще раз" / "Try again" takes the place of "Повернути": what was deleted may be on no screen. When the server refuses the delete, the message goes, since what it is about is back.
- The success green is for Replaced alone.

### Offline, waiting, refused, failed

| State | Where | Words |
| --- | --- | --- |
| offline | one line at the top of the list, on panel, with `cloud-off` | **Немає зв'язку.** Зміни надішлемо, щойно він з'явиться. / **No connection.** We'll send your changes as soon as it's back. |
| waiting | on the item, muted, with `cloud-upload` of 16 | Чекає на зв'язок / Waiting for a connection |
| refused | on the item, as an error | what was undone, why, and a next step |
| failed | on the item, as an error | **Не збережено.** Сервер не відповідає. / **Not saved.** The server isn't responding. Then "Спробувати ще раз" / "Try again" |

- Offline is about the app, so it is said once. The rest is about one item, so it stands on that item, under its dates in a list and under its percentage in the item itself.
- **When there is no item to stand on,** because it was never added or the server does not know it, the message has a card of its own at the top of the list, under the name the person gave. One about the whole home, `api.notAMember` or `op.homeNotFound`, stands there once, without a name.
- An error here is *Foundations*' failed action: the icon of 16 and the first sentence in error, the rest in ink, the link under it. It never stands on panel in light, by *Foundations*' rule.
- Offline and waiting are a `status`; refused and failed are an `alert`.
- The web does not say that waiting changes outlive a closed tab.

**A refusal** has two sentences and a link. The app has already gone back to the server's state, so the first sentence says what was undone:

| The change | Words |
| --- | --- |
| Replaced | Заміну скасовано. / The replacement was undone. |
| a move | Переміщення скасовано. / The move was undone. |
| something new | Не додано. / Not added. |
| an edit | Зміну скасовано. / The change was undone. |
| a delete | Не видалено. / Not deleted. |
| an undo | Не вдалося повернути. / Couldn't undo. |

The second says why, by the key that core or the API returned:

| Key | Ukrainian | English | Link |
| --- | --- | --- | --- |
| `op.stampAhead` | Годинник цього пристрою поспішає. Виправте час і спробуйте ще раз. | This device's clock is fast. Correct it and try again. | Спробувати ще раз / Try again |
| `nesting.ownParent`, `nesting.ownDescendant` | Річ не можна покласти в саму себе або в те, що лежить у ній. | Something can't go inside itself or inside what it holds. | Обрати інше місце / Choose another place |
| `nesting.itemNeedsRoom` | Прямо в домі можуть бути лише кімнати. Спершу оберіть кімнату. | Only rooms sit directly in the home. Choose a room first. | Обрати інше місце / Choose another place |
| `nesting.roomOnlyUnderHome` | Кімната не може бути всередині іншої кімнати чи речі. | A room can't be inside another room or thing. | Обрати інше місце / Choose another place |
| `nesting.consumableHasNoChildren` | У частину, яку замінюють, нічого не можна покласти. | A part that gets replaced can't hold anything. | Обрати інше місце / Choose another place |
| `op.parentNotFound` | Сервер не знайшов цього місця. | The server couldn't find that place. | Обрати інше місце / Choose another place |
| `op.homeNotFound` | Сервер не знайшов цього дому. | The server couldn't find this home. | Оновити / Refresh |
| `op.targetNotFound` | Сервер не знайшов цього запису. | The server couldn't find this record. | Оновити / Refresh |
| `op.tooLarge` | Забагато тексту. Скоротіть його. | There is too much text. Make it shorter. | Редагувати / Edit |
| `op.unstorableText` | У тексті є символ, який не можна зберегти. Наберіть текст заново. | The text has a character that can't be saved. Type it again. | Редагувати / Edit |
| `ean.invalidCheckDigit` | У штрихкоді є помилка. Перевірте цифри. | The barcode has a mistake. Check its digits. | Редагувати / Edit |
| `date.yearZero` | Такої дати не буває. Вкажіть іншу. | There is no such date. Enter another one. | Редагувати / Edit |
| `date.inFuture` | Ця дата ще не настала. Вкажіть сьогоднішню або ранішу. | That day hasn't come yet. Enter today or an earlier one. | Редагувати / Edit |
| `interval.unitNotSupported` | Строк поки що можна вказати лише в днях. | For now, an interval can only be in days. | Редагувати / Edit |
| `op.invalid`, `op.invalidEntity`, `op.fieldNotWritable`, `op.idTaken`, `coefficients.duplicate`, `stamp.invalidTime`, `api.requestInvalid` | У застосунку сталася помилка. Оновіть його і спробуйте ще раз. | Something went wrong in the app. Update it and try again. | Спробувати ще раз / Try again |
| `api.notAMember` | Ви більше не маєте доступу до цього дому. | You no longer have access to this home. | Оновити / Refresh |

- **"Edit" and "Choose another place"** open the form again with what the person had entered.
- **A form checks its fields with core's own schemas before it sends,** and says what is wrong under the field. So a name left empty or a link without `https://` never comes back as a refusal, and the keys that blame the app are the app's fault.
- **Trying again after a fast clock needs a new stamp.** The client's own clock keeps the latest time it has seen, so it is reset to the corrected time first; otherwise the same refusal comes back.
- **`api.batchTooLarge` has no words.** The client sends the batch again in smaller parts, and the person loses nothing.

Two keys mean the change did not arrive, so they follow "Не збережено." / "Not saved.": `api.unavailable` with the words of *failed* above, and `auth.sessionExpired` with "Сеанс завершився. Увійдіть ще раз." / "Your session has ended. Sign in again." and the link "Увійти" / "Sign in". The other `auth.*` keys belong to the sign-in screen. (Since settled in [*Sign-in and settings*](../sign-in-and-settings/README.md), *Refusals in their place*.)

### Loading

- **Only a first visit shows it.** A list that is being refreshed keeps its rows at full strength.
- Nothing is shown for the first second. Then three rows in the shape of the list stand in, in hairline on card, and fade to half and back every 2 seconds (`cubic-bezier(.4,0,.6,1)`).
- The list carries `aria-busy`, the shapes are hidden from a screen reader, and one `status` says "Завантажуємо" / "Loading".

### Empty

Words and one action, on a card with padding 20: a head, a sentence in body and muted 4 under it, and a button 16 below.

| Kind | Head | Sentence | Button |
| --- | --- | --- | --- |
| nothing yet | Тут будуть ваші запаси / Your supplies will be here | Додайте першу річ, і Renuix підкаже, коли її замінити. / Add the first item, and Renuix will tell you when to replace it. | filled: Додати річ / Add an item |
| nothing found | Нічого не знайшли за «осмас» / Nothing found for "osmas" | Перевірте, як написано, або шукайте за артикулом. / Check the spelling, or search by part number. | secondary: Очистити пошук / Clear the search |
| nothing due | Прострочених немає / Nothing is overdue | Найближча заміна: Вугільний фільтр витяжки, 01.01.2027. / Next replacement: Hood carbon filter, 01.01.2027. | secondary: Показати всі / Show all |

### Reduced motion and text at 200%

*Foundations*' rules hold. The dialog and the label fade in place, the loading shapes stand still, and the spinner fades to half and back instead of turning. At 200% the close button stays at the top right while the path wraps beside it, and the undo message's actions drop under its words.

## Rejected

**The wear bar**
- *An empty track for no data:* looks the same as 0%.
- *A dashed track:* a pattern used nowhere else, and fussy at this height.
- *A full bar past 100%, the number alone telling 111% from 340%:* three weeks late and two years late look alike.
- *A full bar, with the days in place of the due date:* the due date is then a tap away.

**The row**
- *The date turning into the days on hover:* the date is out of sight while the pointer is there.
- *An open row with an edge all round:* looks like keyboard focus.
- *An open row with an arrow to the panel:* every row gives up space for it, and the arrow already stands in a path.

**A button that cannot act yet**
- *Faded:* hard to read. *Outlined and muted:* readable. Both are silent about what is missing.

**The form on a wide window**
- *At the right, over the item:* hides the item being changed.
- *Inside the item panel:* a press on another row can lose what was typed, and a form with no item needs another place.

**The fill of a field**
- *The surface's own:* an empty field is an empty box. *The inset panel:* in dark it is the sheet's own colour.

**The path and history**
- *The whole path, wrapped:* three lines before the item's name. *A list of levels, always open:* Replaced moves far down.
- *The date first:* in the History tab every row of a day starts alike. *The person first:* the tallest rows, and no news in a home of one.

**Messages**
- *Undo centred under the list, or in the window:* it narrows, or covers Replaced.
- *Undo in words alone:* Replaced and deleted look the same.
- *Five seconds after a delete:* miss it, and there is no second way back.
- *All of it on the item:* before the first change, nothing says you are offline. *All of it at the top:* nothing says which item it is about.

**Loading and empty**
- *A spinner in an empty card:* the page jumps when the rows arrive. *The old list, faded:* a first visit has none.
- *An icon over the words:* repeats them. *A faded example row:* can be taken for a real item.

## Settled by research

- **Wear bar.** ARIA 1.2, [meter](https://www.w3.org/TR/wai-aria-1.2/#meter): it must have a value, and the value may not pass the maximum. Radix Progress reads a value above its maximum as unknown and is a `progressbar`, so whoever uses it clamps the value and sets the role. No standard covers a bar past 100%; YNAB's [progress bars](https://support.ynab.com/en_us/progress-bars-a-guide-SkDEhot09) mark the overspent part.
- **A label on hover.** WCAG 2.2, [1.4.13](https://www.w3.org/WAI/WCAG22/Understanding/content-on-hover-or-focus.html): dismissible, hoverable, persistent. Radix Tooltip ignores touch, hence the days in the item itself.
- **The open row.** WCAG 2.2, [1.4.11](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html): a selected state needs 3:1. GitHub's Primer marks it with a fill and a line.
- **No disabled look.** GOV.UK, [Button](https://design-system.service.gov.uk/components/button/): disabled buttons "have poor contrast and can confuse some users".
- **The form in the centre.** Primer, [Dialog](https://primer.style/product/components/dialog/guidelines/). The close button, focus and Escape: W3C, [Dialog pattern](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/).
- **The path.** W3C, [Breadcrumb pattern](https://www.w3.org/WAI/ARIA/apg/patterns/breadcrumb/); Nielsen Norman Group, [Breadcrumbs](https://www.nngroup.com/articles/breadcrumbs/), against wrapping on a phone.
- **Time to undo.** WCAG 2.2, [2.2.1](https://www.w3.org/WAI/WCAG22/Understanding/timing-adjustable.html). Waiting while hovered or hidden, and Alt + T, are what Sonner does; React Aria's toast also waits while focused, and gives focus back.
- **Messages.** WCAG 2.2, [4.1.3](https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html); web.dev, [Offline UX](https://web.dev/articles/offline-ux-design-guidelines); PowerSync, [Handling validation errors](https://docs.powersync.com/handling-writes/handling-write-validation-errors), on telling the person about a refusal.
- **A typed name after a colon.** W3C, [Working with composite messages](https://www.w3.org/International/articles/composite-messages/): a topic and a comment survive translation where a sentence built around a name does not.
- **Loading.** Primer, [Loading](https://primer.style/product/ui-patterns/loading/): nothing under a second. Nielsen Norman Group, [Skeleton screens](https://www.nngroup.com/articles/skeleton-screens/). **Empty:** Nielsen Norman Group, [Empty states](https://www.nngroup.com/articles/empty-state-interface-design/).

## Not decided here

The layout of any screen, and a read that failed (the shells, Home and their states: since settled in [*Navigation and Home*](../navigation-and-home/README.md)). Native variants of these parts (#20). Whether Replaced closes the sheet on a phone (it does not: [*Item card*](../item-card/README.md), *After Replaced*). What happens to typed text when a form is closed (it is offered back: [*Forms and organising*](../forms-and-organising/README.md), *Closing with typed text*). The words for the other `auth.*` refusals (since settled in [*Sign-in and settings*](../sign-in-and-settings/README.md)).
