# Forms and organising: adding, changing, moving, ordering and deleting

How the home is built and kept in order: the item form, the form for a room, a place, a device or a part, choosing where a thing stands, which is also how it moves, the order of rooms and places, deleting with undo, the last-replaced date, the spare count, the coefficient library and reading a barcode with the camera. Colours are in [*Brand*](../brand/README.md); type, spacing, radius, icons and motion in [*Foundations*](../foundations/README.md); the field, the button, the sheet, the undo message and the words of every refusal in [*Shared parts*](../shared-parts/README.md); Home's card in [*Navigation and Home*](../navigation-and-home/README.md); the item card, the form of a replacement and the question about prices in [*Item card*](../item-card/README.md); Supplies, the rooms, the levels and Add in [*Supplies and rooms*](../supplies-and-rooms/README.md).

## Renders

![The shortest way to a new item at 360: Add, the empty form, three typed, after Add](renders/new-item.png)
![The item form at 360: the coefficients, the unusual mark, More, changing an item](renders/item-form.png)
![Changing a room and a device; a new device and a new room](renders/containers.png)
![Field errors at 360](renders/errors.png)
![The place field: typed, loading, did not arrive](renders/place.png)
![Reordering: a room card's menu, a card dragged, a by-place heading](renders/order.png)
![Deleted, with prices inside, added in sight, waiting, refused, a refused move, closed with text](renders/after.png)
![The coefficient library: Home, the library, empty, loading, did not arrive, a new one, changing one](renders/library.png)
![768, light](renders/768-light.png)
![1440, light](renders/1440-light.png)
![360, dark](renders/phone-dark.png)
![768, dark](renders/768-dark.png)
![1440, dark](renders/1440-dark.png)
![In English](renders/english.png)
![Text at 200%, 360 wide](renders/text-200.png)

Reading a barcode with the camera, on the web:

![The button, the open camera, the code read and the form after it at 360, light and dark](renders/scan-360.png)
![The same at 768](renders/scan-768.png)
![The same at 1440](renders/scan-1440.png)
![Every state at 360](renders/scan-states.png)
![Every state at 360, dark](renders/scan-states-dark.png)
![Every state at 768](renders/scan-states-768.png)
![Every state in English](renders/scan-english.png)
![Text at 200%, 360 wide](renders/scan-text-200.png)
![A phone on its side](renders/scan-low.png)

What a coefficient takes away:

![The library, the item form, the item card, Appearance and a new coefficient at 360, light and dark](renders/takes-360.png)
![The same at 768](renders/takes-768.png)
![The same at 1440](renders/takes-1440.png)
![All six readings in the library, the form and the card](renders/takes-readings.png)
![Every way of typing a factor, one out of range, one opened again](renders/takes-typing.png)
![One coefficient, factors over 1 and of 1, two that cancel out, the limits, the unusual mark](renders/takes-cases.png)
![In English](renders/takes-english.png)
![Text at 200%, 360 wide](renders/takes-text-200.png)

## Signed

Sizes are px on the web and dp or pt on a phone. Words are given in Ukrainian and in English. Every form here is the sheet of *Shared parts*: a bottom sheet below 768, a dialog 480 wide from 768, with its close button, Escape and the scrim, and focus on its first field.

### What Add opens

| Where Add is pressed | What opens | Where it stands |
| --- | --- | --- |
| a room, a level | the item form, with the switch | the room or the level |
| Supplies | the item form, with the switch | empty, to be chosen |
| Rooms | "Нова кімната" / "New room": the name alone | the home |

- **The switch** is the first thing in the form: "Річ" / "Item", "Місце" / "Place", "Пристрій" / "Device", "Частина" / "Part", the segmented control of Supplies' figures across the width. It begins on Item.
- **Switched to a place, a device or a part,** the title becomes "Нове місце" / "New place", "Новий пристрій" / "New device" or "Нова частина" / "New part", a small muted line under the switch says what it is ("Як-от шафа чи полиця" / "Such as a cupboard or a shelf", "Як-от фільтр води чи пилосос" / "Such as a water filter or a vacuum", "Частина пристрою, як-от колба" / "Part of a device, such as a housing"), and the form keeps the name and the place alone. What was typed in them stays when the switch moves.
- **Add** is the filled button, pinned to the bottom as Save is in the form of a replacement.
- **A kind is fixed once added** (core never changes it), so a form that changes a thing has no switch and names the kind in its title.

### Edit, beside Add

On a room and a level `pencil` stands before Add, on the same line: below 768 alone, 18 in a target of 44, named "Редагувати" / "Edit"; from 768 a secondary button 44 tall with `pencil` of 16 and the word. It is not there while the level loads, did not arrive, cannot be reached any more or is gone; it stays on an empty room or level, where the empty card stands in for Add, since its form is the only way to rename or delete it. It opens the form of the room or level that is open:

| | Ukrainian | English |
| --- | --- | --- |
| title | Змінити кімнату · Змінити місце · Змінити пристрій · Змінити частину | Change the room · Change the place · Change the device · Change the part |
| fields | Назва; Де, but not for a room | Name; Where, but not for a room |
| actions | Зберегти, filled; Видалити, ink with `trash-2` | Save, filled; Delete, ink with `trash-2` |

An item is changed from its card's "Редагувати" (*Item card*), in "Змінити річ" / "Change the item": every field of the item form in sight, no switch, no More, Save and Delete pinned.

### The item form

From the top: the switch, then three fields, the coefficients, and "Більше" / "More", which opens the rest in place under it and, pressed again, folds it back. While a field in it is wrong it stays open.

| Field | Ukrainian | English | |
| --- | --- | --- | --- |
| name | Назва | Name | focused on opening |
| where | Де | Where | the place field, below |
| interval | Строк, днів | Interval, days | `inputmode="numeric"` |
| coefficients | Коефіцієнти | Coefficients | below |
| *under More, the heading* | Що ставити | What to fit | in row type, 8 above |
| brand | Марка | Brand | |
| product | Точна назва товару | Exact product name | |
| part number | Артикул | Part number | |
| barcode | Штрихкод | Barcode | `inputmode="numeric"`; `scan-line` inside, *Reading a barcode with the camera* |
| buy link | Де купити | Where to buy | `inputmode="url"` |
| last replaced | Остання заміна | Last replacement | below |
| spares | Запас, шт. | Spares | below |

- **Only the first three are asked for.** Nothing is marked optional: what stands behind More is optional by being there.
- **More** is a text button in body and 600 with `chevron-down` of 16, which turns to `chevron-up` when open, as "All 12 replacements" on an item's card.
- **The last replacement** is the date field of a replacement's form: `dd.MM.yyyy` typed, with dots alone, the zeros of a day and a month optional; `calendar-days` inside at the right, "Відкрити календар" / "Open the calendar". It begins empty. Filled, it is logged as the item's first replacement (R-REPL-5); left empty, the item is in the card's "no data" state, which asks for the date.
- **In "Змінити річ"** spares shows what is left now, as the card counts it, and a changed number is a new count from today. The last replacement stands only while the item has no replacement; after that its history is changed on the card (*Item card*).
- **Spares** is a field with `minus` and `plus` inside its right edge, each a target of 44: "Одну менше" / "One fewer", "Одну більше" / "One more". Empty means spares are not counted.
- **What to fit.** The brand, the product, the part number and the barcode are what to fit from now on: the card shows them at once, and the next Replaced logs them, until something else is fitted after that (*Item card*). The form opens with what to fit now, and a change to one of its fields saves them all as they stand in the form, the barcode too, so two products are never mixed.

### Reading a barcode with the camera

On the web, in the form of a new item and of one that exists (#116). The camera fills the barcode alone and saves nothing. A phone's own scanner is #20.

**The button** is `scan-line` of 18 in a target of 44, inside the barcode field at the right, where the date has its calendar: "Сканувати штрихкод" / "Scan the barcode". It is there whether the field is empty or filled, and is made to go into the search box as it is.

**The camera is a step in the form's place,** as the question about prices is: the form gives way to a sheet, from 768 a dialog of 480, and comes back where it was left, with everything typed.

- **On it,** from the top: the title "Сканувати штрихкод" / "Scan the barcode" with the close button; the picture; a line of words in body, 12 under it; "Ввести цифри" / "Type the digits", a secondary button pinned to the bottom, which stays in every state.
- **The picture** is 4 by 3 with radius 12, as wide as the sheet, and it fills that box. In a low window it gets smaller, so that the words and the button stay in sight, but never under 192 wide. In a window under 416 tall, such as a phone on its side, it is 192 wide and the words stand at its right, 16 from it. That height is in px: large text alone does not turn an upright phone to it. Lower still, the picture scrolls under the button, the words beside it in sight, and then the button scrolls with the rest, as in every sheet (*Shared parts*).
- **Four corners** stand over its middle, 84% wide and 62% tall: a line of 2.5 in `#f8f5ef` over one of 5 in black at 55%, 28 long with radius 10, the same in both themes, since the picture has none. The two keep 3:1 to each other on any picture. The whole picture is read, not only what is between them. The words say "Тримайте штрихкод у рамці." / "Hold the barcode inside the frame."
- **The camera** is asked for by the press itself, with no screen of ours before it, and never on focus. The one that faces away is preferred and not required. The picture of one that faces the person is mirrored.
- **No light and no choice of a camera.**

**A read**

- **What is read:** EAN-13, EAN-8, UPC-A and UPC-E, a shop's own codes too (*Barcode lookup*). The same code in two pictures running is a read, since a wrong one can pass its check digit. A product's code wins over any other in the picture. What is shown, filled and compared is the one form of *Barcode lookup*, so a UPC becomes its 13 digits.
- **It is shown, then the form comes back.** The picture stops, the corners close in on the code with its digits, in the time of a part, the digits stand in the place of the words in row type and the data font, and 0.6 s after the read the form comes back by itself. Nothing is pressed. The code is in the form from the read on, so closed in that time, by whatever way, the form has it.
- **The form** has the digits in the field, the field in sight, and its fill marked once: a veil of ink at 12% that fades over 1 s, beginning 400 ms after the sheet has gone.
- **A field that had another barcode** takes the new one, and under it, small and in the field's own type, stands "Було 4006381333931." / "It was 4006381333931." in muted with "Повернути" / "Undo". It stays until Undo, the next scan, a change made in the field by hand, or Save. Whatever stood in the field counts, a half-typed code too; its error goes with it and comes back with Undo. The same code read again changes nothing and says nothing of it.
- **The brand, the name and the part number stay as they are,** and are saved with the new code as they stand in the form. The person sees all four there and changes what is another product's; the web looks up no names. The phone's rule that what was typed is never replaced (R-QR-4) is for what a lookup fills, not for this field on the web.

**What is said when something is in the way**

With no picture the words stand in its place, in a box of the same height, so the sheet does not move; the box grows with large text, and is empty until there is something to say. Asking and starting are in body on panel, in the middle. A failure is *Foundations*' failed action, as *Shared parts* draws it, on card with a hairline, since error never stands on panel in light. While the picture is on, the words are under it with `info` of 16, in ink, and the reading goes on; two lines of them make the sheet a line taller. "Not read yet" stays until a code is seen. After a code that is not a product's is out of sight, the usual words are back and the five seconds begin again.

| State | When | Ukrainian | English | |
| --- | --- | --- | --- | --- |
| asking | the browser will ask | Дозвольте доступ до камери. | Allow access to the camera. | in its place, at once |
| starting | allowed before, and not on after a second | Камера вмикається… | The camera is starting… | in its place |
| refused | `NotAllowedError` | **Немає доступу до камери.** Дозвольте його в налаштуваннях браузера або пристрою. | **No access to the camera.** Allow it in the browser's or the device's settings. | in its place, "Спробувати ще раз" / "Try again" |
| no camera | `NotFoundError`, or a page the browser gives no camera to, as one without https | **Камеру не знайдено.** Введіть цифри вручну. | **No camera found.** Type the digits instead. | in its place, with no step |
| does not start | any other answer, such as `NotReadableError`, or a picture that ends by itself | **Камера не вмикається.** Можливо, вона зайнята іншою програмою. | **The camera won't start.** Another app may be using it. | in its place, "Спробувати ще раз" / "Try again" |
| the reader is loading | the picture is on, and the reader not here after a second | Сканер завантажується… | The scanner is loading… | under the picture, without the icon |
| the reader did not load | its request failed; one that is slow goes on loading | **Сканер не завантажився.** Перевірте з’єднання з інтернетом. | **The scanner didn't load.** Check the internet connection. | in its place, the camera off, "Спробувати ще раз" / "Try again" |
| nothing read | 5 s after the reading began | Поки не читається. Піднесіть штрихкод ближче або додайте світла. | Not read yet. Bring the barcode closer or add some light. | under the picture |
| not a product's | a QR code, or a parcel's label | Це не штрихкод товару. Шукайте смужки з 8, 12 або 13 цифрами. | That is not a product's barcode. Look for bars with 8, 12 or 13 digits. | under the picture, until 2 s after it is out of sight; it fills nothing |

- **Refused** covers a question that was dismissed and a camera the system blocks, which a page cannot tell apart. "No camera" is said only when the browser says so, or has none to offer.
- **While the page is out of sight** nothing is read, and the five seconds begin again when it is back.
- **The camera never closes by a timer.** It is off once a code is read, the reader did not load, the step is closed or the form is left.

**Leaving, the keyboard and a screen reader**

- **Opened,** the focus is on the title; Tab goes round the close button, "Try again" when it is there, and "Type the digits". After "Try again", which goes with its words, the focus is on the title.
- **The close button, Escape and the scrim** give the form back as it was. The focus is on the scan button, as after a read, so a phone's keyboard does not rise over the result, and as after Undo, which goes with its line.
- **"Type the digits"** gives the form back with the cursor in the field.
- **Back** leaves the form, as anywhere in it, and what was typed is offered back.
- **What is announced:** the words of each state politely, each time they come, and a failure as an alert. A read is announced once, when the form is back and its focus has moved: "Штрихкод прочитано: 4 8 2 0…" / "Barcode read: 4 8 2 0…", then "Було 4 0 0 6…" / "It was 4 0 0 6…" when there was another; Undo says "Повернуто штрихкод 4 0 0 6…" / "The barcode is 4 0 0 6… again." The digits are said one by one, not as a number.
- **The picture** is named "Те, що бачить камера" / "What the camera sees". Aiming takes sight, so typing is the way without it.
- **Reduced motion:** the steps fade in place, the corners are round the code at once, and the field's mark goes without a fade.

### The coefficients in the form

- **The heading** "Коефіцієнти" / "Coefficients" in small and muted; under it each coefficient of the whole home as a muted small line, "Для всього дому: Жорстка вода" / "For the whole home: Hard water", with its factor at the right, since it applies to every item and cannot be unticked here. What stands at the right, here and in the rows below, is since settled in *What a coefficient takes away*.
- **Each coefficient for single items** is a checkbox row: the box of *Item card*'s question, the name, the factor at the right in the data font and muted, "× 0,7" / "× 0.7". The whole row is the target, 44 tall. A new item begins with none ticked.
- **Under them, once an interval is typed,** what it comes to, in body and 500: "З коефіцієнтами: 26 днів" / "With the coefficients: 26 days". It is the interval times every factor, counted as core counts the due date: rounded up to a whole day, never under 1 nor over 36 500. It can also say how much was taken: *What a coefficient takes away*.
- **The unusual mark.** Under 25% or over 200% of the interval, a line follows in small and muted with `info` of 16: "Незвично короткий строк: 11 з 60 днів. Перевірте коефіцієнти." / "An unusually short interval: 11 of 60 days. Check the coefficients.", and "Незвично довгий строк: 150 з 60 днів. …" / "An unusually long interval: 150 of 60 days. …". It is neither due-soon amber, which means wear, nor the error red: Add still adds (#56).
- **With an empty library** only the home's lines stand, or nothing at all when there are none.

### The place field

Pressed, the field becomes a search over every room and place the thing can stand in, with the list open under it in the menu's floating surface.

- **A row** is the name in body, and under it, small and muted, its way from the room: "Кухня › Шафа під мийкою". The current place is in 600 with `check` of 16 at the right. A row is 44 at the least.
- **The order** is the home's own: the rooms as in the sidebar, each followed by what is inside it, core's `placesFor`.
- **Typing** keeps the rows whose name holds what is typed, in any case. No row left: "Такого місця немає." / "No such place." in the list.
- **Left out** are the thing itself and everything inside it, the parts that get replaced, and for anything but a room the home. A room has no place field. Core still refuses what slips through (`nesting.*`), and its words stand where *After Save* says.
- **The keyboard** is the combobox of W3C's pattern: arrows move, Enter chooses, Escape closes the list and keeps the old place.
- **Moving is this field.** Changing it and saving moves the thing with everything in it (R-TREE-6), so a move never needs a drag.
- **While the places load** the list holds four row shapes; **when they did not arrive**, "Не завантажено. Сервер не відповідає." with "Спробувати ще раз", as a read that failed on Home.

### Reordering

The order is the person's in two places: the cards on Rooms, and the headings of a room or a level grouped "За місцями" / "By place".

- **The grip.** `grip-vertical` in a target of 44 at the right of each room card, and at the right end of each such heading, after its count: "Перемістити: Кухня" / "Move: Kitchen". Alone among its siblings a thing has no grip. A heading that names several levels, such as "Шафа › Тумба › Зволожувач", moves the first of them, the one that stands among the others, and its grip is named by it. "У самій кімнаті" / "In the room itself" and "Просто тут" / "Right here" stay last and have none.
- **Pressed,** or with Enter or Space, it opens a menu: "На початок" / "Move to the top", "Вище" / "Move up", "Нижче" / "Move down", "У кінець" / "Move to the bottom". What cannot happen is left out: the first has no top or up. In a grid of two or three, up and down are earlier and later in the order.
- **Dragged,** the card lifts: a copy of it in the floating colour with its shadow follows the pointer, 280 wide at the most, and of a group the heading alone; the thing itself stays in its place at 40%. A 2 px accent line, radius 1, marks where it will land: in the middle of the gap, over or under a card in one column and beside it in two or three. There is no line where nothing would change. Near the top or the bottom of the window the page scrolls. Escape puts it back, and so does letting go outside the list. By touch a long press on the grip begins the drag and a tap opens the menu, as tried on an Android phone in Chrome; Firefox on Android has no drag by touch, and there the menu is the way. Dropped, or moved from the menu, the focus stays on its grip, and the change is announced: "Кухня: 2 з 6" / "Kitchen: 2 of 6". The things that change places slide to them (*Foundations*, *Motion*), those of a refused move back again, and the one that was moved is brought into sight. One refused at once, which does not move at all, is brought into sight with its words.
- **A reorder is a move:** core writes the parent and the order together. A thing added, or moved to another place, lands last among its new siblings.

### Deleting

From the form of the thing, at once, as an item is (*Item card*). The form closes, and a deleted level gives way to the one above it.

| What was inside | The undo message |
| --- | --- |
| nothing | "Видалено: Спальня" / "Bedroom deleted" |
| items | "Видалено: Спальня (усередині 3 речі)" / "Bedroom deleted (3 items inside)" |
| a coefficient | "Видалено: Спека (діяв на 3 речі)" / "Hot weather deleted (applied to 3 items)" |

- **A coefficient that applied to nothing, or to the whole home,** has no brackets: "Видалено: Спека" / "Hot weather deleted".
- **What is counted** is the items, at every depth under it. The count stands in brackets because a room's name has no gender to agree with: "з нею" or "в ньому" would.
- **When anything inside has prices,** the question of *Item card* comes first, for all of it: "Видалити «Кухня»?" / "Delete “Kitchen”?", "Усередині 14 речей. Їхні заміни лишаться в історії закресленими." / "There are 14 items inside. Their replacements stay in history, crossed out.", the box "Також видалити з витрат 4 230 ₴" / "Also remove ₴4,230 from spending" with the sum of everything inside, then "Видалити" / "Delete", filled, and "Не видаляти" / "Keep it". One answer covers all of it (#59).
- **One item inside** is "Усередині 1 річ. Її заміни лишаться в історії закресленими." / "There is 1 item inside. Its replacements stay in history, crossed out." When every item with a price was deleted before, there is no count: the words are those of an item's own question.
- **What is asked about** is only what would leave the spending. Prices that add up to nothing, or that an earlier delete took out, ask nothing. The sum has decimals only where it is not whole: "1 149,50 ₴" / "₴1,149.50".
- **"Не видаляти" / "Keep it",** a secondary button as in *Sign-in and settings*, the close button and Escape give the form back with what was typed in it, and the focus is on Delete.
- **The form has no Delete until the history has arrived:** without it nobody knows whether there is something to ask.
- **The level above opens by place,** so that what an undo brings back is in sight, and Back does not lead to what is gone. The card of a deleted item closes.
- **Not deleted at once,** the question says why, over its buttons. A delete the server refused is said on its row, which is back. One that is not sent, or an undo that failed, has no row, and is said by its name over the page.
- **Undo** brings everything back, with its rows and its sums (#54). A deleted coefficient applies again where it did (#26).

### After Save

- **When the new or moved thing lands in sight,** its row is marked once: a veil of ink at 7% that fades over 1 s, beginning 400 ms after the sheet has gone. For a screen reader the same words as the message below are announced, politely, without a message on screen.
- **When it lands out of sight,** in another room or below the fold, a message takes the undo message's place: "Додано: Картридж глечика" / "Pitcher cartridge added", or "Переміщено: …" / "… moved", with "Показати" / "Show". It has no sign, since success green is Replaced's alone, and no close button; it stays 5 seconds, as Replaced's does, with the same pauses. An add or a move is a change, so it takes a delete's message's place, as every change does (*Shared parts*, *Undo message*). Show opens the level where it landed, scrolls to it, and marks it. A room or level that is moved from its own open page has no row there, so it is told by this message: the page stays, and its path is the new one. So is an item moved from its own card below 1200, where the card lies over its row.
- **A change waits** under the row, as every change does: "Чекає на зв'язок" / "Waiting for a connection".
- **A refused add** leaves no row to stand on, so the refusal of *Shared parts* stands on a card at the top of whichever screen is open, Supplies, Rooms, a room or level, History or Home, until its step is taken, named by what was typed: "Картридж глечика", "Не додано. Сервер не знайшов цього місця.", "Обрати інше місце". Its step reopens the form with everything typed.
- **A place deleted on another device** takes what is added or moved into it along, though the server refuses nothing. The same card says so, named by the thing: "Не додано. Цього місця вже немає." / "Not added. This place is no longer here.", or "Місця, куди це переміщено, вже немає." / "The place it was moved to is no longer here.", with "Обрати інше місце" / "Choose another place". Its step reopens the form with no place chosen, and what is chosen moves the thing out, its history with it. An item whose first date was stored has no field for it there.
- **A refused move or change** stands under the row or the card, as every refusal does: "Переміщення скасовано. Річ не можна покласти в саму себе або в те, що лежить у ній." with "Обрати інше місце".

### Closing with typed text

A form left by its close button, Escape, the scrim, a swipe or the browser's Back closes at once, whatever is in it; Back closes the form alone, and the page under it stays. When something was typed or changed, the message offers it back: "Не збережено: Картридж глечика" / "Pitcher cartridge not saved", with "Повернути" / "Undo", which reopens the form as it was, and the close button. With no name typed, the form's title stands in its place: "Не збережено: Нова річ" / "New item not saved". It stays until it is closed or the next change takes its place. Nothing typed, nothing is said. Closing is not a change: while a delete's message stands, it keeps its place, and the typed text is not offered back.

### The coefficient library

- **The way to it** is a row on Home's card, over Settings, the same row: `sliders-horizontal` of 18, "Коефіцієнти" / "Coefficients", `chevron-right`. On a phone "Дім" / "Home" stands over the title as "Кімнати" does over a room; the sidebar marks Home.
- **The screen** has the title and Add ("Додати коефіцієнт" / "Add a coefficient", `plus` alone below 768), then two headings, "Для всього дому" / "For the whole home" and "Для окремих речей" / "For single items", each over a card of rows. A heading with no rows is left out. Add is on the title only over rows that have arrived, as *Supplies and rooms*, *Add* has it: the picture draws it in the empty, loading and failed states too, and there the text holds.
- **The order** is by name, in the reader's language. After Save the focus goes to the row where it now stands, and after a delete to the next one.
- **A row** is the name in row type, under it in small and muted "Усі речі" / "Every item", or how many it applies to: "3 речі" / "3 items", or "Не застосовано" / "Not applied"; at the right the factor, "× 0,7", in the data font, never broken. The whole row opens its form. The figure can be written in other ways: *What a coefficient takes away*.
- **Its form**: "Новий коефіцієнт" / "New coefficient" or "Змінити коефіцієнт" / "Change the coefficient"; "Назва" / "Name"; "Множник" / "Factor" with `inputmode="decimal"` and under it "Менше 1: міняти частіше. Більше 1: рідше." / "Under 1: replace sooner. Over 1: later."; "Для чого" / "What it is for", a switch of "Весь дім" / "The whole home" and "Окремі речі" / "Single items"; once it exists, "Діє на 3 речі." / "Applies to 3 items.", counted for the choice in sight, so it changes with the switch before Save, and at none "Не застосовано." / "Not applied."; Add, or Save with Delete under it. What "Множник" takes, its keyboard and the words under it are since settled in *What a coefficient takes away*.

### What a coefficient takes away

A coefficient can be read two ways: "× 0,7" is what it leaves of the interval, "−0,3" is what it takes. They mean the same, and the person chooses which one the app shows.

**The two switches**

- **What is shown:** "× 0,8" or "−0,2", what a coefficient leaves or what it takes. **How it is written:** "0,2", "20%" or "0,2 (20%)". Each choice is a short example in the data font and no words. Until one is pressed the app shows what a coefficient leaves, as a number: "× 0,7".
- **They hold for the whole app:** the library, the item form and the item card follow them. They are the person's and kept on this device, as language and theme are (*Sign-in and settings*, *Language and theme*), and a press applies at once.
- **They stand in Appearance,** under the card of language and theme: the heading "Коефіцієнти" / "Coefficients" in row type, and a card with both, one under the other below 768 and side by side from it. Under a hairline a sample changes with them: "Жорстка вода" / "Hard water" and its figure for × 0,7.
- **From the library** an icon leads there: `settings-2` of 18 in a target of 44, before Add on the title's line, at every width, named "Як показувати коефіцієнти" / "How coefficients are shown". It is there when Add is on that line.

**A coefficient's figure**

| | "0,2" | "20%" | "0,2 (20%)" |
| --- | --- | --- | --- |
| "× 0,8" | × 0,7 | 70% | × 0,7 (70%) |
| "−0,2" | −0,3 | −30% | −0,3 (−30%) |
| "−0,2", a factor over 1 | +0,5 | +50% | +0,5 (+50%) |

- It keeps every decimal the factor has: × 0,875 is −0,125 and −12,5%. × 1 takes 0 and 0%, with no sign. What is taken is worked out in decimals, with no tail of a binary fraction: × 0,7 is −0,3, and −90% typed is × 0,1.
- **The minus is U+2212,** not the hyphen `Intl` writes in both languages, and "%" stands with no space before it.
- It is never broken. A name beside it wraps between words; only when its longest word does not fit does the figure take the line under it, at the right. In the card's list it does so when the whole name does not fit.

**On an item,** in the form and on the card, a coefficient that applies has its days first and its figure under them: the days in the data font and ink, the figure in small and muted. One that is not ticked has its figure alone, where the days would be, and so has every line until an interval is typed or while it is wrong.

- **The days go in turn,** each line counted on what the line over it left. With "−0,2" a line has what it takes or adds: 60 days with × 0,7 and × 0,8 are "−18 днів" and "−8 днів". With "× 0,8" it has what is left after it: "42 дні" and "34 дні".
- **The order is the same in both places:** the home's by name, then the item's by name, in the reader's language.
- **A line's days are the difference of two shown intervals,** each counted as core counts the interval: the product so far to six places, held from 1 to 36 500, rounded up to a whole day. The next line goes on from the product so far, not from the rounded days. So the lines always add up to the total in sight.
- **The total follows the switch.** With "−0,2" the form says "З коефіцієнтами: 34 дні, на 26 днів менше" / "With the coefficients: 34 days, 26 days fewer", or "на 48 днів більше" / "48 days more", or "без змін" / "no change"; the card closes its list with "Разом" / "In total" and "−26 днів", once two or more apply. With "× 0,8" nothing is added: the last line is already the interval.
- **The unusual mark** stays under the total, as it is.

**Typing one**

- **"Множник" / "Factor" takes any of the ways:** "0,8", "× 0,8", "80%", "−0,2", "−20%", and "+0,5" or "+50%" for longer. A sign in front takes or adds; without one it is what is left, so "20%" is × 0,2. A comma or a point, a space after the sign or before "%", a hyphen for the minus, and "*", "x" or the Cyrillic "х" for "×" are all read.
- **Under it,** while it is empty, cannot be read or is out of range: "Як зручно: 0,8, 80%, −0,2 або −20%." / "Any way you like: 0.8, 80%, −0.2 or −20%." Once it can, what it means, in the way it was typed:

| Typed | Ukrainian | English |
| --- | --- | --- |
| 0,8 · 80% | Лишає 0,8 строку. · Лишає 80% строку. | Leaves 0.8 of the interval. · Leaves 80% of the interval. |
| 1,5 · 150% | Збільшує до 1,5 строку. · Збільшує до 150% строку. | Extends to 1.5 of the interval. · Extends to 150% of the interval. |
| −0,2 · −20% | Забирає 0,2 строку. · Забирає 20% строку. | Takes 0.2 of the interval. · Takes 20% of the interval. |
| +0,5 · +50% | Додає 0,5 строку. · Додає 50% строку. | Adds 0.5 of the interval. · Adds 50% of the interval. |
| 1 · 100% | Строк не змінюється. | No change. |

A whole number has the noun's own form, here and for a screen reader: "Збільшує до 2 строків", "Додає 1 строк", "Додає 2 строки", "Додає 5 строків" / "Extends to 2 intervals", "Adds 1 interval", "Adds 2 intervals".

- **The reading and Save use the same code,** so what is said is what is kept. What is stored is the factor alone.
- **Opened again,** the field is written as the two switches say: with "0,2 (20%)" as the number, what is left with no "×", "0,8", as now, and the thousands not parted, "1000%". × 1 is always "1" or "100%", since "0" would be read as leaving nothing. Saved untouched, it changes nothing.
- **The keyboard is the full one,** `inputmode="text"`, with no spelling check: the one for decimals has no "%" and may have no minus.
- **Refused on Save,** empty, not readable or out of range: "Вкажіть від 0,1 до 10, тобто від −90% до +900%." / "Enter from 0.1 to 10, that is from −90% to +900%." The line under the field stays.

**A screen reader** is given words in place of the signs, as visually hidden text and not as a name on a plain element, which ARIA forbids:

| Seen | Ukrainian | English |
| --- | --- | --- |
| × 0,7 · 70% | лишає 0,7 строку · лишає 70% строку | leaves 0.7 of the interval · leaves 70% of the interval |
| × 1,5 · 150% | збільшує до 1,5 строку · збільшує до 150% строку | extends to 1.5 of the interval · extends to 150% of the interval |
| −0,3 · −30% | забирає 0,3 строку · на 30% коротше | takes 0.3 of the interval · 30% shorter |
| +0,5 · +50% | додає 0,5 строку · на 50% довше | adds 0.5 of the interval · 50% longer |
| × 1 · 100% · 0 · 0% | строк не змінюється | no change |
| −18 днів · +17 днів | на 18 днів менше · на 17 днів більше | 18 days fewer · 17 days more |

Of a figure written both ways only the percent is said. The switches are named "Що показувати" / "What to show" and "Як записати" / "Written as". A choice keeps what is seen in its name, for speech input, with the words after it: "× 0,8, лишає 0,8 строку", "−0,2, забирає 0,2 строку"; "0,2, числом", "20%, у відсотках", "0,2 (20%), числом і у відсотках"; in English "leaves 0.8 of the interval", "takes 0.2 of the interval", "as a number", "as a percent", "as a number and a percent". What the field makes of the text is its description, and is also said politely after a pause in typing.

### Field errors

Checked on Add or Save with core's own schemas, then again as the field is corrected (*Shared parts*, *Field*). Each stands under its field with `circle-alert`.

| Field | When | Ukrainian | English |
| --- | --- | --- | --- |
| a name | empty | Вкажіть назву. | Enter a name. |
| where | empty, on Supplies | Оберіть, де це. | Choose where it is. |
| interval | not a whole number of days, 1 to 36 500 | Вкажіть ціле число днів, від 1 до 36 500. | Enter a whole number of days, 1 to 36,500. |
| barcode | not 8 or 12 to 14 digits | Штрихкод має 8 або 12–14 цифр. | A barcode has 8 or 12 to 14 digits. |
| barcode | its check digit is wrong (`ean.invalidCheckDigit`) | У штрихкоді є помилка. Перевірте цифри. | The barcode has a mistake. Check its digits. |
| where to buy | not `https://` or `http://` | Посилання має починатися з https:// або http://. | A link starts with https:// or http://. |
| last replacement | not a date as typed | Вкажіть дату так: 22.12.2026. | Enter the date like this: 22.12.2026. |
| last replacement | no such date (`date.yearZero`) | Такої дати не буває. Вкажіть іншу. | There is no such date. Enter another one. |
| last replacement | a day to come (`date.inFuture`) | Ця дата ще не настала. Вкажіть сьогоднішню або ранішу. | That day hasn't come yet. Enter today or an earlier one. |
| spares | not a whole number, 0 or more | Вкажіть ціле число, від 0. | Enter a whole number, 0 or more. |
| factor | not from 0,1 to 10; the words since settled in *What a coefficient takes away* | Вкажіть число від 0,1 до 10, як-от 0,8. | Enter a number from 0.1 to 10, such as 0.8. |
| any text | too long (`op.tooLarge`) | Забагато тексту. Скоротіть його. | There is too much text. Make it shorter. |
| any text | a character that cannot be kept (`op.unstorableText`) | У тексті є символ, який не можна зберегти. Наберіть текст заново. | The text has a character that can't be saved. Type it again. |

The keys in brackets keep the words *Shared parts* gave them, so a field says the same as a refusal from the server.

### Refusals in their place

| Key | Where it stands |
| --- | --- |
| `nesting.ownParent`, `nesting.ownDescendant`, `nesting.itemNeedsRoom`, `nesting.roomOnlyUnderHome`, `nesting.consumableHasNoChildren`, `op.parentNotFound` | left out of the place field before they can happen; from the server, under the moved row or card, or on the card of a refused add, with "Обрати інше місце" / "Choose another place" |
| `ean.invalidCheckDigit`, `date.yearZero`, `date.inFuture`, `op.tooLarge`, `op.unstorableText` | under their field, as in the table above; from the server, under the row with "Редагувати" / "Edit", which reopens the form as typed |
| `interval.unitNotSupported` | under the row, with "Редагувати" / "Edit" |
| `op.targetNotFound` | under the row or card, with "Оновити" / "Refresh" |
| any other | under the row or card, in the words of *Shared parts* for a fault of the app |

### States

| State | A form | The place field | The library |
| --- | --- | --- | --- |
| loading | the form opens at once; only its lists load | four row shapes in the list | two headings and four rows as shapes |
| nothing yet | | | "Коефіцієнтів ще немає" / "No coefficients yet", "Коефіцієнт робить строк коротшим чи довшим: для жорсткої води, для великої сім’ї." / "A coefficient makes an interval shorter or longer: for hard water, for a large family.", filled "Додати коефіцієнт" with `plus` |
| did not arrive | the coefficients: the same message in their place; the item can still be added | "Не завантажено." with "Спробувати ще раз" in the list | the same, under the title |
| offline | Add and Save keep working: the change waits | the places already read | the line of *Shared parts* over the rows |
| refused | as *After Save* says | | under the row |

### Reduced motion and text at 200%

*Foundations*' rules hold: the sheet and the menu fade in place, a dragged card does not lift, things are in their new places at once, and the mark of a new row is drawn and taken away without a fade. At 200% the switch takes two lines, a place's way wraps under its name, a factor stays whole beside a name that wraps, or under it, the icon and Add take a line under a title that needs the whole width, and the undo message's actions drop under its words.

## Rejected

**What Add opens**
- *A menu of the four first:* a press more for the thing added most.
- *The item form with a link "Not an item, a place":* the three containers hidden behind one sentence.

**Where a room or a place is changed from**
- *A "More" menu beside Add:* Edit, Move and Delete behind a press, where Move is the form's own field.
- *The title itself as the way in:* nothing says a title can be pressed.

**The item form**
- *The three alone, the rest added later from the card:* a second visit for the product.
- *Everything in sight, marked optional:* twelve fields in a 480 dialog to add a filter.
- *The product changed in the form waits for the next Replaced:* the card goes on saying the old one.

**Reading a barcode with the camera**
- *The picture unfolding in the form:* the fields under it move away and back, Save is in reach while the camera is on, and on a phone it has to be scrolled to.
- *The whole window, or a dialog of 720:* a surface and a width the app has nowhere else.
- *A button with words under the field:* an optional field becomes the heaviest thing in the form after Save, and it does not fit a search box. *A word on the label's line:* no other field has an action there.
- *Nothing over the picture:* nothing says how near the pack has to be. *The surround dimmed:* the pack is hard to find in the dark, and a code outside the hole looks as if it is not read.
- *A square picture on a phone:* two shapes, and a taller sheet.
- *Closing at once:* the camera is gone before it is seen to have worked. *Waiting for a press:* one more on every scan, though the form is still to be saved.
- *A filled field replaced without a word:* it may not be noticed. *Asked about first:* a question in the usual case, another pack.
- *The states under an empty box:* the emptiness is seen first, and the sheet grows. *Back in the form:* a sheet that comes and goes in a moment when the camera is blocked.
- *The hint after ten seconds:* long to hold a pack with no answer.

**The place field**
- *One level at a time:* a press per level, and the way back is a second control.
- *A tree:* the tallest of the three, with two targets on every row.
- *The places it cannot go shown, muted:* rows that can never be chosen, in every move.

**The coefficients in the form**
- *The chosen ones as rows, with a menu to add:* a press to see what exists.
- *One field opening its own sheet:* a sheet over a sheet, and the factors out of sight.
- *The mark in ink and 600:* the heaviest thing in the form but an error, for what is most often a typing mistake. *A sentence with no icon:* it reads as the result's second line.

**The library**
- *Managed only from the item form:* changing a factor means starting to add an item.
- *A section of Home:* Home grows with the library.

**What a coefficient takes away**
- *What a line says, the days of each coefficient alone:* −18 and −12 do not add up to 26, and need a note that says so. *The share on each line and the days once:* no line says what its coefficient does to this item. *The total split evenly between them:* nobody can check it by hand, and a tick changes the other lines.
- *Both readings on every line, with no switch:* three figures a line, two of them the same thing.
- *The switches over each list, or in a menu at each heading:* one choice in four places. *In the card of language and theme:* nothing shows what a press did. *Over the library's lists:* they look like a filter of that list.
- *Words on the switches, "Лишає" and "Забирає":* longer, and an example says it. *A link in words under or over the library's lists:* below the fold, or a line on every visit for a choice made once.
- *The days in the figure's bracket:* a name breaks inside a word at 360. *The days under the figure:* they begin a line lower than the name.
- *The total's change said in both readings:* what is left and what was taken in one column. *A total built as a coefficient's line:* it says the interval twice on the card.
- *A percent field, or a switch of units beside the field:* one way of typing for everyone, or a press before typing. *The two switches in the form, for a preview:* controls that save nothing among those that do.
- *An example in days under the field, "замість 60 днів буде 48":* an interval that is nobody's. *The library's row as the preview:* it repeats the two fields over it.
- *The field named "Як змінює строк":* a new name for a known field.

**Reordering**
- *A mode with arrows:* a press in and a press out, and the cards are not links while it is on.
- *"Comes after" in the form:* a form opened for one step.

**Deleting**
- *The thing alone in the message:* a room with fourteen items reads as an empty one.

**After Save**
- *Always a message:* nothing in sight changes even when the row is there.
- *Always following it:* a jump after every add.

**Closing with typed text**
- *A question first:* the one question the app would ask for what can be given back. *A draft kept:* a stale one turns up days later.

## Settled by research

- **Few fields first, the rest folded.** Sortly, [Add items](https://help.sortly.com/how-to-add-items): "Only two are required"; Snipe-IT folds "Optional Information" in its [asset form](https://github.com/grokability/snipe-it/blob/master/resources/views/hardware/edit.blade.php); Nielsen Norman Group, [Progressive disclosure](https://www.nngroup.com/articles/progressive-disclosure/).
- **The kind chosen in the form.** Homebox sets it in its [create dialog](https://github.com/sysadminsmedia/homebox/blob/main/frontend/components/Entity/CreateModal.vue); Google Drive asks first, under [New](https://support.google.com/drive/answer/2375091).
- **A searchable list of places with their way, the impossible ones hidden.** Homebox, [location selector](https://github.com/sysadminsmedia/homebox/blob/main/frontend/components/Location/Selector.vue); Atlassian's [tree move dialog](https://github.com/atlassian/pragmatic-drag-and-drop/blob/main/packages/documentation/examples/pieces/tree/move-dialog.tsx). The keyboard: W3C, [Combobox](https://www.w3.org/WAI/ARIA/apg/patterns/combobox/).
- **The camera asked for by the press.** web.dev, [Permissions best practices](https://web.dev/articles/permissions-best-practices): "Ask for permission after a user interaction". W3C, [Media Capture and Streams](https://www.w3.org/TR/mediacapture-streams/), for the names of the refusals.
- **The camera in the form's place.** Home Assistant puts its [scanner](https://github.com/home-assistant/frontend/blob/dev/src/components/ha-qr-scanner.ts) in the dialog's own content. **The icon in the field:** Grocy, [camera scanner](https://github.com/grocy/grocy/blob/master/public/viewjs/components/camerabarcodescanner.js). Against it: Microblink, [UI and UX best practices](https://docs.microblink.com/blinkid/ui-ux-best-practices.md), "Don't use only icons for buttons"; the field's other controls are icons too, and the search box has no room for a word.
- **How near.** Google, [ML Kit, Barcode scanning](https://developers.google.com/ml-kit/vision/barcode-scanning/android): an EAN-13 "should be at least 190 pixels wide". Open Food Facts draws four corners too.
- **A pause before the camera goes.** Scandit, [Scanning at scale](https://www.scandit.com/blog/scanning-at-scale-ux-insights/), puts one between the sign of a read and closing. The 0.6 s is this session's own. **The hint at 5 s:** Microblink's [default](https://docs.microblink.com/blinkcard/customize-ui.md) for its help; no standard sets a time.
- **Words in place of the picture.** IBM Carbon, [Empty states](https://carbondesignsystem.com/patterns/empty-states-pattern/): "replace the element that would ordinarily show". **Nothing in the first second:** Nielsen Norman Group, [Skeleton screens](https://www.nngroup.com/articles/skeleton-screens/).
- **Announced, and no timer.** WCAG 2.2, [4.1.3](https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html), [2.2.1](https://www.w3.org/WAI/WCAG22/Understanding/timing-adjustable.html). **The focus after closing:** W3C, [Dialog](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/).
- **Reordering without a drag.** WCAG 2.2, [2.5.7](https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements.html); Atlassian, [Drag and drop accessibility](https://atlassian.design/components/pragmatic-drag-and-drop/accessibility-guidelines): "add inline menu items for each available outcome".
- **The look of a drag.** Atlassian, [Drag and drop design](https://atlassian.design/components/pragmatic-drag-and-drop/design-guidelines): "Use a maximum preview size of 280px x 280px to prevent super low drag preview opacity on Windows", the original "should stay in place and dim to 40% opacity". Chrome, [Rearrange items with drag and drop](https://developer.chrome.com/docs/modern-web-guidance/guides/ui-behaviors/drag-and-drop): a marker and not a shuffle while the pointer moves, and then "Items should visibly travel instead of jumping".
- **Deleting at once, with what was inside named.** Primer, [Delete](https://primer.style/product/scenario-patterns/delete): "Show what gets deleted and whether it can be recovered"; Apple, [Alerts](https://developer.apple.com/design/human-interface-guidelines/alerts): no alert for "common, undoable actions".
- **A warning that does not block.** Microsoft, [Data validation](https://support.microsoft.com/en-us/office/more-on-data-validation-f38dee73-9900-4ca6-9301-8a5f6e1f0c4c): Warning, "without preventing"; Carbon, [Text input](https://github.com/carbon-design-system/carbon-website/blob/main/src/pages/components/text-input/usage.mdx). A base at a stated condition, shortened accordingly: Brita, [Filter FAQ](https://www.brita.co.uk/faq/filters-cartridges).
- **A library of its own.** GitHub, [Managing labels](https://docs.github.com/en/issues/using-labels-and-milestones-to-track-work/managing-labels): a page of their own, and "Deleting a label will remove the label from issues".
- **Days in turn.** ERPNext, [Pricing rule](https://docs.frappe.io/erpnext/pricing-rule), "compounds successive discounts instead of adding their percentages". Why each alone is not shown: Our World in Data, [on parts that overlap](https://ourworldindata.org/why-isnt-it-possible-to-sum-up-the-deaths-from-different-risk-factors), "they cannot be added up". Why the total is in days: Chen and Rao, [on double discounts](https://www.sciencedaily.com/releases/2007/05/070515110951.htm), people add two percents that do not add. Against it: what a line takes depends on where it stands, which is why the order is one and in sight.
- **A choice for the whole app, in settings.** Microsoft, [Guidelines for app settings](https://learn.microsoft.com/en-us/windows/apps/design/app-settings/guidelines-for-app-settings): options that "don't require frequent readjustment, like choosing between Celsius or Fahrenheit". Apple Watch lets the [metric of a stock](https://support.apple.com/guide/watch/apd9e1532a14) be chosen. Against it: Apple, "Minimize the number of settings you offer."
- **Any way of typing, and its reading under the field.** Drupal, [Freeform Date](https://www.drupal.org/node/3631364): the reading "appears under the field as you type, announced to screen readers", and "The preview and the save use the same code". Figma's [size fields](https://help.figma.com/hc/en-us/articles/360039956914) take equations; WooCommerce's [bulk prices](https://github.com/woocommerce/woocommerce/blob/trunk/plugins/woocommerce/includes/admin/class-wc-admin-assets.php) ask for "a value (fixed or %)". The keyboard: MDN, [inputmode](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Global_attributes/inputmode).
- **The minus and the words.** Deque, [Negative numbers](https://www.deque.com/blog/ensuring-negative-numbers-are-available-for-everyone/): the minus character "will provide the most robust support across most screen readers and formats". [ARIA 1.2](https://www.w3.org/TR/wai-aria-1.2/) forbids a name on a generic element; WCAG 2.2, [2.5.3](https://www.w3.org/WAI/WCAG22/Understanding/label-in-name.html), wants what is seen in a control's name.
- **Where the moved thing is shown.** Gmail keeps the view and recaps with [a bar](https://support.google.com/mail/answer/7046); Atlassian, [Drag and drop design](https://atlassian.design/components/pragmatic-drag-and-drop/design-guidelines): what moved stays visible.
- **Closing a form.** Primer, [Delete](https://primer.style/product/scenario-patterns/delete): "An undo protects someone who makes a mistake without interrupting someone who doesn't." Linear keeps [a temporary draft](https://linear.app/docs/creating-issues).
- **When a field is checked.** GOV.UK, [Validation](https://design-system.service.gov.uk/patterns/validation/): on submit, never on leaving a field. **Steppers:** Nielsen Norman Group, [Input steppers](https://www.nngroup.com/articles/input-steppers/).

## Not decided here

The library's place in settings (it has none, it stays on Home: [*Sign-in and settings*](../sign-in-and-settings/README.md), *Settings: the pages*). Import, photos and suggested intervals; the scanner of the phone app and of the search box, and the other native variants (#20).
