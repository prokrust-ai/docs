// A program wraps exactly one operation. Checking progress must never repeat a create.
export function parseExamples(source) {
  const parts = source.trim().split(/^(?:#|\/\/) --- (\w+)\s*$/m);
  const examples = {};
  for (let i = 1; i < parts.length; i += 2) {
    const name = parts[i];
    if (examples[name]) throw Error('Duplicate SDK example: ' + name);
    examples[name] = parts[i + 1].trim();
  }
  return examples;
}

function insert(source, marker, value) {
  const pattern = new RegExp('^([ \\t]*)(?:#|//) ' + marker + '$', 'm');
  return source.replace(pattern, (_, indent) =>
    value.split('\n').map(line => line && indent + line).join('\n'));
}

export function specification(examples, name, provider = 's3') {
  const spec = examples['spec_' + name.replaceAll('-', '_')];
  if (!spec) throw Error('Missing SDK spec: ' + name);
  // Both retail paths use the same columns and keys. Select the matching
  // connection and native selector when inserting each table's source.
  if (!/^[ \t]*(?:#|\/\/) SOURCE$/m.test(spec)) return spec;
  const source = examples['source_' + provider];
  if (!source) throw Error('Missing SDK table source: ' + provider);
  return insert(spec, 'SOURCE', source)
    .replaceAll('SOURCE_FILE', name.replaceAll('-', '_') + '.parquet')
    .replaceAll('SOURCE_NAME', 'uci-retail-' + provider);
}

export function program(examples, action, name, complete, provider) {
  if (!examples[action]) throw Error('Missing SDK example: ' + action);
  let snippet = examples[action];
  const create = action.startsWith('create');
  if (create) snippet = insert(snippet, 'SPEC', specification(examples, name, provider));
  if (snippet.includes('CONNECTION')) {
    const type = examples['connection_' + name.replaceAll('-', '_')];
    if (!type) throw Error('Missing connection type: ' + name);
    snippet = insert(snippet, 'CONNECTION', type);
  }
  if (snippet.includes('RESOURCE_NAME')) {
    if (!name) throw Error('Missing resource name for ' + action);
    snippet = snippet.replaceAll('RESOURCE_NAME', name);
  }
  if (!complete) return snippet;
  // Go only uses the model package for writes and connector lookups.
  const imports = create || action === 'getSourceConnection' ? examples.imports : '';
  const setup = imports ? insert(examples.setup, 'IMPORTS', imports)
    : examples.setup.replace(/^[ \t]*\/\/ IMPORTS\n/m, '');
  return insert(setup, 'ACTION', snippet);
}
