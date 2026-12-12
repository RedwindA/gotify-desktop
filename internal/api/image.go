package api

import (
	"bytes"
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"image"
	"image/png"
	"math"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/egoist/mygo"
	"github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/markdown"
	"github.com/egoist/mygo/ui/markdown/parser"
	_ "golang.org/x/image/bmp"  // ui.DecodeBitmap
	_ "golang.org/x/image/webp" // ui.DecodeBitmap

	"gotify-desktop/internal/i18n"
	"gotify-desktop/internal/notify"
	"gotify-desktop/internal/store"
)

// maxImagePixels bounds the image of a message, about 400 MB of RGBA.
const maxImagePixels = 100 << 20

// shotWidth is the width of the image of a message, in DIPs.
const shotWidth = 640

// shotImagesTimeout bounds the downloads of the images a message shows.
const shotImagesTimeout = 5 * time.Second

// ImageRequest asks CopyMessageImage for the image of a message, drawn as
// the page shows: Dark in its dark appearance, Scale device pixels per DIP.
type ImageRequest struct {
	ServerID int64   `json:"serverId"`
	ID       uint    `json:"id"`
	Dark     bool    `json:"dark"`
	Scale    float64 `json:"scale"`
}

func errNoCopyImage() error { return errors.New(i18n.T("Copying as an image is not available.")) }

// CopyMessageImage puts the body of a message on the clipboard as a PNG.
// Chat apps rarely render markdown, tables least of all, but every one
// shows an image. MyGo's native UI draws it without a window, so the
// window does not change while it does.
func (d *Desktop) CopyMessageImage(ctx context.Context, r ImageRequest) error {
	if d.plat.CopyImage == nil {
		return errNoCopyImage()
	}
	msgs, err := d.be.Messages(store.MessageQuery{ServerID: r.ServerID, ID: r.ID, Limit: 1})
	if err != nil {
		return err
	}
	if len(msgs) == 0 {
		return errors.New("the message is gone")
	}
	m := msgs[0]
	shot := messageShot{body: m.Message.Message, markdown: isMarkdown(m.Extras), dark: r.Dark, scale: float32(r.Scale)}
	if d.plat.Appearance != nil {
		shot.accent = d.plat.Appearance().Accent
	}
	// The images download together, those in the body as the page loads
	// them and the message's own image as ImageHandler serves it.
	ctx, cancel := context.WithTimeout(ctx, shotImagesTimeout)
	defer cancel()
	var urls []string
	if shot.markdown {
		urls = bodyImages(shot.body)
	}
	big := notify.BigImageURL(m.Extras)
	if big != "" && shot.markdown && strings.Contains(shot.body, big) {
		big = "" // the body shows it
	}
	shot.images = make(map[string]*ui.Bitmap)
	var mu sync.Mutex
	var wg sync.WaitGroup
	load := func(url string, fetch func() ([]byte, error)) {
		wg.Add(1)
		go func() {
			defer wg.Done()
			data, err := fetch()
			if err != nil || !strings.HasPrefix(http.DetectContentType(data), "image/") {
				return
			}
			if bmp, err := ui.DecodeBitmap(data); err == nil {
				mu.Lock()
				shot.images[url] = bmp
				mu.Unlock()
			}
		}()
	}
	for _, u := range urls {
		switch {
		case strings.HasPrefix(u, "http://") || strings.HasPrefix(u, "https://"):
			load(u, func() ([]byte, error) { return d.be.FetchImage(ctx, u) })
		case len(u) > 5 && strings.EqualFold(u[:5], "data:"):
			load(u, func() ([]byte, error) { return dataURLBytes(u) })
		}
	}
	if big != "" {
		load(big, func() ([]byte, error) { return d.messageImage(ctx, m.ServerID, m.ID) })
	}
	wg.Wait()
	if big != "" && shot.images[big] != nil {
		shot.below = shot.images[big]
	}
	img, err := shot.render()
	if err != nil {
		return err
	}
	var buf bytes.Buffer
	if err := (&png.Encoder{CompressionLevel: png.BestSpeed}).Encode(&buf, img); err != nil {
		return err
	}
	return d.plat.CopyImage(buf.Bytes())
}

// messageShot is what the image of a message shows and how.
type messageShot struct {
	body     string
	markdown bool
	// images are the images the body shows, by URL, and below the
	// message's own image, which shows under the body.
	images map[string]*ui.Bitmap
	below  *ui.Bitmap
	dark   bool
	accent string
	scale  float32
}

// MyGo's native views share one graph with the update window. The desktop
// uses it on the UI thread. The preview and tests have no event loop.
var shotMu sync.Mutex

func onShotUI(fn func()) {
	if mygo.App.IsReady() {
		mygo.RunOnMain(fn)
		return
	}
	shotMu.Lock()
	defer shotMu.Unlock()
	fn()
}

// render draws the message shotWidth wide and as tall as it is.
func (s *messageShot) render() (*image.RGBA, error) {
	var tt *ui.Tester
	err := context.Canceled // RunOnMain drops its call if the app has quit
	onShotUI(func() { tt, err = s.tester() })
	if err != nil {
		return nil, err
	}
	defer onShotUI(tt.Close)
	// Only layout and disposal need the UI thread. Rasterize the finished
	// frame here, on the caller's goroutine, like the PNG encoding.
	return tt.Image(), nil
}

