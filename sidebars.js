import rpcSidebar from './docs/reference/api/rpc/sidebar.json';
import inventory from './docs/reference/kubernetes/inventory.json';

// Docusaurus passes the same class to the sidebar item and its index card.
// Only sections, languages and providers also show their icon in the sidebar.
function navIcon(name) {
  return 'nav-icon icon-' + name;
}

function navDoc(id, icon) {
  return {type: 'doc', id, className: navIcon(icon)};
}

function card(id, icon) {
  return {type: 'doc', id, className: 'icon-' + icon};
}

function section(label, slug, items, {icon = slug.split('/').at(-1), description} = {}) {
  return {
    type: 'category', label, className: navIcon(icon), description,
    link: {type: 'generated-index', title: label, slug}, items,
  };
}

// Keep the original document IDs so published links and method anchors stay valid.
function sdkPages(suffix = '') {
  return ['python', 'typescript', 'go', 'java', 'rust'].map(language =>
    navDoc('user/sdk/' + language + suffix, language));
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
  if (synthetic) items.unshift(card('reference/connectors/synthetic/release-1.1.0-rc.1', 'release'));
  return {
    type: 'category', className: navIcon(provider), label: resources[0].kind.replace(/Connection$/, ''),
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
  card('reference/connectors/' + provider + '/release-1.0.0', 'release'),
], {description}));

export default {
  handbook: [
    navDoc('overview', 'overview'),
    navDoc('architecture', 'architecture'),
    section('Operator guide', '/operator', [
      section('Installation', '/operator/installation', [
        card('operator/installation/system', 'operator'),
        card('operator/installation/connector-providers', 'connectors'),
        card('operator/workspaces', 'workspace'),
      ], {description: 'Install the system, enable connectors and create a workspace.'}),
      section('Configuration', '/operator/configuration', [
        card('operator/configuration/oidc', 'identity'),
        card('operator/configuration/rbac', 'permissions'),
        card('operator/configuration/policy', 'policy'),
        card('operator/configuration/storage', 'storage'),
        card('operator/configuration/compute', 'compute'),
        card('operator/configuration/networking', 'networking'),
        card('operator/configuration/licensing', 'license'),
        card('operator/configuration/model-serving', 'serve'),
      ], {description: 'Configure access, storage, compute and model serving.'}),
      section('Operations', '/operator/operations', [
        card('operator/operations/upgrade', 'upgrade'),
        card('operator/operations/troubleshoot', 'troubleshoot'),
        card('operator/operations/uninstall', 'uninstall'),
      ], {description: 'Upgrade, troubleshoot or uninstall Prokrust.'}),
    ]),
    section('User guide', '/user', [
      section('Core concepts', '/user/core-concepts', [
        card('user/concepts/workspaces', 'workspace'),
        card('user/concepts/connections-and-tables', 'table'),
        card('user/concepts/graphs-and-snapshots', 'graph'),
        card('user/concepts/prediction-queries', 'pql'),
        card('user/concepts/models-and-predictions', 'predictions'),
      ], {description: 'See how data, graphs, queries and models fit together in a workspace.'}),
      section('How-to Guides', '/user/how-to-guides', [
        card('user/retail-quickstart', 'retail'),
        card('user/how-to/connect-a-data-source', 'connectors'),
        card('user/create-a-table', 'table'),
        card('user/how-to/create-a-graph', 'graph'),
        card('user/how-to/build-a-snapshot', 'snapshot'),
        card('user/how-to/write-a-prediction-query', 'pql'),
        card('user/how-to/train-a-model', 'training'),
        card('user/how-to/set-model-parameters', 'parameters'),
        card('user/how-to/tune-a-model', 'tune'),
        card('user/how-to/tune-link-ranking', 'ranking'),
        card('user/how-to/run-batch-predictions', 'batch'),
        card('user/how-to/serve-a-model', 'serve'),
        card('user/how-to/predict-after-an-event', 'event'),
      ], {description: 'Connect your data, train a model and make predictions.'}),
      section('SDK setup', '/user/sdk', sdkPages(), {
        icon: 'sdk-setup', description: 'Install a client, connect to your workspace and run examples in your language.',
      }),
    ]),
    {
      type: 'category', label: 'Reference Doc', className: navIcon('reference'), link: {type: 'doc', id: 'reference/overview'},
      items: [
        {
          type: 'category', label: 'PQL', className: navIcon('pql'), link: {type: 'doc', id: 'reference/pql/index'},
          items: [
            'reference/pql/syntax',
            'reference/pql/targets',
            'reference/pql/aggregates',
            'reference/pql/conditions',
            'reference/pql/time',
            'reference/pql/diagnostics',
          ],
        },
        section('SDK reference', '/reference/sdk', sdkPages('/reference'), {icon: 'sdk-reference'}),
        section('Connectors', '/reference/connectors', [
          card('reference/connectors/standalone', 'verify'),
          ...standalonePages,
          navDoc('reference/connectors/github/files', 'github'),
          ...connectorPages,
        ]),
        {type: 'category', label: 'Kubernetes resources', className: navIcon('kubernetes'), items: [{type: 'autogenerated', dirName: 'reference/kubernetes'}]},
        {type: 'category', label: 'Public API', className: navIcon('api'), link: {type: 'doc', id: 'reference/api/rpc/index'},
          items: rpcSidebar},
      ],
    },
  ],
};
