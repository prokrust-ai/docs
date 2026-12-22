import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync, readdirSync} from 'node:fs';
import Ajv from 'ajv';
import {parse, parseAllDocuments} from 'yaml';
import {chartInventory, gvk} from './resource-reference.mjs';
import {parseExamples, program, specification} from '../src/components/sdk/program.mjs';
import {connection, retailResources, retailTables, retailWorkflow} from './retail-example.mjs';

const read = (path) => readFileSync(path, 'utf8');
const [graph, query, preparation, training, prediction] = retailWorkflow;
const ajv = new Ajv({strict: false, validateFormats: false, allErrors: true});
function check(schema, object, label) {
  const valid = ajv.compile(schema);
  assert.ok(valid(object), label + ': ' + ajv.errorsText(valid.errors));
}
const resources = chartInventory('contracts/kubernetes');
function checkResource(object) {
  const id = gvk(object.apiVersion, object.kind);
  assert.ok(resources.has(id), 'Unknown served resource ' + id);
  check(resources.get(id).version.schema.openAPIV3Schema, object, object.metadata.name);
}
assert.equal(connection.kind, 'GitHubConnection');
assert.equal(connection.apiVersion, 'sources.prokrust.ai/v1beta1');
const githubSchema = file => JSON.parse(read('contracts/examples/github/' + file + '-v1.json'));
const githubConnection = githubSchema('connection');
assert.ok(!Object.hasOwn(githubConnection, 'anyOf'), 'The provider registry rejects anyOf');
assert.ok(!('host' in connection.spec) && !('credentialsSecretRef' in connection.spec));
check(githubConnection, connection.spec, 'Anonymous GitHub source');
check(githubConnection, {...connection.spec, host: 'github.com'}, 'Explicit public GitHub host');
const githubAuth = parse(read('docs/reference/connectors/github/_authenticated-source.yaml'));
check(githubConnection, {...connection.spec, ...githubAuth}, 'Authenticated GitHub source');
check(githubConnection, {...connection.spec, credentialsSecretRef: githubAuth.credentialsSecretRef}, 'Default GitHub host');
for (const host of ['retail.ghe.com', 'github.corp.example']) {
  check(githubConnection, {...connection.spec, ...githubAuth, host}, 'Enterprise source ' + host);
  assert.equal(ajv.validate(githubConnection, {...connection.spec, host}), false, host + ' requires credentials');
}
assert.equal(ajv.validate(githubConnection, {...connection.spec, ...githubAuth, host: 'https://github.corp.example'}), false);
assert.deepEqual(JSON.parse(read('static/examples/generated/retail-inputs.json')), [connection, ...retailTables]);
assert.deepEqual(parseAllDocuments(read('static/examples/generated/retail-tables.yaml')).map(doc => doc.toJS()), retailTables);
const paths = connection.spec.files.map(file => file.path);
assert.deepEqual(paths, retailTables.map(table => table.spec.source.selector.config.path));
for (const {spec: {source}} of retailTables) {
  assert.deepEqual(source.connectionRef, {apiVersion: connection.apiVersion, kind: connection.kind, name: connection.metadata.name});
  assert.equal(source.selector.schemaVersion, 'v1');
  check(githubSchema('selector'), source.selector.config, 'GitHub selector');
}
// These providers postdate the CRD chart pinned for the Kubernetes reference.
for (const [provider, apiVersion, kind] of [
  ['adls', 'azure.sources.prokrust.ai/v1beta1', 'AdlsConnection'],
  ['databricks', 'sources.prokrust.ai/v1beta1', 'DatabricksConnection'],
  ['postgres', 'sources.prokrust.ai/v1beta1', 'PostgresConnection'],
  ['redshift', 'aws.sources.prokrust.ai/v1beta1', 'RedshiftConnection'],
  ['snowflake', 'sources.prokrust.ai/v1beta1', 'SnowflakeConnection'],
]) {
  const page = read(`docs/reference/connectors/${provider}/index.mdx`);
  const schema = name => JSON.parse(read(`contracts/${provider}/1.0.1/${name}-v1.json`));
  const [resource, {source}] = [...page.matchAll(/^```yaml\n([\s\S]+?)^```$/gm)].map(([, yaml]) => parse(yaml));
  assert.equal(resource.apiVersion, apiVersion);
  assert.equal(resource.kind, kind);
  check(schema('connection'), resource.spec, kind);
  assert.deepEqual(source.connectionRef, {apiVersion, kind, name: resource.metadata.name});
  assert.equal(source.selector.schemaVersion, 'v1');
  const config = source.selector.config;
  check(schema('selector'), config, kind + ' selector');
  if (provider === 'adls') {
    assert.ok(resource.spec.files.includes(config.path));
  } else {
    assert.equal(config.kind, 'table');
    assert.ok(resource.spec.schemas.includes(config.schema));
  }
}
// Preserve checks for historical release references.
const {version, schemas} = JSON.parse(read('contracts/releases.json')).synthetic;
for (const [file, digest] of Object.entries(schemas)) {
  const raw = read('contracts/synthetic/' + version + '/' + file);
  assert.equal(createHash('sha256').update(raw).digest('hex'), digest);
}
// The provider RPC examples and the downloadable resources must select the same files.
function checkConnectionType(value, method) {
  if (!value || typeof value !== 'object') return;
  if (value.kind === connection.kind) {
    assert.equal(value.apiVersion, connection.apiVersion, method + ' uses a different connection API');
  }
  for (const child of Object.values(value)) checkConnectionType(child, method);
}
const api = JSON.parse(read('contracts/rpc-reference.json'));
for (const service of api.services) {
  for (const method of service.methods) checkConnectionType(method.examples, method.name);
}

