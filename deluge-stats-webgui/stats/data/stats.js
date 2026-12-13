/*
Script: stats.js
    The javascript client-side code for the Stats plugin.

Copyright:
    (C) Damien Churchill 2009 <damoxc@gmail.com>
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

/*
 * Web UI for the Stats plugin.
 *
 * Adds a "Graphs" tab to the torrent details panel (bandwidth, connections
 * and peers graphs drawn on an HTML5 canvas, mirroring the GTK UI graphs)
 * and a "Stats" preferences page for choosing the graph colours.
 *
 * Works with the ExtJS 3 based web UI shipped with Deluge 1.3.x and 2.x.
 */

Ext.ns('Deluge.ux.stats');

/* ------------------------------------------------------------------------
 * Graph definitions / defaults
 * --------------------------------------------------------------------- */

Deluge.ux.stats.DEFAULT_COLORS = {
    bandwidth_graph: {
        download_rate: '#00ff00',
        upload_rate: '#0000ff'
    },
    connections_graph: {
        dht_nodes: '#ffa500',
        dht_cache_nodes: '#0000ff',
        dht_torrents: '#00ff00',
        num_connections: '#8b0000'
    },
    seeds_graph: {
        num_peers: '#0000ff'
    }
};

// User colour overrides, loaded from the core config ("webui_colors").
Deluge.ux.stats.colorOverrides = {};

Deluge.ux.stats.getColor = function(graph, stat) {
    var o = Deluge.ux.stats.colorOverrides;
    if (o[graph] && o[graph][stat]) {
        return o[graph][stat];
    }
    return Deluge.ux.stats.DEFAULT_COLORS[graph][stat];
};

Deluge.ux.stats.isValidColor = function(value) {
    if (!value) return true; // blank -> default
    var s = document.createElement('div').style;
    s.color = '';
    s.color = value;
    return s.color !== '';
};

Deluge.ux.stats.formatSpeed = function(bytes) {
    var kib = bytes / 1024.0;
    if (kib < 1024) return kib.toFixed(1) + ' KiB/s';
    var mib = kib / 1024.0;
    if (mib < 1024) return mib.toFixed(1) + ' MiB/s';
    return (mib / 1024.0).toFixed(1) + ' GiB/s';
};

Deluge.ux.stats.formatInt = function(value) {
    return String(Math.round(value));
};

Deluge.ux.stats.sizeFormatterScale = function(value) {
    var scale = 1.0;
    for (var i = 0; i < 3; i++) {
        scale = scale * 1024.0;
        if (value / scale < 1024) return scale;
    }
    return scale;
};

Deluge.ux.stats.formatInterval = function(seconds) {
    if (seconds > 60) return Math.floor(seconds / 60) + ' ' + _('minutes');
    if (seconds == 60) return _('1 minute');
    if (seconds == 1) return _('1 second');
    return seconds + ' ' + _('seconds');
};

Deluge.ux.stats.GRAPHS = [{
    id: 'bandwidth',
    title: _('Bandwidth'),
    colorKey: 'bandwidth_graph',
    min: 10240,
    formatter: Deluge.ux.stats.formatSpeed,
    formatterScale: Deluge.ux.stats.sizeFormatterScale,
    stats: [
        { key: 'download_rate', label: _('Download Rate') },
        { key: 'upload_rate', label: _('Upload Rate') }
    ]
}, {
    id: 'connections',
    title: _('Connections'),
    colorKey: 'connections_graph',
    min: 10,
    formatter: Deluge.ux.stats.formatInt,
    stats: [
        { key: 'dht_nodes', label: _('DHT Nodes') },
        { key: 'dht_cache_nodes', label: _('DHT Cache Nodes') },
        { key: 'dht_torrents', label: _('DHT Torrents') },
        { key: 'num_connections', label: _('Connections') }
    ]
}, {
    id: 'seeds',
    title: _('Seeds/Peers'),
    colorKey: 'seeds_graph',
    min: 10,
    formatter: Deluge.ux.stats.formatInt,
    stats: [
        { key: 'num_peers', label: _('Peers') }
    ]
}];

