#
# core.py
#
# Copyright (C) 2009 Ian Martin <ianmartin@cantab.net>
# Copyright (C) 2008 Damien Churchill <damoxc@gmail.com>
# Copyright (C) 2008 Martijn Voncken <mvoncken@gmail.com>
# Copyright (C) Marcos Pinto 2007 <markybob@gmail.com>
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
# 	The Free Software Foundation, Inc.,
# 	51 Franklin Street, Fifth Floor
# 	Boston, MA    02110-1301, USA.
#
#    In addition, as a special exception, the copyright holders give
#    permission to link the code of portions of this program with the OpenSSL
#    library.
#    You must obey the GNU General Public License in all respects for all of
#    the code used other than OpenSSL. If you modify file(s) with this
#    exception, you may extend this exception to your version of the file(s),
#    but you are not obligated to do so. If you do not wish to do so, delete
#    this exception statement from your version. If you delete this exception

from twisted.internet.task import LoopingCall
import time

import logging

from deluge.plugins.pluginbase import CorePluginBase
from deluge import component
from deluge import configmanager
from deluge.core.rpcserver import export

log = logging.getLogger(__name__)

DEFAULT_PREFS = {
    "update_interval": 1, # seconds between samples
    "length": 150, # samples kept per resolution
    "webui_colors": {}, # graph colour overrides set from the web ui
}

DEFAULT_TOTALS = {
    "total_upload": 0,
    "total_download": 0,
    "total_payload_upload": 0,
    "total_payload_download": 0,
    "stats": {}
}

# Our stat name -> libtorrent session status key, where they differ.
SESSION_KEY_ALIASES = {
    "dht_cache_nodes": "dht_node_cache",
}

def mean(items):
    try:
        return sum(items)/ len(items)
    except Exception:
        return 0

