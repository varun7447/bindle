package gateway

import (
	"bufio"
	"bytes"
	"encoding/json"
	"strings"
)

type usage struct {
	Model                string
	InputTokens          int64
	OutputTokens         int64
	CachedTokens         int64
	CacheCreationTokens  int64
	HasTokenUsage        bool
	CacheReadInputTokens int64
}

func requestModel(body []byte) string {
	var v struct {
		Model string `json:"model"`
	}
	if json.Unmarshal(body, &v) == nil {
		return strings.TrimSpace(v.Model)
	}
	return ""
}

// parseUsage accepts both ordinary JSON responses and provider SSE streams.
// It intentionally reads only usage metadata; prompts and completions are
// never copied into the emitted gateway step.
func parseUsage(provider, fallbackModel string, body []byte) usage {
	var out usage
	if len(bytes.TrimSpace(body)) == 0 {
		out.Model = fallbackModel
		return out
	}
	if u, ok := parseUsageObject(provider, fallbackModel, body); ok {
		return u
	}

	scanner := bufio.NewScanner(bytes.NewReader(body))
	scanner.Buffer(make([]byte, 1024), 2<<20)
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if !strings.HasPrefix(line, "data:") {
			continue
		}
		data := strings.TrimSpace(strings.TrimPrefix(line, "data:"))
		if data == "" || data == "[DONE]" {
			continue
		}
		if u, ok := parseUsageObject(provider, fallbackModel, []byte(data)); ok {
			out = mergeUsage(out, u)
		}
	}
	return out
}

func parseUsageObject(provider, fallbackModel string, body []byte) (usage, bool) {
	var raw struct {
		Model string `json:"model"`
		Usage struct {
			PromptTokens         int64 `json:"prompt_tokens"`
			CompletionTokens     int64 `json:"completion_tokens"`
			InputTokens          int64 `json:"input_tokens"`
			OutputTokens         int64 `json:"output_tokens"`
			CacheReadInputTokens int64 `json:"cache_read_input_tokens"`
			CacheCreationTokens  int64 `json:"cache_creation_input_tokens"`
			InputTokensDetails   struct {
				CachedTokens int64 `json:"cached_tokens"`
			} `json:"input_tokens_details"`
			PromptTokensDetails struct {
				CachedTokens int64 `json:"cached_tokens"`
			} `json:"prompt_tokens_details"`
		} `json:"usage"`
	}
	if err := json.Unmarshal(body, &raw); err != nil {
		return usage{}, false
	}
	u := usage{Model: strings.TrimSpace(raw.Model)}
	if u.Model == "" {
		u.Model = fallbackModel
	}
	switch strings.ToLower(provider) {
	case "anthropic":
		u.InputTokens = raw.Usage.InputTokens
		u.OutputTokens = raw.Usage.OutputTokens
		u.CacheReadInputTokens = raw.Usage.CacheReadInputTokens
		u.CacheCreationTokens = raw.Usage.CacheCreationTokens
		u.CachedTokens = u.CacheReadInputTokens
	default:
		u.InputTokens = raw.Usage.PromptTokens
		if u.InputTokens == 0 {
			u.InputTokens = raw.Usage.InputTokens
		}
		u.OutputTokens = raw.Usage.CompletionTokens
		if u.OutputTokens == 0 {
			u.OutputTokens = raw.Usage.OutputTokens
		}
		u.CachedTokens = raw.Usage.PromptTokensDetails.CachedTokens
		if u.CachedTokens == 0 {
			u.CachedTokens = raw.Usage.InputTokensDetails.CachedTokens
		}
	}
	u.HasTokenUsage = u.InputTokens != 0 || u.OutputTokens != 0 || u.CachedTokens != 0 || u.CacheCreationTokens != 0
	return u, u.Model != "" || u.HasTokenUsage
}

func mergeUsage(left, right usage) usage {
	if right.Model != "" {
		left.Model = right.Model
	}
	if right.InputTokens != 0 {
		left.InputTokens = right.InputTokens
	}
	if right.OutputTokens != 0 {
		left.OutputTokens = right.OutputTokens
	}
	if right.CachedTokens != 0 {
		left.CachedTokens = right.CachedTokens
	}
	if right.CacheCreationTokens != 0 {
		left.CacheCreationTokens = right.CacheCreationTokens
	}
	if right.CacheReadInputTokens != 0 {
		left.CacheReadInputTokens = right.CacheReadInputTokens
	}
	left.HasTokenUsage = left.HasTokenUsage || right.HasTokenUsage
	return left
}
