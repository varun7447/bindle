package payload

import (
	"bytes"
	"context"
	"encoding/xml"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/bindle-ai/bindle/backend/internal/awsv4"
)

// S3Store keeps objects in an S3 bucket. Requests are signed with AWS
// Signature Version 4 (standard library only); credentials come from the
// environment or the ECS task role.
type S3Store struct {
	Bucket   string
	Prefix   string // optional key prefix, no slashes at either end
	Region   string
	Creds    awsv4.CredentialsProvider
	HTTP     *http.Client
	Endpoint string // tests only: base URL, path-style addressing
	Now      func() time.Time
}

func (s *S3Store) objectURL(key string) string {
	k := key
	if s.Prefix != "" {
		k = s.Prefix + "/" + key
	}
	if s.Endpoint != "" {
		return strings.TrimRight(s.Endpoint, "/") + "/" + s.Bucket + "/" + awsv4.URIEncodePath(k)
	}
	return "https://" + s.Bucket + ".s3." + s.Region + ".amazonaws.com/" + awsv4.URIEncodePath(k)
}

// Put implements Store.
func (s *S3Store) Put(ctx context.Context, key string, data []byte) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodPut, s.objectURL(key), bytes.NewReader(data))
	if err != nil {
		return err
	}
	req.ContentLength = int64(len(data))
	req.Header.Set("Content-Type", "text/plain; charset=utf-8")
	resp, err := s.do(req, data)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return s3Error(resp)
	}
	return nil
}

// Get implements Store.
func (s *S3Store) Get(ctx context.Context, key string, max int64) ([]byte, bool, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, s.objectURL(key), nil)
	if err != nil {
		return nil, false, err
	}
	resp, err := s.do(req, nil)
	if err != nil {
		return nil, false, err
	}
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusNotFound {
		return nil, false, ErrNotFound
	}
	if resp.StatusCode != http.StatusOK {
		return nil, false, s3Error(resp)
	}
	return readCapped(resp.Body, max)
}

type listObjectsV2Response struct {
	Contents []struct {
		Key string `xml:"Key"`
	} `xml:"Contents"`
	IsTruncated           bool   `xml:"IsTruncated"`
	NextContinuationToken string `xml:"NextContinuationToken"`
}

// DeleteBefore removes canonical payload objects whose date path is older
// than cutoff. Listing is scoped to the configured payload prefix and each
// object is deleted individually to keep the implementation compatible with
// S3-compatible stores used in tests and self-hosted deployments.
func (s *S3Store) DeleteBefore(ctx context.Context, cutoff time.Time) (int64, error) {
	var deleted int64
	var token string
	for {
		q := url.Values{"list-type": {"2"}, "prefix": {s.objectPrefix()}}
		if token != "" {
			q.Set("continuation-token", token)
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, s.bucketURL()+"?"+q.Encode(), nil)
		if err != nil {
			return deleted, err
		}
		resp, err := s.do(req, nil)
		if err != nil {
			return deleted, err
		}
		var listing listObjectsV2Response
		decodeErr := xml.NewDecoder(resp.Body).Decode(&listing)
		resp.Body.Close()
		if decodeErr != nil {
			return deleted, decodeErr
		}
		for _, object := range listing.Contents {
			key := s.keyWithoutPrefix(object.Key)
			parts := strings.Split(key, "/")
			if len(parts) < 4 || parts[0] != "tenants" {
				continue
			}
			day, err := time.Parse("2006.01.02", parts[2])
			if err != nil || !day.Before(cutoff.UTC().Truncate(24*time.Hour)) {
				continue
			}
			if err := s.delete(ctx, key); err != nil {
				return deleted, err
			}
			deleted++
		}
		if !listing.IsTruncated || listing.NextContinuationToken == "" {
			return deleted, nil
		}
		token = listing.NextContinuationToken
	}
}

func (s *S3Store) objectPrefix() string {
	if s.Prefix == "" {
		return "tenants/"
	}
	return strings.Trim(s.Prefix, "/") + "/tenants/"
}

func (s *S3Store) bucketURL() string {
	if s.Endpoint != "" {
		return strings.TrimRight(s.Endpoint, "/") + "/" + s.Bucket + "/"
	}
	return "https://" + s.Bucket + ".s3." + s.Region + ".amazonaws.com/"
}

func (s *S3Store) keyWithoutPrefix(key string) string {
	prefix := strings.Trim(s.Prefix, "/")
	if prefix == "" {
		return key
	}
	return strings.TrimPrefix(key, prefix+"/")
}

func (s *S3Store) delete(ctx context.Context, key string) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodDelete, s.objectURL(key), nil)
	if err != nil {
		return err
	}
	resp, err := s.do(req, nil)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusNoContent && resp.StatusCode != http.StatusOK {
		return s3Error(resp)
	}
	return nil
}

func (s *S3Store) do(req *http.Request, body []byte) (*http.Response, error) {
	creds, err := s.Creds.Retrieve(req.Context())
	if err != nil {
		return nil, fmt.Errorf("payload: credentials: %w", err)
	}
	now := time.Now
	if s.Now != nil {
		now = s.Now
	}
	awsv4.Sign(req, body, creds, s.Region, "s3", now().UTC())
	hc := s.HTTP
	if hc == nil {
		hc = &http.Client{Timeout: 30 * time.Second}
	}
	return hc.Do(req)
}

func s3Error(resp *http.Response) error {
	msg, _ := io.ReadAll(io.LimitReader(resp.Body, 1024))
	var code string
	if i := bytes.Index(msg, []byte("<Code>")); i >= 0 {
		if j := bytes.Index(msg[i:], []byte("</Code>")); j > 0 {
			code = string(msg[i+6 : i+j])
		}
	}
	return fmt.Errorf("payload: s3 HTTP %d %s", resp.StatusCode, code)
}
