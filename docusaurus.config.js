// Share the docs palette across code blocks, including when readers switch themes.
const syntax = {
  plain: {color: 'var(--ifm-font-color-base)', backgroundColor: 'var(--code-surface)'},
  styles: [
    {types: ['comment', 'prolog', 'doctype', 'punctuation'], style: {color: 'var(--code-muted)'}},
    {types: ['type-name', 'class-name', 'type-definition', 'tag', 'variable'], style: {color: 'var(--cyan-text)'}},
    {types: ['function', 'call-name', 'function-definition', 'macro'], style: {color: 'var(--code-call)'}},
    {types: ['field-name', 'named-argument', 'property'], style: {color: 'var(--code-field)'}},
    {types: ['enum-value', 'constant'], style: {color: 'var(--code-constant)'}},
    {types: ['operator'], style: {color: 'var(--code-muted)'}},
    {types: ['string', 'char', 'attr-value', 'scalar', 'builtin'], style: {color: 'var(--ifm-color-primary)'}},
    {types: ['keyword', 'boolean', 'number', 'null'], style: {color: 'var(--rust-text)'}},
    {types: ['key', 'attr-name'], style: {color: 'var(--cyan-text)', fontWeight: '600'}},
  ],
};

const projectLinks = [
  {href: 'https://prokrust.ai/', label: 'Prokrust.ai'},
  {href: 'https://demo.prokrust.ai/', label: 'Demo'},
  {href: 'https://github.com/prokrust-ai', label: 'GitHub'},
];

export default {
  title: 'Prokrust documentation',
  tagline: 'Run predictive workloads on Kubernetes',
  url: 'https://docs.prokrust.ai',
  baseUrl: '/',
  trailingSlash: true,
  favicon: 'img/favicon.png',
  onBrokenLinks: 'throw',
  onBrokenAnchors: 'throw',
  markdown: {format: 'detect', mermaid: true, hooks: {onBrokenMarkdownLinks: 'throw'}},
  clientModules: ['./src/connectorRedirects.js'],
  // Forward query strings and field anchors from published URLs.
  plugins: [['@docusaurus/plugin-client-redirects', {
    redirects: [
      {from: '/reference/connectors/standalone/', to: '/operator/operations/independent-connectors/'},
      ...['adls', 'databricks', 'postgres', 'redshift', 'snowflake'].map(provider => ({
        from: '/reference/connectors/' + provider + '/1.0.0/',
        to: '/reference/connectors/' + provider + '/',
      })),
      {from: '/reference/connectors/synthetic/1.1.0-rc.1/', to: '/reference/connectors/synthetic/'},
    ],
  }]],
  presets: [['classic', {
    docs: {routeBasePath: '/', sidebarPath: './sidebars.js'},
    blog: false,
    theme: {customCss: './src/css/docs.css'},
  }]],
  themes: ['@docusaurus/theme-mermaid', ['@easyops-cn/docusaurus-search-local', {
    hashed: true, indexBlog: false, docsRouteBasePath: '/', highlightSearchTermsOnTargetPage: true,
  }]],
  themeConfig: {
    mermaid: {
      theme: {light: 'neutral', dark: 'dark'},
      options: {
        layout: 'dagre',
        fontFamily: 'system-ui, sans-serif',
        flowchart: {
          look: 'classic', minNodeWidth: 0, nodeSpacing: 12, rankSpacing: 30, padding: 6,
          subGraphTitleMargin: {top: 0, bottom: 12},
        },
      },
    },
    colorMode: {respectPrefersColorScheme: true},
    navbar: {
      logo: {alt: 'Prokrust', src: 'img/prokrust-light.png', srcDark: 'img/prokrust-dark.png', href: '/', target: '_self'},
      items: [
        {to: '/overview/', label: 'Overview', position: 'left'},
        {to: '/architecture/', label: 'Architecture', position: 'left'},
        {to: '/operator/', label: 'Operator guide', position: 'left'},
        // The language references retain their published /user/sdk/<language>/reference/ URLs.
        {to: '/user/', label: 'User guide', position: 'left', activeBaseRegex: '^/user/(?!sdk/[^/]+/reference/)'},
        {to: '/reference/', label: 'Reference Doc', position: 'left', activeBaseRegex: '^/(reference/|user/sdk/[^/]+/reference/)'},
        ...projectLinks.map(link => ({...link, position: 'right', className: 'project-link'})),
        {type: 'dropdown', label: 'Links', position: 'right', className: 'project-menu', items: projectLinks},
      ],
    },
    prism: {theme: syntax, darkTheme: syntax, additionalLanguages: ['bash', 'java', 'protobuf', 'yaml']},
  },
};