const catalog = api.services.find(s => s.name === 'prokrust.api.v1alpha1.ProviderCatalogService');
const examples = name => catalog.methods.find(m => m.name === name).examples;
const decode = value => JSON.parse(Buffer.from(value, 'base64').toString('utf8'));
const create = examples('CreateSourceConnection');
assert.equal(create.request.name, connection.metadata.name);
assert.deepEqual(create.request.type, {apiVersion: connection.apiVersion, kind: connection.kind});
assert.deepEqual(decode(create.request.specJson), connection.spec);
assert.deepEqual(create.response.spec, connection.spec);
const {entries} = decode(examples('BrowseConnectorSources').response.responseJson);
assert.deepEqual(entries.map(({selector}) => decode(selector.canonicalJson).path), paths);
const {selector} = examples('InspectConnectorSource').request;
assert.deepEqual(decode(selector.configJson), retailTables[0].spec.source.selector.config);
assert.ok(read('docs/user/how-to/connect-a-data-source.mdx')
  .includes('https://raw.githubusercontent.com/' + connection.spec.repository + '/' + connection.spec.commit + '/'));

const methods = new Set(api.services.flatMap(service =>
  service.methods.map(method => service.name.split('.').at(-1) + '/' + method.name)));
for (const doc of retailResources) {
  // Keep the SDK schema check for the retail run alongside the installed API schema.
  if (doc === training) {
    assert.equal(gvk(doc.apiVersion, doc.kind), gvk('ml.prokrust.ai/v1beta1', 'TrainingRun'));
    check(JSON.parse(read('contracts/examples/training-run-spec.json')), doc.spec, doc.metadata.name);
    checkResource(doc);
  } else if (doc !== connection) {
    checkResource(doc);
  }
  assert.deepEqual(parse(read('static/examples/generated/' + doc.metadata.name + '.yaml')), doc);
  const {service, resource, request} = JSON.parse(read('static/examples/generated/' + doc.metadata.name + '.json'));
  for (const verb of ['Create', 'Get']) assert.ok(methods.has(service + '/' + verb + resource), verb + resource);
  assert.equal(request.name, doc.metadata.name);
  if (doc === connection) {
    assert.equal(resource, 'SourceConnection');
    assert.deepEqual(request.type, {kind: doc.kind, apiVersion: doc.apiVersion});
    assert.deepEqual(JSON.parse(Buffer.from(request.specJson, 'base64')), doc.spec);
    continue;
  }
  assert.equal(resource, doc.kind);
  assert.deepEqual(request.spec, doc.spec);
}
assert.equal(query.spec.pql, 'PREDICT LIST_DISTINCT(invoice_lines.product_id, 0, 14, days) RANK TOP 5 FOR EACH customers.id');
for (const doc of [query, preparation]) assert.equal(doc.spec.graphRef.name, graph.metadata.name);
assert.equal(training.spec.queryRef.name, query.metadata.name);
for (const doc of [training, prediction]) {
  assert.deepEqual(doc.spec.graphSnapshotSource, {kind: preparation.kind, name: preparation.metadata.name});
}
assert.deepEqual(prediction.spec.modelSource, {kind: training.kind, name: training.metadata.name});
const horizon = 14 * 86400 * 1000;
assert.equal(training.spec.anchors.step, '14d');
assert.equal(training.spec.model.relationVisibility.targetRelation, 'HistoricalOnly');
assert.equal(prediction.spec.anchorTime, '2011-11-25T00:00:00Z');
assert.ok(Date.parse(preparation.spec.coverage.completeFrom) <= Date.parse(training.spec.anchors.start));
assert.ok(Date.parse(training.spec.anchors.end) + horizon < Date.parse(prediction.spec.anchorTime));
assert.ok(Date.parse(prediction.spec.anchorTime) + horizon <= Date.parse(preparation.spec.coverage.completeThrough));

