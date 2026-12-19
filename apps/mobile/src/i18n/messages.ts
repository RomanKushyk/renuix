// English is the shape: `uk` must satisfy `Dict`, so a missing or extra text does not compile.
export const en = {
  name: 'Renuix',
  specimen: {
    path: ['Closet', 'Nightstand', 'Filter', 'Cartridge'],
    roles: {
      title: 'Supplies',
      head: 'Replace the cartridge',
      row: 'HEPA filter',
      body: 'By urgency',
      small: 'Kitchen, cooker hood',
      label: 'No spare',
      kpi: 'Due soon',
      big: 'Worn',
    },
  },
};

export type Dict = typeof en;

export const uk: Dict = {
  name: 'Renuix',
  specimen: {
    path: ['Гардеробна', 'Тумба', 'Фільтр', 'Картридж'],
    roles: {
      title: 'Запаси',
      head: 'Замінити картридж',
      row: 'HEPA-фільтр',
      body: 'За терміновістю',
      small: 'Кухня, витяжка',
      label: 'Без запасу',
      kpi: 'Скоро замінити',
      big: 'Зношено',
    },
  },
};

const dictionaries = { en, uk };
type Language = keyof typeof dictionaries;

const isSupported = (code: string | null): code is Language =>
  code !== null && Object.hasOwn(dictionaries, code);

/** The first of the device's languages the app speaks, or English [Language]. */
export const languageOf = (locales: readonly { languageCode: string | null }[]): Language =>
  locales.map(({ languageCode }) => languageCode).find(isSupported) ?? 'en';

export const dictionaryOf = (locales: readonly { languageCode: string | null }[]): Dict =>
  dictionaries[languageOf(locales)];
