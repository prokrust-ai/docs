// Extract the public reference directly from an unpacked prokrust-go module.
// Run go run scripts/sdk/go.go DIR > contracts/sdk/go.json. No SDK build is needed.
package main

import (
	"encoding/json"
	"go/ast"
	"go/parser"
	"go/printer"
	"go/token"
	"log"
	"os"
	"path/filepath"
	"slices"
	"strings"
)

type method struct {
	Name        string `json:"name"`
	Signature   string `json:"signature"`
	RPC         string `json:"rpc,omitempty"`
	Description string `json:"description,omitempty"`
}

type declaration struct {
	Name        string `json:"name"`
	Definition  string `json:"definition"`
	Description string `json:"description,omitempty"`
}

var reference struct {
	Methods []method      `json:"methods"`
	Types   []declaration `json:"types"`
}

var files = token.NewFileSet()

func render(node ast.Node) string {
	var out strings.Builder
	config := printer.Config{Mode: printer.UseSpaces, Tabwidth: 4}
	if err := config.Fprint(&out, files, node); err != nil {
		log.Fatal(err)
	}
	return strings.ReplaceAll(out.String(), "\n\n", "\n")
}

func prose(doc *ast.CommentGroup) string {
	return strings.Join(strings.Fields(doc.Text()), " ")
}

// Resources and Runs embed operations that target different RPCs on each client.
func mappings(receiver, name string) map[string]string {
	switch receiver {
	case "Resources", "Runs":
		calls := map[string]string{}
		for prefix, kind := range map[string]string{"Tables": "Table", "Training": "TrainingRun", "Prediction": "PredictionRun"} {
			if receiver == "Runs" && prefix == "Tables" {
				continue
			}
			rpc := "Get" + kind
			if name == "List" || name == "All" {
				rpc = "List" + kind + "s"
			}
			calls["client."+prefix+"."+name] = rpc
		}
		return calls
	case "TrainingClient", "PredictionClient":
		prefix := strings.TrimSuffix(receiver, "Client")
		rpc := map[string]string{
			"Create":  "Create" + prefix + "Run",
			"Report":  "GetTrainingRunReport",
			"Files":   "ListPredictionRunFiles",
			"Preview": "PreviewPredictionRun",
		}[name]
		if rpc == "" {
			log.Fatal("Unmapped run method: ", name)
		}
		return map[string]string{"client." + prefix + "." + name: rpc}
	case "Report":
		return map[string]string{"report." + name: ""}
	case "Client":
		rpc := strings.TrimSuffix(name, "ByName")
		switch name {
		case "AllSourceConnections":
			rpc = "ListSourceConnections"
		case "DeletePredictionQueryCascade":
			rpc = "DeletePredictionQuery"
		case "DeleteTrainingStudyWithChildren":
			rpc = "DeleteTrainingStudy"
		}
		return map[string]string{"client." + name: rpc}
	}
	log.Fatal("Unknown Go receiver: ", receiver)
	return nil
}

func addMethod(pkg string, fn *ast.FuncDecl) {
	name := fn.Name.Name
	calls := map[string]string{pkg + "." + name: ""}
	description := prose(fn.Doc)
	if fn.Recv != nil {
		receiver := strings.TrimPrefix(render(fn.Recv.List[0].Type), "*")
		if pkg == "model" {
			calls = map[string]string{"model." + receiver + "." + name: ""}
			description = map[string]string{
				"ConnectionType": "Returns the provider’s registered API version and connection kind.",
				"SchemaVersion":  "Returns the schema version for this source selector.",
				"MarshalJSON":    "Encodes the connection reference and selector together.",
				"UnmarshalJSON":  "Decodes the registered connection type and its matching selector.",
			}[name]
		} else {
			calls = mappings(receiver, name)
		}
	} else if pkg == "model" && strings.HasSuffix(name, "Connection") {
		description = "Returns the connection type for " + strings.TrimSuffix(name, "Connection") + "."
	}
	signature := strings.TrimPrefix(render(fn.Type), "func")
	for path, rpc := range calls {
		if rpc == "" && description == "" {
			log.Fatal("No helper documentation for ", path)
		}
		reference.Methods = append(reference.Methods, method{path, path + signature, rpc, description})
	}
}

