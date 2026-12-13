import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {bundlePath, chartInventory, contractDigest, controllerCatalogs, hydrateReference, readBundle, sameInventory} from './resource-reference.mjs';

const pins = chartInventory('contracts/kubernetes');
const refs = readBundle(bundlePath, pins);
function fixture(kind) {
  const pin = [...pins.values()].find(p => p.crd.spec.names.kind === kind);
  return [pin, structuredClone(refs.get(pin.id))];
}

test('locked connector CRDs work in expanded Helm packages and archived GitHub exports', t => {
  const root = mkdtempSync(join(tmpdir(), 'docs-charts-'));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const put = (file, value) => writeFileSync(join(root, file), JSON.stringify(value));
  const name = 'prokrust-synthetic-crds';
  const version = '1.2.0-rc.1';
  const pin = {name, version, repository: 'oci://ar.prokrust.io/charts'};
  const child = 'charts/' + name;
  mkdirSync(join(root, 'files/crds'), {recursive: true});
  mkdirSync(join(root, child, 'templates'), {recursive: true});
  put('Chart.yaml', {dependencies: [{...pin, condition: 'features.connectors.synthetic'}]});
  put('Chart.lock', {dependencies: [pin]});
  put(child + '/Chart.yaml', {name, version});
  const [connection] = fixture('SyntheticConnection');
  put(child + '/templates/connection.yaml', connection.crd);
  const row = chartInventory(root).get(connection.id);
  assert.equal(row.provider, 'synthetic');
  const source = 'https://github.com/prokrust-ai/connector-synthetic/blob/';
  const file = '/charts/prokrust-synthetic-crds/templates/connection.yaml';
  assert.equal(row.dependency.url, source + 'v' + version + file);

  put(child + '/Chart.yaml', {name, version: '1.2.1'});
  assert.throws(() => chartInventory(root), /Wrong connector chart version/);
  const revision = 'b'.repeat(40);
  put(child + '/Chart.yaml', {name, version, annotations: {'org.opencontainers.image.revision': revision}});
  renameSync(join(root, child), join(root, name));
  execFileSync('tar', ['-czf', child + '-' + version + '.tgz', name], {cwd: root});
  const archived = chartInventory(root).get(connection.id);
  assert.equal(archived.digest, row.digest);
  assert.equal(archived.dependency.url, source + revision + file);
  put('Chart.lock', {dependencies: [{...pin, version: '1.2.1'}]});
  assert.throws(() => chartInventory(root), /differ from Chart.lock/);
});

test('System controller catalogs supersede standalone files and must match the CRD release', t => {
  const root = mkdtempSync(join(tmpdir(), 'docs-system-'));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const name = 'connector-synthetic';
  const version = '1.7.0';
  const system = join(root, 'prokrust-system');
  const charts = join(system, 'charts');
  const child = join(charts, name);
  const put = (dir, file, value) => writeFileSync(join(dir, file), JSON.stringify(value));
  const [pin, ref] = fixture('SyntheticConnection');
  const released = new Map([[pin.id, {...pin, dependency: {version}}]]);
  const read = () => controllerCatalogs(root, released).get('synthetic')[0].value;
  for (const dir of [child, join(root, name)]) mkdirSync(join(dir, 'files/reference'), {recursive: true});
  const file = 'files/reference/syntheticconnection-v1beta1.json';
  put(join(root, name), file, {...ref.controller, stale: true});
  put(system, 'Chart.yaml', {dependencies: [{name: 'web-api'}]});
  assert.equal(read().stale, true);

  const dependency = {name, version, repository: 'oci://ar.prokrust.io/charts'};
  put(system, 'Chart.yaml', {dependencies: [{...dependency, alias: 'synthetic'}]});
  put(system, 'Chart.lock', {dependencies: [dependency]});
  put(child, 'Chart.yaml', {name, version});
  put(child, file, ref.controller);
  assert.deepEqual(read(), ref.controller);
  const archive = name + '-' + version + '.tgz';
  execFileSync('tar', ['-czf', archive, name], {cwd: charts});
  renameSync(child, join(root, 'expanded'));
  assert.deepEqual(read(), ref.controller);
  released.get(pin.id).dependency.version = '1.8.0';
  assert.throws(read, /Controller and CRD versions differ/);
  released.get(pin.id).dependency.version = version;
  renameSync(join(charts, archive), join(root, archive));
  assert.throws(read, /Missing connector chart/);
});

test('every served version has one matching producer and valid public guidance', () => {
  for (const [id, pin] of pins) hydrateReference(pin, refs.get(id));
  const omitted = new Map(refs);
  omitted.delete(fixture('Graph')[0].id);
  assert.throws(() => sameInventory(pins, omitted, 'reference'), /Missing.*Graph/);
});

test('a missing nested config explanation names the actionable field', () => {
  const [pin, ref] = fixture('Graph');
  delete ref.descriptions['/properties/spec/properties/tables/additionalProperties/properties/tableRef/properties/name'];
  assert.throws(() => hydrateReference(pin, ref), /spec\.tables\[key\]\.tableRef\.name/);
});

test('a new example reason must belong to the finite catalog or a documented dynamic outcome', () => {
  const [pin, ref] = fixture('Graph');
  ref.controller.example.status.conditions[0].reason = 'NeverEmitted';
  assert.throws(() => hydrateReference(pin, ref), /Undeclared example outcome/);
  const [prep, dynamic] = fixture('SnapshotPreparation');
  const row = dynamic.controller.dynamicOutcomes[0];
  dynamic.controller.example.status.conditions = [{type: row.conditionType, status: row.status, reason: 'ForwardedDependencyReason'}];
  dynamic.inputs.controllerSha256 = contractDigest(dynamic.controller);
  hydrateReference(prep, dynamic);
});

test('a status-less binding and a state-based profile cannot declare conditions', () => {
  for (const kind of ['ProkrustAccessBinding', 'TableProfile']) {
    const [pin, ref] = fixture(kind);
    assert.deepEqual(ref.controller.conditions, []);
    ref.controller.conditions.push({type:'Ready', meaning:'Fabricated observation'});
    assert.throws(() => hydrateReference(pin, ref), /no conditions field/);
  }
});

test('a connector example must use fields from its own status schema', () => {
  const [pin, ref] = fixture('SyntheticConnection');
  ref.controller.example.status.runtime.nonexistent = 1;
  assert.throws(() => hydrateReference(pin, ref), /Unknown example field.*runtime.nonexistent/);
});
