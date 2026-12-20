import rpcSidebar from './docs/reference/api/rpc/sidebar.json';
import inventory from './docs/reference/kubernetes/inventory.json';

// The theme shows these icons on index cards and the five top-level sidebar entries.
function doc(id, icon) {
  return {type: 'doc', id, className: 'icon-' + icon};
}

function section(label, slug, items, {icon = slug.split('/').at(-1), description} = {}) {
  return {
    type: 'category', label, className: 'icon-' + icon, description,
    link: {type: 'generated-index', title: label, slug}, items,
  };
}

// Keep the original document IDs so published links and method anchors stay valid.
function sdkPages(suffix = '') {
  return ['python', 'typescript', 'go', 'java', 'rust'].map(language =>
    doc('user/sdk/' + language + suffix, language));
}

const providers = new Map();
for (const resource of Object.values(inventory).flat()) {
  if (!resource.provider) continue;
  const group = providers.get(resource.provider) ?? [];
  group.push(resource);
  providers.set(resource.provider, group);
}

const connectorPages = [...providers.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([provider, resources]) => {
  const synthetic = provider === 'synthetic';
  const items = resources.map(({kind, version, url}) => ({
    type: 'ref', id: url.slice(1, -1), label: kind + ' (' + version + ')',
  }));
  if (synthetic) items.unshift(doc('reference/connectors/synthetic/release-1.1.0-rc.1', 'release'));
  return {
    type: 'category', className: 'icon-' + provider, label: resources[0].kind.replace(/Connection$/, ''),
    description: resources[0].purpose,
    ...(synthetic && {link: {type: 'generated-index', title: 'Synthetic', slug: '/reference/connectors/synthetic'}}), items,
  };
});

const standalonePages = [
  ['redshift', 'Amazon Redshift', 'Read tables from a provisioned cluster or a Serverless workgroup with the Redshift Data API.'],
  ['adls', 'Azure Data Lake Storage Gen2', 'Read CSV and Parquet files with Microsoft Entra credentials and detect file changes with ETags.'],
  ['databricks', 'Databricks SQL', 'Read managed Delta tables in Unity Catalog through a SQL warehouse.'],
  ['postgres', 'PostgreSQL', 'Connect over TLS with a client certificate or a password. Read each table from a consistent snapshot.'],
  ['snowflake', 'Snowflake', 'Read native tables through the SQL API with a federated identity or a programmatic access token.'],
].map(([provider, label, description]) => section(label, '/reference/connectors/' + provider, [
  doc('reference/connectors/' + provider + '/release-1.0.0', 'release'),
], {description}));

export default {
  handbook: [
    doc('overview', 'overview'),
    doc('architecture', 'architecture'),
    section('Operator guide', '/operator', [
      section('Installation', '/operator/installation', [
        doc('operator/installation/system', 'operator'),
        doc('operator/installation/connector-providers', 'connectors'),
        doc('operator/workspaces', 'workspace'),
      ], {description: 'Install the system, enable connectors and create a workspace.'}),
      section('Configuration', '/operator/configuration', [
        doc('operator/configuration/oidc', 'identity'),
        doc('operator/configuration/rbac', 'permissions'),
        doc('operator/configuration/policy', 'policy'),
        doc('operator/configuration/storage', 'storage'),
        doc('operator/configuration/compute', 'compute'),
        doc('operator/configuration/networking', 'networking'),
        doc('operator/configuration/licensing', 'license'),
        doc('operator/configuration/model-serving', 'serve'),
      ], {description: 'Configure access, storage, compute and model serving.'}),
      section('Operations', '/operator/operations', [
        doc('operator/operations/upgrade', 'upgrade'),
        doc('operator/operations/troubleshoot', 'troubleshoot'),
        doc('operator/operations/uninstall', 'uninstall'),
      ], {description: 'Upgrade, troubleshoot or uninstall Prokrust.'}),
    ]),
    section('User guide', '/user', [
      section('Core concepts', '/user/core-concepts', [
        doc('user/concepts/workspaces', 'workspace'),
        doc('user/concepts/connections-and-tables', 'table'),
        doc('user/concepts/graphs-and-snapshots', 'graph'),
        doc('user/concepts/prediction-queries', 'pql'),
        doc('user/concepts/models-and-predictions', 'predictions'),
      ], {description: 'See how data, graphs, queries and models fit together in a workspace.'}),
      section('How-to Guides', '/user/how-to-guides', [
        doc('user/retail-quickstart', 'retail'),
        doc('user/how-to/connect-a-data-source', 'connectors'),
        doc('user/create-a-table', 'table'),
        doc('user/how-to/create-a-graph', 'graph'),
        doc('user/how-to/build-a-snapshot', 'snapshot'),
        doc('user/how-to/write-a-prediction-query', 'pql'),
        doc('user/how-to/train-a-model', 'training'),
        doc('user/how-to/set-model-parameters', 'parameters'),
        doc('user/how-to/tune-a-model', 'tune'),
        doc('user/how-to/tune-link-ranking', 'ranking'),
        doc('user/how-to/run-batch-predictions', 'batch'),
        doc('user/how-to/serve-a-model', 'serve'),
        doc('user/how-to/predict-after-an-event', 'event'),
      ], {description: 'Connect your data, train a model and make predictions.'}),
      section('SDK setup', '/user/sdk', sdkPages(), {
        icon: 'sdk-setup', description: 'Install a client, connect to your workspace and run examples in your language.',
      }),
    ]),
    {
      type: 'category', label: 'Reference Doc', className: 'icon-reference', link: {type: 'doc', id: 'reference/overview'},
      items: [
        {
          type: 'category', label: 'PQL', link: {type: 'doc', id: 'reference/pql/index'},
          items: [
            'reference/pql/syntax',
            'reference/pql/targets',
            'reference/pql/aggregates',
            'reference/pql/conditions',
            'reference/pql/time',
            'reference/pql/diagnostics',
          ],
        },
        section('SDK reference', '/reference/sdk', sdkPages('/reference')),
        section('Connectors', '/reference/connectors', [
          doc('reference/connectors/standalone', 'verify'),
          ...standalonePages,
          doc('reference/connectors/github/files', 'github'),
          ...connectorPages,
        ]),
        {type: 'category', label: 'Kubernetes resources', items: [{type: 'autogenerated', dirName: 'reference/kubernetes'}]},
        {type: 'category', label: 'Public API', link: {type: 'doc', id: 'reference/api/rpc/index'},
          items: rpcSidebar},
      ],
    },
  ],
};
