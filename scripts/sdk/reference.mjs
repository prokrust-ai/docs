import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const languages = ['python', 'typescript', 'go', 'java', 'rust'];

// The published clients support titles even on sites whose saved RPC inventory
// predates the title method. Link the RPC as soon as it is in that inventory.
export function sdkIndex(input, crds, methodUrl, typeUrl, summary) {
  const calls = {
    SetResourceTitle: {purpose: 'Set the display title on the current resource version. Pass an empty string to clear it.'},
  };
  for (const service of input.services) {
    if (!service.name.startsWith('prokrust.api.') || service.audience !== 'installation') continue;
    for (const method of service.methods) {
      if (method.unimplemented) continue;
      calls[method.name] = {
        purpose: summary(method.description), url: methodUrl(service, method),
        stream: method.serverStreaming || undefined,
      };
    }
  }
  const specs = crds.filter(({kind}) => kind === 'Model' || kind.endsWith('Connection') || calls['Create' + kind]);
  const resources = Object.fromEntries(specs.map(({kind, url, purpose}) => [
    kind + 'Spec', {url: url + '#spec', purpose},
  ]));
  // Standalone providers have versioned guides outside the bundled CRD inventory.
  const standalone = ['GitHub', 'Adls', 'Databricks', 'Postgres', 'Redshift', 'Snowflake'];
  for (const provider of standalone) {
    const base = '/reference/connectors/' + provider.toLowerCase() + '/' + (provider === 'GitHub' ? '' : '1.0.0/');
    resources[provider + 'ConnectionSpec'] = {url: base + '#connection-fields', purpose: 'Configure source access and authentication.'};
    resources[provider + 'Selector'] = {url: base + '#table-selector', purpose: 'Select a source for the table.'};
  }
  const guidance = fieldGuidance(specs, summary);
  for (const language of languages) {
    const path = new URL('../../contracts/sdk/' + language + '.json', import.meta.url);
    const {methods, types} = JSON.parse(readFileSync(path, 'utf8'));
    const signatures = new Set();
    for (const entry of methods) {
      assert.ok(entry.name && entry.signature && (entry.rpc || entry.description), language + ': incomplete method');
      if (language === 'python') assert.ok(entry.asyncSignature, entry.name);
      const key = entry.name + '\n' + entry.signature;
      assert.ok(!signatures.has(key), 'Duplicate: ' + key);
      signatures.add(key);
    }
    assert.deepEqual(new Set(methods.map(m => m.rpc).filter(Boolean)), new Set(Object.keys(calls)),
      language + ': check SDK coverage against the installation API');
    const names = new Set(types.map(t => t.name));
    assert.equal(names.size, types.length, language + ': duplicate type');
    assert.ok(types.every(t => t.name && t.definition), language + ': incomplete declaration');
    // Match only exact field paths. Never guess the expansion of a shortened type name.
    for (const name of names) {
      const local = name.replace(/^model\./, '');
      const key = local.replace('Spec.', '').replaceAll('.', '').toLowerCase();
      if (guidance.has(key)) resources[local] = guidance.get(key);
    }
    for (const provider of standalone) {
      for (const type of [provider + 'ConnectionSpec', provider + 'Selector']) {
        assert.ok(names.has(type) || names.has('model.' + type), language + ': missing ' + type);
      }
    }
    for (const {kind} of specs) {
      const spec = kind + 'Spec';
      assert.ok(names.has(spec) || names.has('model.' + spec), language + ': missing ' + spec);
    }
  }
  const protocol = Object.fromEntries(input.types.filter(t => t.name.startsWith('prokrust.api.'))
    .map(t => [t.name.split('.').at(-1), typeUrl(t.name)]));
  return {calls, protocol, resources};
}

function fieldGuidance(specs, summary) {
  const file = new URL('../../contracts/resource-reference.json', import.meta.url);
  const {resources} = JSON.parse(readFileSync(file, 'utf8'));
  const fields = new Map();
  for (const {kind, url} of specs) {
    const resource = resources.find(r => r.kind === kind && url === '/reference/kubernetes/' + r.apiVersion + '/' + kind.toLowerCase() + '/');
    assert.ok(resource, 'Missing field descriptions for ' + url);
    for (const [pointer, text] of Object.entries(resource.descriptions)) {
      if (!pointer.startsWith('/properties/spec/properties/')) continue;
      const parts = pointer.split('/properties/').slice(2);
      if (parts.some(field => field.includes('/'))) continue;
      const key = (kind + parts.join('')).toLowerCase();
      const anchor = '#field-spec-' + parts.join('-').toLowerCase();
      fields.set(key, {url: url + anchor, purpose: summary(text)});
    }
  }
  return fields;
}
