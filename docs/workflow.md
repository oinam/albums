---
title: Adding an album
description: The everyday loop from a folder of photos to a deployed page.
---

# Adding an album

## 1. Stage the files

Put the originals in a folder under `_incoming/`, named `YYYY-MM-DD-album-title`.
Use `01` for a day or month you do not know — see [Album metadata](/album-metadata/):

```
_incoming/2005-06-14-macromedia-lego-team/
  dsc_0142.jpg
  dsc_0147.jpg
  hallway.mp4
  standup.m4a
```

`_incoming/` is gitignored. Unprocessed originals never enter the repository — they
go to R2 and stay there.

**Consider staging outside the repository.** `_incoming/` is ignored by git, which
also means `git clean -xdf` deletes it without asking. Set `ALBUMS_STAGING` in
`mise.local.toml` to a path anywhere on disk — a photo library, an external drive —
and the originals no longer depend on the repository surviving:

```toml
ALBUMS_STAGING = "/Users/you/Pictures/albums"
```

The layout inside it is the same: one folder per album, named `YYYY-MM-DD-title`.

Upload files exactly as the camera wrote them. Full resolution, no pre-processing,
no format conversion. JPEG, PNG, GIF, WebP and HEIC all work as-is.

## 2. Ingest

```bash
mise run ingest
```

For each file this reads the dimensions and EXIF, assigns a permanent media id,
uploads to R2, and writes `albums/<slug>/photos.json`. It creates `album.md` the
first time, with a title guessed from the folder name and the first file as the
cover, written in the same quoted form the editor saves — see
[Album metadata](/album-metadata/).

It says where it is while it does it. Each album prints its file count and then a
single line that rewrites in place, one for reading and one for uploading:

```
2015-05-17-london-2015may-jul: 50 file(s)
  uploading 12/50  IMG_0325.jpeg  7.7 MB  3s
```

The clock rather than a percentage, because a percentage would lie: the R2 client
pulls the whole file off disk into its own buffer in a fraction of a second and
then waits on the network, so a byte counter reaches 100% almost immediately and
sits there for the rest of the upload. The line is erased when the phase ends —
what stays in the scrollback is the per-album summary. Piped to a file or a CI log
there is no cursor to rewrite, so each file gets a plain line of its own instead.

Useful flags:

```bash
mise run ingest -- --album 2005-06-14-macromedia-lego-team   # just one album
mise run ingest -- 2005-06-14-macromedia-lego-team           # the same, bare
mise run ingest -- --no-upload                               # metadata only, no R2, no credentials
```

`--album` may be repeated, and `--album=name` works too. A name that is not staged
is an error listing what is, rather than a stack trace.

Re-running is safe. Existing entries keep their id and any wording you have written;
only dimensions and byte counts are refreshed. Files already in R2 at the same size
are not re-uploaded.

A failed upload is retried twice, each time from a fresh read of the file, before
the run gives up. At the end of each album, ingest checks that every item in
`photos.json` is in R2 — including the ones you did not stage this time — and
warns, with a non-zero exit, about any that are not.

**Ingest never removes an item.** You only need to stage the files you are adding —
anything already in `photos.json` survives a run that did not see it, so you can
empty `_incoming/` whenever you like. To drop a photo, delete its entry by hand and
delete the object from R2.

## 3. Say something about it, or don't

Nothing is generated for you. Every item works with no words at all — the photo just
appears, and the page shows only what the file itself supplies.

When you do want to add something, open `albums/<slug>/photos.json` and fill in any
of three optional fields:

```json
{
  "id": "7hKp2mQ4x",
  "file": "dsc_0142.jpg",
  "title": "The Lego wall, half finished",
  "description": "Built over three afternoons and dismantled the following Monday.",
  "date": "2005-06-14"
}
```

**Where a picture was taken belongs to the album, not the item.** `location` is a
field on `album.md` and there is none on an item. Half the photographs here carry
GPS in their EXIF and none carry a place name, so the only thing ingest could fill
an item's location with is a pair of coordinates — which is precisely what every
rendition strips and what the `Original` link exists to gate. See the privacy note
in [URLs and sizes](/urls/).

**Anything you leave out is not rendered.** No heading, no empty row, no placeholder,
and no falling back to the filename. A photo with no title has no title.

`description` is Markdown, the same as an album's: links, **bold**, _italic_, and a
blank line for a new paragraph. Write Markdown rather than HTML — a tag typed into
it survives, but a JSON string is a poor place to be quoting attributes, and the
Markdown is also what the plain-text summary is flattened from.

`date` overrides the `taken` time ingest read out of the EXIF, which matters for
scans and for anything whose camera clock was wrong — and it is the only way to
correct one. It orders the item inside its album; it does not move it to a different
place in the feed, because the album's own date decides where the album's run sits.
See [URLs and sizes](/urls/).

Two more, each for one kind of file. `alt` is screen-reader text for when the
title alone is not descriptive enough; without it the alt falls back to the
title, and then to empty — which is correct, because a screen reader announcing
"dsc_0142.jpg" is worse than announcing nothing.

`poster_time` is for video, and says which second the poster frame comes from.
Left out, it is one second in, which is a guess that suits most clips and fails
the ones that open on black or on a title card. It is a number of seconds:

```json
{ "file": "hallway.mp4", "poster_time": 12 }
```

The frame is pulled at request time, so changing it costs nothing and needs no
re-upload — the video in R2 is untouched.

Ingest never touches any of these. Re-run it as often as you like.

## 4. Preview it locally

```bash
mise run dev
```

