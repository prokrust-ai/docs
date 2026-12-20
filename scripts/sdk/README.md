# Refresh the SDK references

The site uses the saved public declarations in `contracts/sdk/`. A normal build needs no SDK installation or registry access.

To refresh a language, unpack its published package. From the documentation root, run the corresponding command with the indicated directory. Use Python with `ast.unparse` and strict `zip` support. The TypeScript extractor needs the `typescript` package on the Node module path. For Rust, use the crate with its lockfile and dependencies available to Cargo.

```bash
python3 scripts/sdk/python.py "$WHEEL_DIR/prokrust" > contracts/sdk/python.json
NODE_PATH="$(npm root)" node scripts/sdk/typescript.cjs "$SDK_DIR/dist" > contracts/sdk/typescript.json
go run scripts/sdk/go.go "$GO_MODULE_DIR" > contracts/sdk/go.json
python3 scripts/sdk/java.py "$SOURCES_JAR_DIR" > contracts/sdk/java.json
python3 scripts/sdk/rust.py "$CRATE_DIR" > contracts/sdk/rust.json
```

Check the diff against the package's public exports and examples. Some methods share an RPC, including overloaded methods, paginators and waits. Keep the native signature of each call. Java record builders and Rust model constructors appear with their type declarations. Python entries include both clients.

Run `pnpm build`. Generation checks the installation operations, resource specs and unique declarations for each language. It also builds links to the API and Kubernetes references. When an SDK introduces an operation before the public API reference, include its purpose in `reference.mjs` and check its signatures in every client.

On each updated page, open a method, follow its spec and check the field guidance. Reload a permalink. Check the corresponding language tab on **Tune a model** in both themes and verify that copying the code preserves the program.
