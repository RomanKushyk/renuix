// English is the shape: `uk` must satisfy `Dict`, so a missing or extra text does not compile.
export const en = {
  name: 'Renuix',
  specimen: {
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
  specimen: {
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
