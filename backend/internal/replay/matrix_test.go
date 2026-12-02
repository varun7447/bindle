package replay

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
)

type matrixProvider struct{}

func (matrixProvider) Run(_ context.Context, model, _ string, _ string, _ []Message, _ int, _ *float64) (Result, error) {
	return Result{Model: model, Output: model + " output"}, nil
}

func TestValidateMatrixBoundsAndIDs(t *testing.T) {
	base := MatrixVariant{
		ID: "one", Provider: "openai", Model: "gpt-test", APIKey: "key-12345678",
		Messages: []Message{{Role: "user", Content: "hello"}},
	}
	if err := ValidateMatrix([]MatrixVariant{base}); err == nil {
		t.Fatal("accepted a single variant")
	}
	if err := ValidateMatrix([]MatrixVariant{base, base}); err == nil {
		t.Fatal("accepted duplicate variant IDs")
	}
	other := base
	other.ID = "two"
	tooMany := []MatrixVariant{base, other, {ID: "three", Provider: "openai", Model: "gpt-test", APIKey: "key-12345678", Messages: base.Messages}, {ID: "four", Provider: "openai", Model: "gpt-test", APIKey: "key-12345678", Messages: base.Messages}, {ID: "five", Provider: "openai", Model: "gpt-test", APIKey: "key-12345678", Messages: base.Messages}}
	if err := ValidateMatrix(tooMany); err == nil {
		t.Fatal("accepted too many variants")
	}
}

func TestRunMatrixIsBoundedAndDoesNotReturnKeys(t *testing.T) {
	variants := []MatrixVariant{
		{ID: "one", Label: "first", Provider: "openai", Model: "gpt-one", APIKey: "secret-key-1", Messages: []Message{{Role: "user", Content: "hello"}}},
		{ID: "two", Label: "second", Provider: "openai", Model: "gpt-two", APIKey: "secret-key-2", Messages: []Message{{Role: "user", Content: "hello"}}},
	}
	results, err := (&Runner{Providers: map[string]Provider{"openai": matrixProvider{}}}).RunMatrix(context.Background(), variants)
	if err != nil || len(results) != 2 {
		t.Fatalf("results = %#v, err = %v", results, err)
	}
	raw, err := json.Marshal(results)
	if err != nil {
		t.Fatal(err)
	}
	body := string(raw)
	if strings.Contains(body, "secret-key") {
		t.Fatalf("matrix result leaked an API key: %s", body)
	}
	if results[0].Result == nil || results[1].Result == nil || results[0].Result.Output == results[1].Result.Output {
		t.Fatalf("unexpected results: %#v", results)
	}
}
