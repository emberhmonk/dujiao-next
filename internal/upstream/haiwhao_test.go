package upstream

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"
	"time"

	"github.com/dujiao-next/internal/constants"
	siteconnectiondomain "github.com/dujiao-next/internal/modules/siteconnection/domain"
)

func TestHaiwhaoDocumentSignatureVector(t *testing.T) {
	raw := []byte(`{"sku_id":12000000,"quantity":1,"downstream_order_no":"DN20261205001"}`)
	if got := md5Hex(raw); got != "51115dd08441c8a9283590e55cb4fb59" {
		t.Fatalf("body digest = %s", got)
	}
	if got := Sign("TESTKEY1234567890", "POST", "/api/v1/upstream/orders", 1764900000, raw); got != "bae72a8fefc2377cf33160bc9db5d72fb82653959ddc418c478617a37ec189ea" {
		t.Fatalf("signature = %s", got)
	}
}

func newHaiwhaoTestAdapter(t *testing.T, handler http.HandlerFunc) *DujiaoNextAdapter {
	t.Helper()
	disableRequestPacing(t)
	server := httptest.NewServer(handler)
	t.Cleanup(server.Close)
	return NewDujiaoNextAdapter(&siteconnectiondomain.Connection{BaseURL: server.URL, ApiKey: "1000", ApiSecret: "test-secret", Protocol: constants.ConnectionProtocolHaiwhao}, t.TempDir())
}

func TestHaiwhaoSignedWireRequests(t *testing.T) {
	a := newHaiwhaoTestAdapter(t, func(w http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		ts, _ := strconv.ParseInt(r.Header.Get(HeaderTimestamp), 10, 64)
		if r.Header.Get(HeaderApiKey) != "1000" || !Verify("test-secret", r.Method, r.URL.Path, r.Header.Get(HeaderSignature), ts, raw) {
			t.Error("wire signature or merchant ID mismatch")
		}
		switch r.URL.Path {
		case "/api/v1/upstream/ping":
			if r.Method != "POST" || len(raw) != 0 {
				t.Error("ping must POST an empty body")
			}
			io.WriteString(w, `{"ok":true,"site_name":"haiwhao","balance":"12.34","currency":"CNY"}`)
		case "/api/v1/upstream/products":
			if r.URL.RawQuery != "page=2&page_size=100" {
				t.Errorf("unsupported query parameters: %s", r.URL.RawQuery)
			}
			io.WriteString(w, `{"ok":true,"items":[],"total":100,"page":2,"page_size":100}`)
		case "/api/v1/upstream/orders":
			if r.Method != "POST" || r.Header.Get("Content-Type") != "application/json" {
				t.Error("expected JSON POST")
			}
			io.WriteString(w, `{"ok":true,"order_id":88123,"order_no":"UP-1","status":"completed","amount":"23.50","currency":"CNY"}`)
		}
	})
	if _, err := a.Ping(context.Background()); err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	if _, err := a.ListProducts(context.Background(), ListProductsOpts{Page: 2, PageSize: 200, CategoryID: 3, UpdatedAfter: &now, IncludeInactive: true}); err != nil {
		t.Fatal(err)
	}
	req := CreateUpstreamOrderReq{SKUID: 12000000, Quantity: 1, DownstreamOrderNo: "DN-test"}
	if _, err := a.CreateOrder(context.Background(), req); err != nil {
		t.Fatal(err)
	}
}

func TestHaiwhaoUnavailableIsRecoverable(t *testing.T) {
	a := newHaiwhaoTestAdapter(t, func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(404)
		io.WriteString(w, `{"ok":false,"error_code":"product_not_found"}`)
	})
	if _, err := a.GetProduct(context.Background(), 12); !errors.Is(err, ErrUpstreamProductUnavailable) {
		t.Fatalf("must retain recoverable mapping: %v", err)
	}
}

func TestHaiwhaoRejectsErrorAndMalformedSuccess(t *testing.T) {
	for _, raw := range []string{`{"ok":false,"error_code":"payment_failed"}`, `{}`, `{"ok":true,"order_id":9,"status":"completed"}`, `{"ok":true,"order_id":8,"status":"paid"}`} {
		t.Run(raw, func(t *testing.T) {
			a := newHaiwhaoTestAdapter(t, func(w http.ResponseWriter, _ *http.Request) { io.WriteString(w, raw) })
			if _, err := a.GetOrder(context.Background(), 9); err == nil {
				t.Fatal("invalid order must not advance local delivery")
			}
		})
	}
	a := newHaiwhaoTestAdapter(t, func(w http.ResponseWriter, _ *http.Request) {
		io.WriteString(w, `{"ok":false,"error_code":"payment_failed","error_message":"failed"}`)
	})
	result, err := a.CreateOrder(context.Background(), CreateUpstreamOrderReq{SKUID: 1, Quantity: 1, DownstreamOrderNo: "DN-1"})
	if err != nil || result.OK || result.ErrorCode != "payment_failed" {
		t.Fatalf("business error was lost: %+v %v", result, err)
	}
	if _, err := a.ListProducts(context.Background(), ListProductsOpts{Page: 1, PageSize: 100}); err == nil {
		t.Fatal("HTTP 200 error must not become an empty catalog")
	}
}

func TestSignedRequestsDoNotFollowRedirects(t *testing.T) {
	contacted := false
	target := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { contacted = true }))
	defer target.Close()
	a := newHaiwhaoTestAdapter(t, func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, target.URL, http.StatusTemporaryRedirect)
	})
	if _, err := a.Ping(context.Background()); err == nil {
		t.Fatal("redirect must be rejected")
	}
	if contacted {
		t.Fatal("merchant credentials forwarded to redirect target")
	}
}

func TestHaiwhaoMalformedCatalogIsNotAnEmptySnapshot(t *testing.T) {
	for _, raw := range []string{`{"ok":true}`, `{"ok":true,"total":0}`, `{"ok":true,"items":[]}`, `{"ok":true,"items":[],"total":-1}`} {
		t.Run(raw, func(t *testing.T) {
			a := newHaiwhaoTestAdapter(t, func(w http.ResponseWriter, _ *http.Request) { io.WriteString(w, raw) })
			if _, err := a.ListProducts(context.Background(), ListProductsOpts{Page: 1, PageSize: 100}); err == nil {
				t.Fatal("malformed response must not deactivate catalog")
			}
		})
	}
}
