import { LANGUAGES } from '../i18n/messages';
import { useLanguage, useT } from '../i18n/use-t';
import { Choices } from '../parts/choices';
import { language, theme, useChosen } from '../preferences';

const THEMES = ['system', 'light', 'dark'] as const;

/** The person's own, kept on this device: a press applies at once [Sign-in and settings]. */
export function Appearance() {
  const words = useT().settings;
  return (
    <div className="flex flex-col gap-16 rounded-card border border-hairline bg-card p-16">
      <Choices
        form
        labelled
        name={words.language}
        value={useLanguage()}
        onChange={language.choose}
        options={LANGUAGES.map(({ code, name }) => ({ value: code, label: name, lang: code }))}
      />
      <Choices
        form
        labelled
        name={words.theme}
        value={useChosen(theme) ?? 'system'}
        onChange={(value) => theme.choose(value === 'system' ? null : value)}
        options={THEMES.map((value) => ({ value, label: words.themes[value] }))}
      />
    </div>
  );
}
