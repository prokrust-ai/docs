import React, {useEffect, useMemo, useRef, useState} from 'react';
import CodeBlock from '@theme/CodeBlock';
import Link from '@docusaurus/Link';
import index from '@site/docs/reference/api/rpc/sdk.json';
import styles from './SdkReference.module.css';

const groups = [
  ['Connections', /Connection|Connector/],
  ['Snapshots', /Snapshot/],
  ['Tables and graphs', /Table|Graph/],
  ['Prediction queries', /PredictionQuer/],
  ['Training and diagnostics', /Training/],
  ['Models and predictions', /Model|PredictionRun/],
  ['Serving', /Endpoint|Inference/],
  ['Workspace and lifecycle', /./],
];

function normalize(text) {
  return text.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function catalog({methods, types}) {
  const rows = new Map();
  for (const method of methods) {
    const {name, rpc} = method;
    const id = 'method-' + name;
    if (!rows.has(id)) {
      const group = rpc ? groups.find(([, pattern]) => pattern.test(rpc))[0] : 'Client and helpers';
      rows.set(id, {id, name, group, entries: [], description: method.description || index.calls[rpc].purpose});
    }
    rows.get(id).entries.push(method);
  }
  for (const {name, definition, description} of types) {
    const id = 'type-' + name;
    const schema = index.resources[name.replace(/^model\./, '')];
    rows.set(id, {id, name, definition, description: description || schema?.purpose, schema, group: 'Types'});
  }
  const order = ['Client and helpers', ...groups.map(([title]) => title), 'Types'];
  const first = new Set(['Client', 'Client::new', 'prokrust.New', 'ProkrustClient.builder']);
  return [...rows.values()].sort((a, b) =>
    order.indexOf(a.group) - order.indexOf(b.group) ||
    Number(first.has(b.name)) - Number(first.has(a.name)) ||
    a.name.localeCompare(b.name, 'en')
  ).map(row => {
    const text = row.entries?.flatMap(m => [m.rpc, m.signature, m.asyncSignature, m.description]).join(' ') || row.definition;
    return {...row, key: normalize(row.name), search: normalize([row.name, row.description, text].join(' '))};
  });
}

// Java nested records can refer to sibling types by their short name. Go
// model declarations omit the package qualifier inside the model package.
function relatedLinks(row, names, helpers) {
  const text = row.definition || row.name.replace(/\.\w+$/, '') + ' ' + row.entries.map(e => e.signature).join(' ');
  const links = new Map();
  if (row.definition) {
    for (const method of helpers.get(row.name) ?? []) links.set(method, '#method-' + method);
  }
  if (row.definition && index.protocol[row.name]) links.set(row.name, index.protocol[row.name]);
  for (const token of text.match(/\b[A-Z]\w*(?:\.[A-Z]\w*)*/g) || []) {
    const path = row.name.split('.');
    if (path[0] === 'client' && names.has('ProkrustClient')) path[0] = 'ProkrustClient';
    const candidates = [];
    while (path.length) {
      candidates.push([...path, token].join('.'));
      path.pop();
    }
    const match = [...candidates, token, 'model.' + token].find(name => names.has(name));
    if (match && match !== row.name) links.set(match, '#type-' + match);
    else if (index.protocol[token]) links.set(token, index.protocol[token]);
  }
  return [...links];
}

function Signature({entry, language, showDescription}) {
  const call = index.calls[entry.rpc];
  return <>
    {showDescription && <p>{entry.description || call.purpose}</p>}
    <CodeBlock language={language} title={entry.asyncSignature && 'Client'}>{entry.signature}</CodeBlock>
    {entry.asyncSignature && <CodeBlock language={language} title="AsyncClient">{entry.asyncSignature}</CodeBlock>}
    {call?.url && <p><Link to={call.url}>{entry.rpc}</Link> · Request, {call.stream ? 'stream' : 'response'} and errors</p>}
  </>;
}

function Entry({row, language, names, helpers, target, navigate}) {
  const [open, setOpen] = useState(false);
  const selected = target?.id === row.id;
  useEffect(() => {
    if (selected) {
      setOpen(true);
      document.getElementById(row.id)?.scrollIntoView();
    }
  }, [selected, target, row.id]);

  return <details id={row.id} open={open} className={styles.entry}
    onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>
      <code>{row.name}</code>
      {row.description && <span>{row.description.replaceAll('`', '')}</span>}
    </summary>
    {open && <div className={styles.body}>
      {row.definition
        ? <CodeBlock language={language}>{row.definition}</CodeBlock>
        : row.entries.map((entry, i) => <Signature key={entry.signature} entry={entry} language={language}
            showDescription={i > 0 && entry.description !== row.description} />)}
      {row.schema && <p><Link to={row.schema.url}>Field descriptions and constraints</Link></p>}
      <div className={styles.links}>
        {relatedLinks(row, names, helpers).map(([name, href]) => href.startsWith('#')
          ? <a key={name} href={href} onClick={navigate}>{name}</a>
          : <Link key={name} to={href}>{name}</Link>)}
        <a href={'#' + row.id} onClick={navigate} className={styles.permalink}>Permalink</a>
      </div>
    </div>}
  </details>;
}

export default function SdkReference({data, language}) {
  const rows = useMemo(() => catalog(data), [data]);
  const names = useMemo(() => new Set(data.types.map(t => t.name)), [data]);
  const helpers = useMemo(() => {
    const members = new Map();
    for (const row of rows) {
      if (!row.entries) continue;
      const owner = row.name.replace(/(?:\.|::)\w+$/, '');
      if (!names.has(owner)) continue;
      if (!members.has(owner)) members.set(owner, []);
      members.get(owner).push(row.name);
    }
    return members;
  }, [rows, names]);
  const catalogRef = useRef(null);
  const [filter, setFilter] = useState('');
  const [query, setQuery] = useState('');
  const [target, setTarget] = useState(null);
  function reveal(hash) {
    if (!/^#(type|method)-/.test(hash)) return;
    setQuery('');
    setFilter('');
    setTarget({id: hash.slice(1)});
  }
  useEffect(() => {
    const follow = () => reveal(window.location.hash);
    follow();
    window.addEventListener('hashchange', follow);
    return () => window.removeEventListener('hashchange', follow);
  }, []);
  function navigate(event) {
    if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    reveal(event.currentTarget.hash);
  }

  function search(text, scope) {
    setQuery(text);
    setFilter(scope);
    setTarget(null);
    const element = catalogRef.current;
    if (element.getBoundingClientRect().top < 0) element.scrollIntoView();
  }

  const term = normalize(query);
  const sections = new Map();
  let count = 0;
  for (const row of rows) {
    if (filter && !(filter === 'Methods' ? row.entries : row.group === filter)) continue;
    if (!row.search.includes(term)) continue;
    const group = term && row.key.includes(term) ? 'Matching names' : row.group;
    if (!sections.has(group)) sections.set(group, []);
    sections.get(group).push(row);
    count++;
  }
  const titles = [...sections.keys()].sort((a, b) => Number(b === 'Matching names') - Number(a === 'Matching names'));
  return <div ref={catalogRef} className={styles.catalog}>
    <div className={styles.toolbar}>
      <input type="search" aria-label="Search SDK reference" placeholder="Find a method, type or field"
        value={query} onChange={event => search(event.target.value, filter)} />
      <select aria-label="Show entries" value={filter}
        onChange={event => search(query, event.target.value)}>
        <option value="">All entries</option>
        <option>Methods</option>
        <option>Types</option>
        <optgroup label="Methods by topic">
          {[...new Set(rows.filter(r => r.entries).map(r => r.group))].map(name => <option key={name}>{name}</option>)}
        </optgroup>
      </select>
      <span role="status">{count} {count === 1 ? 'entry' : 'entries'}</span>
    </div>
    {count === 0 && <p>No matches. <button type="button" className="button button--secondary"
      onClick={() => search('', '')}>Show all entries</button></p>}
    {titles.map(title => <section key={title} className={styles.group}>
      <h2>{title}</h2>
      {sections.get(title).map(row => <Entry key={row.id} row={row} language={language} names={names}
        target={target} helpers={helpers} navigate={navigate} />)}
    </section>)}
  </div>;
}
