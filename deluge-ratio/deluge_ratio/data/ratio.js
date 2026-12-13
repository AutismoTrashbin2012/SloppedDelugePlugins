/*
Script: ratio.js
    The client-side javascript code for the Ratio plugin.

Copyright:
    (C) Jesse Johnson 2009 <holocronweaver>
    This program is free software; you can redistribute it and/or modify
    it under the terms of the GNU General Public License as published by
    the Free Software Foundation; either version 3, or (at your option)
    any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU General Public License for more details.

    You should have received a copy of the GNU General Public License
    along with this program.  If not, write to:
        The Free Software Foundation, Inc.,
        51 Franklin Street, Fifth Floor
        Boston, MA  02110-1301, USA.

    In addition, as a special exception, the copyright holders give
    permission to link the code of portions of this program with the OpenSSL
    library.
    You must obey the GNU General Public License in all respects for all of
    the code used other than OpenSSL. If you modify file(s) with this
    exception, you may extend this exception to your version of the file(s),
    but you are not obligated to do so. If you do not wish to do so, delete
    this exception statement from your version. If you delete this exception
    statement from all source files in the program, then also delete it here.
*/

Ext.ns('Deluge.ux.preferences');

/**
 * Formats the [ratio, upload GiB, download GiB] triple returned by
 * ratio.get_ratio_and_totals the same way as the GTK status bar.
 */
Deluge.ux.formatRatio = function (ratioAndTotals) {
    return String.format(
        '{0} ({1}/{2} GiB)',
        ratioAndTotals[0].toFixed(1),
        ratioAndTotals[1].toFixed(1),
        ratioAndTotals[2].toFixed(1)
    );
};

/**
 * @class Deluge.ux.preferences.RatioPage
 * @extends Ext.Panel
 */
Deluge.ux.preferences.RatioPage = Ext.extend(Ext.Panel, {
    title: _('Ratio'),
    header: false,
    layout: 'fit',
    border: false,

    initComponent: function () {
        Deluge.ux.preferences.RatioPage.superclass.initComponent.call(this);

        this.form = this.add({
            xtype: 'form',
            layout: 'form',
            border: false,
            autoHeight: true,
        });

        var fieldset = this.form.add({
            xtype: 'fieldset',
            border: false,
            title: _('Totals'),
            autoHeight: true,
            labelWidth: 1,
        });

        this.persistent = fieldset.add({
            xtype: 'checkbox',
            name: 'persistent',
            hideLabel: true,
            boxLabel: _('Save download and upload totals when Deluge quits'),
        });

        this.totals = fieldset.add({
            xtype: 'displayfield',
            name: 'totals',
            hideLabel: true,
            value: '',
        });

        fieldset.add({
            xtype: 'button',
            text: _('Reset Download And Upload Totals'),
            handler: this.onResetClick,
            scope: this,
        });

        deluge.preferences.on('show', this.onPreferencesShow, this);
    },

    onDestroy: function () {
        deluge.preferences.un('show', this.onPreferencesShow, this);
        Deluge.ux.preferences.RatioPage.superclass.onDestroy.call(this);
    },

    onPreferencesShow: function () {
        if (!deluge.client.ratio) return;
        deluge.client.ratio.get_config({
            success: function (config) {
                this.persistent.setValue(config['persistent']);
            },
            scope: this,
        });
    },

    onApply: function () {
        if (!deluge.client.ratio) return;
        deluge.client.ratio.set_config({
            persistent: this.persistent.getValue(),
        });
    },

    onResetClick: function () {
        Ext.Msg.confirm(
            _('Reset Totals'),
            _(
                'Reset download and upload totals? Your current ratio will be lost.'
            ),
            function (btn) {
                if (btn != 'yes' || !deluge.client.ratio) return;
                deluge.client.ratio.reset_ratio({
                    success: function () {
                        var plugin = deluge.plugins['Ratio'];
                        if (plugin) plugin.update();
                    },
                    scope: this,
                });
            },
            this
        );
    },

    setTotals: function (ratioAndTotals) {
        this.totals.setValue(
            _('Current ratio') + ': ' + Deluge.ux.formatRatio(ratioAndTotals)
        );
    },
});

/**
 * @class Deluge.plugins.RatioPlugin
 * @extends Deluge.Plugin
 */
Deluge.plugins.RatioPlugin = Ext.extend(Deluge.Plugin, {
    name: 'Ratio',

    onEnable: function () {
        this.prefsPage = deluge.preferences.addPage(
            new Deluge.ux.preferences.RatioPage()
        );

        this.separator = deluge.statusbar.add('-');
        this.statusItem = deluge.statusbar.add({
            id: 'statusbar-ratio',
            text: ' ',
            cls: 'x-btn-text-icon',
            iconCls: 'x-deluge-traffic',
            tooltip: _('Ratio = Total Uploads / Total Downloads'),
            handler: function () {
                deluge.preferences.show();
                deluge.preferences.selectPage(_('Ratio'));
            },
        });
        deluge.statusbar.doLayout();

        deluge.events.on('connect', this.onConnect, this);
        deluge.events.on('disconnect', this.onDisconnect, this);

        this.task = {
            run: this.update,
            scope: this,
            interval: 2000,
        };
        Ext.TaskMgr.start(this.task);
    },

    onDisable: function () {
        if (this.task) {
            Ext.TaskMgr.stop(this.task);
            this.task = null;
        }

        deluge.events.un('connect', this.onConnect, this);
        deluge.events.un('disconnect', this.onDisconnect, this);

        if (this.statusItem) deluge.statusbar.remove(this.statusItem, true);
        if (this.separator) deluge.statusbar.remove(this.separator, true);
        this.statusItem = this.separator = null;
        deluge.statusbar.doLayout();

        if (this.prefsPage) {
            deluge.preferences.removePage(this.prefsPage);
            this.prefsPage.destroy();
            this.prefsPage = null;
        }
    },

    onConnect: function () {
        if (this.statusItem) this.statusItem.show();
        if (this.separator) this.separator.show();
        deluge.statusbar.doLayout();
    },

    onDisconnect: function () {
        if (this.statusItem) this.statusItem.hide();
        if (this.separator) this.separator.hide();
        deluge.statusbar.doLayout();
    },

    update: function () {
        if (!this.statusItem) return;
        // Deluge.Plugin.enable() calls reloadMethods() only once, which can race
        // with CorePlugin enabling on the daemon. Re-check until client.ratio exists.
        if (!deluge.client.ratio) {
            deluge.client.reloadMethods();
            return;
        }
        deluge.client.ratio.get_ratio_and_totals({
            success: this.onGotRatioAndTotals,
            failure: Ext.emptyFn,
            scope: this,
        });
    },

    onGotRatioAndTotals: function (ratioAndTotals) {
        if (!this.statusItem || !ratioAndTotals) return;
        this.statusItem.setText(Deluge.ux.formatRatio(ratioAndTotals));
        if (this.prefsPage) this.prefsPage.setTotals(ratioAndTotals);
    },
});
Deluge.registerPlugin('Ratio', Deluge.plugins.RatioPlugin);
