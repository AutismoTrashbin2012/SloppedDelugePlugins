"""GTK desktop client: add a "List URL" row to the Add Trackers dialog.

Deluge builds a fresh EditTrackersDialog (which owns the Add Trackers
dialog) every time Edit Trackers is opened, so the plugin wraps that
class's __init__ and adds its row to each new instance.
"""

import logging

from gi.repository import Gtk

from deluge.plugins.pluginbase import Gtk3PluginBase
from deluge.ui.client import client

log = logging.getLogger(__name__)


class Gtk3UI(Gtk3PluginBase):
    def enable(self):
        self.last_url = ''
        self._orig_init = None
        try:
            from deluge.ui.gtk3 import edittrackersdialog
        except ImportError:
            log.error('Could not find the GTK Edit Trackers dialog')
            return

        self._module = edittrackersdialog
        cls = edittrackersdialog.EditTrackersDialog
        self._orig_init = cls.__init__
        plugin = self

        def __init__(dialog, *args, **kwargs):
            plugin._orig_init(dialog, *args, **kwargs)
            try:
                plugin.inject(dialog)
            except Exception:
                log.exception('Could not add the tracker list URL field')

        cls.__init__ = __init__

        client.trackerlistfetcher.get_config().addCallback(self._on_config)

    def disable(self):
        if self._orig_init is not None:
            self._module.EditTrackersDialog.__init__ = self._orig_init
            self._orig_init = None

    def _on_config(self, config):
        self.last_url = (config or {}).get('last_url', '')

    # ---------- dialog changes ----------

    def inject(self, dialog):
        builder = dialog.builder
        vbox = builder.get_object('vbox1')
        textview = builder.get_object('textview_trackers')
        add_dialog = dialog.add_tracker_dialog

        row = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=5)
        label = Gtk.Label(label=_('List URL:'))
        entry = Gtk.Entry()
        entry.set_placeholder_text(_('Tracker list URL (uTorrent format)'))
        entry.set_text(self.last_url)
        button = Gtk.Button(label=_('Fetch'))
        button.set_image(
            Gtk.Image.new_from_icon_name('go-down-symbolic', Gtk.IconSize.BUTTON)
        )
        button.set_always_show_image(True)
        button.set_tooltip_text(
            _('Download the list and add its trackers to the box above')
        )

        row.pack_start(label, False, True, 0)
        row.pack_start(entry, True, True, 0)
        row.pack_start(button, False, False, 0)
        vbox.pack_start(row, False, True, 0)
        row.show_all()

        def on_fetch(_widget):
            self.fetch(dialog, entry, button, textview, add_dialog)

        button.connect('clicked', on_fetch)
        entry.connect('activate', on_fetch)

    # ---------- fetching ----------

    def fetch(self, dialog, entry, button, textview, add_dialog):
        url = entry.get_text().strip()
        if not url:
            entry.grab_focus()
            return
        if not url.lower().startswith(('http://', 'https://')):
            self._error(add_dialog, _('The URL must start with http:// or https://'))
            return

        button.set_sensitive(False)
        button.set_label(_('Fetching...'))

        def done(result):
            button.set_sensitive(True)
            button.set_label(_('Fetch'))
            if not result or result.get('error'):
                msg = result.get('error') if result else _('Request failed')
                self._error(add_dialog, msg)
                return
            self.last_url = url
            if not self.merge(dialog, textview, result['trackers']):
                self._info(
                    add_dialog,
                    _('Every tracker in the list is already on this torrent or in the box.'),
                )

        def failed(failure):
            done({'trackers': [], 'error': str(failure.value)})

        client.trackerlistfetcher.fetch_tracker_list(url).addCallbacks(done, failed)

    def merge(self, dialog, textview, trackers):
        """Append trackers that are neither in the text box nor on the torrent."""
        buf = textview.get_buffer()
        text = buf.get_text(*buf.get_bounds(), include_hidden_chars=False)
        lines = [line.strip() for line in text.split('\n') if line.strip()]
        known = set(lines)
        known.update(row[1] for row in dialog.liststore)

        added = 0
        for tracker in trackers:
            if tracker not in known:
                known.add(tracker)
                lines.append(tracker)
                added += 1

        buf.set_text('\n'.join(lines))
        return added

    def _error(self, parent, text):
        self._message(parent, Gtk.MessageType.ERROR, text)

    def _info(self, parent, text):
        self._message(parent, Gtk.MessageType.INFO, text)

    def _message(self, parent, kind, text):
        md = Gtk.MessageDialog(
            transient_for=parent,
            modal=True,
            message_type=kind,
            buttons=Gtk.ButtonsType.OK,
            text=_('Tracker list'),
        )
        md.format_secondary_text(text)
        md.connect('response', lambda d, r: d.destroy())
        md.show()
