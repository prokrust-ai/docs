"""Extract the public SDK from an unpacked wheel, without importing its code."""
import ast
import json
import re
import sys
from pathlib import Path

src = Path(sys.argv[1])
methods, types = [], []
aliases = {
    'tables.get': 'GetTable', 'tables.list': 'ListTables',
    'training.report': 'GetTrainingRunReport',
    'predictions.files': 'ListPredictionRunFiles',
    'predictions.preview': 'PreviewPredictionRun',
    'delete_prediction_query_cascade': 'DeletePredictionQuery',
    'delete_training_study_with_children': 'DeleteTrainingStudy',
}
for group, kind in [('training', 'TrainingRun'), ('predictions', 'PredictionRun')]:
    for verb in ('get', 'list', 'create'):
        aliases[group + '.' + verb] = verb.title() + kind + ('s' if verb == 'list' else '')


def members(module):
    return ast.parse((src / (module + '.py')).read_text()).body


def client(module, cls):
    # Include inherited get/list/wait on the actual objects the user calls.
    paths = {cls: [''], 'Resources': ['tables.', 'training.', 'predictions.'],
             'Runs': ['training.', 'predictions.'], 'Training': ['training.'],
             'Predictions': ['predictions.']}
    for owner in members(module):
        if not isinstance(owner, ast.ClassDef) or owner.name not in paths:
            continue
        for fn in owner.body:
            if not isinstance(fn, (ast.FunctionDef, ast.AsyncFunctionDef)):
                continue
            if fn.name == '__init__' and owner.name == cls:
                fn.args.args.pop(0)
                yield 'constructor', cls + '(' + ast.unparse(fn.args) + ')', None
            if fn.name.startswith('_'):
                continue
            fn.args.args.pop(0)
            result = ast.unparse(fn.returns)
            prefix = 'await ' if isinstance(fn, ast.AsyncFunctionDef) and not result.startswith('AsyncIterator[') else ''
            for receiver in paths[owner.name]:
                name = receiver + fn.name
                signature = f'{prefix}client.{name}({ast.unparse(fn.args)}) -> {result}'
                yield name, re.sub(r'\b(pb|providers_pb2|lic)\.', '', signature), ast.get_docstring(fn)


blocking = list(client('_sync', 'Client'))
asynchronous = list(client('_async', 'AsyncClient'))
for (key, signature, doc), (other, async_signature, _) in zip(blocking, asynchronous, strict=True):
    assert key == other
    item = dict(name='Client' if key == 'constructor' else 'client.' + key,
                signature=signature, asyncSignature=async_signature)
    if key == 'constructor':
        item['description'] = 'Connect to one workspace. Set either ksa_token_file or a token callback. Use ca_cert for a private PEM trust bundle.'
    elif key == 'close':
        item['description'] = 'Close the transport. The context manager does this on exit.'
    elif key.endswith('.wait'):
        item['description'] = 'Poll the recorded run UID until success. A timeout stops polling and leaves the run active.'
    else:
        item['rpc'] = aliases.get(key, ''.join(part.title() for part in key.split('_')))
        if doc:
            item['description'] = ' '.join(doc.split())
    methods.append(item)


class NativeTypes(ast.NodeTransformer):
    def visit_Subscript(self, node):
        # Pydantic constraints are not part of the type name.
        if ast.unparse(node.value) == 'Annotated':
            return self.visit(node.slice.elts[0])
        return self.generic_visit(node)


def declaration(node):
    nullable = set()
    for field in node.body:
        if isinstance(field, ast.Assign) and ast.unparse(field.targets[0]) == '_nullable':
            nullable = set(ast.literal_eval(field.value.args[0]))
    lines = []
    for field in node.body:
        if isinstance(field, ast.AnnAssign):
            name = field.target.id
            if name.startswith('_') or name.endswith('_FIELD_NUMBER'):
                continue
            typ = ast.unparse(NativeTypes().visit(field.annotation))
            typ = (typ.replace('_ClassVar[', 'ClassVar[').replace('_struct_pb2.Struct', 'Struct')
                   .replace('_containers.ScalarMap[', 'MutableMapping['))
            value = field.value
            optional = isinstance(value, ast.Constant) or (
                isinstance(value, ast.Call) and any(k.arg == 'default' for k in value.keywords))
            if optional and name not in nullable:
                typ = typ.removesuffix(' | None')
            lines.append(f'{name}: {typ}' + (' = ...' if optional else ''))
        elif isinstance(field, ast.Assign) and not ast.unparse(field.targets[0]).startswith('_'):
            lines.append(ast.unparse(field).replace(' = lic.', ' = licensing_pb2.'))
    if node.name == 'DeletionReview':
        lines.append('details: ReviewDeletionResponse')
    if node.name == 'RunError':
        lines.append('resource: Resource')
    if any(ast.unparse(base) == 'Spec' for base in node.bases):
        lines.append(f'@classmethod\ndef from_resource(cls, resource: Resource) -> {node.name}: ...')
    base = next((ast.unparse(b) for b in node.bases if ast.unparse(b) in {'StrEnum', 'Enum', 'RuntimeError', 'int'}), None)
    header = 'class ' + node.name + (f'({base})' if base else '')
    return header + ':\n' + '\n'.join('    ' + line for line in '\n'.join(lines or ['...']).splitlines())


for module in ['models', '_common', '_reads', '_streams', '_authoring', '_lifecycle']:
    for node in members(module):
        if isinstance(node, ast.Assign) and ast.unparse(node.targets[0]) in {'ConnectionSpec', 'SelectorConfig'}:
            types.append(dict(name=ast.unparse(node.targets[0]), definition=ast.unparse(node)))
        if not isinstance(node, ast.ClassDef) or node.name.startswith('_'):
            continue
        if module != 'models' and node.name not in {
            'SourceEntry', 'SourcePage', 'PublishedFile', 'RunError', 'LogTarget', 'DeletionReview', 'LicenseScope'
        }:
            continue
        entry = dict(name=node.name, definition=declaration(node))
        if node.name == 'LicenseScope':
            entry['description'] = 'Choose LicenseScope.NAMESPACE for the client’s workspace or LicenseScope.INSTALLATION for the entire installation.'
        elif module != 'models' and ast.get_docstring(node):
            entry['description'] = ' '.join(ast.get_docstring(node).split())
        types.append(entry)

# Only the protobuf messages and enums re-exported by the package are SDK types.
# Read Python field names from the wheel rather than converting JSON names.
for node in members('__init__'):
    if not isinstance(node, ast.ImportFrom) or not (node.module or '').endswith('_pb2'):
        continue
    stub = src / (node.module.replace('.', '/') + '.pyi')
    declarations = {n.name: n for n in ast.parse(stub.read_text()).body if isinstance(n, ast.ClassDef)}
    for symbol in node.names:
        types.append(dict(name=symbol.name, definition=declaration(declarations[symbol.name])))

print(json.dumps(dict(methods=methods, types=types), indent=2, ensure_ascii=False))
