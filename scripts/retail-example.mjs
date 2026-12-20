import {readFileSync} from 'node:fs';
import {parse} from 'yaml';

function example(name, dir = 'guides') {
  const path = 'static/examples/' + dir + '/' + name + '.yaml';
  const resource = parse(readFileSync(path, 'utf8'));
  if (resource.metadata.name !== name) throw Error('Unexpected resource name in ' + path);
  return resource;
}

// The two source options use identical keys, columns, graph and run definitions.
export const connection = example('uci-retail-github', 'retail');
export const retailTables = ['customers', 'products', 'invoices', 'invoice-lines'].map(name => {
  const table = example(name);
  table.spec.source = {
    connectionRef: {apiVersion: connection.apiVersion, kind: connection.kind, name: connection.metadata.name},
    selector: {schemaVersion: 'v1', config: {path: 'uci-retail/v1/' + name.replace('-', '_') + '.parquet'}},
  };
  return table;
});
export const retailWorkflow = [
  example('uci-retail'), example('next-products-14d'), example('retail-history'),
  example('next-products-final'), example('next-products-batch'),
];
export const retailResources = [connection, ...retailTables, ...retailWorkflow];
