"""Extract the public Java SDK from an unpacked Maven sources JAR."""

import html
import json
import re
import sys
from pathlib import Path
from textwrap import fill


# Client helpers and overloads whose names differ from the RPC on the wire.
ALIASES = {
    "waitForTrainingRun": "GetTrainingRun",
    "waitForPredictionRun": "GetPredictionRun",
    "deletePredictionQueryCascade": "DeletePredictionQuery",
    "deleteTrainingStudyWithChildren": "DeleteTrainingStudy",
}
HELPERS = {
    "client.close": "Close the client and release its HTTP transport.",
    "ProkrustClient.Builder.build": "Create the client with exactly one configured token source.",
    "ProkrustClient.ResourcePages.hasNext": "Check for another page, even if the previous page was empty.",
    "ProkrustClient.TokenSource.read": "Supply the current raw ServiceAccount token for one request.",
    "DeletionReview.kind": "Read the kind of resource reviewed for deletion.",
    "DeletionReview.response": "Inspect permissions, blockers and dependent resources before deleting.",
    "DeletionReview.resource": "Read the resource and version covered by the review.",
    "RpcException.code": "Read the Connect error code in snake case.",
    "RpcException.httpStatus": "Read the HTTP status returned by the server.",
    "RunFailedException.run": "Inspect the last observed run and its status for diagnostics.",
    "SelectorConfig.forConnection": "Find the selector class for a registered connection kind.",
}

# Generated SDK records use one declaration per line and four spaces per
# nesting level. Match only direct members, excluding anonymous callbacks.
TYPE = re.compile(
    r"^(?P<indent> *)public (?P<header>(?:(?:static|final|sealed) )*"
    r"(?P<kind>record|class|interface|enum) (?P<name>\w+)[^{]*?)\s*"
    r"\{(?P<body>(?:\n.*?^(?P=indent))?)\}", re.M | re.S
)
METHOD = (r"(?P<signature>(?!record )(?:static )?[\w<>?,. \[\]]+? (?P<name>\w+)\([^()]*\)"
          r"(?:\s+throws [\w, ]+)?)\s*[{;]")
SERIALIZED = re.compile(r'@SerializedName\("[^"]+"\) ')


def compact(text):
    return html.unescape(" ".join(text.split()))


def comment(source, position):
    before = source[:position].rstrip()
    if before.endswith(("@Override", "@FunctionalInterface")):
        before = before.rsplit("@", 1)[0].rstrip()
    if not before.endswith("*/"):
        return ""
    return compact(re.sub(r"\n\s*\* ?", " ", before.rsplit("/**", 1)[-1][:-2]))


def methods(owner, kind, body, indent, rpcs, members):
    prefix = r"(?:public )?" if kind == "interface" else "public "
    for match in re.finditer("^" + indent + prefix + METHOD, body, re.M):
        method = match["name"]
        sig = compact(match["signature"])
        if kind == "record" and method not in ("from", "requireType"):
            members.append(sig)
            continue
        if owner in ("ConnectionSpec", "SelectorConfig") and method != "forConnection":
            members.append(sig)
            continue
        receiver = "client" if owner == "ProkrustClient" and not sig.startswith("static ") else owner
        name = receiver + "." + method
        if len(sig) > 82:
            sig = sig.replace(" throws ", "\n    throws ")
        if len(sig.splitlines()[0]) > 82:
            sig = multiline(sig)
        item = {"name": name, "signature": sig}
        rpc = ALIASES.get(method, method[0].upper() + method[1:])
        if receiver == "client" and rpc in rpcs:
            item["rpc"] = rpc
        doc = HELPERS.get(name) or comment(body, match.start())
        if method == "from":
            doc = f"Decode the saved {owner} from a resource. Unrecognized fields cause an IOException."
        if doc:
            item["description"] = doc.replace("a InferenceEndpoint", "an InferenceEndpoint")
        elif "rpc" not in item:
            raise ValueError(f"Missing description for {name}")
        yield item


def multiline(declaration):
    # Split after parameter names. Commas in generic types stay on the same line.
    prefix, args = declaration.split("(", 1)
    params, suffix = args.split(")", 1)
    params = re.sub(r" (\w+), ", r" \1,\n    ", params)
    return f"{prefix}(\n    {params}\n){suffix}"


def optionality(doc, declaration):
    params = re.findall(r"@param (\w+) (Required|Optional)\.", doc)
    fields = re.findall(r" (\w+)(?=,|\))", declaration)
    if [name for name, _ in params] != fields:
        raise ValueError(f"Missing component documentation for {declaration}")
    optional = [name for name, presence in params if presence == "Optional"]
    if not optional:
        return "All fields are required."
    if len(optional) == len(params):
        return "Each field is individually optional."
    if len(optional) == 1:
        return optional[0] + " is optional."
    return ", ".join(optional[:-1]) + " and " + optional[-1] + " are optional."


def collect(source, rpcs, output, parent=""):
    for match in TYPE.finditer(source):
        # Show record builders with their record, including every setter and build().
        if parent and match["name"] == "Builder" and parent != "ProkrustClient.":
            builder_methods = re.finditer("^" + match["indent"] + "    public " + METHOD, match["body"], re.M)
            setters = "".join("    " + compact(m["signature"]) + ";\n" for m in builder_methods)
            record = next(t for t in reversed(output["types"]) if t["name"] == parent[:-1])
            record["definition"] += "\n\nstatic final class Builder {\n" + setters + "}"
            continue
        owner = parent + match["name"]
        kind, body = match["kind"], match["body"]
        indent = match["indent"] + "    "
        doc = comment(source, match.start())
        header = SERIALIZED.sub("", compact(match["header"])).replace("( ", "(")
        entry = {"name": owner, "definition": header}
        members = []
        api = list(methods(owner, kind, body, indent, rpcs, members))
        if kind == "enum":
            cases = SERIALIZED.sub("", compact(body))
            entry["definition"] += " {\n" + fill(cases, initial_indent="    ", subsequent_indent="    ") + "\n}"
        elif kind == "record":
            entry["description"] = doc if owner == "ConnectorSelector" else optionality(doc, header)
            if owner == "RetryResources":
                entry["description"] = "Supply requests, limits or both."
            if len(header) > 82:
                entry["definition"] = multiline(header)
        elif " permits " in header:
            entry["definition"] = fill(header, width=82, subsequent_indent="    ")
        elif doc:
            entry["description"] = doc
        if members:
            entry["definition"] += " {\n" + "".join(f"    {sig};\n" for sig in members) + "}"
        output["types"].append(entry)
        output["methods"].extend(api)
        collect(body, rpcs, output, owner + ".")


def main(root):
    sdk = root / "ai/prokrust/sdk"
    client = (sdk / "ProkrustClient.java").read_text(encoding="utf-8")
    rpcs = set(re.findall(r'\w+ \+ "([A-Z]\w+)"', client))
    output = {"methods": [], "types": []}
    for source in sorted(sdk.rglob("*.java")):
        collect(source.read_text(encoding="utf-8"), rpcs, output)
    if missing := rpcs - {m.get("rpc") for m in output["methods"]}:
        raise ValueError(f"Missing methods for {sorted(missing)}")
    print(json.dumps(output, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main(Path(sys.argv[1]))
