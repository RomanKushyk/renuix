# Sign-in and settings: getting in, the first home, and what is the person's own

How a person gets into the app and what they set there: signing in with Google, with an emailed code or with a passkey, creating the first home, being offered a passkey, and settings with the home, the language and theme, the account and the data. Colours are in [*Brand*](../brand/README.md); type, spacing, radius, icons and motion in [*Foundations*](../foundations/README.md); the button, the field, the sheet and the words of a change that failed in [*Shared parts*](../shared-parts/README.md); the shells and Home in [*Navigation and Home*](../navigation-and-home/README.md); the empty cards in [*Supplies and rooms*](../supplies-and-rooms/README.md); the forms of a room and an item in [*Forms and organising*](../forms-and-organising/README.md).

## Renders

![The first minutes at 360: sign in, the code, the home, the empty home, the first room, the room is in, the first item, the item is in](renders/first-minutes.png)
![Signing in at 360: at rest, sending the code, checking the passkey, back from Google, a browser without passkeys, the field's errors](renders/sign-in.png)
![Refused on sign-in](renders/sign-in-refused.png)
![The code: just opened, half typed, sent, after 30 seconds, a new one, wrong, past its time, too many attempts, the server, a new one being sent, not sent](renders/code.png)
![The first home: filled in, the currencies, typed, being created, no name, the server](renders/first-home.png)
![The passkey, offered once](renders/passkey.png)
![Settings: the list, the home, language and theme, the data](renders/settings.png)
![Settings: the account, in every state](renders/account.png)
![768, light](renders/768-light.png)
![1440, light](renders/1440-light.png)
![360, dark](renders/phone-dark.png)
![768, dark](renders/768-dark.png)
![1440, dark](renders/1440-dark.png)
![In English](renders/english.png)
![Text at 200%, 360 wide](renders/text-200.png)

## Signed

Sizes are px on the web and dp or pt on a phone. Words are given in Ukrainian and in English.

### The surface outside the shell

Signing in, the code, the first home and the offer of a passkey stand outside the shell: no tabs, no sidebar.

- **Below 768** the screen is the page itself: the lockup with the plate of 28 at the top left, 48 under it the title, 4 under that a sentence in body and muted, and 24 to what follows.
- **From 768** the same column stands on a card in the middle of the window: 400 wide, padding 32, the card's edge and radius, 32 between the lockup and the title.
- **The languages** stand at the bottom in the middle, "Українська" and "English", each in its own words and marked with its own `lang`, small, 20 apart; the one in use is in ink and 600, the other muted. Each is a target of 44. A press changes the screen at once and is remembered (*Language and theme*).
- **Nothing is drawn until the session is known,** so someone who is signed in never sees this screen pass by. When it cannot be learned, the lockup and the languages stand with "Не завантажено. Сервер не відповідає." / "Not loaded. The server isn't responding." and "Спробувати ще раз" / "Try again" between them.

### The ways in

In this order: Google, "або" / "or" between two hairlines, the address with its button, the passkey.

| | Ukrainian | English |
| --- | --- | --- |
| title | Увійти в Renuix | Sign in to Renuix |
| the sentence | Уперше тут? Акаунт створиться сам. | If you're new, this creates your account. |
| Google | Увійти через Google | Sign in with Google |
| the field, `type="email"`, `autocomplete="email"` | Електронна пошта | Email |
| its button, filled | Отримати код | Get a code |
| the passkey, a text button with `user-key` | Увійти з ключем доступу | Sign in with a passkey |

- **Google's button is Google's:** 48 tall and the full width, its G of 20 in its own colours, "Google Sans" 500 at 16 / 22, in its light theme (`#ffffff`, edge `#747775`, text `#1f1f1f`) or its dark one (`#131314`, `#8e918f`, `#e3e3e3`). It is the one place in the app where a colour is not a state. Busy, the spinner takes the G's place.
- **The passkey takes the address from the same field,** since Cognito gives a challenge only for a named address. Pressed with the field empty, it asks for the address as "Отримати код" does.
- **A browser that cannot keep a passkey is not offered one.** The button is not there, and neither is the offer or "Додати ключ доступу" in settings.
- **Back from Google** the same screen stands with Google's button busy until the answer comes, and a refusal is said on it.
- **An address not typed, or not one,** is said under the field on a press: "Введіть електронну пошту." / "Enter your email."; "Введіть адресу на зразок name@example.com." / "Enter an address like name@example.com."
- **One thing at a time:** while a button is busy the others do nothing.

### Entering the code

| | Ukrainian | English |
| --- | --- | --- |
| title | Введіть код | Enter the code |
| the sentence, the address in ink and 500 | Ми надіслали код на …. Він діє 10 хвилин. | We sent a code to …. It works for 10 minutes. |
| a link: back, with the address in the field | Інша адреса | Another address |
| the label | Код із листа, 8 цифр | Code from the email, 8 digits |
| under the boxes | Після останньої цифри вхід почнеться сам. | After the last digit you will be signed in. |
| while it is checked, with the spinner | Входимо | Signing in |
| for the first 30 seconds, the figure in the data font | Новий код можна отримати через 0:24 | You can get a new code in 0:24 |
| then a link in its place | Надіслати новий код | Send a new code |
| once sent, in ink, over the new countdown | Надіслали новий код. Попередній уже не діє. | New code sent. The previous one no longer works. |
| last | Листа немає? Перевірте теку зі спамом. | No email? Check your spam folder. |

- **Eight boxes over one field.** The boxes are drawn: 8 apart, equal, 48 tall, radius 9, the digit in head size in the data font. Over them lies one real input, focused on opening, with `autocomplete="one-time-code"` and `inputmode="numeric"`. So a paste fills them all, spaces and dashes are dropped, a browser can offer the code, and a screen reader meets one field with the label's words. The focus ring is on the box that takes the next digit.
- **The last digit sends it.** There is no button. The line under the boxes says so before anything is typed.
- **After a refusal under the boxes** the digits stay, all selected: typing replaces them, and an arrow goes to the wrong one. Full again, they are sent again. The same code can still be entered after a wrong one.
- **When the code itself was not judged** (too many attempts, the server), the boxes stay full, and the link "Спробувати ще раз" / "Try again" under the message sends them again.
- **The link for a new code** is there at once after any refusal, without the rest of the 30 seconds. Pressed, it has the spinner before it.
- **A new code that was not sent** is said over the boxes: "Новий код не надіслано. Сервер не відповідає." / "The new code was not sent. The server isn't responding.", or the words for too many attempts. What was typed stays, the code sent before can still be entered, and the link for a new one is the way to try again.

### After signing in

| Who | What opens |
| --- | --- |
| no home yet | the first home |
| a home, signed in with a code, not offered a passkey in this browser before | the offer, then the app |
| any other | the app |

The app opens on Supplies, its first tab. Someone whose session had ended, or who was asked to sign in again, comes back to the screen they left.

- **"No home yet" is only ever the server's answer.** A list of homes that did not arrive is the same "Не завантажено." with its link, and never the first home, or someone would be asked to create a second one.
- **Another person signing in** opens the app on their own home, not on the screen the first one left. Changes the first one made are never sent under the other's name.

### The first home

"Ваш дім" / "Your home", "Назву й валюту можна змінити потім у налаштуваннях." / "You can change the name and the currency later in settings.", two fields already filled in, and "Створити дім" / "Create the home", filled.

- **"Назва" / "Name"** holds "Дім" / "Home". Emptied, it says "Вкажіть назву." / "Enter a name."
- **"Валюта цін" / "Currency for prices"** holds a guess from the region of the browser's language, the likely one when it names none (`uk` is Ukraine), and the euro for a region the app does not know. It is the place field of *Forms and organising* over currencies: pressed, it becomes a search, "Знайти валюту" / "Find a currency", with the list under it. A row is the name with its sign and, at the right in the data font, small and muted, its code; the one in use is in 600 with `check`. UAH, EUR, USD and PLN come first, the rest by name. The search looks in the name and the code; nothing found is "Такої валюти немає." / "No such currency."
- **Not created** is said over the fields, which keep what they hold: "Дім не створено. Сервер не відповідає. Спробуйте ще раз." / "The home was not created. The server isn't responding. Try again." A refusal keeps the first sentence and takes its second from *Shared parts*, so a fast clock is "Дім не створено. Годинник цього пристрою поспішає. Виправте час і спробуйте ще раз." A session that has ended has its own words and link there.
- **Pressed again, it sends the same home,** the same change with the same id, so an answer that was lost never makes two. A field changed in between is sent after it, as a change of the home. The first may already be saved: then the app opens, and if that change fails, a card on top of Supplies says so under the new name, in the words of a change that failed.
- **Created while a field was being changed.** After "not created" the first try goes on by itself, and it may succeed when a field no longer holds what was sent. Then the screen stays, with the text and the focus as they were, and in the place of the error stands "Дім створено. Зміни в полях ще не збережено." / "The home was created. Your changes here are not saved yet.": the error's shape in ink, with `info` of 16 and the first sentence in 600. It is a `status`. The button becomes "Зберегти" / "Save"; it sends what differs, or nothing when the fields were put back, and opens the app. From then on only that press opens it. What then does not arrive is said on Supplies, as above; a name the app itself cannot take is said here, "Не збережено." / "Not saved." with its reason, in the place of the words. A field changed after the last press keeps the screen until the next one, also when it holds what was sent again; with nothing changed since the press, the app opens by itself. A name nobody typed follows the language until it is sent, and no longer.
- **Typed after the session ended.** What the fields hold when its link to sign in is pressed comes back with the same person, by a code or by Google, over whose trip the tab keeps it. The first try goes on by itself, so the screen then stays as it does above, with "Зберегти" / "Save". Nothing typed after the error: the app opens by itself. Another person gets the fields as at first, and nothing typed is kept once the app opens.
- **Then the app,** with the empty cards already signed: "Спершу додайте кімнату, а потім речі у неї.", the form of a room, "Додано: Кухня" with "Показати", "Додати річ", the form of an item. With no coefficients yet, that form has none.

### The offer of a passkey

Once in a browser, after a sign-in with a code, to someone who already has a home. Never after Google, which is one press already, and never when the app itself asked for the sign-in to add or delete a passkey.

"Входьте без коду" / "Sign in without a code". "Ключ доступу зберігається на цьому пристрої або у вашому менеджері паролів. Щоб увійти, вистачить відбитка, обличчя чи PIN." / "A passkey is kept on this device or in your password manager. A fingerprint, a face or a PIN is enough to sign in." Then "Додати ключ доступу" / "Add a passkey", filled, with `user-key`; "Не зараз" / "Not now", a text button; and small and muted, "Додати його можна й потім, у налаштуваннях." / "You can also add one later, in settings."

- **Either answer is for good:** the app opens, and this browser is not asked again. Nor is it when the tab is closed with no answer; until there is one, a reload of the same tab shows the offer again.
- **The browser's own window closed, or a passkey refused,** is the same line over the buttons, with no blame and no guess at why: "Ключ доступу не додано. Спробуйте ще раз." / "The passkey was not added. Try again."
- **The server not answering** is "Ключ доступу не додано. Сервер не відповідає.", and too many attempts have their words, in the same place.
- **Left open for more than an hour,** the offer answers a press with the sheet of `auth.signInAgain`, and the sign-in leads back to it.
- **A passkey this device already has** is not a failure: the app opens as if it had been added.

### Settings: the pages

The row "Налаштування" / "Settings" on Home's card opens them. There are four, each with an address of its own, so Back works and a link leads to one of them.

| Page | Icon | What its row says at the right |
| --- | --- | --- |
| Дім / Home | `house` | the home's name |
| Вигляд / Appearance | `sun-moon` | both values: "Українська, системна" / "English, system" |
| Акаунт / Account | `user-round` | |
| Дані / Data | `download` | |

- **Below 768** settings are a list on one card, rows of 48 with `chevron-right`; each opens its page. "Дім" stands over the title of the list, and "Налаштування" over the title of a page, as "Кімнати" does over a room.
- **From 768** the title stays "Налаштування" and the pages are tabs under it: words in body, 44 tall, 24 apart, on a hairline across the page. The open one is in ink and 600 with an accent line of 2 on the hairline; the others are muted. They are links in a `nav`, the open one with `aria-current="page"`. Settings open on the first.
- **What a page holds** is at most 640 wide. No panel stands at the right, and the sidebar marks Home.
- **The coefficient library is not here:** it keeps its own row on Home's card, over Settings.

### The home

A card with "Назва" / "Name", "Адреса" / "Address" and "Валюта цін" / "Currency for prices", each label small and muted at the left, its value at the right; with no address its line is not there. Under it "Змінити дім" / "Change the home", secondary, with `pencil`, which opens the form in a sheet: the name, "Адреса (необов’язково)" / "Address (optional)", the currency with "Уже записані ціни лишаться у своїй валюті." / "Prices already written keep their own currency." under it, and "Зберегти" / "Save". Closed with typed text, it is offered back as every form is.

Save closes the form, and what became of it stands in the card under the values, as it does on any thing that was changed: "Чекає на зв’язок" / "Waiting for a connection", "Не збережено. Сервер не відповідає." / "Not saved. The server isn't responding." with "Спробувати ще раз", or a refusal, "Зміну скасовано.", with its reason.

### Language and theme

One card with two switches, "Мова" / "Language" and "Тема" / "Theme": "Українська", "English"; "Системна" / "System", "Світла" / "Light", "Темна" / "Dark".

- **They are the person's, and kept on this device.** Neither belongs to the home. Until one is pressed the app follows the browser's languages and the system's theme.
- **A press applies at once,** with no Save and nothing said: the change is its own answer.
- **The languages at the foot of the sign-in screen are the same setting.**
- **Under this card** stands since then another, how coefficients are shown: [*Forms and organising*](../forms-and-organising/README.md), *What a coefficient takes away*.

### The account

Two sections, "Електронна пошта" / "Email" and "Ключі доступу" / "Passkeys".

- **The address,** and under it "Вийти" / "Sign out", secondary, with `log-out`. It acts at once and opens the sign-in screen. Only while changes have not been sent does it ask, in a sheet: "Вийти зараз?" / "Sign out now?", "Не надіслано змін: 3. Якщо вийти зараз, їх буде втрачено." / "Changes not sent yet: 3. If you sign out now, they will be lost.", then "Вийти" / "Sign out", filled, and "Не виходити" / "Stay signed in". The changes are dropped only once the server has ended the session: when it could not, "Не вдалося вийти." stands under the button and nothing is lost.
- **A passkey's row** is its name, 500, which says where the key is kept, "Google Password Manager"; under it, small and muted, "Додано 14.10.2026" / "Added 14.10.2026" with the date in the data font; at the right `trash-2` in a target of 44, "Видалити: …" / "Delete: …". A key whose place is not known, such as one registered before the list was kept, is named "Ключ доступу" / "Passkey". Under the rows "Додати ключ доступу" / "Add a passkey", secondary, with `user-key`.
- **Delete asks once,** in the sheet of *Item card*'s question, because undo cannot bring a key back: "Видалити ключ «Google Password Manager»?" / "Delete the passkey “Google Password Manager”?", "Увійти з ним у Renuix більше не вийде. Повернути його не можна, лише додати новий." / "It will no longer sign you in to Renuix. It can't be brought back, only added anew." The last one adds "Це останній ключ: далі входитимете з кодом або через Google." / "This is the last one: you'll sign in with a code or with Google." Then "Видалити" / "Delete", filled, and "Не видаляти" / "Keep it".
- **Once deleted,** the browser is told that the key is gone, where it can be told, so that it stops offering it.
- **More than an hour after signing in,** adding and deleting begin with `auth.signInAgain`, a sheet with one button, "Увійти" / "Sign in". It leads to the sign-in screen with the address filled in, and back to this page. Looking at the list never asks for it.
- **With 20 passkeys, the most Cognito keeps,** trying again could not help, so a press on the button says "Ключів уже 20, більше не можна. Спершу видаліть зайвий." / "You have 20 passkeys, the most there can be. Delete one first."
- **A passkey this device already has** changes nothing in the list, so a muted line over the button says "На цьому пристрої вже є ключ доступу." / "This device already has a passkey."

### The data

A card: "Кімнати, речі та історія замін одним файлом JSON." / "Rooms, items and the history of replacements in one JSON file.", and "Завантажити дані" / "Download your data", secondary, with `download`. The button is busy while the file is made, and the browser saves it. If any part did not arrive no file is made.

The file holds everything the home has: the home itself, rooms and items, replacements and coefficients; the labels join them once the app reads them. The sentence names what a person would look for.

- **Its name** is "Renuix", the home's name and the day, year first, so that files of one home stand in order: `Renuix Квартира на Липовій 2026-12-30.json`. What a file's name cannot hold the browser replaces.
- **Its shape:** `app`, `formatVersion`, `exportedAt`, `home`, and three lists, `nodes` (rooms, places, devices, parts and items), `replacements` and `coefficients`. A record names another by its `id`: a node what it is in by `parentId`, a replacement its item by `consumableId`. The version is raised when a reader of the one before could no longer read the file.
- **It says what the app shows.** `spareStock` is the spares on hand, and an item's brand, name, part number and barcode are what to fit. The nodes stand in the app's order. The clock's stamps and the keys of the order are left out.
- **What was deleted is left out,** but for an item whose replacements History still shows. It is there with the places it was in, each with `deleted`, and with `removedFromSpending` where its prices are in no sum, so the sums made from the file are those of the app.
- **Changes not sent yet are in it,** as they are on the screen.

### Refusals in their place

Every key of `infra/src/auth.ts`. A refusal is the failed action of *Foundations*, an `alert`: `circle-alert` of 16, the first sentence in the error colour and 600, the rest in ink, small. On sign-in it stands over the ways in; on the code, over the boxes, but under them when it is about the code itself.

| Key | Where | Ukrainian | English |
| --- | --- | --- | --- |
| `auth.codeWrong` | under the boxes, their edges in the error colour | Код не підходить. Перевірте цифри. | That code doesn't match. Check the digits. |
| `auth.codeExpired` | the same | Цей код уже не діє. Отримайте новий. | That code no longer works. Get a new one. |
| `auth.passkeyRefused` | signing in | Не вдалося увійти з ключем доступу. Отримайте код на пошту. | Couldn't sign in with a passkey. Get a code by email. |
| `auth.passkeyRefused` | adding one: the offer, the account | Ключ доступу не додано. Спробуйте ще раз. | The passkey was not added. Try again. |
| `auth.googleRefused` | signing in | Не вдалося увійти через Google. Спробуйте ще раз або отримайте код. | Couldn't sign in with Google. Try again or get a code. |
| `auth.emailUnverified` | signing in | Google не підтвердив цю адресу. Отримайте на неї код. | Google hasn't verified this address. Get a code sent to it. |
| `auth.passkeyUnknown` | deleting one: the account | nothing is said: the key is already gone, and the list is read again | |
| `auth.signInAgain` | the account and the offer, a sheet | Щоб додати ключ доступу, увійдіть ще раз. · Щоб видалити ключ доступу, увійдіть ще раз. | Sign in again to add a passkey. · Sign in again to delete a passkey. |
| `auth.sessionExpired` | any screen | the words and the link of *Shared parts* | |
| `auth.tooManyAttempts`, and the gateway's 429 with no key | the step in hand | Забагато спроб. Зачекайте трохи і спробуйте ще раз. | Too many attempts. Wait a little and try again. |
| `auth.codesUsedUp` | the step in hand | Сьогодні кодів більше не надсилаємо. Увійдіть через Google чи з ключем доступу або спробуйте завтра. | No more codes can be sent today. Sign in with Google or a passkey, or try tomorrow. |
| `auth.unavailable`, or no answer at all | signing in, the code | Не вдалося увійти. Сервер не відповідає. (on the first screen also: Спробуйте ще раз.) | Couldn't sign in. The server isn't responding. (Try again.) |
| `auth.unavailable`, or no answer at all | the offer, the account | Ключ доступу не додано. · Ключ не видалено. · Не вдалося вийти. Then: Сервер не відповідає. | The passkey was not added. · The passkey was not deleted. · Couldn't sign out. Then: The server isn't responding. |
| `auth.requestInvalid` | the step in hand | У застосунку сталася помилка. Оновіть його і спробуйте ще раз. | Something went wrong in the app. Update it and try again. |

- **Nothing here says whether an address has an account.** Every address is told "Ми надіслали код на …", because every one is sent a code, but for a new one once the day's new accounts are used up (*Auth*), which is told the same. A passkey that failed and an account that has none get the same words, and so does a window that was closed. An address with no account gets them too: at once, or after the browser's window has opened for a key that does not exist.
- **What each window's closing means is not guessed at:** the browser gives one error for several causes.

### States

| State | Sign-in and the code | The first home | The home | The account | The data |
| --- | --- | --- | --- | --- | --- |
| nothing yet | the fields empty | filled with guesses | no address: no line for it | "Ключів ще немає. З ключем доступу вистачить відбитка, обличчя чи PIN." / "No passkeys yet. With one, a fingerprint, a face or a PIN is enough." | the file has the home alone |
| loading | the button pressed is busy; on the code, "Входимо" | the button is busy | three lines as shapes | two rows as shapes, the button already there | the button is busy |
| did not arrive | the session or the homes: "Не завантажено." in the place of the screen | | "Не завантажено. Сервер не відповідає." with the link "Спробувати ще раз", in the card | the same, in the card of the passkeys | "Файл не створено. Сервер не відповідає." / "The file was not made. The server isn't responding.", under the button |
| not done | the table above | "Дім не створено."; stored later with a field changed, "Дім створено. Зміни в полях ще не збережено." | "Не збережено." in the card, under the values | the table above | |
| offline | as when the server does not answer | the same | what was read stays; a saved change waits, in the card | the address stays, the rest as when the server does not answer | as when the server does not answer |

Language and theme have none of these: nothing is sent.

### Motion

*Foundations*' table, with nothing added.

- **From one screen to the next** outside the shell, below 768 what is under the lockup slides and fades as a screen does; the lockup and the languages stay. From 768 the card stays and what is in it fades as a part does; its height changes at a sheet's times.
- **From one settings page to another,** below 768 as a screen; from 768 the page under the tabs fades as a part does, and so does the line under a tab: it does not slide.
- **A digit** appears at once. So does a refusal's place; its words fade in.

### Reduced motion and text at 200%

*Foundations*' rules hold: with reduced motion each screen fades in place. At 200% the page scrolls with the languages after its content, Google's label takes two lines beside its G, the eight boxes stay on one line, a value in the list of settings drops under its name, and a switch takes a line for what does not fit. The lockup does not grow.

## Rejected

**What stands first**
- *The address first, Google under it:* until SES is granted it leads most people to a code that is not sent to them.
- *Three equal buttons:* a press more for a code or a passkey.
- *The address alone, then how:* the most steps of the four.

**The surface**
- *The column with no card:* at 1440 it floats in empty ground.
- *Two halves with the mark on one:* half the window says only the name, and in dark it is the brightest field in the app.

**The code**
- *One field and a button:* a press after the last digit. *The same, sending itself:* nothing shows how many digits are left.

**The first home**
- *Nothing asked:* a browser set to English of the United States guesses dollars, and the mistake is met at the first price.
- *The currency at the first price:* a question in the middle of writing one down.

**When a passkey is offered**
- *A card on Home:* most presses come after the hour, so it begins with signing in again. *In settings only:* few would find it.

**Settings**
- *Sections on one page:* the data under the fold on a phone. *Rows that open sheets:* a sheet for one switch.
- *The tabs as the switch of Supplies:* the same look as the switches under it, for something else. *A list at the left:* two lists of one look side by side, and 292 left for the page at 768.
- *Language and theme apart:* two pages with one switch each.

**Passkeys in settings**
- *The button alone:* a lost phone's key can be neither seen nor taken away. *The list only after signing in again:* a sign-in nearly every time, to look.

## Settled by research

- **Google, a divider, the address, the passkey as text.** Clerk, [SignInStart](https://github.com/clerk/javascript/blob/main/packages/ui/src/components/SignIn/SignInStart.tsx). Google, [Passkeys user journeys](https://developers.google.com/identity/passkeys/ux/user-journeys): "Prioritize the options and present the most useful for your user base."
- **Google's button.** Google, [Branding guidelines](https://developers.google.com/identity/branding-guidelines): its colours and font, no "monochrome versions" of the G, and it is shown "at least as prominently as other third-party sign-in options".
- **One field under the boxes.** WCAG 2.2, [3.3.8](https://www.w3.org/WAI/WCAG22/Understanding/accessible-authentication-minimum.html), fails a code split into separate fields that a paste cannot fill. GOV.UK, [Confirm a phone number](https://design-system.service.gov.uk/patterns/confirm-a-phone-number/): "Allow additional spaces, hyphens and dashes." The boxes, sending when full and the 30 seconds are Clerk's ([CodeControl](https://github.com/clerk/javascript/blob/main/packages/ui/src/elements/CodeControl.tsx), [TimerButton](https://github.com/clerk/javascript/blob/main/packages/ui/src/elements/TimerButton.tsx)). **Said beforehand:** WCAG 2.2, [3.2.2](https://www.w3.org/WAI/WCAG22/Understanding/on-input.html).
- **No word on whether an account exists.** OWASP, [Authentication Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html).
- **When a passkey is offered, listed and deleted.** Google, the same page: "during sign-in, in security settings, after account recovery, and after reauthorization". web.dev, [Passkey management](https://web.dev/articles/passkey-management): a list "with key details", Delete, and a word about the last one; [Passkey registration](https://web.dev/articles/passkey-registration): `InvalidStateError` is not an error to show. Chrome, [Signal API](https://developer.chrome.com/docs/identity/webauthn-signal-api). The hour and the limit of keys are Cognito's ([ListWebAuthnCredentials](https://docs.aws.amazon.com/cognito-user-identity-pools/latest/APIReference/API_ListWebAuthnCredentials.html), [Quotas](https://docs.aws.amazon.com/cognito/latest/developerguide/quotas.html)).
- **"Ключ доступу"** is what Google and Microsoft write. Apple writes "ключ допуску".
- **The first home, guessed and shown.** Home Assistant, [onboarding](https://github.com/home-assistant/frontend/blob/dev/src/onboarding/onboarding-core-config.ts), asks for the country with a guess and takes the currency from it. GOV.UK, [Question pages](https://design-system.service.gov.uk/patterns/question-pages/): "only ask users for information you really need".
- **Pages in settings.** Actual, [SettingsNav](https://github.com/actualbudget/actual/blob/master/packages/desktop-client/src/components/settings/SettingsNav.tsx): rows on a phone, the pages in sight on a wide window, 640 for what they hold. **The tabs:** Primer, [UnderlineNav](https://primer.style/product/components/underline-nav/guidelines/): "used to display navigation in a horizontal tabbed format".
- **Whose the language is.** Notion, [Change your language](https://www.notion.com/help/change-your-language): the person's, and on a phone it follows the system. No product looked at gives it to the household alone. **Languages in their own words:** W3C, [Links to other-language pages](https://www.w3.org/International/questions/qa-link-lang).
- **At once, or with Save.** Primer, [Saving](https://primer.style/product/ui-patterns/saving/): "never mix save patterns in a single form".
- **Asking only when something is lost.** Nielsen Norman Group, [Confirmation dialogs](https://www.nngroup.com/articles/confirmation-dialog/).

## Not decided here

Whether Google's review accepts a button with our radius: its page supplies rectangles and pills and does not say. The label Google itself puts on a Ukrainian button. The route that reads labels (#58, with the NFC tags that carry them): until it exists the file is not yet all the data R-PLAT-6 asks for. The sign-in email, Sign in with Apple, deleting the account, and the native variants, where language and theme follow the phone (#20). A second home, and who is in one. Export as CSV.
