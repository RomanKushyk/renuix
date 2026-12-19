// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

// eslint.config.test.ts shows each selector what it must refuse: a dead one still parses green.
const refuse = (message, selectors) => selectors.map((selector) => ({ selector, message }));

// What a value may stand in and still be the one drawn: a condition's outcome, a sum, a cast.
const AROUND =
  ':matches(ConditionalExpression, LogicalExpression, BinaryExpression[operator="+"], TSAsExpression)';

/** The value under its parent, itself or up to two such steps down. */
const under = (parent, value) => [
  `${parent} > ${value}`,
  `${parent} > ${AROUND} > ${value}`,
  `${parent} > ${AROUND} > ${AROUND} > ${value}`,
];

/** A property by its name, quoted or not. */
const property = (name) => `Property:matches([key.name=${name}], [key.value=${name}])`;

/** An attribute's value, as a string or in braces. */
const underAttribute = (name, value) => [
  `JSXAttribute[name.name=${name}] > ${value}`,
  ...under(`JSXAttribute[name.name=${name}] > JSXExpressionContainer`, value),
];

const COLOUR = '/#[0-9a-f]{3,8}\\b|\\b(rgb|hsl)a?\\(/i';
const COLOURED = '/color$|^(fill|stroke)$/i';
const NAMED_COLOUR = 'Literal[value=/^(?!(transparent|none|currentColor)$)[a-z]+$/i]';
const colours = refuse('A colour comes from @renuix/theme [Brand].', [
  `Literal[value=${COLOUR}]`,
  `TemplateElement[value.raw=${COLOUR}]`,
  ...under(property(COLOURED), NAMED_COLOUR),
  ...underAttribute(COLOURED, NAMED_COLOUR),
  ...under(property('/shadow$/i'), 'Literal[value=/^(?!none$).*[a-z]{3}/i]'),
]);

const WORDS = '/\\p{L}/u';
const TEXT = `:matches(Literal[value=${WORDS}], TemplateLiteral:has(> TemplateElement[value.raw=${WORDS}]))`;
const SPOKEN = '/^(accessibility(Label|Hint)|aria-label|alt|placeholder|title|label)$/';
const OPTION =
  '/^(title|headerTitle|headerBackTitle|tabBarLabel|accessibility(Label|Hint)|placeholder|text)$/';
const texts = refuse('A text lives in src/i18n, in both languages [Language].', [
  `JSXText[value=${WORDS}]`,
  ...under(':matches(JSXElement, JSXFragment) > JSXExpressionContainer', TEXT),
  ...underAttribute(SPOKEN, TEXT),
  ...under(property(OPTION), TEXT),
  ...under('CallExpression[callee.object.name="Alert"]', TEXT),
  'Literal[value=/\\p{Script=Cyrillic}/u]',
  'TemplateElement[value.raw=/\\p{Script=Cyrillic}/u]',
]);

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*'],
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['**/*.test.{ts,tsx}'],
    rules: { 'no-restricted-syntax': ['error', ...colours, ...texts] },
  },
  {
    files: ['src/i18n/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: { 'no-restricted-syntax': ['error', ...colours] },
  },
]);
