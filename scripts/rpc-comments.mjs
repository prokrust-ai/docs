const audiences = new Set(['installation', 'provider', 'licensing', 'private']);

// Buf gives us leading comments without the // prefix. Keep the prose separate
// from examples so the site can put each example beside its field descriptions.
export function extractComments(raw) {
  const lines = (raw ?? '').split('\n').map(line => line.trim());
  const tags = {};
  const prose = [];
  function add(key, value) {
    if (Object.hasOwn(tags, key)) throw Error('Duplicate RPC section: ' + key);
    if (key === 'audience' && !audiences.has(value)) throw Error('Unknown RPC audience: ' + value);
    tags[key] = value;
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // Existing release tags and the private license module still use directives.
    if (line.startsWith('@')) {
      const match = line.match(/^@(request|response|unimplemented|error|errors|example|audience)(?:\s+(.*))?$/);
      if (!match) throw Error('Invalid RPC directive: ' + line);
      const [, key, data] = match;
      if (key === 'unimplemented' && !data) add(key, true);
      else add(key, key === 'audience' ? data : JSON.parse(data));
      continue;
    }
    const audience = line.match(/^\*\*Audience\*\* (\w+)$/);
    const example = line.match(/^\*\*Example\*\* `(.+)`$/);
    const block = line.match(/^\*\*(Request|Response|Error|Unimplemented error)\*\*$/);
    if (audience) {
      add('audience', audience[1].toLowerCase());
    } else if (example) {
      add('example', JSON.parse(example[1]));
    } else if (block) {
      if (lines[i + 1] === '') i++;
      if (lines[++i] !== '```json') throw Error('Expected a JSON fence after ' + line);
      const end = lines.indexOf('```', i + 1);
      if (end < 0) throw Error('Unclosed JSON fence after ' + line);
      const value = JSON.parse(lines.slice(i + 1, end).join('\n'));
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Expected an object for ' + line);
      const retired = block[1] === 'Unimplemented error';
      if (retired) add('unimplemented', true);
      add(retired ? 'error' : block[1].toLowerCase(), value);
      i = end;
    } else if (line === '**Errors**') {
      const errors = {};
      if (lines[i + 1] === '') i++;
      while (lines[i + 1]) {
        const item = lines[++i].match(/^- `([a-z_]+)` (.+)$/);
        if (!item || Object.hasOwn(errors, item[1])) throw Error('Invalid RPC error guidance: ' + lines[i]);
        errors[item[1]] = item[2];
      }
      if (!Object.keys(errors).length) throw Error('Expected error guidance');
      add('errors', errors);
    } else {
      if (/^\*\*(Audience|Example|Request|Response|Error|Errors|Unimplemented error)\*\*/.test(line)) {
        throw Error('Malformed RPC section: ' + line);
      }
      prose.push(line);
    }
  }
  return {description: prose.join('\n').trim(), tags};
}
