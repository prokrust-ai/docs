// Usage: node typescript.cjs path/to/@prokrust-ai/sdk/dist
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const methods = [];
const types = [];
const printer = ts.createPrinter({removeComments: true, newLine: ts.NewLineKind.LineFeed});
function declarations(file) {
  const source = fs.readFileSync(path.join(process.argv[2], file + '.d.ts'), 'utf8');
  return ts.createSourceFile(file + '.d.ts', source, ts.ScriptTarget.Latest, true).statements;
}
function print(node) {
  return printer.printNode(ts.EmitHint.Unspecified, node, node.getSourceFile())
    .replace(/import\("[^"]+"\)\./g, '').replace(/^export (declare )?/, '');
}

const kinds = {
  tables: 'Table', graphs: 'Graph', artifactStore: 'ArtifactStore',
  ballistaCluster: 'BallistaCluster', prokrustPolicy: 'ProkrustPolicy',
  training: 'TrainingRun', predictions: 'PredictionRun', trainingStudies: 'TrainingStudy',
  inferenceEndpoints: 'InferenceEndpoint', models: 'Model', connections: 'SourceConnection',
  tableSnapshots: 'TableSnapshot', graphSnapshots: 'GraphSnapshot', snapshotBuilds: 'SnapshotBuild',
};
const special = {
  'activities.list': 'ListActivities', 'activities.get': 'GetActivity',
  'activities.execution': 'GetActivityExecution', 'licensing.activation': 'GetLicenseActivation',
  'licensing.status': 'GetLicenseStatus', 'licensing.workloads': 'ListLicenseWorkloads',
  'connections.browse': 'BrowseConnectorSources', 'connections.inspect': 'InspectConnectorSource',
  'training.report': 'GetTrainingRunReport', 'models.report': 'GetModelReport',
  'tableSnapshots.profile': 'GetTableSnapshotProfile',
  'tableSnapshots.conversionReport': 'GetTableSnapshotConversionReport',
  'lifecycle.deletePredictionQueryCascade': 'DeletePredictionQuery',
  'lifecycle.deleteTrainingStudyWithChildren': 'DeleteTrainingStudy',
};
const capitalize = s => s[0].toUpperCase() + s.slice(1);
function rpcName(name) {
  if (special[name]) return special[name];
  const [group, method, diagnostic] = name.split('.');
  if (!method || group === 'lifecycle') return capitalize(method || group);
  if (diagnostic) return {
    summary: 'GetTrainingDiagnosticsSummary', metrics: 'GetTrainingMetricSeries',
    events: 'GetTrainingDiagnosticEvents', export: 'ExportTrainingDiagnostics',
  }[diagnostic];
  const kind = kinds[group];
  switch (method) {
    case 'list': return 'List' + (group === 'trainingStudies' ? 'TrainingStudies' : kind + 's');
    case 'history': return 'ListSnapshotHistory';
    case 'logTargets': return 'List' + kind + 'LogTargets';
    case 'logs': return 'Stream' + kind + 'Logs';
    case 'files': return 'List' + kind + 'Files';
    case 'download': return 'Download' + kind + 'File';
    default: return capitalize(method) + kind;
  }
}

function addCall(key, fn) {
  const name = ['Client', 'readSpec'].includes(key) ? key : 'client.' + key;
  const generic = fn.typeParameters ? '<' + fn.typeParameters.map(print).join(', ') + '>' : '';
  const args = fn.parameters.map(print).join(', ');
  const result = fn.type ? ': ' + print(fn.type) : '';
  const signature = ((key === 'Client' ? 'new ' : '') + name + generic + '(' + args + ')' + result)
    .replace(/\s+/g, ' ');
  const method = {name, signature};
  if (key === 'Client') method.description = 'Create a workspace client with a token file or a token callback.';
  else if (key === 'readSpec') method.description = 'Validate and return a detached copy of a resource spec for editing.';
  else if (key.endsWith('.wait')) method.description = 'Poll the run by UID. A timeout stops the wait without cancelling the run.';
  else method.rpc = rpcName(key);
  methods.push(method);
}
function walk(fields, prefix = '') {
  for (const node of fields) {
    if (ts.isConstructorDeclaration(node)) {
      addCall('Client', node);
      continue;
    }
    const key = prefix + node.name.text;
    if (ts.isMethodSignature(node) || ts.isMethodDeclaration(node)) addCall(key, node);
    else if (ts.isFunctionTypeNode(node.type)) addCall(key, node.type);
    else if (ts.isTypeLiteralNode(node.type)) walk(node.type.members, key + '.');
    else throw Error('Unknown client member ' + key);
  }
}

const api = declarations('index');
const exportsByName = new Set(api.filter(ts.isExportDeclaration).flatMap(node =>
  node.exportClause?.elements?.map(e => e.name.text) ?? []));
walk(api.find(node => ts.isClassDeclaration(node) && node.name.text === 'Client').members);
addCall('readSpec', declarations('spec').find(node => node.name?.text === 'readSpec'));
const literals = new Map();
const connectorTypes = new Map();
let frozen;
for (const file of ['index', 'lifecycle', 'connections', 'catalog', 'pages', 'streams', 'diagnostics',
  'licensing', 'models/types', ...['service', 'providers', 'licensing'].map(n => 'gen/prokrust/api/v1alpha1/' + n + '_pb')]) {
  for (const node of declarations(file)) {
    if (ts.isVariableStatement(node)) {
      const {name, type} = node.declarationList.declarations[0];
      if (['reviewKinds', 'titleKinds'].includes(name.text)) {
        literals.set(name.text, type.type.elements.map(print).join(' | '));
      } else if (name.text === 'descriptors') {
        // Expand private lookup tables so each public alias stands on its own.
        for (const key of ['schemaVersion', 'apiVersion']) {
          const fields = type.members.map(kind => {
            const member = kind.type.members.find(m => m.name.text === key);
            return '    ' + kind.name.text + ': ' + print(member.type) + ';';
          });
          connectorTypes.set(key, ['{', ...fields, '  }[K]'].join('\n'));
        }
      } else if (name.text === 'connectors') {
        types.push({name: name.text, definition: print(node)});
      }
      continue;
    }
    const name = node.name?.text;
    if (!name || name === 'Client') continue;
    if (name === 'Frozen') frozen = print(node);
    if (!(ts.isTypeAliasDeclaration(node) || ts.isEnumDeclaration(node) || ts.isClassDeclaration(node))) continue;
    const exported = node.modifiers?.some(m => m.kind === ts.SyntaxKind.ExportKeyword);
    if (!exported || !(file === 'index' || file === 'models/types' || exportsByName.has(name))) continue;
    // The SDK re-exports its ConnectionType projection, not the generated message.
    if (file.startsWith('gen/') && name === 'ConnectionType') continue;
    const declaration = name === 'DeletionReview' ? frozen + '\n\n' + print(node) : print(node);
    const definition = declaration
      .replace('Pick<RegisteredType, "apiVersion" | "kind">', '{ apiVersion: string; kind: string }')
      .replace(/\(typeof (reviewKinds|titleKinds)\)\[number\]/g, (_, id) => literals.get(id))
      .replace(/^\s*readonly \$unknown\?.*$/gm, '')
      .replace(/^\s*\$typeName:.*$/gm, '')
      .replace(/^( {4})+/gm, spaces => ' '.repeat(spaces.length / 2));
    const entry = {name, definition: definition.replace(/\(typeof descriptors\)\[K\]\["(\w+)"\]/g,
      (_, key) => connectorTypes.get(key))};
    if (name === 'DeletionReview') entry.description = 'Keep the frozen review unchanged and submit it on the client that produced it.';
    if (name === 'Selector' || name === 'ConnectorType') {
      entry.description = 'The SDK selects the API and selector schema versions for the connector kind. Use the matching member of connectors.';
    }
    types.push(entry);
  }
}
console.log(JSON.stringify({methods, types}, null, 2));
