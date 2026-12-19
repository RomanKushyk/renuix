type Forms = Partial<Record<Intl.LDMLPluralRule, string>> & { other: string };

/** A number and its noun in the form the language asks for: 1 день, 2 дні, 5 днів, 21 день. */
function counted(language: string, forms: Forms) {
  const rules = new Intl.PluralRules(language);
  const digits = new Intl.NumberFormat(language);
  return (n: number) => `${digits.format(n)} ${forms[rules.select(n)] ?? forms.other}`;
}
const enDays = counted('en', { one: 'day', other: 'days' });
const enLevels = counted('en', { one: 'level', other: 'levels' });
const ukDays = counted('uk', { one: 'день', few: 'дні', many: 'днів', other: 'дня' });
const ukLevels = counted('uk', { one: 'рівень', few: 'рівні', many: 'рівнів', other: 'рівня' });

// English is the shape: `uk` must satisfy `Dict`, so a missing or extra text does not compile.
export const en = {
  name: 'Renuix',
  wear: {
    name: 'Wear',
    status: { noData: 'No data', ok: 'OK', dueSoon: 'Due soon', overdue: 'Overdue' },
    due: (date: string) => `Due ${date}`,
    setDate: 'Set the replacement date',
    overdueBy: (days: number) => `Overdue by ${enDays(days)}`,
    worn: (percent: string, due: string) => `${percent} worn, due ${due}`,
    wornOver: (percent: string, days: number) => `${percent} worn, overdue by ${enDays(days)}`,
  },
  path: { name: 'Path', all: (levels: number) => `All ${enLevels(levels)}` },
  history: { replaced: 'Replaced' },
  specimen: {
    states: {
      rest: 'At rest',
      hover: 'Hover',
      pressed: 'Pressed',
      focus: 'Focus',
      busy: 'Busy',
      invalid: 'Error',
      readOnly: 'While saving',
      open: 'Open in the panel',
      zero: 'Zero',
      fits: 'Fits on one line',
      deep: 'Does not fit',
    },
    button: 'Button',
    replaced: 'Replaced',
    cancel: 'Cancel',
    delete: 'Delete',
    close: 'Close',
    link: 'Link',
    allHistory: 'All history',
    fieldOnCard: 'Field on a card or a sheet',
    fieldOnPage: 'Field on the page',
    fieldValue: 'Bag',
    enterName: 'Enter a name',
    wear: 'Wear and status',
    row: 'Item row',
    list: 'List',
    item: 'Wear in an item',
    noData: 'When was this part last replaced? Its wear is counted from that date.',
    setDate: 'Set the date',
    step: 'Path',
    counter: 'Counter',
    in30Days: 'In 30 days',
    historyRow: 'History row',
    historyTab: 'In the History tab',
    note: 'The old one was almost black',
    people: { olia: 'Olia', taras: 'Taras' },
    items: {
      battery: 'Smoke detector battery',
      osmosis: 'Osmosis cartridge, stage 1',
      bag: 'Vacuum bag',
      air: 'Fine filter of the supply ventilation',
      humidifier: 'Humidifier filter',
    },
    places: {
      battery: ['Hallway', 'Smoke detector'],
      osmosis: ['Kitchen', 'Water filter'],
      bag: ['Pantry', 'Vacuum cleaner'],
      air: [
        "Children's bedroom",
        'Built-in closet',
        'Top shelf',
        'Air purifier',
        'Filter cassette',
      ],
      humidifier: ['Bedroom', 'Humidifier'],
    },
    palette: 'Palette',
    colours: {
      page: 'Page',
      card: 'Card',
      panel: 'Panel',
      hairline: 'Hairline, track',
      ink: 'Ink',
      muted: 'Muted, OK label',
      accent: 'Accent',
      onAccent: 'On accent',
      okBar: 'OK bar',
      dueSoon: 'Due soon',
      overdue: 'Overdue',
      success: 'Success',
      error: 'Error',
      edge: 'Edge',
      floating: 'Floating',
      scrim: 'Scrim',
    },
    type: 'Type: below 768, then 768 and wider',
    roles: {
      title: 'Supplies',
      head: 'Replace the cartridge',
      row: 'HEPA filter',
      body: 'By urgency',
      label: 'No spare',
    },
    path: ['Kitchen', 'Cooker hood'],
    data: '14.03.2027 · 1 pc · 480 ₴',
  },
};