class Core(CorePluginBase):
    totals = {} #class var to catch only updating this once per session in enable.

    def enable(self):
        log.debug("Stats plugin enabled")
        self.core = component.get("Core")
        self.stats ={}
        self.count = {}
        self.intervals = [1, 5, 30, 300]
      
        self.last_update = {}
        t = time.time()
        for i in self.intervals:
            self.stats[i] = {}
            self.last_update[i] = t
            self.count[i] = 0
        

        self.config = configmanager.ConfigManager("stats.conf", DEFAULT_PREFS)
        self.saved_stats = configmanager.ConfigManager("stats.totals", DEFAULT_TOTALS)
        if self.totals == {}:
            self.totals.update(self.saved_stats.config)

        self.length = self.config["length"]

        self.stats_keys = []
        self.add_stats(
            'upload_rate',
            'download_rate',
            'num_connections',
            'dht_nodes',
            'dht_cache_nodes',
            'dht_torrents',
            'num_peers',
        )

        self._prev_totals = {}
        self._logged_errors = set()

        self.update_stats()

        self.update_timer = LoopingCall(self.update_stats)
        self.update_timer.start(self.config["update_interval"])

        self.save_timer = LoopingCall(self.save_stats)
        self.save_timer.start(60)

    def disable(self):
        self.save_stats()
        try:
            self.update_timer.stop()
            self.save_timer.stop()
        except:
            pass

    def add_stats(self, *stats):
        for stat in stats:
            if stat not in self.stats_keys:
                self.stats_keys.append(stat)
            for i in self.intervals:
                if stat not in self.stats[i]:
                    self.stats[i][stat] = []

    def _log_once(self, what):
        """Log an exception with traceback, but only the first time per source
        so a broken source doesn't flood the log every second."""
        if what not in self._logged_errors:
            self._logged_errors.add(what)
            log.exception("Stats: error getting %s", what)

    def _session_status(self, keys):
        """get_session_status that never raises and drops missing/None values."""
        try:
            status = self.core.get_session_status(keys) or {}
        except Exception:
            self._log_once("session status %s" % keys)
            return {}
        return dict((k, v) for k, v in status.items() if v is not None)

    def _gather_stats(self, now):
        stats = {}
        #try all keys we have, very inefficient but saves having to
        #work out where a key comes from...
        for key in self.stats_keys:
            lt_key = SESSION_KEY_ALIASES.get(key, key)
            status = self._session_status([lt_key])
            if lt_key in status:
                stats[key] = status[lt_key]

        # Transfer rates: work them out ourselves from the byte counters so
        # they don't depend on the daemon's own rate keys (Deluge 1.3 and 2.x
        # expose these differently).
        totals = self._session_status(["total_upload", "total_download"])
        for rate_key, total_key in (("upload_rate", "total_upload"),
                                    ("download_rate", "total_download")):
            if total_key not in totals:
                continue
            current = totals[total_key]
            prev = self._prev_totals.get(total_key)
            self._prev_totals[total_key] = (current, now)
            if prev is not None and now > prev[1] and current >= prev[0]:
                stats[rate_key] = (current - prev[0]) / (now - prev[1])

        # Number of connections. Deluge 1.3: get_num_connections();
        # Deluge 2 / libtorrent >= 1.2: session counter.
        try:
            stats["num_connections"] = self.core.get_num_connections()
        except Exception:
            status = self._session_status(["peer.num_peers_connected", "num_peers"])
            for key in ("peer.num_peers_connected", "num_peers"):
                if key in status:
                    stats["num_connections"] = status[key]
                    break
        return stats

    def update_stats(self):
        try:
            update_time = time.time()
            stats = self._gather_stats(update_time)

            self.last_update[1] = update_time

            #extract the ones we are interested in
            #adding them to the 1s array
            for stat, stat_list in self.stats[1].items():
                try:
                    stat_list.insert(0, int(stats[stat]))
                except (KeyError, TypeError, ValueError):
                    stat_list.insert(0, 0)
                if len(stat_list) > self.length:
                    stat_list.pop()
                    
            def update_interval(interval, base, multiplier):
                self.count[interval] = self.count[interval] + 1
                if self.count[interval] >= interval:
                    self.last_update[interval] = update_time
                    self.count[interval] =  0
                    current_stats = self.stats[interval]
                    for stat, stat_list in self.stats[base].items():
                        avg = mean(stat_list[0:multiplier])
                        current_stats[stat].insert(0, avg)
                        if len(current_stats[stat]) > self.length:
                            current_stats[stat].pop()

            update_interval(5, 1, 5)
            update_interval(30, 5, 6)
            update_interval(300, 30, 10)

        except Exception:
            self._log_once("stats update")
        return True

    def save_stats(self):
        try:
            self.saved_stats["stats"] = self.stats
            self.saved_stats.config.update(self.get_totals())
            self.saved_stats.save()
        except Exception as e:
            log.error("Stats save error %s" % e)
        return True


    # export:
    @export
    def get_stats(self, keys, interval):
        if interval not in self.intervals:
            return None

        stats_dict = {}
        for key in keys:
            if key in self.stats[interval]:
                stats_dict[key] = self.stats[interval][key]
          
        stats_dict["_last_update"] = self.last_update[interval]
        stats_dict["_length"] = self.config["length"]
        stats_dict["_update_interval"] = interval
        return stats_dict

    @export
    def get_totals(self):
        result = {}
        session_totals = self.get_session_totals()
        for key in session_totals:
            result[key] = self.totals[key] + session_totals[key]
        return result

    @export
    def get_session_totals(self):
        keys = ["total_upload", "total_download",
                "total_payload_upload", "total_payload_download"]
        status = self.core.get_session_status(keys)
        return dict((key, status.get(key, 0)) for key in keys)

    @export
    def set_config(self, config):
        "sets the config dictionary"
        for key in config.keys():
            self.config[key] = config[key]
        self.config.save()

    @export
    def get_config(self):
        "returns the config dictionary"
        return self.config.config

    @export
    def get_intervals(self):
        "Returns the available resolutions"
        return self.intervals