// tester lays the message out once to measure it, then at its full height.
func (s *messageShot) tester() (_ *ui.Tester, err error) {
	var tt *ui.Tester
	// A Tester panics where a view would only log, as on duplicate keys.
	defer func() {
		if r := recover(); r != nil {
			err = fmt.Errorf("cannot draw the message: %v", r)
		}
		if err != nil && tt != nil {
			tt.Close()
		}
	}()
	scale := s.scale
	if !(scale >= 1 && scale <= 4) {
		scale = 1
	}
	var col ui.Element
	view := func() {
		if s.accent != "" {
			c := ui.Current()
			c.SetTheme(ui.Untrack(c.Theme).WithAccent(style.Hex(s.accent)))
		}
		col = ui.Column().Style(
			style.Width(shotWidth), style.Padding(24), style.Gap(12), style.Background(style.Palette.Background),
		)
		col.Children(func() {
			if s.markdown {
				markdown.View(s.body, &markdown.Options{
					WrapCode:  true,
					CodeBlock: codeBlock,
					Block:     s.imageParagraph,
				})
			} else if s.body != "" {
				ui.Text(s.body)
			}
			if s.below != nil {
				picture(s.below)
			}
		})
	}
	tt = ui.NewTesterWith(view, shotWidth, 1, ui.TesterOptions{Dark: s.dark, ReduceMotion: true})
	h := float32(math.Ceil(float64(col.Bounds().H)))
	if !(h >= 1) {
		return nil, errors.New("the image is empty")
	}
	// MyGo rounds each dimension up to a whole device pixel.
	if math.Ceil(float64(shotWidth*scale))*math.Ceil(float64(h*scale)) > maxImagePixels {
		return nil, errors.New(i18n.T("The message is too long for an image."))
	}
	if scale != 1 {
		tt.SetScale(scale)
	}
	tt.Resize(shotWidth, h)
	return tt, nil
}

// imageParagraph draws a paragraph of images alone with the images
// downloaded before, as markdown.View would once it loaded them, and
// their descriptions where they did not load.
func (s *messageShot) imageParagraph(d *parser.Document, i int) bool {
	if d.Block(i).Kind != parser.Paragraph || !imagesOnly(d.Inlines(i)) {
		return false
	}
	in := d.Inlines(i)
	ui.Row().Style(style.Wrap(true), style.Gap(8), style.AlignSelf(style.Stretch)).Children(func() {
		for k := 0; k < len(in); k = in[k].Next {
			if in[k].Kind != parser.Image {
				continue
			}
			if bmp := s.images[in[k].Dest]; bmp != nil {
				picture(bmp)
			} else if alt := parser.PlainText(in[k+1 : in[k].Next]); alt != "" {
				ui.Text("[" + alt + "]").Style(style.TextColor(style.Palette.TextMuted))
			}
		}
	})
	return true
}

// picture shows an image as large as it is, at most as wide as the message.
func picture(bmp *ui.Bitmap) {
	w, h := bmp.Size()
	img := ui.Image(bmp).Style(style.Radius(4), style.MaxWidth(style.Percent(100)), style.AlignSelf(style.Start))
	if w > 0 && h > 0 {
		img.Style(style.AspectRatio(float32(w) / float32(h)))
	}
}

// codeBlock draws a code block without its copy button, which the image
// could not press.
func codeBlock(b *markdown.CodeBlockView) {
	th := markdown.DefaultTheme(ui.Untrack(ui.Current().Theme))
	ui.Column().Style(
		style.Background(th.CodeBlockBackground), style.BorderWidth(1), style.BorderColor(th.CodeBlockBorder),
		style.Radius(th.CodeBlockRadius), style.AlignSelf(style.Stretch), style.Overflow(style.Clip),
	).Children(func() {
		if b.Language != "" {
			ui.Text(b.Language).Style(
				style.FontSize(0.8*th.FontSize), style.TextColor(th.Muted),
				style.Padding(0.35*th.FontSize, 0, 0, th.CodeBlockPadding*th.FontSize),
			)
		}
		b.Body()
	})
}

// bodyImages returns the URLs of the images in paragraphs of images alone,
// which the image of a message shows.
func bodyImages(src string) []string {
	d := parser.Parse(src)
	var urls []string
	seen := map[string]bool{}
	for i := range d.Len() {
		if d.Block(i).Kind != parser.Paragraph {
			continue
		}
		in := d.Inlines(i)
		if !imagesOnly(in) {
			continue
		}
		for k := 0; k < len(in); k = in[k].Next {
			if u := in[k].Dest; in[k].Kind == parser.Image && u != "" && !seen[u] {
				seen[u] = true
				urls = append(urls, u)
			}
		}
	}
	return urls
}

// imagesOnly reports whether the inlines are images and the spaces between
// them alone, as markdown.View shows as images; other images show as their
// descriptions.
func imagesOnly(in []parser.Inline) bool {
	n := 0
	for k := 0; k < len(in); k = in[k].Next {
		switch in[k].Kind {
		case parser.Image:
			n++
		case parser.SoftBreak, parser.LineBreak:
		case parser.Text:
			if strings.TrimSpace(in[k].Text) != "" {
				return false
			}
		default:
			return false
		}
	}
	return n > 0
}

// dataURLBytes is the payload of a base64 data: URL, padded or not. Whether
// it is an image, and one the page shows, load decides from its bytes as it
// does for a download: SVG and HTML are not taken.
func dataURLBytes(u string) ([]byte, error) {
	meta, payload, ok := strings.Cut(u, ",")
	if !ok || !strings.HasSuffix(strings.ToLower(meta), ";base64") {
		return nil, errors.New("not a base64 data URL")
	}
	return base64.RawStdEncoding.DecodeString(strings.TrimRight(payload, "="))
}
