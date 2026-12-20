import {mkdirSync, readdirSync, readFileSync, writeFileSync} from 'node:fs';
import {parse} from 'yaml';
import {syntheticResources} from './synthetic-example.mjs';

const dir = 'static/examples';
const services = {
  SyntheticConnection: 'ProviderCatalogService',
  Table: 'CatalogService',
  Graph: 'CatalogService',
  PredictionQuery: 'CatalogService',
  SnapshotPreparation: 'CatalogService',
  TrainingRun: 'TrainingService',
  PredictionRun: 'PredictionService',
};
mkdirSync(dir + '/generated', {recursive: true});
for (const doc of syntheticResources) {
  const {apiVersion, kind, metadata, spec} = doc;
  const {name} = metadata;
  const service = services[kind];
  if (!service) throw Error('Unexpected quickstart resource: ' + name);
  const resource = kind === 'SyntheticConnection' ? 'SourceConnection' : kind;
  const request = kind === 'SyntheticConnection'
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
const manifests = Object.fromEntries([...syntheticResources, ...guides].map(doc => [doc.metadata.name, doc]));
writeFileSync(dir + '/generated/sdk-manifests.json', JSON.stringify(manifests, null, 2) + '\n');
