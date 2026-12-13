#
# gtkui.py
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
# 	The Free Software Foundation, Inc.,
# 	51 Franklin Street, Fifth Floor
# 	Boston, MA  02110-1301, USA.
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

from gi.repository import Gtk

import deluge.component as component
from deluge.plugins.pluginbase import Gtk3PluginBase
from deluge.ui.client import client

from .common import get_resource

log = logging.getLogger(__name__)

# TODO: Better icon.
STATUS_BAR_ICON = 'network-transmit-receive'


class GtkUI(Gtk3PluginBase):
    def enable(self):
        self.builder = Gtk.Builder()
        self.builder.add_from_file(get_resource('config.ui'))
        self.builder.connect_signals(
            {'on_reset_ratio_button_clicked': self.on_reset_ratio_button_clicked}
        )

        component.get('Preferences').add_page(
            _('Ratio'), self.builder.get_object('ratio_box')
        )
        component.get('PluginManager').register_hook(
            'on_apply_prefs', self.on_apply_prefs
        )
        component.get('PluginManager').register_hook(
            'on_show_prefs', self.on_show_prefs
        )

        self.ratio_status_bar_item = component.get('StatusBar').add_item(
            icon=STATUS_BAR_ICON,
            callback=self.on_ratio_status_bar_clicked,
            tooltip=_('Ratio = Total Uploads / Total Downloads'),
        )

        self.on_show_prefs()

    def disable(self):
        component.get('Preferences').remove_page(_('Ratio'))
        component.get('PluginManager').deregister_hook(
            'on_apply_prefs', self.on_apply_prefs
        )
        component.get('PluginManager').deregister_hook(
            'on_show_prefs', self.on_show_prefs
        )

        component.get('StatusBar').remove_item(self.ratio_status_bar_item)
        del self.ratio_status_bar_item

    def update(self):
        """Called every second by the Deluge component system."""
        if not hasattr(self, 'ratio_status_bar_item'):
            return
        client.ratio.get_ratio_and_totals().addCallback(self.update_ratio_label)

    def on_apply_prefs(self):
        log.debug('applying prefs for Ratio')
        config = {
            'persistent': self.builder.get_object('persistent').get_active(),
        }
        client.ratio.set_config(config)

    def on_show_prefs(self):
        client.ratio.get_config().addCallback(self.cb_get_config)

    def cb_get_config(self, config):
        """Callback for on_show_prefs."""
        self.builder.get_object('persistent').set_active(config['persistent'])

    def on_reset_ratio_button_clicked(self, widget):
        log.debug('on_reset_ratio_button_clicked')
        dialog = Gtk.MessageDialog(
            transient_for=widget.get_toplevel(),
            modal=True,
            message_type=Gtk.MessageType.QUESTION,
            buttons=Gtk.ButtonsType.YES_NO,
            text=_('Reset download and upload totals?'),
        )
        dialog.format_secondary_text(_('Your current ratio will be lost.'))
        response = dialog.run()
        dialog.destroy()
        if response == Gtk.ResponseType.YES:
            client.ratio.reset_ratio()

    def on_ratio_status_bar_clicked(self, widget, event):
        component.get('Preferences').show(_('Ratio'))

    def update_ratio_label(self, ratio_and_totals):
        if not hasattr(self, 'ratio_status_bar_item'):
            return
        self.ratio_status_bar_item.set_text(
            '%0.1f (%0.1f/%0.1f GiB)' % tuple(ratio_and_totals)
        )