export type Dict = typeof en;

export const uk: Dict = {
  name: 'Renuix',
  wear: {
    name: 'Знос',
    status: { noData: 'Немає даних', ok: 'У нормі', dueSoon: 'Скоро', overdue: 'Прострочено' },
    due: (date) => `До ${date}`,
    setDate: 'Вкажіть дату заміни',
    overdueBy: (days) => `Прострочено на ${ukDays(days)}`,
    worn: (percent, due) => `${percent} зношено, до ${due}`,
    wornOver: (percent, days) => `${percent} зношено, прострочено на ${ukDays(days)}`,
  },
  path: { name: 'Шлях', all: (levels) => `Усі ${ukLevels(levels)}` },
  history: { replaced: 'Замінено' },
  specimen: {
    states: {
      rest: 'Спокій',
      hover: 'Курсор',
      pressed: 'Натиснуто',
      focus: 'Фокус',
      busy: 'Зайнято',
      invalid: 'Помилка',
      readOnly: 'Поки зберігається',
      open: 'Відкрито в панелі',
      zero: 'Нуль',
      fits: 'Уміщається в рядок',
      deep: 'Не вміщається',
    },
    button: 'Кнопка',
    replaced: 'Замінено',
    cancel: 'Скасувати',
    delete: 'Видалити',
    close: 'Закрити',
    link: 'Посилання',
    allHistory: 'Уся історія',
    fieldOnCard: 'Поле на картці або аркуші',
    fieldOnPage: 'Поле на сторінці',
    fieldValue: 'Мішок',
    enterName: 'Вкажіть назву',
    wear: 'Знос і стан',
    row: 'Рядок речі',
    list: 'Список',
    item: 'Знос у речі',
    noData: 'Коли цю частину міняли востаннє? Від цієї дати рахується знос.',
    setDate: 'Вказати дату',
    step: 'Шлях',
    counter: 'Лічильник',
    in30Days: 'За 30 днів',
    historyRow: 'Рядок історії',
    historyTab: 'У вкладці «Історія»',
    note: 'Старий був майже чорний',
    people: { olia: 'Оля', taras: 'Тарас' },
    items: {
      battery: 'Батарейка датчика диму',
      osmosis: 'Картридж осмосу, ступінь 1',
      bag: 'Мішок пилососа',
      air: 'Фільтр тонкого очищення припливної вентиляції',
      humidifier: 'Фільтр зволожувача',
    },
    places: {
      battery: ['Коридор', 'Датчик диму'],
      osmosis: ['Кухня', 'Фільтр води'],
      bag: ['Комора', 'Пилосос'],
      air: [
        'Дитяча спальня',
        'Вбудована шафа',
        'Верхня полиця',
        'Очищувач повітря',
        'Касета фільтрів',
      ],
      humidifier: ['Спальня', 'Зволожувач'],
    },
    palette: 'Палітра',
    colours: {
      page: 'Сторінка',
      card: 'Картка',
      panel: 'Панель',
      hairline: 'Лінія, доріжка',
      ink: 'Чорнило',
      muted: 'Приглушений, підпис «У нормі»',
      accent: 'Акцент',
      onAccent: 'На акценті',
      okBar: 'Смуга «У нормі»',
      dueSoon: 'Скоро',
      overdue: 'Прострочено',
      success: 'Успіх',
      error: 'Помилка',
      edge: 'Край',
      floating: 'Плаваюча поверхня',
      scrim: 'Затемнення',
    },
    type: 'Шрифт: до 768, далі від 768',
    roles: {
      title: 'Запаси',
      head: 'Замінити картридж',
      row: 'HEPA-фільтр',
      body: 'За терміновістю',
      label: 'Без запасу',
    },
    path: ['Кухня', 'Витяжка'],
    data: '14.03.2027 · 1 шт. · 480 ₴',
  },
};

export const dictionaries = { en, uk };
export type Language = keyof typeof dictionaries;

const isSupported = (code: string): code is Language => Object.hasOwn(dictionaries, code);

/** The first of the browser's languages the app speaks, `uk-UA` as `uk`, or English [Language]. */
export const languageOf = (tags: readonly string[]): Language =>
  tags.map((tag) => tag.split('-')[0]!.toLowerCase()).find(isSupported) ?? 'en';
