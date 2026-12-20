import React, {Children, createContext, useContext, useState} from 'react';
import Link from '@docusaurus/Link';
import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';
import CodeBlock from '@theme/CodeBlock';
import {parseExamples, program, specification} from './sdk/program.mjs';
import python from '!!raw-loader!./sdk/example.py.txt';
import typescript from '!!raw-loader!./sdk/example.mts.txt';
import go from '!!raw-loader!./sdk/main.go.txt';
import java from '!!raw-loader!./sdk/Example.java.txt';
import rust from '!!raw-loader!./sdk/main.rs.txt';
import manifests from '@site/static/examples/generated/sdk-manifests.json';

const sdks = [
  {label: 'Python', examples: parseExamples(python), path: 'example.py'},
  {label: 'TypeScript', examples: parseExamples(typescript), path: 'example.mts'},
  {label: 'Go', examples: parseExamples(go), path: 'main.go'},
  {label: 'Java', examples: parseExamples(java), path: 'Example.java'},
  {label: 'Rust', examples: parseExamples(rust), path: 'src/main.rs'},
];

const Sdk = createContext(null);

export default function ActionTabs({children}) {
  const tabs = Children.toArray(children).flatMap(child => {
    if (child.props?.value !== 'sdk') return child;
    return sdks.map(sdk => (
      <TabItem key={sdk.label} value={sdk.label.toLowerCase()} label={sdk.label}>
        <Sdk.Provider value={sdk}>
          <p>
            <Link to={'/user/sdk/' + sdk.label.toLowerCase() + '/'}>Set up the {sdk.label} SDK</Link>
            {' · '}
            <Link to={'/user/sdk/' + sdk.label.toLowerCase() + '/reference/'}>{sdk.label} SDK reference</Link>
          </p>
          {child.props.children}
        </Sdk.Provider>
      </TabItem>
    ));
  });
  return <Tabs groupId="method" className="action-tabs" lazy>{tabs}</Tabs>;
}

export function SdkSpec({language, name}) {
  const {examples} = sdks.find(sdk => sdk.label === language);
  return <CodeBlock language={language.toLowerCase()}>{specification(examples, name)}</CodeBlock>;
}

export function SdkCode({action, name, title, provider}) {
  const {examples, label, path} = useContext(Sdk);
  const [complete, setComplete] = useState(false);
  return <>
    <div className="sdk-action">
      <strong>{title}</strong>
      <button type="button" className="button button--sm button--outline button--primary"
        aria-expanded={complete} onClick={() => setComplete(!complete)}>
        {complete ? 'Show SDK call' : 'Show full program'}
      </button>
    </div>
    <CodeBlock language={label.toLowerCase()} title={complete ? path : undefined}>
      {program(examples, action, name, complete, provider)}
    </CodeBlock>
  </>;
}

export function SdkResource({name, children, provider}) {
  const {kind} = manifests[name];
  const resource = kind.endsWith('Connection') ? 'SourceConnection' : kind;
  return <>
    {children}
    <SdkCode action={'create' + resource} name={name} provider={provider} title={'Create ' + kind}/>
    <SdkCode action={'get' + resource} name={name} title={'Read ' + kind}/>
  </>;
}
