#
# TrackerListFetcher - Deluge plugin
#
# Adds a "tracker list URL" field to the Web UI's Add Trackers dialog,
# similar to qBittorrent's "uTorrent compatible list URL" feature.
#
# Licensed under Unlicense
#

from setuptools import find_packages, setup

__plugin_name__ = 'TrackerListFetcher'
__author__ = 'TrackerListFetcher contributors'
__author_email__ = ''
__version__ = '1.1.3'
__url__ = ''
__license__ = 'GPLv3'
__description__ = 'Fetch a tracker list from a URL in the Add Trackers dialog'
__long_description__ = """
Adds a "List URL" field and a Fetch button to the Add Trackers dialog
(Edit Trackers -> Add) in the Web UI and the GTK desktop client. The daemon downloads the list (plain text,
one tracker per line, blank lines allowed: the uTorrent / ngosang format)
and the trackers are put into the dialog's text box, minus any the torrent
already has. The last used URL is remembered.
"""
__pkg_data__ = {'deluge_trackerlistfetcher': ['data/*']}

setup(
    name=__plugin_name__,
    version=__version__,
    description=__description__,
    author=__author__,
    author_email=__author_email__,
    url=__url__,
    license=__license__,
    long_description=__long_description__,
    packages=find_packages(),
    package_data=__pkg_data__,
    entry_points="""
    [deluge.plugin.core]
    %(name)s = deluge_trackerlistfetcher:CorePlugin
    [deluge.plugin.gtk3ui]
    %(name)s = deluge_trackerlistfetcher:Gtk3UIPlugin
    [deluge.plugin.web]
    %(name)s = deluge_trackerlistfetcher:WebUIPlugin
    """
    % {'name': __plugin_name__},
)