Then open <http://localhost:8788>. The whole site is there — album pages, photo
pages, the album pages, and the redirects — with live rebuilds when you edit
`albums/` or `assets/`, and a full restart when you edit `scripts/`.

**Media works offline.** Production reads renditions from `/cdn-cgi/image/` on
Cloudflare, which does not exist on your machine, so the dev server stands in for
it: `/_media/...` maps to your staged originals in `_incoming/<folder>/` — by album
folder, even when `store:` pins a different prefix — and the same three
widths are rendered on demand with sharp and cached in `.dev-cache/`. A grid tile
arrives at about 14 KB rather than dragging a 5 MB original over the wire.

Range requests are answered too, because R2 answers them and a video without one
is not a video: Safari will not start a `<video>` on a whole-file response, and an
MP4 whose index sits at the end of the file cannot be scrubbed until the browser
can ask for the tail.

Video posters are pulled with ffmpeg, the same frame the edge would take with
`mode=frame`, and cached alongside the image renditions. ffmpeg is not a
dependency of this project: without it on your `PATH` a video tile falls back to
a neutral play-symbol placeholder, and nothing else changes.

One thing the local preview still cannot show you is **format negotiation**.
Locally every rendition is JPEG. `format=auto` only picks AVIF or WebP at the
edge, so real-world payloads are smaller than what you see.

Media only appears for albums you still have staged. `_incoming/` is gitignored, so
a fresh clone previews with empty tiles until you put something in it — the layout
is all still there.

```bash
mise run dev -- --port=3000    # if 8788 is taken
```

A busy port is usually a previous `mise run dev` still holding it in another
terminal. The server says so in one line and stops, rather than throwing.

## Editing metadata while you look at it

`mise run dev` puts an **Edit** button on every album and item page. On an item it
sits just under the picture, where the title would be — which on an item that has
no title yet is empty space, and an item with no title is exactly the one you
opened this for. Next to it is **Delete**. Edit opens a panel holding exactly the
fields described above — close it with the × in its corner or with `Esc` — title,
date, description and alt on an item, plus `poster_time` when the item is a
video; title, dates, location, cover and description on an album — prefilled with
what is there now. Save writes the file, rebuilds, and reloads the page under you.

`E` opens the panel and `D` deletes, both listed in the `?` panel while the editor
is on. `D` presses the button rather than bypassing it, so it arms and waits for a
second press exactly as a click does — a key that deleted on the first press would
be a key that deletes something you were not looking at. Neither fires while you
are typing in a field or while a dialog is open.

It writes through the same code ingest writes through, so a form edit and a hand
edit produce the same bytes and neither churns the other's output. Clearing a
field removes the key rather than storing an empty string. An item's `id` is never
part of the form.

**It is a development tool and it does not ship.** The panel is rendered only when
the build is in local mode, so `npm run build` emits no markup, no style, no
script and no `/_edit` reference anywhere in `dist/` — checked on every one of the
generated pages.

Which is why the two builds do not share an output directory. `npm run dev` writes
to `.dev-dist/` and `npm run build` writes to `dist/`; they differ in exactly this
way, and while they shared `dist/` a production build in another terminal replaced
every page the running server was holding open with one that had no editor on it.
Nothing rebuilt until a file under `albums/` happened to change, so the editor
simply went missing for a while and came back on its own. The endpoint is equally narrow: it answers only a same-origin
JSON `POST` from the loopback interface, and the album name in the request is
matched against the directories that actually exist rather than being joined into
a path.

Two things it will not do. Frontmatter comments do not survive an edit, because
the file is rewritten rather than patched. And every value is written quoted —
`date: "2026-06-16"` rather than `date: 2026-06-16` — which is deliberate: bare
YAML turns that into a timestamp and a bare `1965` into a number.

**The cover is picked from the wall, not typed.** The album page carries a second
button beside the sort control — a picture frame — and pressing it turns the grid
into a chooser: click any thumbnail and it becomes the album's cover. `Esc` or a
second press leaves without changing anything, and the current cover wears a
**Cover** badge so you can see what you are replacing.

Choosing a cover is a comparative act. You do it by looking at the wall and
deciding which picture speaks for the rest, which is impossible while typing a
filename into a text box from memory — and the filename is what `album.md`
actually wants. The box is still in the panel for when you know exactly what you
want; the picker is for when you have to look.

It saves through the album form, so it is the same write as any other album edit
and carries the same two caveats — comments go, values come back quoted.

**Delete removes the item and its original.** It takes two clicks — the button arms
itself and says so — and then drops the entry from `photos.json`, deletes the
object from R2, and moves you on to the next item in the album. R2 goes first: if
the credentials are missing the whole thing stops there, rather than leaving an
item whose metadata is gone and whose original is still sitting in the bucket.

Landing on the next item rather than the album is what makes a clear-out bearable:
deleting is a pass down the album, and going back to the grid meant finding your
place again after every one. The item before it stands in when you delete the last
one, and the album page when you delete the only one.

The staged original in `_incoming/` goes with it. It has to: leaving it means the
next `mise run ingest` puts the photo straight back with a new id, and a delete
that undoes itself is not a delete. What is in the bucket is meant to be exactly
what is on the site, so all three copies go at once.

That makes this the one place the editor destroys something you cannot get back
from the repository. Keep your originals somewhere other than `_incoming/` —
staging is a loading dock, not an archive.

Nothing about this changes the model. The files on disk are still the truth, git
still records the change, and the editor is only a faster way to type into them.

## 5. Build and push

```bash
mise run build
git add albums/ && git commit -m "Add Macromedia Lego team album" && git push
```

Cloudflare Pages picks up the push, runs `npm run build`, and serves `dist/`.