func addType(prefix string, spec *ast.TypeSpec, description string) {
	name := spec.Name.Name
	// The generated comments on nested records describe one particular caller.
	// Only reuse them for complete specs, whose purpose is unambiguous.
	if strings.HasPrefix(description, name+". ") {
		if strings.HasSuffix(name, "Spec") {
			description = strings.TrimPrefix(description, name+". ")
		} else {
			description = ""
		}
	}
	var optional []string
	ast.Inspect(spec, func(node ast.Node) bool {
		switch x := node.(type) {
		case *ast.Field:
			// A nil map or slice can be omitted only where the model specifies omitzero.
			if x.Tag != nil && strings.Contains(x.Tag.Value, ",omitzero") {
				switch x.Type.(type) {
				case *ast.ArrayType, *ast.MapType:
					optional = append(optional, x.Names[0].Name)
				}
			}
			x.Tag, x.Doc, x.Comment = nil, nil, nil
		case *ast.StructType:
			x.Incomplete = false
		case *ast.InterfaceType:
			if x.Incomplete {
				description += " Only SDK models implement this interface."
			}
			x.Incomplete = false
		}
		return true
	})
	if len(optional) > 0 {
		description += " The SDK omits nil values for " + strings.Join(optional, ", ") + "."
	}
	reference.Types = append(reference.Types, declaration{prefix + name, "type " + render(spec), strings.TrimSpace(description)})
}

// Attach the SDK's constants to their type, including aliases of generated enums.
func owner(prefix string, spec *ast.ValueSpec) string {
	if spec.Type != nil {
		return prefix + render(spec.Type)
	}
	key, _, _ := strings.Cut(render(spec.Values[0]), "_")
	return map[string]string{
		"api.CancellationDisposition": "CancelBuildResponse",
		"api.WatchEventType":          "WatchEvent",
		"api.LicenseReportScope":      "LicenseScope",
	}[key]
}

func readFile(path string, constants map[string][]string) {
	file, err := parser.ParseFile(files, path, nil, parser.ParseComments|parser.SkipObjectResolution)
	if err != nil {
		log.Fatal(err)
	}
	ast.FileExports(file)
	pkg := file.Name.Name
	prefix := ""
	if pkg == "model" {
		prefix = "model."
	}
	for _, decl := range file.Decls {
		switch d := decl.(type) {
		case *ast.FuncDecl:
			addMethod(pkg, d)
		case *ast.GenDecl:
			for _, item := range d.Specs {
				description := prose(d.Doc)
				switch spec := item.(type) {
				case *ast.TypeSpec:
					addType(prefix, spec, description)
				case *ast.ValueSpec:
					if d.Tok == token.CONST {
						key := owner(prefix, spec)
						constants[key] = append(constants[key], render(spec))
						continue
					}
					if spec.Doc != nil {
						description = prose(spec.Doc)
					}
					name := spec.Names[0].Name
					if !strings.HasPrefix(name, "Err") {
						log.Fatal("Unexpected public variable ", name)
					}
					reference.Types = append(reference.Types, declaration{name, "var " + name + " error", description})
				}
			}
		}
	}
}

func scan(dir string) {
	constants := map[string][]string{}
	paths, err := filepath.Glob(filepath.Join(dir, "*.go"))
	if err != nil || len(paths) == 0 {
		log.Fatal("No Go declarations in ", dir)
	}
	for _, path := range paths {
		if !strings.HasSuffix(path, "_test.go") {
			readFile(path, constants)
		}
	}
	for i, t := range reference.Types {
		if lines := constants[t.Name]; len(lines) > 0 {
			reference.Types[i].Definition += "\n\nconst (\n    " + strings.Join(lines, "\n    ") + "\n)"
			delete(constants, t.Name)
		}
	}
	if len(constants) > 0 {
		log.Fatal("Unmatched constants: ", constants)
	}
}

func main() {
	if len(os.Args) != 2 {
		log.Fatal("usage: go run scripts/sdk/go.go GO_MODULE_DIR")
	}
	scan(os.Args[1])
	scan(filepath.Join(os.Args[1], "model"))
	slices.SortFunc(reference.Methods, func(a, b method) int { return strings.Compare(a.Name, b.Name) })
	slices.SortFunc(reference.Types, func(a, b declaration) int { return strings.Compare(a.Name, b.Name) })
	enc := json.NewEncoder(os.Stdout)
	enc.SetIndent("", "  ")
	enc.SetEscapeHTML(false)
	if err := enc.Encode(reference); err != nil {
		log.Fatal(err)
	}
}
