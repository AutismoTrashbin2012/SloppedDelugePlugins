# TrackerListFetcher (Deluge plugin)

Adds a **List URL** field and a **Fetch** button to the *Add Tracker* dialog
(select a torrent → Edit Trackers → Add), in both the Web UI and the GTK
desktop client. This works like qBittorrent's "µTorrent compatible list URL"
field.

Here is what happens when you press **Fetch** (or Enter):

1. The Deluge daemon downloads the list. Because the server does the download,
   the browser's CORS rules don't block it.
2. The tracker URLs in the list (`udp://`, `http://` or `https://`) are added
   to the text box. Trackers that are already on the torrent or already in the
   box are left out.
3. You check the list and press **Add**, as usual.

The plugin remembers the last URL that worked, for example
`https://raw.githubusercontent.com/ngosang/trackerslist/master/trackers_best.txt`.

## Install

1. Pick the egg from `dist/` whose `py3.X` tag matches the Python version your
   **Deluge daemon** runs on. The egg is pure Python, so if you don't have a
   matching build, rename the file to change the tag (for example
   `...-py3.10.egg` → `...-py3.11.egg`).
2. Add it in Preferences → Plugins → *Install*, or copy it into the plugins
   folder of the daemon's config directory (`~/.config/deluge/plugins`, or
   `%APPDATA%\deluge\plugins` on Windows).
3. Enable **TrackerListFetcher**, then reload the Web UI page. The desktop
   client picks it up straight away. If the desktop client connects to a
   daemon on another machine (thin client), install the egg on both.

## Build

```
python setup.py bdist_egg --dist-dir dist
```

Run this with the same Python version (3.X) that your Deluge uses.
