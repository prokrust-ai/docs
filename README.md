# Prokrust documentation

Docusaurus source for `docs.prokrust.ai`. The retail quickstart follows real purchases through training and batch prediction. The reference includes Kubernetes resources generated from the pinned public CRD chart, connector schemas, and the public RPC reference.

## Local development

Use Node.js 22.13 or newer and pnpm 11.25.0.

```sh
pnpm install --frozen-lockfile
pnpm start
```

`pnpm build` regenerates the Kubernetes pages, checks the example against the CRD and provider schemas, validates internal links, and builds the static site and local search index. Use `pnpm serve` to preview the production build with search. These checks run without a cluster.

## Publishing

A maintainer adds `ci/run` to build a reviewed pull request. After a push to the PR, review the new commit and remove and reapply the label. On each push to `main`, GitHub Actions uploads the built site and deploys it to [docs.prokrust.ai](https://docs.prokrust.ai/) through GitHub Pages.

## Update contract inputs

`contracts/releases.json` pins the Kubernetes chart source and provider schemas independently. The versions identify the inputs used to build this reference.

- **Kubernetes.** Select a [public CRD chart](https://github.com/prokrust-ai/helm-charts/tree/main/charts/prokrust-crds) revision. [Fetch its dependencies](#generate-the-kubernetes-reference) before copying files from Git. Replace the contents of `contracts/kubernetes/` with its `Chart.yaml`, `Chart.lock`, `files/` and `charts/`. For older releases with `files/connector-crds.lock.json`, use the contents of `files/` alone. The reference includes all served core resources and every locked connector, even when disabled by default.
- **Connector configuration.** Keep each published version's schemas under `contracts/<connector>/<release>/`. Use one guide at `docs/reference/connectors/<provider>/index.mdx`. Link it directly from Connectors and import its pinned schemas. When changing the release, keep the guide URL and field anchors stable. Update the pin and schema digests in `contracts/releases.json` when the quickstart changes. Preserve older schema files and redirects for published URLs.
- **Public APIs.** The RPC bundle comes from the owning protobuf descriptors and leading comments. See [Generate the public API reference](#generate-the-public-api-reference).

### Retail example

The walkthrough generates GitHub table manifests and Connect requests from the same table definitions as the S3 guide. See `scripts/retail-example.mjs`. Check dataset updates against the [pinned public manifest](https://github.com/prokrust-ai/datasets/blob/e78434217f72860a6c3c2ba698de0693d5b42c9a/uci-retail/v1/manifest.json), including hashes, sizes, row counts and table names.

The base reference chart predates the standalone GitHub provider. Refresh `contracts/examples/github/{connection-v1,selector-v1}.json` from the [provider release assets](https://github.com/prokrust-ai/connector-github/releases/tag/v1.1.2). Verify both files against the schema digests in `descriptor.json`. For each independently installed provider, update the release links in its connector guide. Match the source commit and both OCI digests in `docs/operator/operations/independent-connectors.mdx` to that release. Run its verification commands against the signed charts. For `contracts/examples/training-run-spec.json`, extract the `TrainingRunSpec` entry from the [Go SDK 0.3.0 schemas](https://github.com/prokrust-ai/prokrust-go/blob/v0.3.0/model/schemas.gen.json). Run `pnpm build` to validate both source paths and the prediction workflow.

The default build consumes the checked-in inputs. Public API examples target the reader's installation and use copyable requests.

## Generate the Kubernetes reference

The public build combines the pinned Kubernetes schemas with `contracts/resource-reference.json`. The bundle contains field descriptions, the controller's condition catalog, and tested status examples. Each entry identifies its full API group, version, and kind. The saved input includes the pinned manifest’s byte digest and canonical JSON digests for the documented OpenAPI schema and controller export. Public builds can run without source checkouts, registry access, or a cluster.

From this repository, run the source workflow with local checkouts of the Rust API, operator, connector SDK and providers. `CONNECTORS_DIR` contains the `sdk` checkout alongside one checkout per provider. The producer tools use Cargo, Helm, and Python 3.11 or later. Cargo needs access to the dependencies pinned in the producer lockfiles.

```sh
pnpm refresh:reference --api "$API_REPO" --operator "$OPERATOR_REPO" --connectors "$CONNECTORS_DIR"
pnpm refresh:reference --api "$API_REPO" --operator "$OPERATOR_REPO" --connectors "$CONNECTORS_DIR" --check
pnpm build
```

The core API generates its CRDs from Rust. The operator exercises its status writers and exports one JSON document per kind into the system chart’s `files/reference/`. Each provider supplies its rendered connection CRD. The SDK exports the provider’s status contract into the runtime chart’s `files/reference/`. A change to a condition, reason, message in an example, or field explanation belongs in its producer.

To import a release, extract matching `prokrust-crds` and `prokrust-system` charts into one directory. If you use a checkout of the public Helm repository, set `CHARTS_DIR` to its `charts/` directory. Download the locked dependencies from Harbor first.

```sh
helm dependency build --skip-refresh "$CHARTS_DIR/prokrust-crds"
helm dependency build --skip-refresh "$CHARTS_DIR/prokrust-system"
```

Keep both charts’ dependencies in their respective `charts/` directories. The importer matches each connector's CRD to its controller version. It checks both chart locks and reads expanded directories or `.tgz` archives locally. Reading archives requires `tar`.

For older System releases without bundled controllers, extract each matching `connector-<provider>` chart alongside System. When System declares controllers, the importer ignores standalone charts.

```sh
pnpm refresh:reference --charts "$CHARTS_DIR"
pnpm refresh:reference --charts "$CHARTS_DIR" --check
pnpm build
```

To refresh one existing resource, pass its producer CRD and controller JSON with `--crd FILE --controller FILE`. The importer checks the resource’s identity and validation schema against the pinned chart before replacing its entry. For Graph, the previous `refresh:graph` command uses this same bundle. Review changes in `contracts/resource-reference.json` before adopting a new pin.

### Refresh selected core resources

`contracts/releases.json` records the base chart in `crds`. Each entry in `coreReferences` pins the source chart and System controller exports for the listed resource identities. Retain the base connector lock when updating a subset of core resources. Use the same release for both charts. Copy each selected CRD without editing it. Import its paired controller file and run the drift check. For example, for the training run use the following commands.

```sh
CRD="$CHARTS_DIR/prokrust-crds/files/crds/ml.prokrust.ai_trainingruns.yaml"
CONTROLLER="$CHARTS_DIR/prokrust-system/files/reference/trainingrun-v1beta1.json"
cp "$CRD" contracts/kubernetes/crds/
pnpm refresh:reference --crd "$CRD" --controller "$CONTROLLER"
pnpm refresh:reference --crd "$CRD" --controller "$CONTROLLER" --check
```

Review the generated field descriptions, status example and validation source link. When replacing the entire reference with one release, remove the superseded `coreReferences` entries.

## Authoring

See the [documentation style guide](STYLE.md) for page structure, action tabs, examples, and terminology.

## Generate the public API reference

The production build uses the checked-in public RPC bundle in `contracts/rpc-reference.json`. The API reference describes the imported source revision. A client calling an older installation must use the methods and fields available in that installation.

For an RPC change, check out the three owning schema modules and install Buf. Use the module roots that contain `buf.yaml`. Build the public bundle and verify that it is reproducible.

```sh
pnpm refresh:api --control "$CONTROL_PROTO" --protocol "$CONNECTOR_PROTOCOL" --license "$LICENSE_PROTO"
pnpm refresh:api --control "$CONTROL_PROTO" --protocol "$CONNECTOR_PROTOCOL" --license "$LICENSE_PROTO" --check
pnpm build
```

The importer follows types reachable from public services. Buf decodes the examples against the method signatures. The public bundle includes descriptions, examples and a SHA-256 fingerprint for each module's public API.

Write the description first. Use a separate Markdown paragraph for the audience of a service and for each example label. Keep blank lines inside the leading comment.

````protobuf
// Check whether the provider is ready.
//
// **Audience** Provider
service ExampleService {
  // Read the current state.
  //
  // **Request**
  //
  // ```json
  // {}
  // ```
  //
  // **Response**
  //
  // ```json
  // {
  //   "ready": true
  // }
  // ```
  rpc Check(CheckRequest) returns (CheckResponse);
}
````

- Use `Installation`, `Provider`, `Licensing` or `Private` after the bold audience label. Private services and their private types stay out of the site.
- Use two spaces for each level of ProtoJSON. For a stream, show one message and identify the event in the description.
- For an RPC that always returns an unimplemented error, replace the response with **Unimplemented error** and a JSON block containing the Connect code and message.
- For troubleshooting, put **Errors** above a list. Start each bullet with the Connect code in backticks and tell readers what to check.
- For a field, put **Example** before an inline JSON value such as `"42"`.
