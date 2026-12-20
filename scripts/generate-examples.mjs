import {mkdirSync, readdirSync, readFileSync, writeFileSync} from 'node:fs';
import {parse, stringify} from 'yaml';
import {connection, retailResources, retailTables} from './retail-example.mjs';

const dir = 'static/examples';
const services = {
  GitHubConnection: 'ProviderCatalogService',
  Table: 'CatalogService',
  Graph: 'CatalogService',
  PredictionQuery: 'CatalogService',
  SnapshotPreparation: 'CatalogService',
  TrainingRun: 'TrainingService',
  PredictionRun: 'PredictionService',
};
mkdirSync(dir + '/generated', {recursive: true});
writeFileSync(dir + '/generated/retail-tables.yaml',
  retailTables.map(table => stringify(table)).join('---\n'));
writeFileSync(dir + '/generated/retail-inputs.json',
  JSON.stringify([connection, ...retailTables], null, 2) + '\n');
for (const doc of retailResources) {
  writeFileSync(dir + '/generated/' + doc.metadata.name + '.yaml', stringify(doc, {lineWidth: 0}));
  const {apiVersion, kind, metadata, spec} = doc;
  const {name} = metadata;
  const service = services[kind];
  if (!service) throw Error('Unexpected quickstart resource: ' + name);
  const resource = kind === 'GitHubConnection' ? 'SourceConnection' : kind;
  const request = kind === 'GitHubConnection'
    ? {name, type: {apiVersion, kind}, specJson: Buffer.from(JSON.stringify(spec)).toString('base64')}
    : {name, spec};
  writeFileSync(dir + '/generated/' + name + '.json',
    JSON.stringify({service, resource, request}, null, 2) + '\n');
}

const template = parse(readFileSync('docs/user/_table-template.yaml', 'utf8'));
const createRequest = {namespace: '<workspace>', name: template.metadata.name, spec: template.spec};
writeFileSync(dir + '/generated/create-table-template.json', JSON.stringify(createRequest, null, 2) + '\n');

// Match each SDK example to its Kubernetes resource by name and kind.
const guides = readdirSync(dir + '/guides').filter(file => file.endsWith('.yaml')).sort()
  .map(file => parse(readFileSync(dir + '/guides/' + file, 'utf8')));
const manifests = Object.fromEntries([...guides, connection].map(doc => [doc.metadata.name, doc]));
writeFileSync(dir + '/generated/sdk-manifests.json', JSON.stringify(manifests, null, 2) + '\n');
