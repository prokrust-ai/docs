
import assert from 'node:assert/strict';
import test from 'node:test';
import {checkPublicBundle, publicProjection} from './rpc-reference.mjs';

const message = {name:'public.Record', fields:[{name:'next', type:'public.Record'}]};
const service = {name:'public.Catalog', methods:[{name:'Get', input:message.name, output:message.name}]};
function bundle() {
  const types = new Map([[message.name, message]]);
  const {sha256} = publicProjection([service], types);
  return {formatVersion:1, sources:[{module:'test', services:[service.name], sha256}], services:[service], types:[message]};
}

test('recursive types are included once', () => checkPublicBundle(bundle()));
test('a type unreachable from every published method is rejected', () => {
  const data = bundle();
  data.types.push({name:'internal.Record', fields:[]});
  assert.throws(() => checkPublicBundle(data), /Unreferenced/);
});
test('editing a field explanation without refreshing the source fails verification', () => {
  const data = structuredClone(bundle());
  data.types[0].fields[0].description = 'New description';
  assert.throws(() => checkPublicBundle(data), /digest differs/);
});

import {extractComments} from './rpc-comments.mjs';

function block(label, body) {
  return ['**' + label + '**', '', '```json', JSON.stringify(body, null, 2), '```'].join('\n');
}

test('Markdown and earlier published comments give identical request and response data', () => {
  const request = {expected: {name: 'fixture', counter: '9007199254740993'}};
  const response = {usable: true, hints: ['next', 'retry']};
  const markdown = ['Check the runtime.', block('Request', request), block('Response', response)].join('\n\n');
  const legacy = ['Check the runtime.', '@request ' + JSON.stringify(request), '@response ' + JSON.stringify(response)].join('\n');
  assert.deepEqual(extractComments(markdown), extractComments(legacy));
  assert.deepEqual(extractComments(markdown), {description: 'Check the runtime.', tags: {request, response}});
});

test('audience, examples and Connect guidance stay out of the description', () => {
  for (const audience of ['Installation', 'Provider', 'Licensing', 'Private']) {
    assert.deepEqual(extractComments('Service.\n\n**Audience** ' + audience), {
      description: 'Service.', tags: {audience: audience.toLowerCase()},
    });
  }
  assert.deepEqual(extractComments('Count.\n\n**Example** `"42"`').tags, {example: '42'});
  assert.deepEqual(extractComments('Count.\n\n**Example** `0`').tags, {example: 0});
  assert.deepEqual(extractComments('Read.\n\n**Errors**\n\n- `not_found` Check the name.\n- `unauthenticated` Sign in.').tags,
    {errors: {not_found: 'Check the name.', unauthenticated: 'Sign in.'}});
  const error = {code: 'unimplemented', message: 'Use the provider catalog.'};
  assert.deepEqual(extractComments(block('Unimplemented error', error)).tags, {unimplemented: true, error});
});

test('malformed or ambiguous sections fail the import', () => {
  for (const bad of [
    '**Audience** Unknown', '**Audience** Private\n@audience installation',
    '**Request**\n\n{}', '**Request**\n\n```json\n{}', '**Response**\n\n```json\n{\n```',
    block('Response', []), block('Request', {}) + '\n@request {}',
    '**Errors**\n\n- `not_found` First.\n- `not_found` Second.', '**Example** 123',
  ]) assert.throws(() => extractComments(bad));
});
