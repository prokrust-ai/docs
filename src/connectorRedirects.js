// The original pages still exist. Redirect only the sections that moved.
const installation = new Map([
  ['#standalone-sources', '#choose-a-connector'],
  ['#install-the-verified-crd', '#install-the-verified-crd'],
  ['#authorize-discovery-and-the-runtime', '#enable-discovery'],
  ['#configure-the-provider-controller', '#configure-the-provider-controller'],
  ['#check-source-access-separately', '#check-source-access-separately'],
]);
const github = new Map([
  ['#install-github-separately', '#choose-a-connector'],
  ['#verify-the-release', '#verify-both-signatures'],
  ['#install-the-connection-type', '#install-the-verified-crd'],
  ['#enable-discovery', '#enable-discovery'],
  ['#install-the-controller', '#install-the-controller'],
]);

export function onRouteDidUpdate({location: {pathname, search, hash}}) {
  const page = pathname.replace(/\/$/, '');
  let target;
  let provider;
  if (page === '/operator/installation/connector-providers') {
    target = installation.get(hash) ?? github.get(hash);
    if (github.has(hash)) provider = 'github';
  } else if (page === '/reference/connectors/github' && hash === '#verify-the-signed-charts') {
    target = '#verify-both-signatures';
    provider = 'github';
  }
  if (!target) return;
  const url = new URL('/operator/operations/independent-connectors/', window.location.origin);
  url.search = search;
  if (provider) url.searchParams.set('provider', provider);
  url.hash = target;
  window.location.replace(url);
}