Deluge.ux.stats.getGraph = function(id) {
    var graphs = Deluge.ux.stats.GRAPHS;
    for (var i = 0; i < graphs.length; i++) {
        if (graphs[i].id == id) return graphs[i];
    }
    return graphs[0];
};

/* ------------------------------------------------------------------------
 * Canvas renderer (port of graph.py)
 * --------------------------------------------------------------------- */

Deluge.ux.stats.Renderer = {
    FONT: '11px sans-serif',
    FONT_HEIGHT: 13,
    LINE_SIZE: 2,
    GRAY: '#bfbfbf',
    BLACK: '#000000',

    /**
     * Given a value x create an array of tick points to go with the graph.
     * The number of ticks returned can be constrained by limit, minimum of 3.
     */
    intervalise: function(x, limit, scaleFn) {
        if (limit != null) {
            limit = (limit < 3) ? 2 : limit - 1;
        }
        var scale = 1;
        if (scaleFn) {
            scale = scaleFn(x);
            x = x / scale;
        }
        var intbit = Math.floor(Math.log(x) / Math.LN10);
        var interval = Math.pow(10, intbit);
        var steps = Math.ceil(x / interval);

        if (steps <= 1 && (limit == null || limit >= 10 * steps)) {
            interval = interval * 0.1;
            steps = steps * 10;
        } else if (steps <= 2 && (limit == null || limit >= 5 * steps)) {
            interval = interval * 0.2;
            steps = steps * 5;
        } else if (steps <= 5 && (limit == null || limit >= 2 * steps)) {
            interval = interval * 0.5;
            steps = steps * 2;
        }

        if (limit != null && steps > limit) {
            var multi = steps / limit;
            interval = interval * ((multi > 2) ? 5 : 2);
        }

        var ticks = [];
        var count = 1 + Math.ceil(x / interval - 1e-9);
        for (var i = 0; i < count; i++) {
            ticks.push(i * interval * scale);
        }
        return ticks;
    },

    pad: function(n) {
        return (n < 10) ? '0' + n : String(n);
    },

    dottedLine: function(ctx, x1, y1, x2, y2) {
        ctx.save();
        ctx.strokeStyle = this.GRAY;
        ctx.lineWidth = 1;
        if (ctx.setLineDash) ctx.setLineDash([10]);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        ctx.restore();
    },

    line: function(ctx, x1, y1, x2, y2) {
        ctx.save();
        ctx.strokeStyle = this.GRAY;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        ctx.restore();
    },

    message: function(ctx, width, height, text) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.fillStyle = '#808080';
        ctx.font = this.FONT;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, width / 2, height / 2);
    },

    draw: function(ctx, width, height, graph, stats) {
        var i, j;

        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.font = this.FONT;

        var length = stats._length || 150;
        var interval = stats._update_interval || 1;
        var lastUpdate = stats._last_update || (new Date().getTime() / 1000);

        var fontHeight = this.FONT_HEIGHT;
        var xAxisSpace = fontHeight + 2 + this.LINE_SIZE / 2.0;
        var plotHeight = height - xAxisSpace;
        var tickLimit = plotHeight / (fontHeight * 1.5);

        // Work out the maximum value to plot.
        var maxValue = 0;
        for (i = 0; i < graph.stats.length; i++) {
            var values = stats[graph.stats[i].key] || [];
            for (j = 0; j < values.length; j++) {
                if (values[j] > maxValue) maxValue = values[j];
            }
        }
        if (maxValue < graph.min) maxValue = graph.min;

        var yTicks = this.intervalise(maxValue, tickLimit, graph.formatterScale);
        var yTickText = [];
        var yTickWidth = 0;
        for (i = 0; i < yTicks.length; i++) {
            yTickText.push(graph.formatter(yTicks[i]));
            var w = Math.ceil(ctx.measureText(yTickText[i]).width);
            if (w > yTickWidth) yTickWidth = w;
        }

        var top = fontHeight / 2.0;
        var bounds = {
            left: yTickWidth + 6,
            top: top + 2,
            right: width - 1,
            bottom: height - xAxisSpace
        };
        if (bounds.right - bounds.left < 10 || bounds.bottom - bounds.top < 10) {
            return;
        }

        this.drawXAxis(ctx, bounds, length, interval, lastUpdate);
        this.drawLeftAxis(ctx, bounds, yTicks, yTickText);

        var max = yTicks[yTicks.length - 1];
        for (i = 0; i < graph.stats.length; i++) {
            var stat = graph.stats[i];
            var vals = stats[stat.key];
            if (!vals || !vals.length) continue;
            var color = Deluge.ux.stats.getColor(graph.colorKey, stat.key);
            this.drawValuePoly(ctx, vals, color, 0.8, max, bounds, length, false);
            this.drawValuePoly(ctx, vals, color, 0.5, max, bounds, length, true);
        }

        this.drawLegend(ctx, bounds, graph);
    },

    drawXAxis: function(ctx, bounds, length, interval, lastUpdate) {
        var duration = length * interval;
        var start = lastUpdate - duration;
        var ratio = (bounds.right - bounds.left) / duration;
        var xStep = 0;

        if (duration < 1800 * 10) {
            // try rounding to nearest 1min, 5mins, 10mins, 30mins
            var steps = [60, 300, 600, 1800];
            for (var s = 0; s < steps.length; s++) {
                if (duration / steps[s] < 10) {
                    xStep = steps[s];
                    break;
                }
            }
        } else {
            // if there wasn't anything useful find a nice fitting hourly divisor
            xStep = Math.floor((duration / 5) / 3600) * 3600;
        }
        if (!xStep) xStep = 3600;

        var secondsToStep = Math.ceil(start / xStep) * xStep - start;

        ctx.fillStyle = this.BLACK;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        var count = Math.floor(duration / xStep) + 1;
        for (var i = 0; i < count; i++) {
            var offset = secondsToStep + i * xStep;
            if (offset > duration) break;
            var d = new Date((start + offset) * 1000);
            var text = this.pad(d.getHours()) + ':' + this.pad(d.getMinutes());
            var x = Math.floor(ratio * offset + bounds.left) + 0.5;
            ctx.fillStyle = this.BLACK;
            ctx.fillText(text, x, bounds.bottom + 2);
            this.dottedLine(ctx, x, bounds.top - 0.5, x, bounds.bottom + 0.5);
        }

        this.line(ctx, bounds.left, bounds.bottom + 0.5, bounds.right, bounds.bottom + 0.5);
    },

    drawLeftAxis: function(ctx, bounds, yTicks, yTickText) {
        var height = bounds.bottom - bounds.top;
        var max = yTicks[yTicks.length - 1];
        var ratio = height / max;

        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        for (var i = 0; i < yTicks.length; i++) {
            var y = Math.floor(bounds.bottom - yTicks[i] * ratio) - 0.5;
            if (i != 0) {
                this.dottedLine(ctx, bounds.left, y, bounds.right, y);
            }
            ctx.fillStyle = this.BLACK;
            ctx.fillText(yTickText[i], bounds.left - 3, y);
        }
        this.line(ctx, bounds.left + 0.5, bounds.top, bounds.left + 0.5, bounds.bottom);
    },

    tracePath: function(ctx, values, max, bounds, length) {
        var ratio = (bounds.bottom - bounds.top) / max;
        var step = (bounds.right - bounds.left) / (length - 1);
        var x = bounds.right;

        ctx.beginPath();
        ctx.moveTo(bounds.right, bounds.bottom);
        ctx.lineTo(bounds.right, Math.floor(bounds.bottom - values[0] * ratio));
        for (var i = 0; i < values.length && i < length; i++) {
            if (i == length - 1) x = bounds.left;
            ctx.lineTo(x, Math.floor(bounds.bottom - values[i] * ratio));
            x -= step;
        }
        var n = Math.min(values.length, length);
        ctx.lineTo(Math.floor(bounds.right - (n - 1) * step), bounds.bottom);
        ctx.closePath();
    },

    drawValuePoly: function(ctx, values, color, alpha, max, bounds, length, fill) {
        ctx.save();
        ctx.globalAlpha = alpha;
        this.tracePath(ctx, values, max, bounds, length);
        if (fill) {
            ctx.fillStyle = color;
            ctx.fill();
        } else {
            ctx.strokeStyle = color;
            ctx.lineWidth = this.LINE_SIZE;
            ctx.stroke();
        }
        ctx.restore();
    },

    drawLegend: function(ctx, bounds, graph) {
        var x = bounds.left + 8;
        var y = bounds.top + 4;
        var box = 10;
        var i, totalWidth = 0;

        ctx.font = this.FONT;
        for (i = 0; i < graph.stats.length; i++) {
            totalWidth += box + 4 + ctx.measureText(graph.stats[i].label).width + 12;
        }

        ctx.save();
        ctx.globalAlpha = 0.75;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(x - 4, y - 3, totalWidth, box + 6);
        ctx.restore();

        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        for (i = 0; i < graph.stats.length; i++) {
            var stat = graph.stats[i];
            var color = Deluge.ux.stats.getColor(graph.colorKey, stat.key);
            ctx.save();
            ctx.globalAlpha = 0.8;
            ctx.fillStyle = color;
            ctx.fillRect(x, y, box, box);
            ctx.restore();
            ctx.fillStyle = this.BLACK;
            ctx.fillText(stat.label, x + box + 4, y + box / 2);
            x += box + 4 + ctx.measureText(stat.label).width + 12;
        }
    }
};