const template = parse(read('docs/user/_table-template.yaml'));
const createRequest = JSON.parse(read('static/examples/generated/create-table-template.json'));
assert.deepEqual(createRequest, {namespace: '<workspace>', name: template.metadata.name, spec: template.spec});

// Check every language offline, including tabs that are only rendered on selection.
const manifests = JSON.parse(read('static/examples/generated/sdk-manifests.json'));
// Validate the source, graph, snapshot and scoring guides against the bundled schemas.
const guideKinds = new Set(['S3Connection', 'Table', 'Graph', 'SnapshotPreparation', 'TrainingRun', 'TrainingStudy', 'PredictionRun', 'InferenceEndpoint']);
const actions = [['report', 'next-products-final'], ['preview', 'next-products-batch'], ['cleanup']];
for (const file of readdirSync('static/examples/guides').filter(name => name.endsWith('.yaml'))) {
  const doc = parse(read('static/examples/guides/' + file));
  assert.equal(doc.metadata.name + '.yaml', file);
  assert.deepEqual(manifests[doc.metadata.name], doc, file);
  if (guideKinds.has(doc.kind)) checkResource(doc);
  const kind = doc.kind.endsWith('Connection') ? 'SourceConnection' : doc.kind;
  actions.push(['create' + kind, doc.metadata.name], ['get' + kind, doc.metadata.name]);
}
// Check the documented independent model and device overrides in the guides they modify.
function settings(guide, key) {
  const source = read('docs/user/how-to/' + guide);
  const blocks = [...source.matchAll(/```yaml\n([\s\S]*?)\n```/g)].map(match => parse(match[1]));
  const matches = blocks.filter(block => block && Object.hasOwn(block, key));
  assert.equal(matches.length, 1, guide + ' must have one example for ' + key);
  return matches[0];
}
const independent = settings('tune-link-ranking.md', 'model');
assert.equal(independent.model.family, 'IndependentTemporalV2');
const eventGuide = 'predict-after-an-event.mdx';
const anchors = settings(eventGuide, 'anchors');
const context = settings(eventGuide, 'requestContext');
assert.deepEqual(context.requestContext.tables.map(t => t.alias), [anchors.anchors.event.table]);
const gpu = settings('set-model-parameters.md', 'cpuWorkers');
const run = manifests['post-order-run'];
const grid = settings('tune-link-ranking.md', 'grid');
const study = manifests['compare-width'];
const batch = manifests['next-products-batch'];
const endpoint = manifests['post-order'];
for (const budget of [{}, gpu]) {
  checkResource({...run, spec: {...run.spec, ...anchors, ...independent, ...budget}});
  const template = {...study.spec.template, ...independent, ...budget};
  checkResource({...study, spec: {...study.spec, template, ...grid}});
}
checkResource({...batch, spec: {...batch.spec, ...settings('run-batch-predictions.mdx', 'predictorResources')}});
checkResource({...endpoint, spec: {...endpoint.spec, ...context, ...settings('serve-a-model.mdx', 'resources')}});

