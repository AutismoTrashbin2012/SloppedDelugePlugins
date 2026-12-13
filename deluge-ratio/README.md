# Ratio (Deluge plugin), v0.2

This is Jesse Johnson's **Ratio** plugin
([github.com/holocronweaver/deluge-ratio](https://github.com/holocronweaver/deluge-ratio)),
ported to Deluge 2.x / Python 3. It also has a new Web UI.

The plugin adds up how much you download and upload over time, across torrents
and daemon restarts. It shows your overall share ratio:

```
ratio (total upload / total download GiB)      e.g.  1.8 (412.3/229.0 GiB)
```

![Ratio in the status bar](ratio_screenshot.png)

- **Desktop (GTK3) client**: a status-bar item that updates every second. Click
  it to open Preferences → **Ratio**.
- **Web UI**: a status-bar item that updates every 2 s. Click it to open
  Preferences → **Ratio**. That page also shows the current ratio.
- **Preferences → Ratio** (both UIs):
  - *Save download and upload totals when Deluge quits*: on by default.
  - *Reset Download And Upload Totals*: asks you to confirm first.

The daemon checks every loaded torrent once a second and adds any new bytes to
the running totals. It saves the totals to `ratio.conf` about once a minute and
when the plugin is disabled.

## Changes from upstream

The upstream release (0.1) is for Deluge 1.3 / Python 2. The local changes are:

- **Package**: renamed from `ratio` to `deluge_ratio`. `setup.py` uses
  `find_packages()` and registers the desktop client under
  `deluge.plugin.gtk3ui`, so the Deluge 2 GTK3 client loads it.
- **`core.py`**: rewritten.
  - The totals are worked out from each torrent's own libtorrent counters
    (`all_time_download` / `all_time_upload`), not the session's
    `net.recv_bytes` / `net.sent_bytes`. The session counters jumped around on
    Deluge 2; the code has a comment explaining why.
  - A torrent's existing history is not counted twice at startup or after a
    reset.
  - New RPC method `get_totals()`, which returns the ratio and raw byte totals.
- **`gtkui.py`**: ported to GTK3 (`Gtk3PluginBase`, `Gtk.Builder`). The old
  `data/config.glade` was replaced by `data/config.ui`. Reset now asks you to
  confirm.
- **`data/ratio.js`**: new Web UI. It adds the status-bar item and a
  Preferences page.
- **`webui.py`, `common.py`, `__init__.py`**: Python 3 imports and `logging`.
- **`distribute.sh`, `create_dev_link.sh`**: use `python3` (set the `PYTHON`
  environment variable to pick a version).
- **Version**: now 0.2.

## Build

```
python setup.py bdist_egg --dist-dir dist
```

Run this with the **same Python 3.X version that your Deluge daemon uses** (for
example `py -3.10 setup.py bdist_egg --dist-dir dist`). The result is
`dist/Ratio-0.2-py3.X.egg`. The egg is pure Python, so if the tag doesn't match
your Deluge, you can rename the file to change it.

The build leaves `build/` and `Ratio.egg-info/` behind; you can delete them. On
Linux, `./distribute.sh` does the same build.

## Install and enable

1. Add the egg in Preferences → Plugins → *Install*, or copy it into the
   `plugins` folder of the daemon's config directory
   (`%APPDATA%\deluge\plugins` on Windows, `~/.config/deluge/plugins` on Linux).
2. Tick **Ratio** in Preferences → Plugins.
3. Reload the Web UI page. The desktop client picks the plugin up straight
   away. If the desktop client connects to a daemon on another machine (thin
   client), install the egg on both.

For development on Linux, `./create_dev_link.sh` puts an `.egg-link` in
`~/.config/deluge/plugins`. Deluge then loads the plugin from this folder.
Restart Deluge to pick up changes.

## Known limitations

- **Only traffic seen while the plugin runs is counted.** Transfers while the
  daemon is off or the plugin is disabled are not counted. Neither is a
  torrent's history from before the plugin first saw it.
- **Bytes from a torrent's first second may be missed.** When a torrent is
  added, its first sample only sets the baseline.
- **Payload only.** The counters are libtorrent's per-torrent payload
  counters, so protocol overhead is not included. The figures can differ from
  Deluge's own session totals.
- **Up to a minute can be lost.** The totals are saved every ~63 s, so that
  much can be lost if the daemon crashes. With *Save … when Deluge quits*
  turned off, the totals start from zero on every daemon start.
- **Fixed display format.** The status bar always shows GiB with one decimal
  place, so small totals show as `0.0`.
- **Upstream release eggs won't work.** The eggs on the upstream GitHub
  releases page are the Python 2 version 0.1, which doesn't run on Deluge 2.
  Build from this folder instead.
