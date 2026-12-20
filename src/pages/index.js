import React from 'react';
import Layout from '@theme/Layout';
import DocCardIcon from '@theme/DocCard/Heading/Icon';
import Link from '@docusaurus/Link';

const sections = [
  {title: 'Operator guide', to: '/operator/', icon: 'operator', accent: 'cyan', description: 'Installation, configuration, and operations in your Kubernetes cluster.'},
  {title: 'User guide', to: '/user/', icon: 'user', accent: 'moss', description: 'Train and tune a model, rank links, and request predictions after an event.'},
  {title: 'Reference Doc', to: '/reference/', icon: 'reference', accent: 'rust', description: 'SDKs, connector releases, Kubernetes resources, and public APIs.'},
];

export default function Home() {
  return <Layout title="Documentation" description="Operator and user guides and API reference for Prokrust on Kubernetes.">
    <main className="docs-home">
      <h1>Prokrust documentation</h1>
      <p>Start with <Link to="/user/how-to/write-a-prediction-query/">product recommendations from UCI Retail</Link> or <Link to="/user/retail-quickstart/">run the retail quickstart in your workspace</Link>.</p>
      <div className="sections">
        {sections.map(({title, to, description, accent, icon}) => (
          <article key={to} className={'icon-' + icon} data-accent={accent}>
            <h2><Link to={to}><DocCardIcon />{title}<span aria-hidden="true">→</span></Link></h2>
            <p>{description}</p>
          </article>
        ))}
      </div>
    </main>
  </Layout>;
}