/* ------------------------------------------------------------------------
 * Torrent details tab
 * --------------------------------------------------------------------- */

Deluge.ux.stats.GraphsTab = Ext.extend(Ext.Panel, {

    title: _('Graphs'),
    border: false,
    autoScroll: false,
    bodyStyle: 'background: #ffffff; overflow: hidden;',

    // How often (ms) to poll the daemon while the tab is visible.
    refreshRate: 2000,

    initComponent: function() {
        this.selectedGraph = 'bandwidth';
        this.selectedInterval = 1;
        this.stats = null;
        this.statsGraph = null;
        this.loading = false;
        this.intervalsLoaded = false;

        this.intervalStore = new Ext.data.ArrayStore({
            fields: ['value', 'text'],
            data: [[1, Deluge.ux.stats.formatInterval(1)]]
        });

        this.intervalCombo = new Ext.form.ComboBox({
            store: this.intervalStore,
            mode: 'local',
            triggerAction: 'all',
            editable: false,
            forceSelection: true,
            valueField: 'value',
            displayField: 'text',
            width: 100,
            value: this.selectedInterval
        });
        this.intervalCombo.on('select', this.onIntervalSelect, this);

        var toggleGroup = Ext.id(null, 'stats-graph-');
        var items = [];
        Ext.each(Deluge.ux.stats.GRAPHS, function(graph) {
            items.push({
                text: graph.title,
                graphId: graph.id,
                enableToggle: true,
                toggleGroup: toggleGroup,
                allowDepress: false,
                pressed: graph.id == this.selectedGraph,
                toggleHandler: this.onGraphToggle,
                scope: this
            });
        }, this);
        items.push('->', _('Resolution') + ':', ' ', this.intervalCombo);
        this.tbar = items;

        Deluge.ux.stats.GraphsTab.superclass.initComponent.call(this);

        this.on('activate', this.startUpdating, this);
        this.on('deactivate', this.stopUpdating, this);
        this.on('bodyresize', this.draw, this);
        this.on('destroy', this.stopUpdating, this);
    },

    onRender: function(ct, position) {
        Deluge.ux.stats.GraphsTab.superclass.onRender.call(this, ct, position);
        this.canvas = this.body.createChild({
            tag: 'canvas',
            style: 'display: block;'
        }).dom;
    },

    // Called by the details panel when it updates the active tab. Stats are
    // global (not per torrent), so we just make sure we are polling.
    update: function(torrentId) {
        this.startUpdating();
    },

    startUpdating: function() {
        if (this.timer) return;
        this.refresh();
        var self = this;
        this.timer = window.setInterval(function() {
            self.refresh();
        }, this.refreshRate);
    },

    stopUpdating: function() {
        if (this.timer) {
            window.clearInterval(this.timer);
            this.timer = null;
        }
    },

    isShown: function() {
        return this.rendered && this.body && this.body.isVisible(true);
    },

    ensureMethods: function() {
        if (deluge.client.stats) return true;
        if (!this.reloadPending) {
            this.reloadPending = true;
            deluge.client.reloadMethods();
            var self = this;
            window.setTimeout(function() {
                self.reloadPending = false;
            }, 5000);
        }
        return false;
    },

    loadIntervals: function() {
        deluge.client.stats.get_intervals({
            success: function(intervals) {
                var data = [];
                Ext.each(intervals, function(i) {
                    data.push([i, Deluge.ux.stats.formatInterval(i)]);
                });
                this.intervalStore.loadData(data);
                this.intervalCombo.setValue(this.selectedInterval);
                this.intervalsLoaded = true;
            },
            scope: this
        });
    },

    refresh: function() {
        if (this.isDestroyed || !this.isShown() || this.loading) return;
        if (!this.ensureMethods()) {
            this.draw();
            return;
        }
        if (!this.intervalsLoaded) this.loadIntervals();

        var graph = Deluge.ux.stats.getGraph(this.selectedGraph);
        var keys = [];
        Ext.each(graph.stats, function(s) { keys.push(s.key); });

        var graphId = graph.id;
        this.loading = true;
        deluge.client.stats.get_stats(keys, this.selectedInterval, {
            success: function(stats) {
                this.loading = false;
                if (this.isDestroyed) return;
                this.stats = stats;
                this.statsGraph = graphId;
                this.draw();
            },
            failure: function() {
                this.loading = false;
            },
            scope: this
        });
    },

    draw: function() {
        if (!this.canvas || !this.body || this.isDestroyed) return;
        var width = this.body.getWidth(true);
        var height = this.body.getHeight(true);
        if (width <= 0 || height <= 0) return;

        var ratio = window.devicePixelRatio || 1;
        var canvas = this.canvas;
        if (canvas.width != Math.floor(width * ratio) ||
                canvas.height != Math.floor(height * ratio)) {
            canvas.width = Math.floor(width * ratio);
            canvas.height = Math.floor(height * ratio);
            canvas.style.width = width + 'px';
            canvas.style.height = height + 'px';
        }
        if (!canvas.getContext) return;
        var ctx = canvas.getContext('2d');
        ctx.setTransform(ratio, 0, 0, ratio, 0, 0);

        var R = Deluge.ux.stats.Renderer;
        if (!this.stats || this.statsGraph != this.selectedGraph) {
            R.message(ctx, width, height, _('Loading...'));
            return;
        }
        R.draw(ctx, width, height, Deluge.ux.stats.getGraph(this.selectedGraph), this.stats);
    },

    onGraphToggle: function(button, pressed) {
        if (!pressed) return;
        this.selectedGraph = button.graphId;
        this.draw();
        this.loading = false;
        this.refresh();
    },

    onIntervalSelect: function(combo, record) {
        this.selectedInterval = record.get('value');
        this.stats = null;
        this.draw();
        this.loading = false;
        this.refresh();
    }
});

