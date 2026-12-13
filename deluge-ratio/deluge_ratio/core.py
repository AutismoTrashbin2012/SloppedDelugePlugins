#
# core.py
#
# Copyright (C) 2009 Jesse Johnson <holocronweaver>
#
# Basic plugin template created by:
# Copyright (C) 2008 Martijn Voncken <mvoncken@gmail.com>
# Copyright (C) 2007-2009 Andrew Resch <andrewresch@gmail.com>
# Copyright (C) 2009 Damien Churchill <damoxc@gmail.com>
#
# Deluge is free software.
#
# You may redistribute it and/or modify it under the terms of the
# GNU General Public License, as published by the Free Software
# Foundation; either version 3 of the License, or (at your option)
# any later version.
#
# deluge is distributed in the hope that it will be useful,
# but WITHOUT ANY WARRANTY; without even the implied warranty of
# MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.
# See the GNU General Public License for more details.
#
# You should have received a copy of the GNU General Public License
# along with deluge.    If not, write to:
#       The Free Software Foundation, Inc.,
#       51 Franklin Street, Fifth Floor
#       Boston, MA  02110-1301, USA.
#
#    In addition, as a special exception, the copyright holders give
#    permission to link the code of portions of this program with the OpenSSL
#    library.
#    You must obey the GNU General Public License in all respects for all of
#    the code used other than OpenSSL. If you modify file(s) with this
#    exception, you may extend this exception to your version of the file(s),
#    but you are not obligated to do so. If you do not wish to do so, delete
#    this exception statement from your version. If you delete this exception
#    statement from all source files in the program, then also delete it here.
#

import logging

import deluge.component as component
import deluge.configmanager
from deluge.core.rpcserver import export
from deluge.plugins.pluginbase import CorePluginBase
from twisted.internet.task import LoopingCall

log = logging.getLogger(__name__)

DEFAULT_PREFS = {
    'persistent': True,
    'total_download': 0,
    'total_upload': 0,
}

GIB = 2.0**30


class Core(CorePluginBase):
    def enable(self):
        self.config = deluge.configmanager.ConfigManager('ratio.conf', DEFAULT_PREFS)

        if self.config['persistent']:
            log.info('Restoring ratio values')
            self.total_download = max(0, int(self.config['total_download']))
            self.total_upload = max(0, int(self.config['total_upload']))
        else:
            self.total_download = 0
            self.total_upload = 0

        # Map of torrent_id -> (last_seen_download_bytes, last_seen_upload_bytes).
        # We snapshot current per-torrent counters at startup so historical bytes
        # already recorded in ratio.conf (or prior to enabling/resetting) are not
        # added a second time.
        self._torrent_prev = {}
        for tid, dl, ul in self._iter_torrent_totals():
            self._torrent_prev[tid] = (dl, ul)

        self.update_timer = LoopingCall(self.update)
        self.update_timer.start(1, now=False)

        # Avoid losing ratio data if Deluge crashes.
        self.periodic_update_config_timer = LoopingCall(self.update_config)
        self.periodic_update_config_timer.start(63, now=False)

    def disable(self):
        if hasattr(self, 'update_timer') and self.update_timer.running:
            self.update_timer.stop()
        if (
            hasattr(self, 'periodic_update_config_timer')
            and self.periodic_update_config_timer.running
        ):
            self.periodic_update_config_timer.stop()
        self.update()
        self.update_config()

    def _iter_torrent_totals(self):
        """Yield (torrent_id, all_time_download, all_time_upload) for every
        loaded torrent directly from its libtorrent torrent_handle.status().

        NOTE: We intentionally avoid Core.get_session_status(['net.recv_bytes',
        'net.sent_bytes']) because Deluge's AlertManager dispatches
        session_stats_alert asynchronously via reactor.callLater(0, ...) after
        session.pop_alerts() has already invalidated the underlying C++ alert
        buffer, causing session_status['net.sent_bytes'] to read freed memory
        and fluctuate wildly.
        """
        try:
            torrents = component.get('TorrentManager').torrents
        except Exception:
            return

        for tid, torrent in list(torrents.items()):
            try:
                st = torrent.handle.status()
                dl = int(getattr(st, 'all_time_download', 0) or st.total_download)
                ul = int(getattr(st, 'all_time_upload', 0) or st.total_upload)
            except Exception:
                continue
            if dl >= 0 and ul >= 0:
                yield tid, dl, ul

    def update(self):
        """Called every second to accumulate positive per-torrent byte deltas."""
        if not hasattr(self, 'config'):
            return

        for tid, dl, ul in self._iter_torrent_totals():
            prev = self._torrent_prev.get(tid)
            if prev is None:
                # Newly seen torrent: baseline from its current all_time
                # counters so its earlier history isn't counted; only bytes
                # transferred from the next tick on are added.
                self._torrent_prev[tid] = (dl, ul)
                continue

            prev_dl, prev_ul = prev
            if dl > prev_dl:
                self.total_download += dl - prev_dl
            elif dl < prev_dl:
                # Session counter reset (e.g. torrent paused/restarted on older lt).
                self.total_download += dl
            if ul > prev_ul:
                self.total_upload += ul - prev_ul
            elif ul < prev_ul:
                self.total_upload += ul

            self._torrent_prev[tid] = (dl, ul)

    def update_config(self):
        log.debug('Updating Ratio plugin config with current totals.')
        if self.config['persistent']:
            self.config['total_download'] = self.total_download
            self.config['total_upload'] = self.total_upload
        self.config.save()

    @export
    def set_config(self, config):
        """Sets the config dictionary"""
        for key in config:
            self.config[key] = config[key]
        self.config.save()

    @export
    def get_config(self):
        """Returns the config dictionary"""
        return self.config.config

    @export
    def get_ratio_and_totals(self):
        """Returns (ratio, total upload in GiB, total download in GiB)."""
        ratio = 0.0
        if self.total_download > 0:
            ratio = float(self.total_upload) / self.total_download
        return (ratio, self.total_upload / GIB, self.total_download / GIB)

    @export
    def get_totals(self):
        """Returns a dict with the ratio and raw byte totals."""
        ratio = 0.0
        if self.total_download > 0:
            ratio = float(self.total_upload) / self.total_download
        return {
            'ratio': ratio,
            'total_upload': self.total_upload,
            'total_download': self.total_download,
        }

    @export
    def reset_ratio(self):
        """Resets the download and upload values, resetting the ratio."""
        self.total_download = 0
        self.total_upload = 0
        self._torrent_prev = {
            tid: (dl, ul) for tid, dl, ul in self._iter_torrent_totals()
        }
        self.config['total_download'] = 0
        self.config['total_upload'] = 0
        self.config.save()
