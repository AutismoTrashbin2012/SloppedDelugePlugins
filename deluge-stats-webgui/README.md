# Stats (Deluge plugin) – Web UI port, v1.0.1

This is Ian Martin's **Stats** plugin
([github.com/ianmartin/Deluge-stats-plugin](https://github.com/ianmartin/Deluge-stats-plugin),
branch `deluge-1.2.x`). It has been updated to run on Deluge 2.x / Python 3 and
now has a working **Web UI**.

The daemon samples a few session counters once a second. It keeps a history of
150 samples at four resolutions: 1 s, 5 s, 30 s and 5 min.

In the Web UI the plugin adds:

- a **Graphs** tab in the details panel at the bottom, with three canvas
  graphs. You can pick the resolution from a drop-down. The graphs refresh
  every 2 s while the tab is open.
  - **Bandwidth**: download and upload rate.
  - **Connections**: DHT nodes, DHT cache nodes, DHT torrents and peer
    connections.
  - **Seeds/Peers**: number of peers.
- a **Stats** page in Preferences, where you set the graph colours (a CSS colour
  name or `#rrggbb`; leave a field blank for the default). The colours are saved
  in the daemon's `stats.conf` under `webui_colors`.

## Changes from upstream

The upstream code targets Deluge 1.2 and Python 2. The local changes are:

- `__init__.py`, `webui.py`: relative imports and `logging` so they load on
  Python 3. `webui.py` also sets `debug_scripts`, so the script is served in
  Deluge's debug mode too.
- `core.py`:
  - every `get_session_status` call goes through a wrapper that never raises.
  - upload and download rates are worked out from the byte counters, and the
    connection count falls back to a session counter on Deluge 2.
  - `dht_cache_nodes` is mapped to libtorrent's `dht_node_cache`.
  - each error is logged once instead of every second.
  - there is a new `webui_colors` setting.
- `data/stats.js`: the old Web UI stub was replaced by an ExtJS 3 Graphs tab
  and preferences page. The canvas code is a port of `graph.py`.
- `setup.py`: the version is now 1.0.1.

## Build

```
python setup.py bdist_egg --dist-dir dist
```

Run this with the **same Python 3.X version that your Deluge daemon uses** (for
example `py -3.10 setup.py bdist_egg --dist-dir dist`). The result is
`dist/Stats-1.0.1-py3.X.egg`. The egg is pure Python, so if the tag doesn't
match your Deluge, you can rename the file to change it.

The existing `dist/Stats-1.0.1.egg` was packed by hand. Its file name has no
`py3.X` tag, and it contains the same sources as this folder before the
clean-up.

## Install and enable

1. Add the egg in Preferences → Plugins → *Install*, or copy it into the
   `plugins` folder of the daemon's config directory
   (`%APPDATA%\deluge\plugins` on Windows, `~/.config/deluge/plugins` on Linux).
2. Tick **Stats** in Preferences → Plugins.
3. Reload the Web UI page. The **Graphs** tab appears in the details panel, and
   **Stats** appears in Preferences.

## Known limitations

- **The desktop (GTK) client gets nothing on Deluge 2.** `gtkui.py`, `graph.py`
  and the `.glade` files are still the upstream PyGTK 2 code. They are
  registered under the `deluge.plugin.gtkui` entry point, which the Deluge 2
  GTK3 client ignores. The graphs are only in the Web UI.
- **The graph history is kept in memory only.** The core saves it to
  `stats.totals` every 60 s but never reads it back, so the graphs start empty
  after a daemon restart. The all-time totals are kept across restarts.
- **Resolution and length are fixed.** The 1 s / 5 s / 30 s / 5 min
  resolutions and the 150-sample length are hard-coded in `core.py`. There is no
  setting for them in the UI.
