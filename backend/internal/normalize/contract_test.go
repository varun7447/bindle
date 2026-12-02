package normalize

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"sort"
	"strings"
	"testing"

	"github.com/bindle-ai/bindle/backend/internal/model"
)

// Contract fixtures are intentionally JSON so a framework upgrade can update
// source spans and expected canonical fields without changing Go test code.
// They are replayed through the same Normalizer used by ingest.
type contractFile struct {
	Version   int            `json:"version"`
	Framework string         `json:"framework"`
	Release   string         `json:"release"`
	Cases     []contractCase `json:"cases"`
}

type contractCase struct {
	Name   string                 `json:"name"`
	Span   model.Span             `json:"span"`
	Expect map[string]interface{} `json:"expect"`
}

func TestNormalizerContractFixtures(t *testing.T) {
	dir := filepath.Join("testdata", "contracts")
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	var files []string
	for _, entry := range entries {
		if !entry.IsDir() && strings.HasSuffix(entry.Name(), ".json") {
			files = append(files, entry.Name())
		}
	}
	sort.Strings(files)
	if len(files) == 0 {
		t.Fatal("no normalizer contract fixtures found")
	}

	for _, file := range files {
		file := file
		t.Run(file, func(t *testing.T) {
			var fixture contractFile
			data, err := os.ReadFile(filepath.Join(dir, file))
			if err != nil {
				t.Fatal(err)
			}
			if err := json.Unmarshal(data, &fixture); err != nil {
				t.Fatal(err)
			}
			if fixture.Version != 1 {
				t.Fatalf("unsupported fixture version %d", fixture.Version)
			}
			if fixture.Framework == "" || fixture.Release == "" {
				t.Fatal("framework and release metadata are required")
			}
			if len(fixture.Cases) < 4 {
				t.Fatalf("want success, failure, tool and content cases; got %d", len(fixture.Cases))
			}

			for _, tc := range fixture.Cases {
				tc := tc
				t.Run(tc.Name, func(t *testing.T) {
					if tc.Span.ScopeVersion == "" {
						t.Fatalf("fixture must record the source release")
					}
					n := newN()
					first := n.Normalize("fixture-tenant-a", tc.Span)
					second := n.Normalize("fixture-tenant-b", tc.Span)
					if first.TenantID != "fixture-tenant-a" || second.TenantID != "fixture-tenant-b" {
						t.Fatalf("tenant was not taken from the authenticated input: %q / %q", first.TenantID, second.TenantID)
					}
					if !reflect.DeepEqual(contractView(first), contractView(second)) {
						t.Fatal("normalized output depends on tenant; fixture output must be tenant-independent")
					}
					assertContract(t, file+"/"+tc.Name, tc.Expect, contractView(first))
				})
			}
		})
	}
}

func contractView(st model.Step) map[string]interface{} {
	// JSON round-tripping gives fixture comparisons the same number and array
	// representations as encoding/json uses for fixture input.
	b, _ := json.Marshal(map[string]interface{}{
		"name":             st.Name,
		"type":             st.Type,
		"status":           st.Status,
		"framework":        st.Framework,
		"agent_name":       st.AgentName,
		"agent_version":    st.AgentVersion,
		"provider":         st.Provider,
		"model":            st.Model,
		"tool_name":        st.ToolName,
		"input_tokens":     st.InputTokens,
		"output_tokens":    st.OutputTokens,
		"cost_usd":         st.CostUSD,
		"cost_known":       st.CostKnown,
		"input":            st.Input,
		"output":           st.Output,
		"error_message":    st.ErrorMessage,
		"security_flags":   st.SecurityFlags,
		"security_reasons": st.SecurityReasons,
		"links":            st.Links,
		"attributes":       st.Attributes,
	})
	var out map[string]interface{}
	_ = json.Unmarshal(b, &out)
	return out
}

func assertContract(t *testing.T, name string, expected, actual map[string]interface{}) {
	t.Helper()
	var failures []string
	for key, want := range expected {
		switch key {
		case "input_contains":
			for _, part := range stringsFrom(want) {
				if !strings.Contains(stringValue(actual["input"]), part) {
					failures = append(failures, fmt.Sprintf("input: missing %q", part))
				}
			}
		case "output_contains":
			for _, part := range stringsFrom(want) {
				if !strings.Contains(stringValue(actual["output"]), part) {
					failures = append(failures, fmt.Sprintf("output: missing %q", part))
				}
			}
		case "attributes_absent":
			attrs, _ := actual["attributes"].(map[string]interface{})
			for _, key := range stringsFrom(want) {
				if _, ok := attrs[key]; ok {
					failures = append(failures, fmt.Sprintf("attributes.%s: unexpectedly present", key))
				}
			}
		default:
			if got, ok := actual[key]; !ok {
				failures = append(failures, fmt.Sprintf("%s: missing (want %s)", key, formatValue(want)))
			} else if !reflect.DeepEqual(want, got) {
				failures = append(failures, fmt.Sprintf("%s: got %s, want %s", key, formatValue(got), formatValue(want)))
			}
		}
	}
	if len(failures) > 0 {
		t.Fatalf("%s contract mismatch:\n- %s", name, strings.Join(failures, "\n- "))
	}
}

func stringsFrom(v interface{}) []string {
	values, _ := v.([]interface{})
	out := make([]string, 0, len(values))
	for _, value := range values {
		out = append(out, stringValue(value))
	}
	return out
}

func stringValue(v interface{}) string {
	s, _ := v.(string)
	return s
}

func formatValue(v interface{}) string {
	b, _ := json.Marshal(v)
	return string(b)
}