// Follow the retail example from an S3 object to the aliases used in PQL.
const retail = manifests['uci-retail'].spec;
const source = manifests['uci-retail-s3'];
const history = manifests['retail-history'].spec;
const tables = new Map();
for (const [alias, {tableRef}] of Object.entries(retail.tables)) {
  const {spec} = manifests[tableRef.name];
  const {connectionRef, selector} = spec.source;
  assert.deepEqual(connectionRef, {name: source.metadata.name, kind: source.kind, apiVersion: source.apiVersion});
  assert.equal(selector.config.kind, 'object');
  assert.ok(selector.config.path.startsWith(source.spec.prefix));
  const columns = new Map(spec.columns.map(c => [c.name, c]));
  assert.equal(columns.size, spec.columns.length);
  assert.equal(columns.get(spec.primaryKey).semanticType, 'Id');
  assert.equal(columns.get(spec.eventTime).semanticType, 'Timestamp');
  for (const col of spec.columns) {
    if (col.feature) assert.ok(['Numerical', 'Categorical'].includes(col.semanticType), col.name);
  }
  tables.set(alias, {columns, primaryKey: spec.primaryKey});
}
for (const {source: from, destination: to} of retail.relations) {
  const key = tables.get(from.table).columns.get(from.column);
  const parent = tables.get(to.table);
  assert.equal(key.semanticType, 'Id');
  assert.equal(to.column, parent.primaryKey);
  assert.equal(key.physicalType, parent.columns.get(to.column).physicalType);
}
assert.deepEqual(new Set(Object.keys(history.tables)), new Set(tables.keys()));
assert.equal(history.graphRef.name, 'uci-retail');
assert.deepEqual(history.graphRef, manifests['next-products-14d'].spec.graphRef);
for (const name of ['next-products-live', 'next-products-batch']) {
  assert.deepEqual(manifests[name].spec.modelSource, {kind: 'TrainingRun', name: 'next-products-final'});
  assert.deepEqual(manifests[name].spec.graphSnapshotSource, manifests['next-products-final'].spec.graphSnapshotSource);
}
assert.deepEqual(manifests[connection.metadata.name], connection);
actions.push(['createSourceConnection', connection.metadata.name], ['getSourceConnection', connection.metadata.name]);
for (const table of retailTables) {
  const name = table.metadata.name;
  assert.deepEqual({...table.spec, source: undefined}, {...manifests[name].spec, source: undefined});
  actions.push(['createTable', name, 'github'], ['getTable', name, 'github']);
}
for (const file of ['example.py', 'example.mts', 'main.go', 'Example.java', 'main.rs']) {
  const examples = parseExamples(read('src/components/sdk/' + file + '.txt'));
  for (const [action, name, provider] of actions) {
    const label = [file, action, name].join(' ');
    const snippet = program(examples, action, name, false, provider);
    const full = program(examples, action, name, true, provider);
    assert.ok(full.includes('PROKRUST_TOKEN_FILE'), label);
    assert.ok(full.replace(/^[ \t]+/gm, '').includes(snippet.replace(/^[ \t]+/gm, '')), label);
    assert.doesNotMatch(full, /(?:#|\/\/) (?:ACTION|IMPORTS|SPEC|CONNECTION)|SOURCE_(?:NAME|FILE)|RESOURCE_NAME|\.json["']|undefined/, label);
    if (name) assert.ok(snippet.includes('"' + name + '"'), label);
    if (action.startsWith('create')) {
      const spec = specification(examples, name, provider);
      if (action === 'createTable') {
        const doc = provider === 'github' ? retailTables.find(t => t.metadata.name === name) : manifests[name];
        assert.ok(spec.includes(doc.spec.source.connectionRef.name), label);
        assert.ok(spec.includes(doc.spec.source.selector.config.path), label);
        assert.ok(spec.includes(provider === 'github' ? 'GitHubSelector' : 'S3Selector') || file === 'example.mts', label);
      }
      if (name === connection.metadata.name) {
        assert.ok(spec.includes(connection.spec.commit), label);
        for (const {path, sha256, bytes} of connection.spec.files) {
          assert.ok(spec.includes(path) && spec.includes(sha256) && spec.replaceAll('_', '').includes(String(bytes)), label);
        }
      }
      assert.ok(spec.includes(manifests[name].kind + 'Spec'), label);
      assert.ok(snippet.includes(spec), label);
    } else {
      assert.doesNotMatch(snippet, /(?:create|Create)[_(A-Z]/, label);
    }
  }
}
console.log('Verified quickstart schemas and typed SDK examples in all five languages.');
