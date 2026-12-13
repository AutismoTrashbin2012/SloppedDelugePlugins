import logging
import re
import urllib.request

import deluge.configmanager
from deluge.core.rpcserver import export
from deluge.plugins.pluginbase import CorePluginBase
from twisted.internet import threads

from .parse import parse_tracker_list

log = logging.getLogger(__name__)

DEFAULT_PREFS = {'last_url': ''}

FETCH_TIMEOUT = 20  # seconds
MAX_SIZE = 2 * 1024 * 1024  # bytes; tracker lists are a few KB
USER_AGENT = 'Deluge-TrackerListFetcher/1.0'


def _download(url):
    """Runs in a worker thread so the daemon's reactor is never blocked."""
    request = urllib.request.Request(url, headers={'User-Agent': USER_AGENT})
    with urllib.request.urlopen(request, timeout=FETCH_TIMEOUT) as response:
        data = response.read(MAX_SIZE + 1)
        charset = response.headers.get_content_charset() or 'utf-8'
    if len(data) > MAX_SIZE:
        raise ValueError('list is larger than %d bytes' % MAX_SIZE)
    return data.decode(charset, errors='replace')


class Core(CorePluginBase):
    def enable(self):
        self.config = deluge.configmanager.ConfigManager(
            'trackerlistfetcher.conf', DEFAULT_PREFS
        )

    def disable(self):
        pass

    def update(self):
        pass

    @export
    def get_config(self):
        return self.config.config

    @export
    def fetch_tracker_list(self, url):
        """Download a tracker list and return the tracker URLs in it.

        Returns a dict ``{'trackers': [...], 'error': None}``; on failure
        ``trackers`` is empty and ``error`` holds a readable message, so
        the Web UI can show it without digging through RPC errors.
        """
        url = (url or '').strip()
        if not re.match(r'^https?://', url, re.IGNORECASE):
            return {'trackers': [], 'error': 'The URL must start with http:// or https://'}

        def on_text(text):
            trackers = parse_tracker_list(text)
            if not trackers:
                return {'trackers': [], 'error': 'No tracker URLs found at that address.'}
            self.config['last_url'] = url
            self.config.save()
            log.info('Fetched %d trackers from %s', len(trackers), url)
            return {'trackers': trackers, 'error': None}

        def on_error(failure):
            log.warning('Could not fetch tracker list %s: %s', url, failure.value)
            return {'trackers': [], 'error': 'Download failed: %s' % failure.value}

        d = threads.deferToThread(_download, url)
        d.addCallback(on_text)
        d.addErrback(on_error)
        return d
