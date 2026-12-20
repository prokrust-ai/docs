"""Snapshot the public Rust SDK from its crate directory using stable Cargo and rustdoc."""

import html
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path
from textwrap import indent


# Use rustdoc's expanded declarations so macros and public re-exports are included.
DECLARATION = re.compile(r'<pre class="rust item-decl"><code>(.*?)</code></pre>', re.S)
FUNCTION = re.compile(
    r'<h4 class="code-header">(pub (?:async )?fn .*?)</h4></section>'
    r'(?:</summary><div class="docblock"><p>(.*?)</p>)?', re.S
)
SUMMARY = re.compile(r'<details class="toggle top-doc"[^>]*>.*?<div class="docblock"><p>(.*?)</p>', re.S)


def plain(fragment):
    # Retain the difference between the SDK Result and the report parser's JSON Result.
    fragment = re.sub(r'<summary class="hideme">.*?</summary>', '', fragment, flags=re.S)
    fragment = re.sub(r'title="type serde_json::error::Result">Result', '>serde_json::Result', fragment)
    fragment = re.sub(r'title="enum core::result::Result">Result', '>std::result::Result', fragment)
    fragment = fragment.replace('<div class="where">', '\n').replace('</div>pub', '\npub')
    return html.unescape(re.sub(r'<[^>]+>', '', fragment)).strip()


def signature(fragment):
    text = plain(fragment)
    short = re.sub(r'\n\s*', ' ', text).replace('( ', '(').replace(', )', ')')
    return short if len(short) <= 84 else text


def methods_for(owner, source, rpcs):
    for raw, description in FUNCTION.findall(source):
        declaration = signature(raw)
        method = re.search(r'\bfn (\w+)', declaration)[1]
        receiver = owner + '::'
        if owner == 'Client' and re.search(r'\bself\b', declaration):
            receiver = 'client.'
        entry = {'name': receiver + method, 'signature': declaration}
        if description:
            entry['description'] = ' '.join(plain(description).split())
        if owner == 'Client':
            rpc = ''.join(word.capitalize() for word in method.split('_'))
            if rpc in rpcs:
                entry['rpc'] = rpc
        yield entry


def snapshot(crate, docs):
    services = (crate / 'src/generated/services.rs').read_text()
    rpcs = set(re.findall(r'"/prokrust\.api\.\w+\.\w+/(\w+)"', services))
    # Include root re-exports and the wire type extended by the SDK with parse_report.
    exports = re.search(r'pub use v1alpha1::\{([^}]+)\}', (crate / 'src/lib.rs').read_text())
    messages = set(re.findall(r'\w+', exports[1])) | {'TrainingReportResponse'}
    types = []
    methods = []
    for folder in (docs, docs / 'models', docs / 'v1alpha1'):
        for path in sorted(folder.glob('*.*.html')):
            kind, name, _ = path.name.split('.')
            if kind not in ('struct', 'enum', 'type'):
                continue
            if folder.name == 'v1alpha1' and name not in messages:
                continue
            source = path.read_text()
            definition = plain(DECLARATION.search(source)[1])
            definition = definition.replace('/* private fields */', '…')
            entry = {'name': name, 'definition': definition}
            summary = SUMMARY.search(source)
            if summary:
                entry['description'] = ' '.join(plain(summary[1]).split())
            types.append(entry)

            if folder.name == 'models':
                # Show constructors and spec decoders with their type, outside the client list.
                functions = [signature(raw) + ';' for raw, _ in FUNCTION.findall(source)]
                if functions:
                    block = indent('\n'.join(functions), '    ')
                    entry['definition'] += f'\n\nimpl {name} {{\n{block}\n}}'
            elif name not in ('ConnectError', 'ErrorCode'):
                # The transport's own APIs belong to connectrpc.
                methods.extend(methods_for(name, source, rpcs))

    methods.sort(key=lambda item: item['name'])
    types.sort(key=lambda item: item['name'])
    return {'methods': methods, 'types': types}


if __name__ == '__main__':
    crate = Path(sys.argv[1]).resolve()
    with tempfile.TemporaryDirectory() as target:
        subprocess.run(
            ['cargo', 'doc', '--locked', '--no-deps', '--lib', '--target-dir', target],
            cwd=crate, check=True, stdout=sys.stderr,
        )
        data = snapshot(crate, Path(target) / 'doc/prokrust')
    print(json.dumps(data, indent=2, ensure_ascii=False))