/* ------------------------------------------------------------------------
 * Preferences page
 * --------------------------------------------------------------------- */

Deluge.ux.stats.PreferencePage = Ext.extend(Ext.form.FormPanel, {

    title: _('Stats'),
    border: false,
    autoScroll: true,
    labelWidth: 120,

    initComponent: function() {
        Deluge.ux.stats.PreferencePage.superclass.initComponent.call(this);

        this.add({
            xtype: 'box',
            autoEl: {
                tag: 'div',
                style: 'margin-bottom: 10px;',
                html: _('Graph colours. Use a CSS colour name or #rrggbb; leave blank for the default.')
            }
        });

        this.colorFields = [];
        Ext.each(Deluge.ux.stats.GRAPHS, function(graph) {
            var fieldset = this.add({
                xtype: 'fieldset',
                title: graph.title,
                autoHeight: true,
                defaultType: 'textfield'
            });
            Ext.each(graph.stats, function(stat) {
                var field = fieldset.add({
                    fieldLabel: stat.label,
                    width: 120,
                    emptyText: Deluge.ux.stats.DEFAULT_COLORS[graph.colorKey][stat.key],
                    validator: function(value) {
                        return Deluge.ux.stats.isValidColor(value) ||
                            _('Not a valid colour');
                    }
                });
                field.statsGraph = graph.colorKey;
                field.statsKey = stat.key;
                this.colorFields.push(field);
            }, this);
        }, this);

        this.on('show', this.updateConfig, this);
    },

    updateConfig: function() {
        if (!deluge.client.stats) return;
        deluge.client.stats.get_config({
            success: function(config) {
                Deluge.ux.stats.colorOverrides = (config && config.webui_colors) || {};
                this.loadFields();
            },
            scope: this
        });
    },

    loadFields: function() {
        var o = Deluge.ux.stats.colorOverrides;
        Ext.each(this.colorFields, function(field) {
            var value = (o[field.statsGraph] && o[field.statsGraph][field.statsKey]) || '';
            field.setValue(value);
        });
    },

    onApply: function() {
        if (!this.rendered || !deluge.client.stats) return;
        var colors = {};
        var valid = true;
        Ext.each(this.colorFields, function(field) {
            var value = Ext.util.Format.trim(field.getValue() || '');
            if (!Deluge.ux.stats.isValidColor(value)) {
                valid = false;
                return;
            }
            if (value) {
                if (!colors[field.statsGraph]) colors[field.statsGraph] = {};
                colors[field.statsGraph][field.statsKey] = value;
            }
        });
        if (!valid) return;

        Deluge.ux.stats.colorOverrides = colors;
        deluge.client.stats.set_config({ webui_colors: colors });
        if (this.plugin && this.plugin.graphsTab) {
            this.plugin.graphsTab.draw();
        }
    }
});

