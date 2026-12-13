/**
 * trackerlistfetcher.js
 *
 * Adds a "List URL" field and a Fetch button to Deluge's Add Trackers
 * dialog. The daemon downloads the list; the trackers it holds are
 * appended to the dialog's text box (skipping ones the torrent already
 * has), and the user then presses Add as usual.
 *
 * Licensed under GPL-3.0-or-later, like Deluge itself.
 */
Ext.ns('Deluge.plugins');

Deluge.plugins.TrackerListFetcherPlugin = Ext.extend(Deluge.Plugin, {
    name: 'TrackerListFetcher',

    EXTRA_HEIGHT: 40,
    EXTRA_WIDTH: 75,
    LABEL_WIDTH: 60,
    BUTTON_WIDTH: 70,

    onEnable: function () {
        var plugin = this;
        this.windows = [];
        this.lastUrl = '';

        // Hook show() on every Add Trackers window, rendered or not, so the
        // field is there the first time the dialog opens.
        var proto = Deluge.AddTrackerWindow.prototype;
        this.origShow = proto.show;
        proto.show = function () {
            plugin.inject(this);
            return plugin.origShow.apply(this, arguments);
        };

        this.call('get_config', [], function (config) {
            this.lastUrl = (config && config.last_url) || '';
        });
    },

    onDisable: function () {
        if (this.origShow) {
            Deluge.AddTrackerWindow.prototype.show = this.origShow;
            this.origShow = null;
        }
        Ext.each(this.windows, this.eject, this);
        this.windows = [];
    },

    /* ---------- RPC ---------- */

    // Prefer deluge.client's generated namespace; it only exists once the
    // browser has reloaded its method list, so fall back to a raw call.
    call: function (method, params, callback) {
        var scope = this;
        var ns = deluge.client.trackerlistfetcher;
        if (ns && ns[method]) {
            ns[method].apply(
                ns,
                params.concat([
                    {
                        success: callback,
                        failure: function (err) {
                            callback.call(scope, null, err);
                        },
                        scope: scope,
                    },
                ])
            );
            return;
        }
        var base = (deluge.config && deluge.config.base) || '/';
        Ext.Ajax.request({
            url: base + 'json',
            method: 'POST',
            jsonData: {
                method: 'trackerlistfetcher.' + method,
                params: params,
                id: Ext.id(),
            },
            success: function (response) {
                var data = Ext.decode(response.responseText);
                if (data.error) {
                    callback.call(scope, null, data.error);
                } else {
                    callback.call(scope, data.result);
                }
            },
            failure: function (response) {
                callback.call(scope, null, { message: response.statusText });
            },
        });
    },

    /* ---------- dialog changes ---------- */

    inject: function (win) {
        if (win.tlf) return;
        var form = win.form;
        var textArea = form.getForm().findField('trackers');

        var urlField = new Ext.form.TextField({
            flex: 1,
            emptyText: _('Tracker list URL (uTorrent format)'),
            enableKeyEvents: true,
            value: this.lastUrl,
            listeners: {
                specialkey: function (field, e) {
                    if (e.getKey() == e.ENTER) {
                        e.stopEvent();
                        this.onFetch(win);
                    }
                },
                scope: this,
            },
        });
        var button = new Ext.Button({
            text: _('Fetch'),
            iconCls: 'icon-down',
            width: this.BUTTON_WIDTH,
            tooltip: _('Download the list and add its trackers to the box above'),
            margins: '0 0 0 5',
            handler: function () {
                this.onFetch(win);
            },
            scope: this,
        });
        // The form's own label column is too narrow for "List URL:", so the
        // row carries its own label and hides the form's.
        var row = new Ext.Container({
            hideLabel: true,
            anchor: '100%',
            height: 26,
            style: 'padding-top: 6px',
            layout: 'hbox',
            layoutConfig: { align: 'middle' },
            items: [
                {
                    xtype: 'label',
                    text: _('List URL:'),
                    width: this.LABEL_WIDTH,
                },
                urlField,
                button,
            ],
        });

        win.tlf = {
            row: row,
            urlField: urlField,
            button: button,
            textAnchor: textArea.anchor,
        };

        // Deluge only clears the box on Cancel; closing with the X keeps a
        // fetched list around. Add fires its event before hiding, so
        // clearing on every hide never loses trackers that were added.
        win.on('hide', this.onWindowHide, this);

        // Let the text box fill whatever height the URL row leaves.
        textArea.anchor = '100% -' + (this.EXTRA_HEIGHT - 4);
        // Ext bubbles its container 'add' event up to the window, where
        // Deluge's Edit Trackers window treats any 'add' as "trackers added"
        // and would list the form itself as an "[object Object]" tracker.
        win.suspendEvents(false);
        form.add(row);
        win.resumeEvents();
        this.resize(win, this.EXTRA_WIDTH, this.EXTRA_HEIGHT);
        this.windows.push(win);
    },

    eject: function (win) {
        if (!win.tlf) return;
        win.un('hide', this.onWindowHide, this);
        var textArea = win.form.getForm().findField('trackers');
        textArea.anchor = win.tlf.textAnchor;
        win.suspendEvents(false);
        win.form.remove(win.tlf.row, true);
        win.resumeEvents();
        delete win.tlf;
        this.resize(win, -this.EXTRA_WIDTH, -this.EXTRA_HEIGHT);
    },

    onWindowHide: function (win) {
        win.form.getForm().findField('trackers').setValue('');
    },

    resize: function (win, dw, dh) {
        win.width = win.width + dw;
        win.height = win.height + dh;
        if (win.rendered) {
            win.setSize(win.width, win.height);
            win.doLayout(false, true);
        }
    },

    /* ---------- fetching ---------- */

    onFetch: function (win) {
        var ui = win.tlf;
        if (!ui || ui.busy) return;
        var url = Ext.util.Format.trim(ui.urlField.getValue());
        if (!url) {
            ui.urlField.focus();
            return;
        }
        if (!/^https?:\/\//i.test(url)) {
            Ext.MessageBox.alert(
                _('Tracker list'),
                _('The URL must start with http:// or https://')
            );
            return;
        }

        ui.busy = true;
        ui.button.disable();
        ui.button.setText(_('Fetching...'));

        this.call('fetch_tracker_list', [url], function (result, err) {
            ui.busy = false;
            ui.button.enable();
            ui.button.setText(_('Fetch'));

            if (!result || result.error) {
                var msg = result
                    ? result.error
                    : (err && err.message) || _('Request failed');
                Ext.MessageBox.alert(_('Tracker list'), Ext.util.Format.htmlEncode(msg));
                return;
            }
            this.lastUrl = url;
            var added = this.merge(win, result.trackers);
            if (!added) {
                Ext.MessageBox.alert(
                    _('Tracker list'),
                    _('Every tracker in the list is already on this torrent or in the box.')
                );
            }
        });
    },

    // Append trackers that are neither in the text box nor on the torrent.
    merge: function (win, trackers) {
        var textArea = win.form.getForm().findField('trackers');
        var known = {};
        var lines = [];

        Ext.each(textArea.getValue().split('\n'), function (line) {
            line = Ext.util.Format.trim(line);
            if (line) {
                known[line] = true;
                lines.push(line);
            }
        });

        var editWin = deluge.editTrackers;
        if (editWin && editWin.list && editWin.addWindow === win) {
            editWin.list.getStore().each(function (record) {
                known[record.get('url')] = true;
            });
        }

        var added = 0;
        Ext.each(trackers, function (tracker) {
            if (!known[tracker]) {
                known[tracker] = true;
                lines.push(tracker);
                added++;
            }
        });

        textArea.setValue(lines.join('\n'));
        return added;
    },
});

Deluge.registerPlugin(
    'TrackerListFetcher',
    Deluge.plugins.TrackerListFetcherPlugin
);
