import {readFileSync} from 'node:fs';
import {parse} from 'yaml';

// Keep the manifests in the order readers create them.
export const syntheticResources = [
  'fixture', 'events', 'reference', 'event-graph', 'predict-reading',
  'event-data', 'event-model', 'event-scores',
].map(name => {
  const path = 'static/examples/synthetic/' + name + '.yaml';
  const resource = parse(readFileSync(path, 'utf8'));
  if (resource.metadata.name !== name) throw Error('Unexpected resource name in ' + path);
  return resource;
});
