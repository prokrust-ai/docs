import includeLanguages from '@theme-original/prism-include-languages';

// The built-in grammars leave most names in nested SDK constructors unclassified.
// Add rules after strings and comments, while delimiters are still available.
export default function include(Prism) {
  includeLanguages(Prism);
  const {languages} = Prism;
  const field = /\b[a-zA-Z_]\w*(?=\??[ \t]*:(?!:))/;
  const type = /\b(?!True\b|False\b|None\b)[A-Z]\w*[a-z]\w*\b/;
  const constant = /\b[A-Z][A-Z0-9_]+\b/;
  languages.insertBefore('python', 'keyword', {
    'field-name': field,
    'named-argument': /\b[a-z_]\w*(?=[ \t]*=(?!=))/,
    'enum-value': constant,
    'type-name': type,
    'call-name': /\b[a-z_]\w*(?=[ \t]*\()/,
  });
  languages.insertBefore('go', 'function', {
    'field-name': field,
    'type-name': /\b[A-Z]\w*\b(?![ \t]*\()/,
  });
  languages.insertBefore('typescript', 'keyword', {
    'field-name': field,
    'type-name': type,
  });
  languages.insertBefore('rust', 'keyword', {
    'field-name': field,
    'enum-value': {pattern: /(\b[A-Z]\w*::)[A-Z]\w*/, lookbehind: true},
  });
  languages.insertBefore('java', 'class-name', {
    'enum-value': constant,
    'type-name': type,
  });
}
