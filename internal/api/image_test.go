package api

import (
	"bytes"
	"encoding/base64"
	"image"
	"image/color"
	"image/png"
	"slices"
	"strings"
	"sync"
	"testing"

	"gotify-desktop/internal/gotify"
	"gotify-desktop/internal/store"
)

func TestCopyMessageImage(t *testing.T) {
	const chartURL = "https://img.example/chart.png"
	f := Demo(chartURL)
	f.Images[chartURL] = DemoChart()
	_, d := start(t, f, Platform{})
	if err := d.CopyMessageImage(t.Context(), ImageRequest{ServerID: 1, ID: 14}); err == nil {
		t.Fatal("no clipboard: want an error")
	}
	var clip []byte
	_, d = start(t, f, Platform{CopyImage: func(b []byte) error { clip = b; return nil }})
	copyImage := func(id uint, dark bool) image.Image {
		t.Helper()
		clip = nil
		if err := d.CopyMessageImage(t.Context(), ImageRequest{ServerID: 1, ID: id, Dark: dark, Scale: 2}); err != nil {
			t.Fatal(err)
		}
		img, err := png.Decode(bytes.NewReader(clip))
		if err != nil {
			t.Fatal(err)
		}
		return img
	}

	table := copyImage(14, false)
	if b := table.Bounds(); b.Dx() != 2*shotWidth || b.Dy() < 2*150 {
		t.Fatalf("a table and code at 2x: %v", b)
	}
	luma := func(img image.Image) uint8 { return color.GrayModel.Convert(img.At(2, 2)).(color.Gray).Y }
	if l := luma(table); l < 200 {
		t.Errorf("light background: luma %d", l)
	}
	if l := luma(copyImage(14, true)); l > 60 {
		t.Errorf("dark background: luma %d", l)
	}
	short := copyImage(5, false).Bounds().Dy()
	if short >= table.Bounds().Dy() {
		t.Errorf("one line is %d tall, a table %d", short, table.Bounds().Dy())
	}
	// The image in the body and the message's own image show, once downloaded.
	withChart, withSnapshot := copyImage(6, false).Bounds().Dy(), copyImage(8, false).Bounds().Dy()
	delete(f.Images, chartURL)
	delete(f.Images, demoSnapshotURL)
	if without := copyImage(6, false).Bounds().Dy(); withChart < without+2*100 {
		t.Errorf("the chart did not show: %d tall, %d without it", withChart, without)
	}
	if without := copyImage(8, false).Bounds().Dy(); withSnapshot < without+2*100 {
		t.Errorf("the snapshot did not show: %d tall, %d without it", withSnapshot, without)
	}
	if err := d.CopyMessageImage(t.Context(), ImageRequest{ServerID: 1, ID: 99}); err == nil {
		t.Error("an unknown message: want an error")
	}
}

func TestMessageShotShowsTheBodyAlone(t *testing.T) {
	s := &messageShot{body: "## Summary\n\n```sh\nrestic check\n```", markdown: true}
	tt, err := s.tester()
	if err != nil {
		t.Fatal(err)
	}
	defer tt.Close()
	texts := tt.Texts()
	if !slices.Contains(texts, "Summary") || !slices.ContainsFunc(texts, func(s string) bool { return strings.Contains(s, "restic check") }) {
		t.Errorf("the body is missing: %q", texts)
	}
	if slices.Contains(texts, "Copy") {
		t.Errorf("a code block's copy button shows: %q", texts)
	}
}

func TestMessageShotTooLong(t *testing.T) {
	s := &messageShot{body: strings.Repeat("line\n\n", 40000), markdown: true, scale: 2}
	if _, err := s.render(); err == nil {
		t.Error("want an error")
	}
}

func TestConcurrentMessageShotAccents(t *testing.T) {
	for _, dark := range []bool{false, true} {
		var wg sync.WaitGroup
		var pixels [2][]byte
		for i, accent := range []string{"#ff0000", "#00ff00"} {
			wg.Go(func() {
				s := messageShot{body: "[Dashboard](https://example.org)", markdown: true, dark: dark, accent: accent}
				img, err := s.render()
				if err != nil {
					t.Error(err)
					return
				}
				pixels[i] = img.Pix
			})
		}
		wg.Wait()
		if bytes.Equal(pixels[0], pixels[1]) {
			t.Errorf("dark=%t: changing the accent did not change the link", dark)
		}
	}
}

func TestCopyMessageImageWithDataImage(t *testing.T) {
	f := Demo("https://img.example/chart.png")
	chart := base64.StdEncoding.EncodeToString(DemoChart())
	md := map[string]any{"client::display": map[string]any{"contentType": "text/markdown"}}
	bodies := map[uint]string{
		50: "data:image/png;base64," + chart,
		51: "DATA:image/jpeg;base64," + strings.TrimRight(chart, "="), // unpadded, and its type is the bytes'
		52: "data:image/svg+xml;base64,PHN2Zy8+",
		53: "data:image/png;base64,@@@@",
		// MyGo 1.0 needs the app to register the WebP and BMP decoders.
		54: "data:image/webp;base64,UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAwA0JaQAA3AA/vuUAAA=",
		55: "data:image/bmp;base64,Qk06AAAAAAAAADYAAAAoAAAAAQAAAAEAAAABABgAAAAAAAQAAAAAAAAAAAAAAAAAAAAAAAAAAAD/AA==",
	}
	for id, src := range bodies {
		f.Msgs = append(f.Msgs, store.StoredMessage{ServerID: 1, Message: gotify.Message{ID: id, AppID: 1, Message: "Alert\n\n![](" + src + ")", Extras: md}})
	}
	f.Refresh()
	var clip []byte
	_, d := start(t, f, Platform{CopyImage: func(b []byte) error { clip = b; return nil }})
	height := func(id uint) int {
		t.Helper()
		if err := d.CopyMessageImage(t.Context(), ImageRequest{ServerID: 1, ID: id}); err != nil {
			t.Fatal(err)
		}
		img, err := png.Decode(bytes.NewReader(clip))
		if err != nil {
			t.Fatal(err)
		}
		return img.Bounds().Dy()
	}
	without := height(52)
	if h := height(53); h != without {
		t.Errorf("a broken payload is %d tall, SVG %d", h, without)
	}
	for _, id := range []uint{50, 51} {
		if h := height(id); h < without+100 {
			t.Errorf("message %d: the data image did not show: %d tall, %d without it", id, h, without)
		}
	}
	for _, id := range []uint{54, 55} {
		if h := height(id); h <= without {
			t.Errorf("message %d: the 1px image did not show: %d tall, %d without it", id, h, without)
		}
	}
}

// BenchmarkCopyMessageImage includes layout, drawing and PNG encoding at 2x.
// The chart comes from memory and the clipboard discards the result.
func BenchmarkCopyMessageImage(b *testing.B) {
	const chart = "https://img.example/chart.png"
	f := Demo(chart)
	f.Images[chart] = DemoChart()
	c := New(Platform{CopyImage: func([]byte) error { return nil }})
	c.Start(f, "")
	defer c.Close()
	for _, tc := range []struct {
		name string
		id   uint
	}{
		{"Text", 5},
		{"TableAndCode", 14},
		{"Chart", 6},
	} {
		b.Run(tc.name, func(b *testing.B) {
			q := ImageRequest{ServerID: 1, ID: tc.id, Scale: 2}
			b.ReportAllocs()
			for b.Loop() {
				if err := c.Service().CopyMessageImage(b.Context(), q); err != nil {
					b.Fatal(err)
				}
			}
		})
	}
}