/* ------------------------------------------------------------------------
 * Plugin
 * --------------------------------------------------------------------- */

Deluge.ux.stats.StatsPlugin = Ext.extend(Deluge.Plugin, {

    name: 'Stats',

    onEnable: function() {
        if (window.console && console.info) {
            console.info('Stats plugin: web UI graphs enabled');
        }
        this.graphsTab = deluge.details.add(new Deluge.ux.stats.GraphsTab());
        this.prefsPage = deluge.preferences.addPage(
            new Deluge.ux.stats.PreferencePage({ plugin: this }));
        this.loadColors();
    },

    onDisable: function() {
        if (this.graphsTab) {
            this.graphsTab.stopUpdating();
            deluge.details.remove(this.graphsTab, true);
            this.graphsTab = null;
        }
        if (this.prefsPage) {
            deluge.preferences.removePage(this.prefsPage);
            this.prefsPage = null;
        }
    },

    loadColors: function(attempt) {
        attempt = attempt || 0;
        if (!deluge.client.stats) {
            // RPC methods may still be reloading right after enabling.
            if (attempt < 10) {
                var self = this;
                window.setTimeout(function() {
                    self.loadColors(attempt + 1);
                }, 1000);
            }
            return;
        }
        deluge.client.stats.get_config({
            success: function(config) {
                Deluge.ux.stats.colorOverrides = (config && config.webui_colors) || {};
                if (this.graphsTab) this.graphsTab.draw();
            },
            scope: this
        });
    }
});

if (Deluge.registerPlugin) {
    // Deluge 1.3 / 2.x
    Deluge.registerPlugin('Stats', Deluge.ux.stats.StatsPlugin);
} else {
    // Deluge 1.2
    new Deluge.ux.stats.StatsPlugin();
}
