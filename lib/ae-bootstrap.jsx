/*
 * dsh-ae-studio bootstrap
 * ------------------------------------------------------------------
 * Runs INSIDE After Effects. Polls a file inbox, executes one command
 * per idle tick via app.scheduleTask, writes the result to an outbox.
 *
 * ES3 ONLY. No JSON, no const/let, no arrow functions, no Array.map.
 * Never let an exception escape: a modal dialog would freeze AE.
 *
 * B:/DSH/AE/.state/bridge / bea0925c-0012-4881-b7e2-e1f5c5be259e / 100 are replaced by the host
 * plugin at launch time.
 */

var DSH_BRIDGE_DIR = "@@BRIDGE_DIR@@";
var DSH_SESSION = "@@SESSION@@";
var DSH_GENERATION = "@@GENERATION@@";
var DSH_POLL_MS = @@POLL_MS@@;
var DSH_LOG = DSH_BRIDGE_DIR + "/logs/bootstrap.log";
var DSH_LAST_BEAT = 0;
/* True once a write op ran since the last save/open; app.project.modified is
 * not exposed by AE 2026 ExtendScript, so the bridge tracks it itself. */
var DSH_DIRTY = false;

/* ---------------------------------------------------------------- utils */

function dshTrim(value) {
    return String(value).replace(/^\s+|\s+$/g, "");
}

function dshNow() {
    return (new Date()).getTime();
}

/* Reject fonts AE cannot resolve: assigning an unknown font opens the modal
 * "解析字体" dialog, which blocks the poller and kills the bridge. */
function dshFontCheck(name) {
    var wanted = String(name);
    var matches = [];
    var all = null;
    try {
        all = app.fonts.allFonts;
    } catch (ignoredAllFonts) {
        return { ok: true, unchecked: true, matches: [] };
    }
    if (!all) {
        return { ok: true, unchecked: true, matches: [] };
    }
    for (var i = 0; i < all.length; i++) {
        var ps = "";
        try {
            ps = String(all[i].postScriptName || all[i]);
        } catch (ignoredFontName) {
            ps = String(all[i]);
        }
        if (ps === wanted) {
            return { ok: true, matches: [] };
        }
        if (matches.length < 5 && ps.toLowerCase().indexOf(wanted.toLowerCase()) >= 0) {
            matches.push(ps);
        }
    }
    return { ok: false, matches: matches };
}

function dshAssertFont(name) {
    if (!name) {
        return;
    }
    var check = dshFontCheck(name);
    if (!check.ok) {
        throw new Error(
            "font not installed: " + name +
            (check.matches.length > 0 ? " — try one of: " + check.matches.join(", ") : "")
        );
    }
}

/* Yield without spinning the CPU core. ES3 exposes $.sleep; the busy loop is a
 * fallback for hosts where $ is missing. */
function dshSleep(ms) {
    try {
        if (typeof $ !== "undefined" && $.sleep) {
            $.sleep(ms);
            return;
        }
    } catch (ignoredSleep) {
    }
    var t0 = (new Date()).getTime();
    while ((new Date()).getTime() - t0 < ms) {
    }
}

/* The host rewrites session.txt before every injection, so a poller that was
 * installed by an earlier DSH session can adopt the current session id. */
function dshSessionId() {
    var text = dshReadText(DSH_BRIDGE_DIR + "/session.txt");
    if (text !== null) {
        var value = dshTrim(text);
        /* Only a host-written UUID counts: a probe/preflight value must not
         * override the session embedded in the injected script. */
        if (/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(value)) {
            return value;
        }
    }
    return DSH_SESSION;
}

function dshLog(message) {
    try {
        var file = new File(DSH_LOG);
        file.encoding = "UTF-8";
        file.open("a");
        file.writeln("[" + dshNow() + "] " + message);
        file.close();
    } catch (ignored) {
    }
}

function dshEscape(text) {
    var source = String(text);
    var out = "";
    for (var i = 0; i < source.length; i++) {
        var ch = source.charAt(i);
        var code = source.charCodeAt(i);
        if (ch === "\\") {
            out += "\\\\";
        } else if (ch === "\"") {
            out += "\\\"";
        } else if (ch === "\n") {
            out += "\\n";
        } else if (ch === "\r") {
            out += "\\r";
        } else if (ch === "\t") {
            out += "\\t";
        } else if (code < 32) {
            out += "\\u" + ("000" + code.toString(16)).slice(-4);
        } else {
            out += ch;
        }
    }
    return out;
}

function dshStringify(value, depth) {
    depth = depth || 0;
    if (depth > 10) {
        return "\"[too deep]\"";
    }
    if (value === null || value === undefined) {
        return "null";
    }
    var kind = typeof value;
    if (kind === "number") {
        return isFinite(value) ? String(value) : "null";
    }
    if (kind === "boolean") {
        return value ? "true" : "false";
    }
    if (kind === "string") {
        return "\"" + dshEscape(value) + "\"";
    }
    if (kind === "function") {
        return "null";
    }
    if (value instanceof Array) {
        var items = [];
        for (var i = 0; i < value.length; i++) {
            items.push(dshStringify(value[i], depth + 1));
        }
        return "[" + items.join(",") + "]";
    }
    if (kind === "object") {
        var pairs = [];
        var count = 0;
        for (var key in value) {
            var own = false;
            try {
                own = value.hasOwnProperty(key);
            } catch (ignored) {
                own = true;
            }
            if (!own) {
                continue;
            }
            count++;
            if (count > 300) {
                pairs.push("\"__truncated\":true");
                break;
            }
            pairs.push("\"" + dshEscape(key) + "\":" + dshStringify(value[key], depth + 1));
        }
        return "{" + pairs.join(",") + "}";
    }
    return "null";
}

function dshParse(text) {
    try {
        return eval("(" + text + ")");
    } catch (error) {
        return null;
    }
}

function dshReadText(path) {
    var file = new File(path);
    if (!file.exists) {
        return null;
    }
    file.encoding = "UTF-8";
    if (!file.open("r")) {
        return null;
    }
    var text = "";
    try {
        text = file.read();
    } catch (error) {
        text = null;
    }
    file.close();
    return text;
}

function dshWriteText(path, text) {
    var temp = new File(path + ".tmp");
    temp.encoding = "UTF-8";
    if (!temp.open("w")) {
        throw new Error("cannot write " + path);
    }
    temp.write(text);
    temp.close();
    var target = new File(path);
    if (target.exists) {
        target.remove();
    }
    if (!temp.rename(path)) {
        throw new Error("cannot rename " + path + ".tmp");
    }
}

function dshWriteJson(path, value) {
    dshWriteText(path, dshStringify(value));
}

/* ---------------------------------------------------------------- state */

function dshHeartbeat(force) {
    var now = dshNow();
    if (!force && now - DSH_LAST_BEAT < 1500) {
        return;
    }
    DSH_LAST_BEAT = now;
    try {
        dshWriteJson(DSH_BRIDGE_DIR + "/heartbeat.json", {
            session: dshSessionId(),
            ts: now,
            version: app.version,
            build: app.buildName
        });
    } catch (error) {
        dshLog("heartbeat failed: " + error.toString());
    }
}

function dshWriteReady() {
    dshWriteJson(DSH_BRIDGE_DIR + "/outbox/ready.json", {
        session: dshSessionId(),
        version: app.version,
        build: app.buildName,
        lang: app.isoLanguage,
        ts: dshNow(),
        pollMs: DSH_POLL_MS
    });
}

function dshSafeValue(value) {
    if (value === null || value === undefined) {
        return null;
    }
    var kind = typeof value;
    if (kind === "number" || kind === "boolean" || kind === "string") {
        return value;
    }
    if (value instanceof Array) {
        var out = [];
        for (var i = 0; i < value.length && i < 500; i++) {
            out.push(dshSafeValue(value[i]));
        }
        return out;
    }
    if (kind === "object") {
        /* Plain objects (and most AE host objects) expose enumerable fields:
         * serialize those instead of "[object Object]". */
        var keys = [];
        try {
            for (var key in value) {
                var own = false;
                try {
                    own = value.hasOwnProperty(key);
                } catch (ignored2) {
                    own = true;
                }
                if (own && keys.length < 80) {
                    keys.push(key);
                }
            }
        } catch (ignored3) {
            keys = [];
        }
        /* TextDocument is the one host object worth flattening to its string;
         * a plain object that merely has a `text` field (a scene-kit result,
         * for instance) must keep its other keys. */
        var text = null;
        try {
            text = value.text;
        } catch (ignoredText) {
            text = null;
        }
        if (typeof text === "string" && keys.length <= 1) {
            return { text: text };
        }
        if (keys.length > 0) {
            var plain = {};
            for (var k = 0; k < keys.length; k++) {
                try {
                    plain[keys[k]] = dshSafeValue(value[keys[k]]);
                } catch (ignored4) {
                    plain[keys[k]] = null;
                }
            }
            return plain;
        }
        return String(value);
    }
    return null;
}

/* ----------------------------------------------------------- inspection */

function dshCompList(limit) {
    var project = app.project;
    var comps = [];
    for (var i = 1; i <= project.numItems; i++) {
        var item = project.item(i);
        if (item instanceof CompItem) {
            comps.push({
                id: item.id,
                name: item.name,
                width: item.width,
                height: item.height,
                duration: item.duration,
                fps: item.frameRate,
                layers: item.numLayers,
                parent: item.parentFolder ? item.parentFolder.name : null
            });
            if (comps.length >= (limit || 100)) {
                break;
            }
        }
    }
    return comps;
}

function dshFindComp(reference) {
    var project = app.project;
    var i;
    if (reference === undefined || reference === null || reference === "" || reference === "active") {
        var active = null;
        try {
            active = project.activeItem;
        } catch (ignored) {
            active = null;
        }
        if (active !== null && active instanceof CompItem) {
            return active;
        }
        for (i = 1; i <= project.numItems; i++) {
            if (project.item(i) instanceof CompItem) {
                return project.item(i);
            }
        }
        throw new Error("no composition in project; create one first");
    }
    if (typeof reference === "number") {
        var byIndex = project.item(reference);
        if (byIndex instanceof CompItem) {
            return byIndex;
        }
    }
    var wanted = String(reference);
    for (i = 1; i <= project.numItems; i++) {
        var item = project.item(i);
        if (item instanceof CompItem && (item.name === wanted || String(item.id) === wanted)) {
            return item;
        }
    }
    throw new Error("composition not found: " + wanted);
}

function dshFindLayer(comp, reference) {
    if (reference === undefined || reference === null || reference === "") {
        throw new Error("layer reference is required");
    }
    var i;
    if (typeof reference === "number") {
        return comp.layer(reference);
    }
    var wanted = String(reference);
    for (i = 1; i <= comp.numLayers; i++) {
        if (comp.layer(i).name === wanted) {
            return comp.layer(i);
        }
    }
    for (i = 1; i <= comp.numLayers; i++) {
        if (String(comp.layer(i).id) === wanted) {
            return comp.layer(i);
        }
    }
    throw new Error("layer not found: " + wanted);
}

function dshFindProperty(root, path) {
    var parts = String(path).split("/");
    var current = root;
    for (var i = 0; i < parts.length; i++) {
        var key = dshTrim(parts[i]);
        if (key === "") {
            continue;
        }
        var next = null;
        try {
            next = current.property(key);
        } catch (ignored) {
            next = null;
        }
        if (next === null || next === undefined) {
            var total = current.numProperties;
            for (var k = 1; k <= total; k++) {
                var child = current.property(k);
                if (child.name === key || child.matchName === key) {
                    next = child;
                    break;
                }
            }
        }
        if (next === null || next === undefined) {
            throw new Error("property not found: " + path + " (stopped at " + key + ")");
        }
        current = next;
    }
    return current;
}

function dshLayerKind(layer) {
    try {
        if (layer instanceof TextLayer) {
            return "text";
        }
        if (layer instanceof ShapeLayer) {
            return "shape";
        }
        if (layer instanceof CameraLayer) {
            return "camera";
        }
        if (layer instanceof LightLayer) {
            return "light";
        }
        if (layer instanceof AVLayer) {
            return "av";
        }
    } catch (ignored) {
    }
    return "layer";
}

function dshLayerSummary(layer) {
    var summary = {
        index: layer.index,
        id: layer.id,
        name: layer.name,
        type: dshLayerKind(layer),
        enabled: layer.enabled,
        locked: layer.locked,
        inPoint: layer.inPoint,
        outPoint: layer.outPoint,
        startTime: layer.startTime,
        parent: layer.parent ? layer.parent.name : null
    };
    if (layer instanceof TextLayer) {
        try {
            summary.text = layer.property("ADBE Text Properties").property("ADBE Text Document").value.text;
        } catch (ignored) {
        }
    }
    return summary;
}

function dshLayerDetail(comp, layer, depth, options) {
    var detail = dshLayerSummary(layer);
    depth = depth || 1;
    try {
        detail.properties = dshLayerProperties(layer, depth, options);
    } catch (error) {
        detail.properties = null;
    }
    return detail;
}

var DSH_NOISE_GROUPS = /ADBE Layer Styles|ADBE Material Options Group|ADBE Audio Group|ADBE Extrsn Options Group|ADBE Vector Materials Group/;

function dshFillLeaf(node, prop) {
    try {
        if (prop.matchName === "ADBE Marker") {
            node.value = null;
        } else if (prop.propertyValueType === PropertyValueType.TEXT_DOCUMENT) {
            node.value = { text: prop.value.text };
        } else {
            node.value = dshSafeValue(prop.value);
        }
    } catch (ignored) {
        node.value = null;
    }
    try {
        node.keyframes = prop.numKeys;
    } catch (ignored) {
        node.keyframes = 0;
    }
    try {
        node.expression = prop.expressionEnabled && prop.expression !== "" ? String(prop.expression) : null;
    } catch (ignored) {
        node.expression = null;
    }
}

function dshPropertyTree(group, depth, level, state) {
    var out = [];
    var total = group.numProperties;
    for (var i = 1; i <= total; i++) {
        if (state.count >= state.max) {
            out.push({ name: "…truncated", matchName: "dsh:truncated", index: -1 });
            break;
        }
        var prop = group.property(i);
        state.count++;
        var node = {
            name: prop.name,
            matchName: prop.matchName,
            index: prop.propertyIndex
        };
        var childCount = 0;
        try {
            childCount = prop.numProperties;
        } catch (ignored) {
            childCount = 0;
        }
        if (childCount === 0) {
            dshFillLeaf(node, prop);
        } else if (level < depth) {
            if (state.skipStyles && DSH_NOISE_GROUPS.test(prop.matchName)) {
                node.skipped = true;
            } else {
                /* Some leaf-ish properties report a fake child count; recurse and
                 * fall back to a leaf when nothing comes back. */
                var kids = dshPropertyTree(prop, depth, level + 1, state);
                if (kids.length === 0) {
                    dshFillLeaf(node, prop);
                } else {
                    node.children = kids;
                }
            }
        }
        out.push(node);
    }
    return out;
}

function dshLayerProperties(layer, depth, options) {
    options = options || {};
    var state = {
        count: 0,
        max: options.maxNodes || 250,
        skipStyles: options.includeStyles !== true
    };
    return dshPropertyTree(layer, depth, 0, state);
}

function dshInspect(payload) {
    payload = payload || {};
    var target = payload.target || "comp";
    if (target === "project") {
        var items = [];
        var project = app.project;
        for (var i = 1; i <= project.numItems && items.length < 200; i++) {
            var it = project.item(i);
            items.push({
                id: it.id,
                name: it.name,
                type: it.typeName,
                parent: it.parentFolder ? it.parentFolder.name : null
            });
        }
        return {
            target: "project",
            file: project.file ? project.file.fsName : null,
            items: items,
            comps: dshCompList(100)
        };
    }
    if (target === "layer") {
        var comp = dshFindComp(payload.comp);
        var layer = dshFindLayer(comp, payload.layer);
        return {
            target: "layer",
            comp: { id: comp.id, name: comp.name },
            layer: dshLayerDetail(comp, layer, payload.depth === undefined ? 2 : payload.depth, {
                includeStyles: payload.includeStyles === true,
                maxNodes: payload.maxNodes || 250
            })
        };
    }
    var c = dshFindComp(payload.comp);
    var layers = [];
    var limit = payload.limit || 80;
    for (var n = 1; n <= c.numLayers && layers.length < limit; n++) {
        layers.push(dshLayerSummary(c.layer(n)));
    }
    return {
        target: "comp",
        comp: {
            id: c.id,
            name: c.name,
            width: c.width,
            height: c.height,
            duration: c.duration,
            fps: c.frameRate,
            bgColor: dshSafeValue(c.bgColor),
            workArea: [c.workAreaStart, c.workAreaDuration]
        },
        layers: layers,
        selection: (function () {
            var names = [];
            for (var s = 1; s <= c.numLayers; s++) {
                var l = c.layer(s);
                if (l.selected) {
                    names.push(l.name);
                }
            }
            return names;
        })()
    };
}

/* ------------------------------------------------------------ mutations */

function dshResolveColor(value, fallback) {
    if (!value) {
        return fallback;
    }
    if (value instanceof Array && value.length >= 3) {
        return [Number(value[0]), Number(value[1]), Number(value[2])];
    }
    return fallback;
}

function dshAddComp(spec) {
    var project = app.project;
    var width = Number(spec.width);
    var height = Number(spec.height);
    var duration = Number(spec.duration);
    var fps = Number(spec.fps);
    if (!isFinite(width) || width <= 0) { width = 1920; }
    if (!isFinite(height) || height <= 0) { height = 1080; }
    if (!isFinite(duration) || duration <= 0) { duration = 10; }
    if (!isFinite(fps) || fps <= 0) { fps = 25; }
    var wantedName = spec.name || "Comp 1";
    /* AE happily creates two comps with the same name, and every later op that
     * resolves "comp by name" then silently hits the older one (this produced
     * an 8-layer template during testing). Refuse instead of guessing. */
    for (var existing = 1; existing <= project.numItems; existing++) {
        var item = project.item(existing);
        if (item instanceof CompItem && String(item.name) === String(wantedName)) {
            throw new Error("composition already exists: " + wantedName +
                " — pass a different name, or remove it first (ae_project_ops remove)");
        }
    }
    var comp = project.items.addComp(wantedName, width, height, 1, duration, fps);
    if (spec.bgColor) {
        comp.bgColor = dshResolveColor(spec.bgColor, [0, 0, 0]);
    }
    try {
        comp.openInViewer();
    } catch (ignored) {
    }
    return { id: comp.id, name: comp.name, width: comp.width, height: comp.height, duration: comp.duration, fps: comp.frameRate };
}

function dshAddSolid(spec) {
    var comp = dshFindComp(spec.comp);
    var width = Number(spec.width || comp.width);
    var height = Number(spec.height || comp.height);
    var layer = comp.layers.addSolid(
        dshResolveColor(spec.color, [0.1, 0.1, 0.1]),
        spec.name || "Solid",
        width,
        height,
        1
    );
    if (spec.position) {
        layer.property("ADBE Transform Group").property("ADBE Position").setValue(spec.position);
    }
    return { layer: layer.index, name: layer.name, id: layer.id };
}

function dshAddText(spec) {
    var comp = dshFindComp(spec.comp);
    var layer = comp.layers.addText(String(spec.text === undefined ? "Text" : spec.text));
    layer.name = spec.name || String(spec.text || "Text").slice(0, 40);
    var documentProperty = layer.property("ADBE Text Properties").property("ADBE Text Document");
    var documentValue = documentProperty.value;
    if (spec.font) {
        dshAssertFont(spec.font);
        documentValue.font = spec.font;
    }
    if (spec.size) {
        documentValue.fontSize = Number(spec.size);
    }
    if (spec.color) {
        documentValue.fillColor = dshResolveColor(spec.color, [1, 1, 1]);
    }
    if (spec.justification !== undefined && spec.justification !== null) {
        var justification = spec.justification;
        if (justification === "center") {
            justification = ParagraphJustification.CENTER_JUSTIFY;
        } else if (justification === "right") {
            justification = ParagraphJustification.RIGHT_JUSTIFY;
        } else if (justification === "left") {
            justification = ParagraphJustification.LEFT_JUSTIFY;
        } else if (justification === "full") {
            justification = ParagraphJustification.FULL_JUSTIFY_LASTLINE;
        }
        documentValue.justification = justification;
    }
    documentProperty.setValue(documentValue);
    if (spec.position) {
        layer.property("ADBE Transform Group").property("ADBE Position").setValue(spec.position);
    }
    return { layer: layer.index, name: layer.name, id: layer.id };
}

function dshAddShape(spec) {
    var comp = dshFindComp(spec.comp);
    var layer = comp.layers.addShape();
    layer.name = spec.name || "Shape";
    var rootGroup = layer.property("ADBE Root Vectors Group");
    var group = rootGroup.addProperty("ADBE Vector Group");
    var vectors = group.property("ADBE Vectors Group");
    var rect = vectors.addProperty("ADBE Vector Shape - Rect");
    rect.property("ADBE Vector Rect Size").setValue([Number(spec.width || 200), Number(spec.height || 200)]);
    if (spec.roundness) {
        rect.property("ADBE Vector Rect Roundness").setValue(Number(spec.roundness));
    }
    if (spec.fill !== false) {
        var fill = vectors.addProperty("ADBE Vector Graphic - Fill");
        fill.property("ADBE Vector Fill Color").setValue(dshResolveColor(spec.color, [1, 0.3, 0.2]));
        if (spec.opacity !== undefined) {
            try {
                fill.property("ADBE Vector Fill Opacity").setValue(Number(spec.opacity));
            } catch (ignoreFillOpacity) {
            }
        }
    }
    if (spec.stroke === true || spec.strokeWidth !== undefined) {
        var stroke = vectors.addProperty("ADBE Vector Graphic - Stroke");
        stroke.property("ADBE Vector Stroke Color").setValue(dshResolveColor(spec.strokeColor, [1, 1, 1]));
        stroke.property("ADBE Vector Stroke Width").setValue(Number(spec.strokeWidth === undefined ? 4 : spec.strokeWidth));
        try {
            stroke.property("ADBE Vector Stroke Line Cap").setValue(spec.lineCap === undefined ? 2 : Number(spec.lineCap));
            stroke.property("ADBE Vector Stroke Line Join").setValue(spec.lineJoin === undefined ? 2 : Number(spec.lineJoin));
        } catch (ignoreCap) {
        }
        if (spec.dash !== undefined) {
            try {
                var dashes = stroke.property("ADBE Vector Stroke Dashes");
                dashes.addProperty("ADBE Vector Stroke Dash 1").setValue(Number(spec.dash));
                if (spec.gap !== undefined) {
                    dashes.addProperty("ADBE Vector Stroke Gap 1").setValue(Number(spec.gap));
                }
            } catch (ignoreDash) {
            }
        }
    }
    if (spec.position) {
        layer.property("ADBE Transform Group").property("ADBE Position").setValue(spec.position);
    }
    return { layer: layer.index, name: layer.name, id: layer.id };
}

function dshImportAsset(spec) {
    var project = app.project;
    var file = new File(spec.path);
    if (!file.exists) {
        throw new Error("asset not found: " + spec.path);
    }
    var options = new ImportOptions(file);
    /* Layered .ai / .psd can become a composition (one AE layer per source
     * layer); the default import flattens them into a single footage item. */
    var want = spec.as || "footage";
    try {
        if (want === "comp" && options.canImportAs(ImportAsType.COMP)) {
            options.importAs = ImportAsType.COMP;
        } else if (want === "comp_cropped" && options.canImportAs(ImportAsType.COMP_CROPPED_LAYERS)) {
            options.importAs = ImportAsType.COMP_CROPPED_LAYERS;
        }
    } catch (ignoredImportAs) {
    }
    try {
        if (spec.sequence === true) {
            options.sequence = true;
        }
        if (spec.forceAlphabetical === true) {
            options.forceAlphabetical = true;
        }
    } catch (ignoredOptions) {
    }
    var item = project.importFile(options);
    if (spec.name) {
        item.name = spec.name;
    }
    if (spec.folder) {
        var target = null;
        for (var i = 1; i <= project.numItems; i++) {
            var candidate = project.item(i);
            if (candidate instanceof FolderItem && candidate.name === spec.folder) {
                target = candidate;
                break;
            }
        }
        if (target === null) {
            target = project.items.addFolder(String(spec.folder));
        }
        item.parentFolder = target;
    }
    var info = {
        id: item.id,
        name: item.name,
        type: item.typeName,
        importAs: want,
        width: item.width,
        height: item.height,
        duration: item.duration
    };
    if (item instanceof CompItem) {
        info.layers = item.numLayers;
        var names = [];
        for (var l = 1; l <= item.numLayers && l <= 40; l++) {
            names.push(item.layer(l).name);
        }
        info.layerNames = names;
    }
    return info;
}

function dshAddFootage(spec) {
    var comp = dshFindComp(spec.comp);
    var file = new File(spec.path);
    if (!file.exists) {
        throw new Error("footage not found: " + spec.path);
    }
    /* comp.layers.add() takes a project item, not a File: reuse an existing
     * footage item for the same path or import it first. */
    var item = null;
    for (var i = 1; i <= app.project.numItems; i++) {
        var candidate = app.project.item(i);
        if (candidate instanceof FootageItem && candidate.file && candidate.file.fsName === file.fsName) {
            item = candidate;
            break;
        }
    }
    if (item === null) {
        item = app.project.importFile(new ImportOptions(file));
    }
    var layer = comp.layers.add(item);
    if (spec.name) {
        layer.name = String(spec.name);
    }
    if (spec.start !== undefined) {
        layer.startTime = Number(spec.start);
    }
    return { layer: layer.index, name: layer.name, id: layer.id, item: item.name };
}

function dshSetProperty(spec) {
    var comp = dshFindComp(spec.comp);
    var layer = dshFindLayer(comp, spec.layer);
    var property = dshFindProperty(layer, spec.property);
    property.setValue(spec.value);
    return {
        layer: layer.name,
        property: property.name,
        value: dshSafeValue(property.value)
    };
}

/* Temporal easing for one keyframe. "in" slows the arrival, "out" slows the
 * departure, "both" both ends, a number sets the influence on both sides. */
function dshApplyEase(property, keyIndex, ease) {
    var inInfluence = 0;
    var outInfluence = 0;
    if (ease === "in") {
        inInfluence = 100;
        outInfluence = 0;
    } else if (ease === "out") {
        inInfluence = 0;
        outInfluence = 100;
    } else if (ease === "both") {
        inInfluence = 100;
        outInfluence = 100;
    } else if (typeof ease === "number") {
        inInfluence = Math.max(0, Math.min(100, ease));
        outInfluence = inInfluence;
    } else {
        return;
    }
    var dimensions = 1;
    try {
        var current = property.value;
        if (current instanceof Array) {
            dimensions = current.length;
        }
    } catch (ignoredDims) {
        dimensions = 1;
    }
    var inEase = [];
    var outEase = [];
    for (var d = 0; d < dimensions; d++) {
        inEase.push(new KeyframeEase(0, inInfluence));
        outEase.push(new KeyframeEase(0, outInfluence));
    }
    property.setTemporalEaseAtKey(keyIndex, inEase, outEase);
}

function dshSetKeyframes(spec) {
    var comp = dshFindComp(spec.comp);
    var layer = dshFindLayer(comp, spec.layer);
    var property = dshFindProperty(layer, spec.property);
    var keys = spec.keys || [];
    if (keys.length === 0) {
        throw new Error("keys array is required");
    }
    for (var i = 0; i < keys.length; i++) {
        var key = keys[i];
        property.setValueAtTime(Number(key.t), key.v);
        var keyIndex = property.nearestKeyIndex(Number(key.t));
        if (key.hold === true) {
            try {
                property.setInterpolationTypeAtKey(keyIndex, KeyframeInterpolationType.HOLD, KeyframeInterpolationType.HOLD);
            } catch (ignored) {
            }
        } else if (key.ease !== undefined && key.ease !== null) {
            try {
                property.setInterpolationTypeAtKey(keyIndex, KeyframeInterpolationType.BEZIER, KeyframeInterpolationType.BEZIER);
                dshApplyEase(property, keyIndex, key.ease);
            } catch (ignoredEase) {
            }
        }
    }
    return {
        layer: layer.name,
        property: property.name,
        keyframes: property.numKeys,
        times: (function () {
            var list = [];
            for (var k = 1; k <= property.numKeys; k++) {
                list.push(property.keyTime(k));
            }
            return list;
        })()
    };
}

function dshSetExpression(spec) {
    var comp = dshFindComp(spec.comp);
    var layer = dshFindLayer(comp, spec.layer);
    var property = dshFindProperty(layer, spec.property);
    /* clear:true (or an explicit empty code) removes the expression instead of
     * leaving an empty one enabled, which AE still evaluates. */
    if (spec.clear === true || (spec.code !== undefined && String(spec.code) === "")) {
        var hadExpression = "";
        try {
            hadExpression = String(property.expression || "");
        } catch (ignoredRead) {
            hadExpression = "";
        }
        property.expressionEnabled = false;
        property.expression = "";
        return {
            layer: layer.name,
            property: property.name,
            cleared: true,
            hadBytes: hadExpression.length,
            bytes: 0,
            error: null
        };
    }
    property.expression = String(spec.code || "");
    property.expressionEnabled = true;
    var error = null;
    try {
        if (property.expressionError) {
            error = String(property.expressionError);
        }
    } catch (ignored) {
        error = null;
    }
    return { layer: layer.name, property: property.name, bytes: property.expression.length, error: error };
}

function dshAddEffect(spec) {
    var comp = dshFindComp(spec.comp);
    var layer = dshFindLayer(comp, spec.layer);
    var effect = layer.property("ADBE Effect Parade").addProperty(spec.matchName);
    if (spec.name) {
        effect.name = spec.name;
    }
    var applied = [];
    var params = spec.params || [];
    for (var i = 0; i < params.length; i++) {
        var target = params[i];
        var prop = dshFindProperty(effect, target.name);
        prop.setValue(target.value);
        applied.push({ name: prop.name, value: dshSafeValue(prop.value) });
    }
    return { layer: layer.name, effect: effect.name, matchName: effect.matchName, params: applied };
}

function dshRename(spec) {
    if (spec.comp && !spec.layer) {
        var c = dshFindComp(spec.comp);
        c.name = String(spec.name);
        return { comp: c.name };
    }
    var comp2 = dshFindComp(spec.comp);
    var layer = dshFindLayer(comp2, spec.layer);
    layer.name = String(spec.name);
    return { layer: layer.name };
}

function dshSetParent(spec) {
    var comp = dshFindComp(spec.comp);
    var layer = dshFindLayer(comp, spec.layer);
    var parent = spec.parent === null || spec.parent === "" ? null : dshFindLayer(comp, spec.parent);
    layer.parent = parent;
    return { layer: layer.name, parent: parent ? parent.name : null };
}

function dshCompSettings(spec) {
    var comp = dshFindComp(spec.comp);
    if (spec.width) {
        comp.width = Number(spec.width);
    }
    if (spec.height) {
        comp.height = Number(spec.height);
    }
    if (spec.duration) {
        comp.duration = Number(spec.duration);
    }
    if (spec.fps) {
        comp.frameRate = Number(spec.fps);
    }
    return { id: comp.id, name: comp.name, width: comp.width, height: comp.height, duration: comp.duration, fps: comp.frameRate };
}

function dshAddMarker(spec) {
    var comp = dshFindComp(spec.comp);
    var marker = new MarkerValue(String(spec.comment || ""));
    comp.markerProperty.setValueAtTime(Number(spec.time || 0), marker);
    return { comp: comp.name, time: Number(spec.time || 0), markers: comp.markerProperty.numKeys };
}

function dshAddNull(spec) {
    var comp = dshFindComp(spec.comp);
    var layer = comp.layers.addNull(Number(spec.duration || comp.duration));
    layer.name = spec.name || "Null";
    if (spec.position) {
        layer.property("ADBE Transform Group").property("ADBE Position").setValue(spec.position);
    }
    return { layer: layer.index, name: layer.name, id: layer.id };
}

function dshAddMask(spec) {
    var comp = dshFindComp(spec.comp);
    var layer = dshFindLayer(comp, spec.layer);
    var mask = layer.property("ADBE Mask Parade").addProperty("ADBE Mask Atom");
    mask.name = spec.name || "Mask";
    var rx = Number(spec.width || comp.width) / 2;
    var ry = Number(spec.height || comp.height) / 2;
    /* Mask coordinates are layer-space pixels measured from the layer's
     * top-left, so a centred ellipse on a comp-sized layer uses comp/2. */
    var cx = spec.center ? Number(spec.center[0]) : comp.width / 2;
    var cy = spec.center ? Number(spec.center[1]) : comp.height / 2;
    var k = 0.5522847498;
    var shape = new Shape();
    shape.vertices = [[cx, cy - ry], [cx + rx, cy], [cx, cy + ry], [cx - rx, cy]];
    shape.inTangents = [[-rx * k, 0], [0, -ry * k], [rx * k, 0], [0, ry * k]];
    shape.outTangents = [[rx * k, 0], [0, ry * k], [-rx * k, 0], [0, -ry * k]];
    shape.closed = true;
    mask.maskShape.setValue(shape);
    if (spec.feather !== undefined) {
        mask.maskFeather.setValue([Number(spec.feather), Number(spec.feather)]);
    }
    if (spec.expansion) {
        mask.maskExpansion.setValue(Number(spec.expansion));
    }
    if (spec.inverted === true) {
        mask.maskMode = MaskMode.SUBTRACT;
    }
    if (spec.opacity !== undefined) {
        mask.maskOpacity.setValue(Number(spec.opacity));
    }
    return { layer: layer.name, mask: mask.name, width: rx * 2, height: ry * 2 };
}

function dshPrecompose(spec) {
    var comp = dshFindComp(spec.comp);
    var names = spec.layers || [];
    if (names.length === 0) {
        throw new Error("precomp needs a layers array");
    }
    var indexes = [];
    for (var i = 0; i < names.length; i++) {
        indexes.push(dshFindLayer(comp, names[i]).index);
    }
    var result = comp.layers.precompose(indexes, spec.name || "Precomp", true);
    return { comp: result.name, id: result.id, layers: names.length };
}

/* ------------------------------------------------------- preflight/verify */

function dshPreflight() {
    var project = app.project;
    var missingFonts = [];
    try {
        var fonts = app.fonts.missingOrSubstitutedFonts;
        for (var f = 0; f < fonts.length; f++) {
            missingFonts.push({
                postScriptName: String(fonts[f].postScriptName),
                family: String(fonts[f].familyName),
                substituted: true
            });
        }
    } catch (ignoredFonts) {
    }
    var missingFootage = [];
    var comps = [];
    for (var i = 1; i <= project.numItems; i++) {
        var item = project.item(i);
        if (item instanceof FootageItem && item.file && !item.file.exists) {
            missingFootage.push({ name: item.name, path: item.file.fsName });
        }
        if (item instanceof CompItem) {
            comps.push(item.name);
        }
    }
    var expressionErrors = [];
    for (var c = 1; c <= project.numItems; c++) {
        var comp = project.item(c);
        if (!(comp instanceof CompItem)) continue;
        for (var l = 1; l <= comp.numLayers; l++) {
            var layer = comp.layer(l);
            dshScanExpressions(comp, layer, layer, expressionErrors);
        }
    }
    var emptyBins = [];
    var looseBins = [];
    for (var b = 1; b <= project.numItems; b++) {
        var bin = project.item(b);
        if (!(bin instanceof FolderItem)) {
            continue;
        }
        if (bin.numItems === 0) {
            emptyBins.push(bin.name);
        }
        if (String(bin.name).indexOf("个图层") >= 0) {
            looseBins.push(bin.name);
        }
    }
    return {
        saved: project.file !== null && project.file !== undefined,
        projectFile: project.file ? project.file.fsName : null,
        comps: comps,
        missingFonts: missingFonts,
        missingFootage: missingFootage,
        expressionErrors: expressionErrors,
        emptyBins: emptyBins,
        looseBins: looseBins
    };
}

function dshScanExpressions(comp, layer, group, out) {
    if (out.length > 40) return;
    var total = 0;
    try {
        total = group.numProperties;
    } catch (ignored) {
        return;
    }
    for (var i = 1; i <= total; i++) {
        var prop = group.property(i);
        var childCount = 0;
        try {
            childCount = prop.numProperties;
        } catch (ignored2) {
            childCount = 0;
        }
        if (childCount > 0) {
            dshScanExpressions(comp, layer, prop, out);
            continue;
        }
        var error = null;
        try {
            if (prop.expressionEnabled) {
                /* expressionError stays empty until the expression is evaluated,
                 * so force a read at t=0 and treat a throw as the error. */
                try {
                    prop.valueAtTime(0, false);
                } catch (evalError) {
                    error = String(evalError.toString());
                }
                if (error === null && prop.expressionError !== "") {
                    error = String(prop.expressionError);
                }
            }
        } catch (ignored3) {
            error = null;
        }
        if (error !== null) {
            out.push({ comp: comp.name, layer: layer.name, property: prop.name, error: error });
        }
    }
}

function dshVerify(payload) {
    var checks = (payload && payload.checks) || [];
    var results = [];
    for (var i = 0; i < checks.length; i++) {
        var check = checks[i];
        var entry = { comp: check.comp, layer: check.layer, property: check.property, ok: false, value: null, error: null };
        try {
            var comp = dshFindComp(check.comp);
            var layer = dshFindLayer(comp, check.layer);
            var prop = dshFindProperty(layer, check.property);
            entry.value = dshSafeValue(prop.value);
            try {
                entry.keyframes = prop.numKeys;
            } catch (ignored) {
                entry.keyframes = 0;
            }
            entry.ok = true;
        } catch (error) {
            entry.error = error.toString();
        }
        results.push(entry);
    }
    return { checks: results };
}

/* ------------------------------------------------------------ contact sheet */

function dshImportPng(path) {
    var lastError = null;
    for (var attempt = 0; attempt < 200; attempt++) {
        try {
            var fresh = new File(path);
            if (fresh.exists && fresh.length > 0) {
                return app.project.importFile(new ImportOptions(fresh));
            }
        } catch (error) {
            lastError = error;
        }
        var t0 = (new Date()).getTime();
        dshSleep(50);
    }
    throw new Error("cannot import " + path + (lastError ? ": " + lastError.toString() : " (file not flushed)"));
}

/* ---- layer map: numbered grid of every layer, so an agent can identify
 * "Object 7" from a picture instead of guessing. Transforms are restored. */
function dshMapProperty(layer, matchName) {
    return layer.property("ADBE Transform Group").property(matchName);
}

/* Apply one transform value for the map render and remember how to restore it.
 * Properties with keyframes refuse setValue(); they get a key at t=0 instead,
 * and that key is removed again on restore unless one already existed. */
function dshMapApply(prop, values) {
    var entry = { prop: prop, mode: "value", hadKeys: false, keyAtZero: false, original: null };
    var ok = false;
    try {
        entry.hadKeys = prop.numKeys > 0;
        if (entry.hadKeys) {
            entry.mode = "time";
            try { entry.original = prop.valueAtTime(0, true); } catch (e0) { entry.original = null; }
            for (var k = 1; k <= prop.numKeys; k++) {
                if (Math.abs(prop.keyTime(k)) < 0.0005) { entry.keyAtZero = true; break; }
            }
            prop.setValueAtTime(0, values);
        } else {
            entry.original = prop.value;
            prop.setValue(values);
        }
        ok = true;
    } catch (err) {
        dshTransformError = String(err && err.message ? err.message : err);
    }
    return { entry: entry, ok: ok };
}

function dshMapRestore(entry) {
    try {
        if (entry.mode !== "time") {
            entry.prop.setValue(entry.original);
            return;
        }
        if (entry.keyAtZero) {
            entry.prop.setValueAtTime(0, entry.original);
            return;
        }
        for (var k = entry.prop.numKeys; k >= 1; k--) {
            if (Math.abs(entry.prop.keyTime(k)) < 0.0005) {
                entry.prop.removeKey(k);
            }
        }
    } catch (ignoredRestore) {
    }
}

var dshTransformError = "";

function dshLayerMap(payload) {
    var comp = dshFindComp(payload.comp);
    var layers = [];
    for (var i = 1; i <= comp.numLayers; i++) {
        layers.push(comp.layer(i));
    }
    if (layers.length === 0) {
        throw new Error("layer map needs at least one layer");
    }
    var columns = Math.max(1, Math.min(12, Number(payload.columns) || Math.ceil(Math.sqrt(layers.length))));
    var rows = Math.ceil(layers.length / columns);
    var cell = Math.max(120, Number(payload.cell) || 300);
    /* keep the whole grid inside the comp so the last row is not cropped */
    cell = Math.max(80, Math.min(cell, Math.floor(comp.width / columns), Math.floor(comp.height / rows)));
    var savedBg = comp.bgColor;
    var states = [];
    var labels = [];
    var failures = 0;
    var failedNames = [];
    var outPath = String(payload.path);
    try {
        comp.bgColor = [0.12, 0.12, 0.14];
        for (var l = 0; l < layers.length; l++) {
            var layer = layers[l];
            var state = { layer: layer, parent: null, expr: [], transforms: [] };
            try { state.parent = layer.parent; } catch (e4) { state.parent = null; }
            /* expressions would overwrite the atlas transform: park them */
            var propNames = ["ADBE Position", "ADBE Scale", "ADBE Rotation"];
            var dims = {};
            for (var p = 0; p < propNames.length; p++) {
                try {
                    var prop = dshMapProperty(layer, propNames[p]);
                    dims[propNames[p]] = (prop.value && prop.value.length) ? prop.value.length : 2;
                    if (prop.canSetExpression && prop.expressionEnabled) {
                        state.expr.push({ prop: prop, text: String(prop.expression) });
                        prop.expressionEnabled = false;
                    }
                } catch (e5) {
                    dims[propNames[p]] = 2;
                }
            }
            states.push(state);
            try { layer.parent = null; } catch (e6) {}
            var width = comp.width;
            var height = comp.height;
            try {
                var rect = layer.sourceRectAtTime(0, true);
                if (rect && rect.width > 0 && rect.height > 0) { width = rect.width; height = rect.height; }
            } catch (e7) {
                try {
                    if (layer.source) { width = layer.source.width; height = layer.source.height; }
                } catch (e8) {}
            }
            var scale = Math.min((cell * 0.82) / width, (cell * 0.82) / height) * 100;
            var col = l % columns;
            var row = Math.floor(l / columns);
            var centerX = col * cell + cell / 2;
            var centerY = row * cell + cell / 2;
            var rotationValue = [0];
            var scaleValue = dims["ADBE Scale"] > 2 ? [scale, scale, 100] : [scale, scale];
            var positionValue = dims["ADBE Position"] > 2 ? [centerX, centerY, 0] : [centerX, centerY];
            var applied = [
                dshMapApply(dshMapProperty(layer, "ADBE Rotation"), rotationValue),
                dshMapApply(dshMapProperty(layer, "ADBE Scale"), scaleValue),
                dshMapApply(dshMapProperty(layer, "ADBE Position"), positionValue)
            ];
            for (var a = 0; a < applied.length; a++) {
                state.transforms.push(applied[a].entry);
            }
            if (!applied[2].ok) {
                failures += 1;
                if (failedNames.length < 20) {
                    failedNames.push(String(layer.name) + " | " + dshTransformError);
                }
            }
            try {
                var tag = comp.layers.addText(String(l + 1));
                var td = tag.property("ADBE Text Properties").property("ADBE Text Document").value;
                td.fontSize = 26;
                td.fillColor = [1, 0.92, 0.55];
                td.strokeColor = [0, 0, 0];
                td.strokeWidth = 3;
                tag.property("ADBE Text Properties").property("ADBE Text Document").setValue(td);
                tag.property("ADBE Transform Group").property("ADBE Position").setValue([col * cell + 10, row * cell + 26]);
                labels.push(tag);
            } catch (e12) {}
        }
        comp.saveFrameToPng(0, new File(outPath));
        var written = dshWaitForFile(outPath, 10000);
        if (!written.exists) {
            throw new Error("layer map PNG never appeared: " + outPath);
        }
        var rowsOut = [];
        for (var o = 0; o < states.length; o++) {
            rowsOut.push({
                index: o + 1,
                name: String(states[o].layer.name),
                source: states[o].layer.source ? String(states[o].layer.source.name) : null,
                cell: { column: (o % columns) + 1, row: Math.floor(o / columns) + 1 }
            });
        }
        return { comp: comp.name, path: outPath, columns: columns, rows: rows, cell: cell, count: rowsOut.length, layers: rowsOut, failures: failures, failedNames: failedNames };
    } finally {
        for (var k2 = labels.length - 1; k2 >= 0; k2--) {
            try { labels[k2].remove(); } catch (ignoreLabel) {}
        }
        for (var s = 0; s < states.length; s++) {
            var st = states[s];
            for (var t = st.transforms.length - 1; t >= 0; t--) {
                dshMapRestore(st.transforms[t]);
            }
            try { if (st.parent !== null) { st.layer.parent = st.parent; } } catch (r4) {}
            for (var e = 0; e < st.expr.length; e++) {
                try {
                    st.expr[e].prop.expression = st.expr[e].text;
                    st.expr[e].prop.expressionEnabled = true;
                } catch (r5) {}
            }
        }
        try { comp.bgColor = savedBg; } catch (r6) {}
    }
}

function dshContactSheet(payload) {
    var comp = dshFindComp(payload.comp);
    var times = payload.times || [];
    if (times.length === 0) throw new Error("times array is required");
    var columns = Number(payload.columns || 3);
    var tile = Number(payload.downscale || 320);
    var rows = Math.ceil(times.length / columns);
    var tileHeight = Math.round(tile * comp.height / comp.width);
    var tempDir = new Folder(DSH_BRIDGE_DIR + "/contact");
    if (!tempDir.exists) tempDir.create();
    var sheet = null;
    var imported = [];
    var frames = [];
    var result = null;
    try {
        sheet = app.project.items.addComp("DSH_ContactSheet", columns * tile, rows * tileHeight, 1, 1 / comp.frameRate, comp.frameRate);
        var token = String((new Date()).getTime());
        for (var i = 0; i < times.length; i++) {
            var framePath = tempDir.fsName.replace(/\\/g, "/") + "/sheet_" + token + "_" + i + ".png";
            comp.saveFrameToPng(Number(times[i]), new File(framePath));
            frames.push(framePath);
            /* ExtendScript caches File.exists at construction and AE may not have
             * flushed the PNG yet: import through a fresh File with retries. */
            var item = dshImportPng(framePath);
            imported.push(item);
            var layer = sheet.layers.add(item);
            var scale = tile / comp.width * 100;
            layer.property("ADBE Transform Group").property("ADBE Scale").setValue([scale, scale]);
            var col = i % columns;
            var row = Math.floor(i / columns);
            layer.property("ADBE Transform Group").property("ADBE Position").setValue([col * tile + tile / 2, row * tileHeight + tileHeight / 2]);
            if (payload.labels === true) {
                try {
                    var tag = sheet.layers.addText(Number(times[i]).toFixed(2) + "s");
                    var tagDoc = tag.property("ADBE Text Properties").property("ADBE Text Document").value;
                    tagDoc.fontSize = Math.max(12, Math.round(tile * 0.05));
                    tagDoc.fillColor = [1, 0.95, 0.82];
                    tagDoc.strokeColor = [0, 0, 0];
                    tagDoc.strokeWidth = 2;
                    tag.property("ADBE Text Properties").property("ADBE Text Document").setValue(tagDoc);
                    tag.property("ADBE Transform Group").property("ADBE Position").setValue([col * tile + 8, row * tileHeight + tileHeight - 10]);
                } catch (ignoreTag) {
                }
            }
        }
        var outFile = new File(payload.path);
        sheet.saveFrameToPng(0, outFile);
        var written = dshWaitForFile(payload.path, 10000);
        if (!written.exists) {
            throw new Error("contact sheet PNG never appeared: " + payload.path);
        }
        result = { path: payload.path, frames: times.length, columns: columns, rows: rows, tile: tile, bytes: written.length };
    } finally {
        /* Always clean up: a failed run must not leave sheet comps, imported
         * stills or temp frames behind. */
        if (sheet !== null) {
            try {
                sheet.remove();
            } catch (ignoredSheet) {
            }
        }
        for (var k = 0; k < imported.length; k++) {
            try {
                imported[k].remove();
            } catch (ignoredItem) {
            }
        }
        for (var m = 0; m < frames.length; m++) {
            try {
                var tmp = new File(frames[m]);
                if (tmp.exists) tmp.remove();
            } catch (ignoredFile) {
            }
        }
    }
    return result;
}

/* ---------------------------------------------------------------- templates */

function dshTemplates(payload) {
    var names = (payload && payload.names) || [];
    var comp = null;
    try {
        comp = dshFindComp(payload && payload.comp);
    } catch (ignoreNoComp) {
        comp = null;
    }
    var createdComp = false;
    /* Probing templates needs a render-queue item, so an empty project would
     * fail before the first template is even tested; build a throwaway comp. */
    if (comp === null) {
        comp = app.project.items.addComp("_dsh_template_probe", 320, 180, 1, 1, 25);
        createdComp = true;
    }
    var item = app.project.renderQueue.items.add(comp);
    var om = item.outputModule(1);
    var current = "";
    try {
        current = String(om.name || "");
        if (current === "undefined") {
            current = "";
        }
    } catch (ignoredCurrent) {
        current = "";
    }
    /* om.templates is the authoritative list and is already localized on
     * zh_CN; probing with applyTemplate() only knows English names and would
     * report every template missing on a localized install. */
    var installed = null;
    try {
        var list = om.templates;
        if (list && list.length) {
            installed = [];
            for (var t = 0; t < list.length; t++) {
                installed.push(String(list[t]));
            }
        }
    } catch (ignoredList) {
        installed = null;
    }
    var available = [];
    var missing = [];
    if (installed !== null) {
        available = installed;
        for (var n = 0; n < names.length; n++) {
            var hit = false;
            for (var k = 0; k < installed.length; k++) {
                if (installed[k] === names[n]) {
                    hit = true;
                }
            }
            if (!hit) {
                missing.push(names[n]);
            }
        }
    } else {
        var probe = names.length ? names : ["H.264", "Lossless", "PNG Sequence"];
        for (var p = 0; p < probe.length; p++) {
            var ok = false;
            try {
                ok = om.applyTemplate(probe[p]) !== false;
            } catch (error) {
                ok = false;
            }
            if (ok) {
                available.push(probe[p]);
            } else {
                missing.push(probe[p]);
            }
        }
    }
    item.remove();
    if (createdComp) {
        try {
            comp.remove();
        } catch (ignoreProbeComp) {
        }
    }
    return { available: available, missing: missing, tested: available.length + missing.length, current: current };
}

function dshAddTextAnimator(spec) {
    var comp = dshFindComp(spec.comp);
    var layer = dshFindLayer(comp, spec.layer);
    if (!(layer instanceof TextLayer)) {
        throw new Error("textAnimator needs a text layer");
    }
    var animators = layer.property("ADBE Text Properties").property("ADBE Text Animators");
    var animator = animators.addProperty("ADBE Text Animator");
    animator.name = spec.name || "Animator";
    var props = animator.property("ADBE Text Animator Properties");
    var kind = spec.property || "opacity";
    var matchName = kind === "position" ? "ADBE Text Position" : (kind === "scale" ? "ADBE Text Scale" : "ADBE Text Opacity");
    var prop = props.addProperty(matchName);
    var duration = Number(spec.duration || 1);
    var from = spec.from;
    var to = spec.to;
    if (from === undefined) {
        from = kind === "position" ? [0, 80] : (kind === "scale" ? [50, 50] : 0);
    }
    if (to === undefined) {
        to = kind === "position" ? [0, 0] : (kind === "scale" ? [100, 100] : 100);
    }
    prop.setValueAtTime(0, from);
    prop.setValueAtTime(duration, to);
    var selector = animator.property("ADBE Text Selectors").addProperty("ADBE Text Selector");
    selector.property("ADBE Text Percent Start").setValueAtTime(0, 0);
    selector.property("ADBE Text Percent End").setValueAtTime(0, 0);
    selector.property("ADBE Text Percent End").setValueAtTime(100, duration);
    return { layer: layer.name, animator: animator.name, property: prop.name, duration: duration };
}

function dshSetTrackMatte(spec) {
    var comp = dshFindComp(spec.comp);
    var layer = dshFindLayer(comp, spec.layer);
    var matte = dshFindLayer(comp, spec.matte);
    if (!(layer instanceof AVLayer)) {
        throw new Error("trackMatte needs an AV layer");
    }
    var map = {
        alpha: TrackMatteType.ALPHA,
        alphaInverted: TrackMatteType.ALPHA_INVERTED,
        luma: TrackMatteType.LUMA,
        lumaInverted: TrackMatteType.LUMA_INVERTED
    };
    var type = spec.type || "alpha";
    /* AE 26 exposes trackMatteLayer as read-only; the portable route is layer
     * order (matte directly above the target) + trackMatteType. */
    try {
        matte.moveBefore(layer);
    } catch (ignoredMove) {
    }
    layer.trackMatteType = map[type] || TrackMatteType.ALPHA;
    return { layer: layer.name, matte: matte.name, type: type };
}

function dshAddCamera(spec) {
    var comp = dshFindComp(spec.comp);
    var center = spec.center || [comp.width / 2, comp.height / 2];
    var camera = comp.layers.addCamera(spec.name || "Camera", center);
    var position = spec.position || [comp.width / 2, comp.height / 2, -1200];
    try {
        camera.property("ADBE Transform Group").property("ADBE Position").setValue(position);
    } catch (ignored) {
    }
    if (spec.zoom !== undefined) {
        try {
            camera.property("ADBE Camera Options Group").property("ADBE Camera Zoom").setValue(Number(spec.zoom));
        } catch (ignored2) {
        }
    }
    return { layer: camera.name, id: camera.id, position: position };
}

function dshAddLight(spec) {
    var comp = dshFindComp(spec.comp);
    var center = spec.center || [comp.width / 2, comp.height / 2];
    var light = comp.layers.addLight(spec.name || "Light", center);
    if (spec.position) {
        try {
            light.property("ADBE Transform Group").property("ADBE Position").setValue(spec.position);
        } catch (ignored) {
        }
    }
    if (spec.intensity !== undefined) {
        try {
            light.property("ADBE Light Options Group").property("ADBE Light Intensity").setValue(Number(spec.intensity));
        } catch (ignored2) {
        }
    }
    return { layer: light.name, id: light.id };
}

function dshAddAudio(spec) {
    var comp = dshFindComp(spec.comp);
    var file = new File(spec.path);
    if (!file.exists) {
        throw new Error("audio not found: " + spec.path);
    }
    var item = null;
    for (var i = 1; i <= app.project.numItems; i++) {
        var candidate = app.project.item(i);
        if (candidate instanceof FootageItem && candidate.file && candidate.file.fsName === file.fsName) {
            item = candidate;
            break;
        }
    }
    if (item === null) {
        item = app.project.importFile(new ImportOptions(file));
    }
    var layer = comp.layers.add(item);
    if (spec.name) {
        layer.name = spec.name;
    }
    if (spec.start !== undefined) {
        layer.startTime = Number(spec.start);
    }
    var hasAudio = false;
    try {
        hasAudio = layer.hasAudio === true;
    } catch (ignoredAudio) {
        hasAudio = false;
    }
    if (!hasAudio) {
        try {
            layer.remove();
        } catch (ignoredRemove) {
        }
        throw new Error("layer has no audio stream: " + spec.path);
    }
    var gain = spec.gain === undefined ? 0 : Number(spec.gain);
    var levels = null;
    try {
        levels = layer.property("ADBE Audio Group").property("ADBE Audio Levels");
    } catch (ignoredLevels) {
        levels = null;
    }
    if (levels !== null) {
        levels.setValue([gain, gain]);
        if (spec.fadeIn) {
            levels.setValueAtTime(layer.inPoint, [-96, -96]);
            levels.setValueAtTime(layer.inPoint + Number(spec.fadeIn), [gain, gain]);
        }
        if (spec.fadeOut) {
            levels.setValueAtTime(layer.outPoint - Number(spec.fadeOut), [gain, gain]);
            levels.setValueAtTime(layer.outPoint, [-96, -96]);
        }
    }
    return {
        layer: layer.name,
        id: layer.id,
        item: item.name,
        gain: gain,
        inPoint: layer.inPoint,
        outPoint: layer.outPoint,
        fadeInSeconds: Number(spec.fadeIn || 0),
        fadeOutSeconds: Number(spec.fadeOut || 0)
    };
}

/* ------------------------------------------------------------- dry run */

function dshDryRun(payload) {
    var ops = (payload && payload.ops) || [];
    var results = [];
    var virtualComps = {};
    var virtualLayers = {};

    function dryComp(name) {
        if (name && virtualComps[String(name)]) {
            return { name: String(name), virtual: true };
        }
        return dshFindComp(name);
    }

    function dryLayer(comp, name) {
        var layerMap = virtualLayers[comp.name];
        if (comp.virtual === true || (layerMap && layerMap[String(name)])) {
            return { name: String(name), virtual: true };
        }
        return dshFindLayer(comp, name);
    }

    function markLayer(compName, layerName) {
        if (!layerName) {
            return;
        }
        if (!virtualLayers[compName]) {
            virtualLayers[compName] = {};
        }
        virtualLayers[compName][String(layerName)] = true;
    }

    function checkEffect(op) {
        var wanted = String(op.effect || op.matchName || "");
        if (wanted === "") {
            return;
        }
        for (var e = 0; e < app.effects.length; e++) {
            if (String(app.effects[e].matchName) === wanted || String(app.effects[e].displayName) === wanted) {
                return;
            }
        }
        throw new Error("effect not installed: " + wanted);
    }

    for (var i = 0; i < ops.length; i++) {
        var op = ops[i];
        var kind = op.kind || op.op;
        var entry = { index: i, kind: kind, ok: false, detail: null, error: null };
        try {
            if (kind === "newComp") {
                dshRequireNumber(op.width, "width");
                dshRequireNumber(op.height, "height");
                dshRequireNumber(op.duration, "duration");
                dshRequireNumber(op.fps, "fps");
                var newName = op.name || "Comp 1";
                virtualComps[newName] = true;
                entry.detail = "comp " + newName;
            } else if (kind === "solid" || kind === "shape" || kind === "null" || kind === "camera" || kind === "light") {
                var sceneComp = dryComp(op.comp);
                markLayer(sceneComp.name, op.name);
                entry.detail = sceneComp.name + (op.name ? " / " + op.name : "");
            } else if (kind === "text") {
                var textComp = dryComp(op.comp);
                if (op.font) {
                    var found = [];
                    try {
                        found = app.fonts.getFontsByPostScriptName(String(op.font));
                    } catch (ignoredFont) {
                        found = [];
                    }
                    if (found.length === 0) {
                        throw new Error("font not installed: " + op.font);
                    }
                }
                markLayer(textComp.name, op.name);
                entry.detail = textComp.name + " / " + String(op.text || "").slice(0, 40);
            } else if (kind === "import" || kind === "footage" || kind === "audio") {
                var file = new File(op.path);
                if (!file.exists) {
                    throw new Error("file not found: " + op.path);
                }
                if (kind !== "import") {
                    entry.detail = dryComp(op.comp).name;
                }
                entry.detail = (entry.detail ? entry.detail + " / " : "") + op.path;
            } else if (kind === "precomp") {
                var pc = dryComp(op.comp);
                var names = op.layers || [];
                if (names.length === 0) {
                    throw new Error("precomp needs a layers array");
                }
                for (var l = 0; l < names.length; l++) {
                    dryLayer(pc, names[l]);
                }
                markLayer(pc.name, op.name || "Precomp");
                entry.detail = pc.name + " / " + names.length + " layers";
            } else if (kind === "set" || kind === "keyframes" || kind === "expression" || kind === "effect" || kind === "mask" || kind === "trackMatte" || kind === "rename" || kind === "parent" || kind === "textAnimator") {
                var c = dryComp(op.comp);
                var layer = dryLayer(c, op.layer);
                if (kind === "effect") {
                    checkEffect(op);
                }
                if (!layer.virtual) {
                    if (kind === "set" || kind === "keyframes" || kind === "expression") {
                        dshFindProperty(layer, op.property);
                    }
                    if (kind === "trackMatte") {
                        dshFindLayer(c, op.matte);
                    }
                    if (kind === "parent" && op.parent) {
                        dshFindLayer(c, op.parent);
                    }
                }
                entry.detail = c.name + " / " + layer.name;
            } else if (kind === "delete") {
                if (op.purgeEmptyComps === true) {
                    entry.detail = "purge empty comps";
                } else if (op.item) {
                    dshFindItem(op.item);
                    entry.detail = "item " + op.item;
                } else {
                    var dc = dryComp(op.comp);
                    dryLayer(dc, op.layer);
                    entry.detail = dc.name + " / " + op.layer;
                }
            } else if (kind === "compSettings" || kind === "marker") {
                entry.detail = dryComp(op.comp).name;
            } else {
                throw new Error("unknown op kind: " + kind);
            }
            entry.ok = true;
        } catch (error) {
            entry.error = error.toString().replace(/^Error:\s*/, "");
        }
        results.push(entry);
    }
    var failed = 0;
    for (var k = 0; k < results.length; k++) {
        if (!results[k].ok) {
            failed++;
        }
    }
    return { ops: results, failed: failed };
}

function dshRequireNumber(value, label) {
    if (value === undefined || value === null) {
        return;
    }
    if (!isFinite(Number(value)) || Number(value) <= 0) {
        throw new Error(label + " must be a positive number, got " + value);
    }
}

/* ------------------------------------------------------------- subtitles */

function dshSubtitles(spec) {
    var comp = dshFindComp(spec.comp);
    var cues = spec.cues || [];
    if (cues.length === 0) {
        throw new Error("cues array is required");
    }
    var made = [];
    for (var i = 0; i < cues.length; i++) {
        var cue = cues[i];
        var text = String(cue.text === undefined ? "" : cue.text);
        if (text === "") {
            continue;
        }
        var layer = comp.layers.addText(text);
        layer.name = "Sub_" + (i + 1);
        var docProp = layer.property("ADBE Text Properties").property("ADBE Text Document");
        var doc = docProp.value;
        if (spec.font) {
            dshAssertFont(spec.font);
            doc.font = String(spec.font);
        }
        if (spec.size) {
            doc.fontSize = Number(spec.size);
        }
        if (spec.color) {
            doc.fillColor = spec.color;
        }
        doc.justification = ParagraphJustification.CENTER_JUSTIFY;
        docProp.setValue(doc);
        var y = spec.y === undefined ? comp.height * 0.88 : Number(spec.y);
        layer.property("ADBE Transform Group").property("ADBE Position").setValue([comp.width / 2, y]);
        layer.inPoint = Number(cue.start);
        layer.outPoint = Number(cue.end);
        made.push({ layer: layer.name, start: layer.inPoint, end: layer.outPoint });
    }
    return { comp: comp.name, layers: made, count: made.length };
}

/* ------------------------------------------------------------- reformat */

function dshReformat(spec) {
    var src = dshFindComp(spec.comp);
    var width = Number(spec.width || 1080);
    var height = Number(spec.height || 1920);
    var name = spec.name || (src.name + "_" + width + "x" + height);
    var out = app.project.items.addComp(name, width, height, 1, Number(spec.duration || src.duration), src.frameRate);
    var layer = out.layers.add(src);
    var mode = spec.mode || "fit";
    var scale = mode === "crop"
        ? Math.max(width / src.width, height / src.height)
        : Math.min(width / src.width, height / src.height);
    layer.property("ADBE Transform Group").property("ADBE Scale").setValue([scale * 100, scale * 100]);
    layer.property("ADBE Transform Group").property("ADBE Position").setValue([width / 2, height / 2]);
    if (spec.bg) {
        var solid = out.layers.addSolid(spec.bg, "BG", width, height, 1);
        solid.moveToEnd();
    }
    return { comp: out.name, id: out.id, width: width, height: height, mode: mode, scale: scale };
}

function dshDelete(spec) {
    var removed = [];
    if (spec.layer && spec.comp) {
        var comp = dshFindComp(spec.comp);
        var layer = dshFindLayer(comp, spec.layer);
        var name = layer.name;
        layer.remove();
        return { removed: "layer", name: name, comp: comp.name };
    }
    if (spec.item) {
        var target = dshFindItem(spec.item);
        var itemName = target.name;
        var itemType = target.typeName;
        target.remove();
        return { removed: "item", name: itemName, type: itemType };
    }
    if (spec.purgeEmptyComps === true) {
        for (var i = app.project.numItems; i >= 1; i--) {
            var item = app.project.item(i);
            if (item instanceof CompItem && item.numLayers === 0) {
                removed.push(item.name);
                item.remove();
            }
        }
        return { removed: "emptyComps", names: removed, count: removed.length };
    }
    throw new Error("delete needs {comp, layer}, {item} or {purgeEmptyComps:true}");
}

function dshFindItem(reference) {
    var project = app.project;
    var wanted = String(reference);
    for (var i = 1; i <= project.numItems; i++) {
        var item = project.item(i);
        if (item.name === wanted || String(item.id) === wanted) {
            return item;
        }
    }
    throw new Error("item not found: " + wanted);
}

function dshApplyOp(op) {
    var kind = op.kind || op.op;
    var result = null;
    {
        if (kind === "newComp") {
            result = dshAddComp(op);
        } else if (kind === "solid") {
            result = dshAddSolid(op);
        } else if (kind === "text") {
            result = dshAddText(op);
        } else if (kind === "shape") {
            result = dshAddShape(op);
        } else if (kind === "import") {
            result = dshImportAsset(op);
        } else if (kind === "footage") {
            result = dshAddFootage(op);
        } else if (kind === "set") {
            result = dshSetProperty(op);
        } else if (kind === "keyframes") {
            result = dshSetKeyframes(op);
        } else if (kind === "expression") {
            result = dshSetExpression(op);
        } else if (kind === "effect") {
            result = dshAddEffect(op);
        } else if (kind === "rename") {
            result = dshRename(op);
        } else if (kind === "parent") {
            result = dshSetParent(op);
        } else if (kind === "compSettings") {
            result = dshCompSettings(op);
        } else if (kind === "marker") {
            result = dshAddMarker(op);
        } else if (kind === "null") {
            result = dshAddNull(op);
        } else if (kind === "mask") {
            result = dshAddMask(op);
        } else if (kind === "precomp") {
            result = dshPrecompose(op);
        } else if (kind === "textAnimator") {
            result = dshAddTextAnimator(op);
        } else if (kind === "trackMatte") {
            result = dshSetTrackMatte(op);
        } else if (kind === "camera") {
            result = dshAddCamera(op);
        } else if (kind === "light") {
            result = dshAddLight(op);
        } else if (kind === "audio") {
            result = dshAddAudio(op);
        } else if (kind === "delete") {
            result = dshDelete(op);
        } else {
            throw new Error("unknown op kind: " + kind);
        }
    }
    return result;
}

function dshApply(payload) {
    var ops = payload.ops || [];
    if (ops.length === 0) {
        throw new Error("ops array is required");
    }
    var results = [];
    var undoOpened = false;
    try {
        app.beginUndoGroup("dsh: apply (" + ops.length + " ops)");
        undoOpened = true;
    } catch (ignoredUndoOpen) {
    }
    for (var i = 0; i < ops.length; i++) {
        var entry = { index: i, kind: ops[i].kind || ops[i].op, ok: false, result: null, error: null };
        try {
            entry.result = dshApplyOp(ops[i]);
            entry.ok = true;
        } catch (error) {
            entry.error = { message: error.toString(), line: error.line || null };
        }
        results.push(entry);
        if (!entry.ok && payload.stopOnError === true) {
            break;
        }
    }
    if (undoOpened) {
        try {
            app.endUndoGroup();
        } catch (ignoredUndoClose) {
        }
    }
    return { ops: results, failed: (function () {
        var n = 0;
        for (var k = 0; k < results.length; k++) {
            if (!results[k].ok) {
                n++;
            }
        }
        return n;
    })() };
}

/* ------------------------------------------------------------- assets/undo */

function dshAssets() {
    var project = app.project;
    var footage = [];
    var folders = [];
    var comps = [];
    for (var i = 1; i <= project.numItems; i++) {
        var item = project.item(i);
        if (item instanceof FootageItem) {
            var hasFile = false;
            try {
                hasFile = item.file !== null && item.file !== undefined;
            } catch (ignoredFile) {
                hasFile = false;
            }
            /* A solid/placeholder item has no file on disk; only real footage
             * participates in collection. */
            var kind = hasFile ? "footage" : "solid";
            try {
                if (item.source instanceof PlaceholderSource) {
                    kind = "placeholder";
                }
            } catch (ignoredPlaceholder) {
            }
            footage.push({
                name: item.name,
                path: hasFile ? item.file.fsName : null,
                kind: kind,
                missing: kind === "placeholder" || (kind === "footage" && !item.file.exists),
                type: item.typeName
            });
        } else if (item instanceof FolderItem) {
            folders.push(item.name);
        } else if (item instanceof CompItem) {
            comps.push(item.name);
        }
    }
    var fonts = [];
    var seen = {};
    for (var c = 1; c <= project.numItems; c++) {
        var comp = project.item(c);
        if (!(comp instanceof CompItem)) continue;
        for (var l = 1; l <= comp.numLayers; l++) {
            var layer = comp.layer(l);
            if (!(layer instanceof TextLayer)) continue;
            try {
                var doc = layer.property("ADBE Text Properties").property("ADBE Text Document").value;
                var key = String(doc.font);
                if (!seen[key]) { seen[key] = true; fonts.push(key); }
            } catch (ignored) {
            }
        }
    }
    return {
        project: project.file ? project.file.fsName : null,
        comps: comps,
        folders: folders,
        footage: footage,
        fonts: fonts
    };
}

function dshUndo(payload) {
    var names = payload && payload.redo
        ? ["Redo", "重做", "恢复"]
        : ["Undo", "撤销", "撤消"];
    var tried = [];
    for (var i = 0; i < names.length; i++) {
        tried.push(names[i]);
        var id = -1;
        try {
            id = app.findMenuCommandId(names[i]);
        } catch (ignored) {
            id = -1;
        }
        if (id && id > 0) {
            app.executeCommand(id);
            return { done: true, command: names[i], id: id };
        }
    }
    return { done: false, commandsTried: tried };
}

function dshSaveProject(payload) {
    var file = new File(payload.path);
    if (file.exists && payload.overwrite !== true) {
        throw new Error("file already exists: " + payload.path + " (pass overwrite=true)");
    }
    app.project.save(file);
    var check = new File(payload.path);
    if (!check.exists) {
        throw new Error("save reported success but file missing: " + payload.path);
    }
    return { path: check.fsName, bytes: check.length, name: app.project.name };
}

function dshOpenProject(payload) {
    var file = new File(payload.path);
    if (!file.exists) {
        throw new Error("project not found: " + payload.path);
    }
    /* Never auto-save the current project here: opening the SAME path would
     * write the in-memory (old) project back over the file we are about to
     * load. Callers who want to keep changes must ae_save first. */
    try {
        app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES);
    } catch (ignored) {
    }
    app.open(file);
    return {
        path: app.project.file ? app.project.file.fsName : payload.path,
        comps: dshCompList(50)
    };
}

/* saveFrameToPng returns before the PNG is flushed; poll with a fresh File
 * object (ExtendScript caches File.exists at construction) until it lands. */
function dshWaitForFile(path, timeoutMs) {
    var deadline = dshNow() + (timeoutMs || 10000);
    var probe = new File(path);
    while (!probe.exists && dshNow() < deadline) {
        var spin = dshNow() + 50;
        while (dshNow() < spin) {
        }
        probe = new File(path);
    }
    return probe;
}

function dshPreviewFrame(payload) {
    var comp = dshFindComp(payload.comp);
    var time = payload.time === undefined ? comp.time : Number(payload.time);
    var file = new File(payload.path);
    comp.saveFrameToPng(time, file);
    var written = dshWaitForFile(payload.path, 10000);
    if (!written.exists) {
        throw new Error("preview PNG never appeared: " + payload.path);
    }
    return {
        path: payload.path,
        time: time,
        comp: comp.name,
        width: comp.width,
        height: comp.height,
        bytes: written.length
    };
}

function dshEvalCode(payload) {
    $dshArgs = payload.args || {};
    if (payload.file) {
        var script = new File(payload.file);
        if (!script.exists) {
            throw new Error("script not found: " + payload.file);
        }
        $dshResult = undefined;
        var fileValue = $.evalFile(script);
        /* A .jsx run through $.evalFile usually returns undefined; scripts can
         * publish their result by assigning $dshResult. */
        if (fileValue === undefined && $dshResult !== undefined) {
            fileValue = $dshResult;
        }
        return dshSafeValue(fileValue);
    }
    var code = payload.code;
    if (typeof code !== "string" || code === "") {
        throw new Error("code is required");
    }
    var value = eval(code);
    return dshSafeValue(value);
}

function dshFonts(payload) {
    var query = String((payload && payload.query) || "").toLowerCase();
    var limit = Number((payload && payload.limit) || 80);
    var out = [];
    var fonts = app.fonts.allFonts;
    for (var i = 0; i < fonts.length && out.length < limit; i++) {
        var f = fonts[i];
        var display = String(f);
        var ps = f.postScriptName !== undefined ? String(f.postScriptName) : display;
        var family = f.familyName !== undefined ? String(f.familyName) : f.fontFamilyName !== undefined ? String(f.fontFamilyName) : "";
        var style = f.styleName !== undefined ? String(f.styleName) : "";
        if (query !== "") {
            var hay = (ps + " " + family + " " + style).toLowerCase();
            if (hay.indexOf(query) < 0) {
                continue;
            }
        }
        out.push({ postScriptName: ps, family: family, style: style });
    }
    return { count: out.length, fonts: out };
}

/* Import each file as footage just long enough to read its real dimensions and
 * duration, then remove it: a probe must not pollute the project. */
function dshProbeMedia(payload) {
    var paths = (payload && payload.paths) || [];
    var rows = [];
    for (var i = 0; i < paths.length; i++) {
        var row = { path: paths[i], ok: false };
        var item = null;
        try {
            var probeFile = new File(paths[i]);
            if (!probeFile.exists) {
                throw new Error("file not found");
            }
            item = app.project.importFile(new ImportOptions(probeFile));
            row.name = item.name;
            row.type = item.typeName;
            row.width = item.width;
            row.height = item.height;
            row.duration = item.duration;
            try {
                row.fps = item.frameRate;
            } catch (ignoredFps) {
                row.fps = null;
            }
            row.ok = true;
        } catch (error) {
            row.error = error.toString();
        } finally {
            if (item !== null) {
                try {
                    item.remove();
                } catch (ignoredRemove) {
                }
            }
        }
        rows.push(row);
    }
    return { files: rows };
}

/* Text layers with the facts a legibility check needs (size, colour, font). */
function dshTextCheck(payload) {
    var only = payload && payload.comp ? String(payload.comp) : null;
    var project = app.project;
    var comps = [];
    for (var i = 1; i <= project.numItems; i++) {
        var item = project.item(i);
        if (!(item instanceof CompItem)) {
            continue;
        }
        if (only !== null && item.name !== only) {
            continue;
        }
        var rows = [];
        for (var l = 1; l <= item.numLayers; l++) {
            var layer = item.layer(l);
            if (!(layer instanceof TextLayer)) {
                continue;
            }
            var doc = null;
            try {
                doc = layer.property("ADBE Text Properties").property("ADBE Text Document").value;
            } catch (ignoredDoc) {
                doc = null;
            }
            if (doc === null) {
                continue;
            }
            var fill = [1, 1, 1];
            try {
                fill = [doc.fillColor[0], doc.fillColor[1], doc.fillColor[2]];
            } catch (ignoredFill) {
            }
            rows.push({
                layer: layer.name,
                text: String(doc.text),
                fontSize: doc.fontSize,
                font: String(doc.font),
                fillColor: fill
            });
        }
        if (rows.length > 0) {
            comps.push({
                comp: item.name,
                width: item.width,
                height: item.height,
                bgColor: [item.bgColor[0], item.bgColor[1], item.bgColor[2]],
                layers: rows
            });
        }
    }
    return { comps: comps };
}

/* ------------------------------------------------------- transitions */

/* Ease both ends of a freshly keyed segment. */
function dshEaseSegment(property, t0, t1, ease) {
    try {
        var k0 = property.nearestKeyIndex(t0);
        var k1 = property.nearestKeyIndex(t1);
        property.setInterpolationTypeAtKey(k0, KeyframeInterpolationType.BEZIER, KeyframeInterpolationType.BEZIER);
        property.setInterpolationTypeAtKey(k1, KeyframeInterpolationType.BEZIER, KeyframeInterpolationType.BEZIER);
        if (ease !== "linear") {
            dshApplyEase(property, k0, ease === "in" ? "in" : "out");
            dshApplyEase(property, k1, ease === "out" ? "out" : "in");
        }
    } catch (ignoredEaseSegment) {
    }
}

/* Bake a linear segment between two times/values. */
function dshAnimateSegment(property, t0, value0, t1, value1, ease) {
    property.setValueAtTime(t0, value0);
    property.setValueAtTime(t1, value1);
    dshEaseSegment(property, t0, t1, ease);
}

function dshTransition(spec) {
    var comp = dshFindComp(spec.comp);
    var toLayer = dshFindLayer(comp, spec.to);
    var fromLayer = spec.from ? dshFindLayer(comp, spec.from) : null;
    var start = Number(spec.start === undefined ? 0 : spec.start);
    var duration = Number(spec.duration || 0.6);
    var end = start + duration;
    var type = spec.type || "push";
    var direction = spec.direction || "left";
    var ease = spec.ease || "both";
    var offsetX = 0;
    var offsetY = 0;
    if (direction === "left") offsetX = comp.width;
    else if (direction === "right") offsetX = -comp.width;
    else if (direction === "up") offsetY = comp.height;
    else if (direction === "down") offsetY = -comp.height;
    var info = { type: type, direction: direction, from: fromLayer ? fromLayer.name : null, to: toLayer.name, start: start, duration: duration };

    if (type === "push") {
        if (fromLayer === null) {
            throw new Error("push needs both from and to layers");
        }
        var fromPos = fromLayer.property("ADBE Transform Group").property("ADBE Position");
        var toPos = toLayer.property("ADBE Transform Group").property("ADBE Position");
        var fromBase = fromPos.valueAtTime(start, false);
        var toBase = toPos.valueAtTime(end, false);
        dshAnimateSegment(fromPos, start, fromBase, end, [fromBase[0] + offsetX, fromBase[1] + offsetY], ease);
        dshAnimateSegment(toPos, start, [toBase[0] - offsetX, toBase[1] - offsetY], end, toBase, ease);
    } else if (type === "wipe") {
        var effects = toLayer.property("ADBE Effect Parade");
        var wipe = effects.addProperty("ADBE Linear Wipe");
        var completion = wipe.property(1);
        var angle = wipe.property(2);
        try {
            if (direction === "left") angle.setValue(180);
            else if (direction === "right") angle.setValue(0);
            else if (direction === "up") angle.setValue(90);
            else angle.setValue(270);
        } catch (ignoredAngle) {
        }
        dshAnimateSegment(completion, start, 100, end, 0, ease);
        info.effect = "Linear Wipe";
    } else if (type === "zoom") {
        var scale = toLayer.property("ADBE Transform Group").property("ADBE Scale");
        var opacity = toLayer.property("ADBE Transform Group").property("ADBE Opacity");
        dshAnimateSegment(scale, start, [60, 60], end, [100, 100], ease);
        dshAnimateSegment(opacity, start, 0, end, 100, ease);
    } else if (type === "flash") {
        var solid = comp.layers.addSolid([1, 1, 1], "Transition Flash", comp.width, comp.height, 1);
        var solidOpacity = solid.property("ADBE Transform Group").property("ADBE Opacity");
        var mid = start + duration / 2;
        solidOpacity.setValueAtTime(start, 0);
        solidOpacity.setValueAtTime(mid, 70);
        solidOpacity.setValueAtTime(end, 0);
        dshEaseSegment(solidOpacity, start, mid, "out");
        dshEaseSegment(solidOpacity, mid, end, "in");
        solid.moveToBeginning();
        info.layer = solid.name;
    } else {
        throw new Error("unknown transition type: " + type);
    }
    return info;
}

function dshParallax(spec) {
    var comp = dshFindComp(spec.comp);
    var items = spec.layers || [];
    if (items.length === 0) {
        throw new Error("layers array is required");
    }
    var travel = Number(spec.travel === undefined ? 120 : spec.travel);
    var zoom = Number(spec.zoom === undefined ? 10 : spec.zoom);
    var start = Number(spec.start === undefined ? 0 : spec.start);
    var duration = Number(spec.duration === undefined ? 3 : spec.duration);
    var end = start + duration;
    var direction = spec.direction || "left";
    var maxDepth = 1;
    for (var d = 0; d < items.length; d++) {
        var depthValue = Number(items[d].depth === undefined ? 1 : items[d].depth);
        if (depthValue > maxDepth) {
            maxDepth = depthValue;
        }
    }
    var dx = direction === "left" ? 1 : direction === "right" ? -1 : 0;
    var dy = direction === "up" ? 1 : direction === "down" ? -1 : 0;
    var rows = [];
    for (var i = 0; i < items.length; i++) {
        var layer = dshFindLayer(comp, items[i].name);
        var depth = Number(items[i].depth === undefined ? 1 : items[i].depth);
        var factor = depth / maxDepth;
        var position = layer.property("ADBE Transform Group").property("ADBE Position");
        var scale = layer.property("ADBE Transform Group").property("ADBE Scale");
        var base = position.valueAtTime(start, false);
        var baseScale = scale.valueAtTime(start, false);
        var startPos = [base[0] + dx * travel * factor, base[1] + dy * travel * factor];
        dshAnimateSegment(position, start, startPos, end, [base[0], base[1]], "out");
        var zoomFactor = 1 + (zoom * factor) / 100;
        var startScale = [baseScale[0] * zoomFactor, baseScale[1] * zoomFactor];
        dshAnimateSegment(scale, start, startScale, end, [baseScale[0], baseScale[1]], "out");
        rows.push({ layer: layer.name, depth: depth, factor: Number(factor.toFixed(3)) });
    }
    return { comp: comp.name, start: start, duration: duration, direction: direction, travel: travel, zoom: zoom, layers: rows };
}

/* ------------------------------------------------------- grade / ducking */

function dshMixColor(from, to, t) {
    return [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t, from[2] + (to[2] - from[2]) * t];
}

function dshGrade(spec) {
    var comp = dshFindComp(spec.comp);
    var preset = String(spec.preset || "cinematic");
    var strength = Number(spec.strength === undefined ? 1 : spec.strength);
    if (strength <= 0) {
        throw new Error("strength must be > 0");
    }
    var layer = comp.layers.addSolid([0, 0, 0], "Grade " + preset, comp.width, comp.height, 1);
    layer.adjustmentLayer = true;
    var fx = layer.property("ADBE Effect Parade");
    var applied = [];
    function add(name) {
        try {
            applied.push(name);
            return fx.addProperty(name);
        } catch (ignoredAdd) {
            return null;
        }
    }
    function set(effect, index, value) {
        if (!effect) {
            return;
        }
        try {
            effect.property(index).setValue(value);
        } catch (ignoredSet) {
        }
    }
    function tint(blackTarget, whiteTarget, amount) {
        var e = add("ADBE Tint");
        set(e, 1, dshMixColor([0, 0, 0], blackTarget, strength));
        set(e, 2, dshMixColor([1, 1, 1], whiteTarget, strength));
        set(e, 3, amount * strength);
        return e;
    }
    if (preset === "warm") {
        tint([0.12, 0.06, 0.03], [1, 0.94, 0.84], 22);
        var warmBc = add("ADBE Brightness & Contrast");
        set(warmBc, 1, 4 * strength);
        set(warmBc, 2, 6 * strength);
        set(add("ADBE Vibrance"), 1, 8 * strength);
    } else if (preset === "cool") {
        tint([0.02, 0.05, 0.10], [0.90, 0.96, 1], 20);
        set(add("ADBE Brightness & Contrast"), 2, 8 * strength);
        set(add("ADBE Vibrance"), 1, 4 * strength);
    } else if (preset === "cinematic") {
        tint([0.02, 0.03, 0.05], [1, 0.97, 0.90], 14);
        var bc = add("ADBE Brightness & Contrast");
        set(bc, 1, -4 * strength);
        set(bc, 2, 16 * strength);
        set(add("ADBE Vibrance"), 1, 10 * strength);
    } else if (preset === "vintage") {
        tint([0.18, 0.12, 0.07], [1, 0.90, 0.74], 32);
        var bc2 = add("ADBE Brightness & Contrast");
        set(bc2, 1, 3 * strength);
        set(bc2, 2, -4 * strength);
        set(add("ADBE Vibrance"), 1, -10 * strength);
    } else if (preset === "mono") {
        add("ADBE Black&White");
        set(add("ADBE Brightness & Contrast"), 2, 10 * strength);
    } else if (preset === "punch") {
        set(add("ADBE Vibrance"), 1, 28 * strength);
        var punchBc = add("ADBE Brightness & Contrast");
        set(punchBc, 2, 14 * strength);
        set(punchBc, 1, 2 * strength);
    } else {
        layer.remove();
        throw new Error("unknown grade preset: " + preset);
    }
    return { comp: comp.name, preset: preset, strength: strength, layer: layer.name, effects: applied };
}

function dshDuck(spec) {
    var comp = dshFindComp(spec.comp);
    var music = dshFindLayer(comp, spec.music);
    var levels = null;
    try {
        levels = music.property("ADBE Audio Group").property("ADBE Audio Levels");
    } catch (ignoredLevels) {
        levels = null;
    }
    if (levels === null) {
        throw new Error("music layer has no audio levels: " + music.name);
    }
    var voices = spec.voice || [];
    if (voices.length === 0) {
        throw new Error("voice array is required");
    }
    var ranges = [];
    for (var i = 0; i < voices.length; i++) {
        var layer = dshFindLayer(comp, voices[i]);
        var start = layer.inPoint;
        var end = layer.outPoint;
        if (end > start) {
            ranges.push([start, end]);
        }
    }
    ranges.sort(function (a, b) {
        return a[0] - b[0];
    });
    var merged = [];
    for (var r = 0; r < ranges.length; r++) {
        var last = merged.length > 0 ? merged[merged.length - 1] : null;
        if (last !== null && ranges[r][0] <= last[1]) {
            last[1] = Math.max(last[1], ranges[r][1]);
        } else {
            merged.push([ranges[r][0], ranges[r][1]]);
        }
    }
    var db = Number(spec.db === undefined ? -6 : spec.db);
    var attack = Number(spec.attack === undefined ? 0.25 : spec.attack);
    var release = Number(spec.release === undefined ? 0.5 : spec.release);
    var ducked = [];
    for (var m = 0; m < merged.length; m++) {
        var t0 = Math.max(0, merged[m][0]);
        var t1 = merged[m][1];
        if (t1 <= t0) {
            continue;
        }
        var before = Math.max(0, t0 - attack);
        var base = 0;
        try {
            var sampled = levels.valueAtTime(before, false);
            base = sampled instanceof Array ? Number(sampled[0]) : Number(sampled);
        } catch (ignoredBase) {
            base = 0;
        }
        if (!isFinite(base)) {
            base = 0;
        }
        var target = base + db;
        dshAnimateSegment(levels, before, [base, base], t0, [target, target], "in");
        dshAnimateSegment(levels, t1, [target, target], t1 + release, [base, base], "out");
        ducked.push({ start: t0, end: t1, db: db, base: base, target: target });
    }
    return { comp: comp.name, music: music.name, db: db, attack: attack, release: release, ducked: ducked, keyframes: levels.numKeys };
}

/* ------------------------------------------------- effects / presets */

function dshEffects(payload) {
    var filter = String((payload && payload.filter) || "").toLowerCase();
    var limit = Number((payload && payload.limit) || 200);
    var out = [];
    var total = app.effects.length;
    for (var i = 0; i < total && out.length < limit; i++) {
        var effect = app.effects[i];
        var displayName = String(effect.displayName);
        var matchName = String(effect.matchName);
        var category = "";
        try {
            category = String(effect.category || "");
        } catch (ignoredCategory) {
        }
        if (filter !== "" && (displayName + " " + matchName + " " + category).toLowerCase().indexOf(filter) < 0) {
            continue;
        }
        out.push({ displayName: displayName, matchName: matchName, category: category });
    }
    return { total: total, count: out.length, effects: out };
}

function dshApplyPreset(spec) {
    var comp = dshFindComp(spec.comp);
    var names = spec.layers || (spec.layer ? [spec.layer] : []);
    if (names.length === 0) {
        throw new Error("layers array is required");
    }
    var file = new File(spec.path);
    if (!file.exists) {
        throw new Error("preset not found: " + spec.path);
    }
    var applied = [];
    for (var i = 0; i < names.length; i++) {
        var layer = dshFindLayer(comp, names[i]);
        layer.applyPreset(file);
        applied.push(layer.name);
    }
    return { comp: comp.name, preset: spec.path, applied: applied };
}

/* ------------------------------------------------ text box / trim / ramp / bins */

function dshTextBox(spec) {
    var comp = dshFindComp(spec.comp);
    var text = dshFindLayer(comp, spec.layer);
    if (!(text instanceof TextLayer)) {
        throw new Error("layer is not a text layer: " + text.name);
    }
    var padding = Number(spec.padding === undefined ? 24 : spec.padding);
    var radius = Number(spec.radius === undefined ? 12 : spec.radius);
    var color = spec.color && spec.color.length >= 3 ? spec.color : [0, 0, 0];
    var opacity = Number(spec.opacity === undefined ? 1 : spec.opacity);
    var quoted = '"' + String(text.name).replace(/"/g, '\\"') + '"';
    var bg = comp.layers.addShape();
    bg.name = spec.name || (text.name + " BG");
    var group = bg.property("ADBE Root Vectors Group").addProperty("ADBE Vector Group");
    var vectors = group.property("ADBE Vectors Group");
    var rect = vectors.addProperty("ADBE Vector Shape - Rect");
    rect.property("ADBE Vector Rect Size").expression =
        "var t=thisComp.layer(" + quoted + "); var r=t.sourceRectAtTime(time,false); [r.width+" + padding * 2 + ", r.height+" + padding * 2 + "]";
    if (radius > 0) {
        try {
            rect.property("ADBE Vector Rect Roundness").setValue(radius);
        } catch (ignoredRound) {
        }
    }
    var fill = vectors.addProperty("ADBE Vector Graphic - Fill");
    try {
        fill.property("ADBE Vector Fill Color").setValue(color);
        fill.property("ADBE Vector Fill Opacity").setValue(opacity <= 1 ? opacity * 100 : opacity);
    } catch (ignoredFill) {
    }
    bg.property("ADBE Transform Group").property("ADBE Position").expression =
        "var t=thisComp.layer(" + quoted + "); var r=t.sourceRectAtTime(time,false); t.toComp([r.left+r.width/2, r.top+r.height/2])";
    try {
        bg.moveAfter(text);
    } catch (ignoredMove) {
    }
    return { comp: comp.name, layer: bg.name, text: text.name, padding: padding, radius: radius };
}

function dshTrimPaths(spec) {
    var comp = dshFindComp(spec.comp);
    var layer = dshFindLayer(comp, spec.layer);
    var root = layer.property("ADBE Root Vectors Group");
    var group = null;
    for (var i = 1; i <= root.numProperties; i++) {
        var candidate = root.property(i);
        if (candidate.matchName === "ADBE Vector Group") {
            group = candidate;
            break;
        }
    }
    if (group === null) {
        throw new Error("layer has no vector group: " + layer.name);
    }
    var vectors = group.property("ADBE Vectors Group");
    var trim = vectors.addProperty("ADBE Vector Filter - Trim");
    var start = Number(spec.start === undefined ? 0 : spec.start);
    var duration = Number(spec.duration === undefined ? 1 : spec.duration);
    var from = Number(spec.from === undefined ? 0 : spec.from);
    var to = Number(spec.to === undefined ? 100 : spec.to);
    if (spec.offset !== undefined) {
        try {
            trim.property(3).setValue(Number(spec.offset));
        } catch (ignoredOffset) {
        }
    }
    var endProp = trim.property(2);
    endProp.setValueAtTime(start, from);
    endProp.setValueAtTime(start + duration, to);
    dshEaseSegment(endProp, start, start + duration, spec.ease || "both");
    return { comp: comp.name, layer: layer.name, start: start, duration: duration, from: from, to: to, keyframes: endProp.numKeys };
}

function dshSpeedRamp(spec) {
    var comp = dshFindComp(spec.comp);
    var layer = dshFindLayer(comp, spec.layer);
    var canRemap = false;
    try {
        canRemap = layer.canSetTimeRemapEnabled === true;
    } catch (ignoredCan) {
        canRemap = false;
    }
    if (!canRemap) {
        throw new Error("layer cannot be time-remapped (needs footage or precomp): " + layer.name);
    }
    layer.timeRemapEnabled = true;
    var remap = layer.property("ADBE Time Remapping");
    var points = spec.points || [];
    if (points.length < 2) {
        throw new Error("points must contain at least 2 {t, speed} entries");
    }
    var source = 0;
    var first = Number(points[0].t);
    remap.setValueAtTime(first, 0);
    var last = first;
    for (var i = 1; i < points.length; i++) {
        var t = Number(points[i].t);
        var speed = Number(points[i - 1].speed === undefined ? 1 : points[i - 1].speed);
        if (!(t > last)) {
            throw new Error("points must be ordered by t");
        }
        source += (t - last) * speed;
        remap.setValueAtTime(t, source);
        last = t;
    }
    dshEaseSegment(remap, first, last, spec.ease || "linear");
    return { comp: comp.name, layer: layer.name, points: points.length, sourceSeconds: Number(source.toFixed(3)), keyframes: remap.numKeys };
}

function dshOrganize(spec) {
    var project = app.project;
    var removeEmpty = spec.removeEmpty === true;
    var items = [];
    for (var i = 1; i <= project.numItems; i++) {
        items.push(project.item(i));
    }
    function bin(name) {
        for (var b = 0; b < items.length; b++) {
            if (items[b] instanceof FolderItem && items[b].name === name) {
                return items[b];
            }
        }
        var created = project.items.addFolder(name);
        items.push(created);
        return created;
    }
    var moved = 0;
    var removed = 0;
    for (var k = 0; k < items.length; k++) {
        var item = items[k];
        if (item instanceof FolderItem) {
            continue;
        }
        if (item instanceof CompItem) {
            if (removeEmpty && item.numLayers === 0) {
                item.remove();
                removed += 1;
                continue;
            }
            item.parentFolder = bin(spec.compsBin || "01_合成");
            moved += 1;
        } else if (item instanceof FootageItem) {
            var audioOnly = false;
            try {
                audioOnly = item.hasAudio === true && item.hasVideo === false;
            } catch (ignoredAudio) {
                audioOnly = false;
            }
            item.parentFolder = audioOnly ? bin(spec.audioBin || "03_音频") : bin(spec.footageBin || "02_素材");
            moved += 1;
        }
    }
    var binsRemoved = 0;
    if (spec.removeEmptyBins !== false) {
        /* AE creates "<file> 个图层" folders when a layered .ai/.psd is imported
         * as a composition; fold their contents into the footage bin first so
         * the empty folders can disappear instead of piling up. */
        for (var q = project.numItems; q >= 1; q--) {
            var folder = project.item(q);
            if (!(folder instanceof FolderItem)) {
                continue;
            }
            if (folder.name.indexOf("个图层") > 0 || folder.name.indexOf(" layers") > 0) {
                while (folder.numItems > 0) {
                    folder.item(1).parentFolder = bin(spec.footageBin || "02_素材");
                }
            }
        }
        for (var r = project.numItems; r >= 1; r--) {
            var emptyBin = project.item(r);
            if (emptyBin instanceof FolderItem && emptyBin.numItems === 0) {
                emptyBin.remove();
                binsRemoved += 1;
            }
        }
    }
    return { moved: moved, removed: removed, binsRemoved: binsRemoved };
}

/* ------------------------------------------------- explode / beat helpers */

/* Copy every inner layer of a layered source comp into target, aligned to a
 * scene transform (x/y centre + scale percent). Anchor compensation uses
 * sourceRectAtTime + toComp so cropped AI layers land where they belong. */
function dshExplode(spec) {
    var src = dshFindComp(spec.source);
    var target = dshFindComp(spec.target);
    if (target === null) {
        throw new Error("target comp not found: " + spec.target);
    }
    var k = Number(spec.scale === undefined ? 100 : spec.scale) / 100;
    var x = Number(spec.x === undefined ? target.width / 2 : spec.x);
    var y = Number(spec.y === undefined ? target.height / 2 : spec.y);
    var prefix = spec.prefix || "EX_";
    if (spec.clear === true) {
        while (target.numLayers > 0) {
            target.layer(1).remove();
        }
    }
    var rows = [];
    for (var i = src.numLayers; i >= 1; i--) {
        var layer = src.layer(i);
        var foot = layer.source;
        if (!foot) {
            continue;
        }
        var nl = target.layers.add(foot);
        nl.name = prefix + layer.name;
        var rect = layer.sourceRectAtTime(0, false);
        var tr = layer.property("ADBE Transform Group");
        var anchor = tr.property("ADBE Anchor Point").value;
        var lpos = tr.property("ADBE Position").value;
        var lscale = [100, 100];
        var rot = 0;
        try {
            lscale = tr.property("ADBE Scale").value;
            rot = tr.property("ADBE Rotate Z").value;
        } catch (ignoreExplodeProps) {
        }
        var lx = rect.left + rect.width / 2;
        var ly = rect.top + rect.height / 2;
        var centerX = lpos[0] + (lx - anchor[0]) * lscale[0] / 100;
        var centerY = lpos[1] + (ly - anchor[1]) * lscale[1] / 100;
        nl.property("ADBE Transform Group").property("ADBE Position").setValue([
            x + (centerX - src.width / 2) * k,
            y + (centerY - src.height / 2) * k
        ]);
        nl.property("ADBE Transform Group").property("ADBE Scale").setValue([lscale[0] * k, lscale[1] * k]);
        if (rot !== 0) {
            try {
                nl.property("ADBE Transform Group").property("ADBE Rotate Z").setValue(rot);
            } catch (ignoreExplodeRot) {
            }
        }
        if (spec.start !== undefined) {
            nl.startTime = Number(spec.start);
        }
        if (spec.end !== undefined) {
            nl.outPoint = Number(spec.end);
        }
        rows.push({ name: nl.name, index: nl.index, source: layer.name });
    }
    return { source: src.name, target: target.name, layers: rows.length, rows: rows };
}

/* --------------------------------------------- masks / keyframes / checks */

function dshMaskShape(shape, spec, layer) {
    var boxW = layer.width > 0 ? layer.width : 1920;
    var boxH = layer.height > 0 ? layer.height : 1080;
    var radius = Math.min(boxW, boxH) * 0.25;
    if (spec.shape === "ellipse") {
        var cx = spec.x === undefined ? boxW / 2 : Number(spec.x);
        var cy = spec.y === undefined ? boxH / 2 : Number(spec.y);
        var rx = spec.width === undefined ? radius : Number(spec.width) / 2;
        var ry = spec.height === undefined ? radius : Number(spec.height) / 2;
        var k = 0.5522847498;
        shape.vertices = [[cx, cy - ry], [cx + rx, cy], [cx, cy + ry], [cx - rx, cy]];
        shape.inTangents = [[-rx * k, 0], [0, -ry * k], [rx * k, 0], [0, ry * k]];
        shape.outTangents = [[rx * k, 0], [0, ry * k], [-rx * k, 0], [0, -ry * k]];
        shape.closed = true;
        return shape;
    }
    if (spec.points && spec.points.length >= 3) {
        var verts = [];
        var ins = [];
        var outs = [];
        for (var i = 0; i < spec.points.length; i++) {
            var point = spec.points[i];
            verts.push([Number(point[0]), Number(point[1])]);
            ins.push([0, 0]);
            outs.push([0, 0]);
        }
        shape.vertices = verts;
        shape.inTangents = ins;
        shape.outTangents = outs;
        shape.closed = spec.closed === undefined ? true : spec.closed === true;
        return shape;
    }
    var margin = spec.padding === undefined ? 0 : Number(spec.padding);
    var x0 = margin;
    var y0 = margin;
    var x1 = boxW - margin;
    var y1 = boxH - margin;
    shape.vertices = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
    shape.inTangents = [[0, 0], [0, 0], [0, 0], [0, 0]];
    shape.outTangents = [[0, 0], [0, 0], [0, 0], [0, 0]];
    shape.closed = true;
    return shape;
}

function dshMaskPath(spec) {
    var comp = dshFindComp(spec.comp);
    var layer = dshFindLayer(comp, spec.layer);
    var masks = layer.property("ADBE Mask Parade");
    var action = spec.action || "list";
    if (action === "add") {
        var mask = masks.addProperty("ADBE Mask Atom");
        if (spec.name) {
            mask.name = String(spec.name);
        }
        var shapeProp = mask.property("ADBE Mask Shape");
        shapeProp.setValue(dshMaskShape(shapeProp.value, spec, layer));
        if (spec.mode) {
            var modeMap = {
                add: MaskMode.ADD,
                subtract: MaskMode.SUBTRACT,
                intersect: MaskMode.INTERSECT,
                lighten: MaskMode.LIGHTEN,
                darken: MaskMode.DARKEN,
                difference: MaskMode.DIFFERENCE,
                none: MaskMode.NONE
            };
            if (modeMap[String(spec.mode)]) {
                mask.maskMode = modeMap[String(spec.mode)];
            }
        }
        if (spec.inverted !== undefined) {
            try {
                mask.inverted = spec.inverted === true;
            } catch (ignoreInvert) {
            }
        }
        if (spec.feather !== undefined) {
            mask.property("ADBE Mask Feather").setValue([Number(spec.feather), Number(spec.feather)]);
        }
        if (spec.opacity !== undefined) {
            mask.property("ADBE Mask Opacity").setValue(Number(spec.opacity));
        }
        if (spec.expansion !== undefined) {
            try {
                mask.property("ADBE Mask Offset").setValue(Number(spec.expansion));
            } catch (ignoreExpansion) {
            }
        }
        return { layer: layer.name, index: masks.numProperties, name: mask.name };
    }
    if (action === "remove") {
        var index = Math.max(1, Math.min(masks.numProperties, Number(spec.index || 1)));
        masks.property(index).remove();
        return { layer: layer.name, removed: index, remaining: masks.numProperties };
    }
    if (action === "get") {
        var readIndex = Math.max(1, Math.min(masks.numProperties, Number(spec.index || 1)));
        var readMask = masks.property(readIndex);
        var readShape = readMask.property("ADBE Mask Shape").value;
        return {
            action: "get",
            layer: layer.name,
            index: readIndex,
            name: readMask.name,
            closed: readShape.closed,
            points: readShape.vertices.length,
            keys: readMask.property("ADBE Mask Shape").numKeys,
            path: {
                vertices: readShape.vertices,
                inTangents: readShape.inTangents,
                outTangents: readShape.outTangents,
                closed: readShape.closed
            }
        };
    }
    if (action === "set" || action === "keyframe") {
        var target = masks.property(Math.max(1, Math.min(masks.numProperties, Number(spec.index || 1))));
        var targetShape = target.property("ADBE Mask Shape");
        var value = dshMaskShape(targetShape.value, spec, layer);
        if (spec.atTime !== undefined) {
            targetShape.setValueAtTime(Number(spec.atTime), value);
        } else {
            targetShape.setValue(value);
        }
        return { layer: layer.name, index: Number(spec.index || 1), keys: targetShape.numKeys, atTime: spec.atTime === undefined ? null : Number(spec.atTime) };
    }
    var rows = [];
    for (var m = 1; m <= masks.numProperties; m++) {
        var one = masks.property(m);
        var shape = one.property("ADBE Mask Shape");
        var info = {
            index: m,
            name: one.name,
            mode: String(one.maskMode),
            inverted: one.inverted === true,
            feather: String(one.property("ADBE Mask Feather").value),
            opacity: Number(one.property("ADBE Mask Opacity").value),
            closed: shape.value.closed,
            vertices: shape.value.vertices.length,
            keys: shape.numKeys
        };
        rows.push(info);
    }
    return { layer: layer.name, masks: rows };
}

function dshFitValue(targetProp, value) {
    try {
        var current = targetProp.value;
        if (typeof current === "number" && value instanceof Array) {
            return Number(value[0]);
        }
        if (current instanceof Array && !(value instanceof Array)) {
            var out = [];
            for (var i = 0; i < current.length; i++) {
                out.push(Number(value));
            }
            return out;
        }
    } catch (ignoreFit) {
    }
    return value;
}

function dshKeyOps(spec) {
    var comp = dshFindComp(spec.comp);
    var layer = dshFindLayer(comp, spec.layer);
    var property = dshFindProperty(layer, spec.property);
    var action = spec.action || "offset";
    function snapshot() {
        var rows = [];
        for (var i = 1; i <= property.numKeys; i++) {
            rows.push({
                time: property.keyTime(i),
                value: property.keyValue(i),
                inEase: property.keyInTemporalEase(i),
                outEase: property.keyOutTemporalEase(i)
            });
        }
        return rows;
    }
    function rewrite(rows) {
        while (property.numKeys > 0) {
            property.removeKey(1);
        }
        for (var i = 0; i < rows.length; i++) {
            property.setValueAtTime(rows[i].time, rows[i].value);
            var key = property.nearestKeyIndex(rows[i].time);
            try {
                property.setTemporalEaseAtKey(key, rows[i].inEase, rows[i].outEase);
            } catch (ignoreEaseRow) {
            }
        }
    }
    if (action === "clear") {
        var beforeClear = property.numKeys;
        while (property.numKeys > 0) {
            property.removeKey(1);
        }
        return { property: property.name, cleared: beforeClear, keys: 0 };
    }
    if (action === "remove") {
        if (property.numKeys === 0) {
            throw new Error("property has no keyframes: " + property.name);
        }
        var keyIndex = null;
        if (spec.index !== undefined) {
            keyIndex = Math.floor(Number(spec.index));
        } else if (spec.time !== undefined) {
            keyIndex = property.nearestKeyIndex(Number(spec.time));
        } else {
            throw new Error("remove needs index or time");
        }
        if (!isFinite(keyIndex) || keyIndex < 1 || keyIndex > property.numKeys) {
            throw new Error("key index must be within 1.." + property.numKeys);
        }
        var removedTime = property.keyTime(keyIndex);
        property.removeKey(keyIndex);
        return { property: property.name, removed: keyIndex, at: removedTime, keys: property.numKeys };
    }
    if (action === "copy") {
        var toLayer = spec.toLayer ? dshFindLayer(comp, spec.toLayer) : layer;
        var toProperty = dshFindProperty(toLayer, spec.toProperty || spec.property);
        while (toProperty.numKeys > 0) {
            toProperty.removeKey(1);
        }
        for (var i = 1; i <= property.numKeys; i++) {
            toProperty.setValueAtTime(property.keyTime(i), dshFitValue(toProperty, property.keyValue(i)));
            var key = toProperty.nearestKeyIndex(property.keyTime(i));
            try {
                toProperty.setTemporalEaseAtKey(key, property.keyInTemporalEase(i), property.keyOutTemporalEase(i));
            } catch (ignoreCopy) {
            }
        }
        return { from: property.name, to: toProperty.name, keys: toProperty.numKeys };
    }
    if (action === "offset") {
        var delta = Number(spec.delta || 0);
        var rows = snapshot();
        for (var r = 0; r < rows.length; r++) {
            rows[r].time = Math.max(0, rows[r].time + delta);
        }
        rewrite(rows);
        return { keys: property.numKeys, delta: delta };
    }
    if (action === "scale") {
        var factor = Number(spec.factor || 1);
        var anchor = spec.anchor === undefined ? property.keyTime(1) : Number(spec.anchor);
        var rows2 = snapshot();
        for (var s = 0; s < rows2.length; s++) {
            rows2[s].time = Math.max(0, anchor + (rows2[s].time - anchor) * factor);
        }
        rewrite(rows2);
        return { keys: property.numKeys, factor: factor, anchor: anchor };
    }
    if (action === "reverse") {
        var rows3 = snapshot();
        if (rows3.length < 2) {
            return { keys: rows3.length, note: "needs at least 2 keys" };
        }
        var t0 = rows3[0].time;
        var t1 = rows3[rows3.length - 1].time;
        for (var v = 0; v < rows3.length; v++) {
            rows3[v].time = t0 + t1 - rows3[v].time;
        }
        rows3.sort(function (a, b) {
            return a.time - b.time;
        });
        rewrite(rows3);
        return { keys: property.numKeys, from: t0, to: t1 };
    }
    if (action === "tangent") {
        var spatial = spec.spatial || "auto";
        var changed = 0;
        for (var k = 1; k <= property.numKeys; k++) {
            try {
                if (spatial === "linear") {
                    property.setSpatialAutoBezierAtKey(k, false);
                    try {
                        property.setSpatialTangentsAtKey(k, [0, 0, 0], [0, 0, 0]);
                    } catch (ignoreTan2d) {
                        property.setSpatialTangentsAtKey(k, [0, 0], [0, 0]);
                    }
                } else {
                    property.setSpatialAutoBezierAtKey(k, true);
                }
                changed++;
            } catch (ignoreTangent) {
            }
        }
        return { keys: property.numKeys, spatial: spatial, changed: changed };
    }
    if (action === "list") {
        var rows4 = snapshot();
        return { property: property.name, keys: rows4.length, frames: rows4 };
    }
    throw new Error("unknown keyframe action: " + action);
}

function dshCollectExpressionErrors(comp, rows, limit) {
    function walk(group, layer) {
        for (var p = 1; p <= group.numProperties; p++) {
            var prop = group.property(p);
            if (prop.propertyType === PropertyType.PROPERTY) {
                var error = "";
                var expr = "";
                try {
                    error = String(prop.expressionError || "");
                } catch (ignoreErr) {
                    error = "";
                }
                try {
                    expr = String(prop.expression || "");
                } catch (ignoreExpr) {
                    expr = "";
                }
                if (expr !== "" && error !== "") {
                    rows.push({ comp: comp.name, layer: layer.name, property: prop.name, matchName: prop.matchName, error: error });
                    if (rows.length >= limit) {
                        return;
                    }
                }
            } else if (prop.numProperties !== undefined) {
                walk(prop, layer);
            }
        }
    }
    for (var l = 1; l <= comp.numLayers; l++) {
        var layer = comp.layer(l);
        var groups = ["ADBE Transform Group", "ADBE Effect Parade", "ADBE Text Properties", "ADBE Mask Parade"];
        for (var g = 0; g < groups.length; g++) {
            var group = null;
            try {
                group = layer.property(groups[g]);
            } catch (ignoreGroup) {
                group = null;
            }
            if (group !== null) {
                walk(group, layer);
            }
            if (rows.length >= limit) {
                return;
            }
        }
    }
}

function dshExpressionCheck(spec) {
    var limit = Number(spec.limit || 200);
    var rows = [];
    if (spec.comp) {
        dshCollectExpressionErrors(dshFindComp(spec.comp), rows, limit);
    } else {
        for (var i = 1; i <= app.project.numItems; i++) {
            var item = app.project.item(i);
            if (item instanceof CompItem) {
                dshCollectExpressionErrors(item, rows, limit);
            }
            if (rows.length >= limit) {
                break;
            }
        }
    }
    return { errors: rows.length, rows: rows, truncated: rows.length >= limit };
}

function dshCompCheck(spec) {
    var comp = dshFindComp(spec.comp);
    var offline = [];
    var zeroLength = [];
    var expressions = [];
    for (var l = 1; l <= comp.numLayers; l++) {
        var layer = comp.layer(l);
        if (layer.outPoint - layer.inPoint <= 0.0001) {
            zeroLength.push(layer.name);
        }
        try {
            var src = layer.source;
            if (src && src.footageMissing === true) {
                offline.push(layer.name);
            }
        } catch (ignoreSrc) {
        }
    }
    dshCollectExpressionErrors(comp, expressions, 100);
    return {
        comp: comp.name,
        layers: comp.numLayers,
        offline: offline,
        zeroLength: zeroLength,
        expressionErrors: expressions.length,
        expressions: expressions
    };
}

/* --------------------------------------- 3D / text animator / paths / ops */

function dshGroupProp(group, suffix) {
    for (var i = 1; i <= group.numProperties; i++) {
        var prop = group.property(i);
        if (String(prop.matchName).toLowerCase().indexOf(String(suffix).toLowerCase()) >= 0) {
            return prop;
        }
    }
    return null;
}

function dshSetIf(group, suffix, value) {
    var prop = dshGroupProp(group, suffix);
    if (prop === null) {
        return false;
    }
    try {
        prop.setValue(value);
        return true;
    } catch (ignoredSetIf) {
        return false;
    }
}

function dsh3d(spec) {
    var comp = dshFindComp(spec.comp);
    var action = spec.action || "list";
    if (action === "camera") {
        var cam = comp.layers.addCamera(spec.name || "Camera", [comp.width / 2, comp.height / 2]);
        if (cam === null) {
            throw new Error("failed to create camera");
        }
        var camPos = spec.position || [comp.width / 2, comp.height / 2, -1200];
        cam.property("ADBE Transform Group").property("ADBE Position").setValue(camPos);
        var poiProp = dshGroupProp(cam.property("ADBE Transform Group"), "Point of Interest");
        if (poiProp !== null && spec.pointOfInterest) {
            poiProp.setValue(spec.pointOfInterest);
        }
        var camOptions = null;
        try {
            camOptions = cam.property("ADBE Camera Options Group");
        } catch (ignoreCamGroup) {
            camOptions = null;
        }
        var changed = [];
        if (camOptions !== null) {
            if (spec.zoom !== undefined) {
                changed.push(dshSetIf(camOptions, "Zoom", Number(spec.zoom)));
            }
            if (spec.dof !== undefined) {
                changed.push(dshSetIf(camOptions, "Depth of Field", spec.dof === true));
            }
            if (spec.focusDistance !== undefined) {
                changed.push(dshSetIf(camOptions, "Focus Distance", Number(spec.focusDistance)));
            }
            if (spec.aperture !== undefined) {
                changed.push(dshSetIf(camOptions, "Aperture", Number(spec.aperture)));
            }
            if (spec.blurLevel !== undefined) {
                changed.push(dshSetIf(camOptions, "Blur Level", Number(spec.blurLevel)));
            }
        }
        return { action: "camera", name: cam.name, index: cam.index, layerId: cam.id, changed: changed };
    }
    if (action === "light") {
        var light = comp.layers.addLight(spec.name || "Light", spec.position ? [spec.position[0], spec.position[1]] : [comp.width / 2, comp.height / 2]);
        if (light === null) {
            throw new Error("failed to create light");
        }
        if (spec.position) {
            light.property("ADBE Transform Group").property("ADBE Position").setValue(spec.position);
        }
        var lightOptions = null;
        try {
            lightOptions = light.property("ADBE Light Options Group");
        } catch (ignoreLightGroup) {
            lightOptions = null;
        }
        var types = { parallel: LightType.PARALLEL, spot: LightType.SPOT, point: LightType.POINT, ambient: LightType.AMBIENT };
        var lchanged = [];
        if (lightOptions !== null) {
            if (spec.type && types[String(spec.type)]) {
                lchanged.push(dshSetIf(lightOptions, "Light Type", types[String(spec.type)]));
            }
            if (spec.intensity !== undefined) {
                lchanged.push(dshSetIf(lightOptions, "Intensity", Number(spec.intensity)));
            }
            if (spec.color) {
                lchanged.push(dshSetIf(lightOptions, "Color", spec.color));
            }
            if (spec.coneAngle !== undefined) {
                lchanged.push(dshSetIf(lightOptions, "Cone Angle", Number(spec.coneAngle)));
            }
            if (spec.coneFeather !== undefined) {
                lchanged.push(dshSetIf(lightOptions, "Cone Feather", Number(spec.coneFeather)));
            }
        }
        return { action: "light", name: light.name, index: light.index, layerId: light.id, changed: lchanged };
    }
    if (action === "material") {
        var layer = dshFindLayer(comp, spec.layer);
        layer.threeDLayer = spec.threeD === undefined ? true : spec.threeD === true;
        var material = null;
        try {
            material = layer.property("ADBE Material Options Group");
        } catch (ignoreMaterialGroup) {
            material = null;
        }
        if (material === null) {
            throw new Error("layer has no material options: " + layer.name);
        }
        var pairs = [
            ["Accepts Lights", spec.acceptsLights],
            ["Casts Shadows", spec.castsShadows],
            ["Ambient", spec.ambient],
            ["Diffuse", spec.diffuse],
            ["Specular Intensity", spec.specular],
            ["Specular Shininess", spec.shininess],
            ["Metal", spec.metal],
            ["Reflection Intensity", spec.reflection]
        ];
        var mchanged = [];
        for (var i = 0; i < pairs.length; i++) {
            if (pairs[i][1] !== undefined) {
                mchanged.push({ key: pairs[i][0], ok: dshSetIf(material, pairs[i][0], pairs[i][1]) });
            }
        }
        return { action: "material", layer: layer.name, threeD: layer.threeDLayer, changed: mchanged };
    }
    if (action === "renderer") {
        if (spec.value === undefined) {
            return { action: "renderer", renderer: String(comp.renderer) };
        }
        comp.renderer = String(spec.value);
        return { action: "renderer", renderer: String(comp.renderer) };
    }
    var rows = [];
    for (var l = 1; l <= comp.numLayers; l++) {
        var one = comp.layer(l);
        if (one.threeDLayer === true) {
            rows.push({ index: l, name: one.name, type: String(one.type) });
        }
    }
    return { action: "list", comp: comp.name, renderer: String(comp.renderer), layers3d: rows };
}

function dshTextAnimator(spec) {
    var comp = dshFindComp(spec.comp);
    var layer = dshFindLayer(comp, spec.layer);
    var animators = layer.property("ADBE Text Properties").property("ADBE Text Animators");
    var action = spec.action || "add";
    if (action === "remove") {
        var index = Math.max(1, Math.min(animators.numProperties, Number(spec.index || animators.numProperties)));
        animators.property(index).remove();
        return { removed: index, remaining: animators.numProperties };
    }
    if (action === "list") {
        var rows = [];
        for (var a = 1; a <= animators.numProperties; a++) {
            var animatorRow = animators.property(a);
            var selectorsRow = animatorRow.property("ADBE Text Selectors");
            rows.push({ index: a, name: animatorRow.name, selectors: selectorsRow.numProperties });
        }
        return { layer: layer.name, animators: rows };
    }
    if (action === "set-selector") {
        var wanted = spec.animator === undefined ? animators.numProperties : spec.animator;
        var picked = null;
        for (var an = 1; an <= animators.numProperties; an++) {
            var candidate = animators.property(an);
            if (String(an) === String(wanted) || String(candidate.name) === String(wanted)) {
                picked = candidate;
                break;
            }
        }
        if (picked === null) {
            throw new Error("animator not found: " + wanted + " (use action=list to see them)");
        }
        var selectorGroup = picked.property("ADBE Text Selectors");
        if (selectorGroup.numProperties === 0) {
            throw new Error("animator " + picked.name + " has no range selector");
        }
        var range = selectorGroup.property(1);
        var changed = [];
        if (spec.startPct !== undefined) {
            dshSetIf(range, "Percent Start", Number(spec.startPct));
            changed.push("percentStart");
        }
        if (spec.endPct !== undefined) {
            dshSetIf(range, "Percent End", Number(spec.endPct));
            changed.push("percentEnd");
        }
        if (spec.offset !== undefined) {
            dshSetIf(range, "Offset", Number(spec.offset));
            changed.push("offset");
        }
        if (spec.amount !== undefined) {
            dshSetIf(range, "Amount", Number(spec.amount));
            changed.push("amount");
        }
        if (spec.smoothness !== undefined) {
            dshSetIf(range, "Smoothness", Number(spec.smoothness));
            changed.push("smoothness");
        }
        if (spec.units !== undefined) {
            try {
                range.property("ADBE Text Selector Units").setValue(spec.units === "index" ? 2 : 1);
                changed.push("units");
            } catch (ignoredUnits) {
                /* the units menu is not scriptable on every build */
            }
        }
        return { layer: layer.name, animator: picked.name, selector: 1, changed: changed };
    }
    var animator = animators.addProperty("ADBE Text Animator");
    animator.name = spec.name || "dshAnim";
    var selectors = animator.property("ADBE Text Selectors");
    var selector = null;
    try {
        selector = selectors.addProperty("ADBE Text Range Selector");
    } catch (ignoreSel1) {
        selector = selectors.addProperty("ADBE Text Selector");
    }
    var time = spec.time === undefined ? 0 : Number(spec.time);
    var startPct = spec.startPct === undefined ? 0 : Number(spec.startPct);
    var endPct = spec.endPct === undefined ? 100 : Number(spec.endPct);
    dshSetIf(selector, "Percent Start", startPct);
    var endProp = dshGroupProp(selector, "Percent End");
    if (endProp !== null) {
        if (spec.duration !== undefined && Number(spec.duration) > 0) {
            endProp.setValueAtTime(time, 0);
            endProp.setValueAtTime(time + Number(spec.duration), endPct);
        } else {
            endProp.setValue(endPct);
        }
    }
    if (spec.smoothness !== undefined) {
        dshSetIf(selector, "Smoothness", Number(spec.smoothness));
    }
    if (spec.offset !== undefined) {
        dshSetIf(selector, "Offset", Number(spec.offset));
    }
    if (spec.amount !== undefined) {
        dshSetIf(selector, "Amount", Number(spec.amount));
    }
    if (spec.units !== undefined) {
        try {
            selector.property("ADBE Text Selector Units").setValue(spec.units === "index" ? 2 : 1);
        } catch (ignoredAddUnits) {
            /* menu property, not scriptable everywhere */
        }
    }
    var values = [
        ["Position", spec.position],
        ["Scale", spec.scale],
        ["Opacity", spec.opacity],
        ["Rotation", spec.rotation],
        ["Tracking", spec.tracking],
        ["Fill Color", spec.color]
    ];
    var applied = [];
    for (var v = 1; v <= animator.numProperties; v++) {
        var prop = animator.property(v);
        var match = String(prop.matchName);
        if (match.indexOf("ADBE Text Selectors") >= 0) {
            continue;
        }
        for (var s = 0; s < values.length; s++) {
            if (values[s][1] !== undefined && match.toLowerCase().indexOf(String(values[s][0]).toLowerCase()) >= 0) {
                try {
                    prop.setValue(values[s][1]);
                    applied.push(values[s][0]);
                } catch (ignoreAnimSet) {
                }
                break;
            }
        }
    }
    return { layer: layer.name, animator: animator.name, index: animators.numProperties, applied: applied, duration: spec.duration === undefined ? null : Number(spec.duration) };
}

function dshBuildShape(spec) {
    var shape = new Shape();
    var verts = [];
    var ins = [];
    var outs = [];
    var points = spec.points || [];
    for (var i = 0; i < points.length; i++) {
        var point = points[i];
        verts.push([Number(point[0]), Number(point[1])]);
        ins.push(point[2] ? [Number(point[2][0]), Number(point[2][1])] : [0, 0]);
        outs.push(point[3] ? [Number(point[3][0]), Number(point[3][1])] : [0, 0]);
    }
    shape.vertices = verts;
    shape.inTangents = ins;
    shape.outTangents = outs;
    shape.closed = spec.closed === undefined ? true : spec.closed === true;
    return shape;
}

/* Locate a vector path property inside a shape layer (group 1 by default). */
function dshShapePathProp(layer, groupIndex) {
    var root = layer.property("ADBE Root Vectors Group");
    var groups = [];
    for (var i = 1; i <= root.numProperties; i++) {
        if (String(root.property(i).matchName) === "ADBE Vector Group") {
            groups.push(root.property(i));
        }
    }
    if (groups.length === 0) {
        throw new Error("layer has no vector group (is it a shape layer?): " + layer.name);
    }
    var which = Math.max(1, Math.min(groups.length, Number(groupIndex || 1)));
    var vectors = groups[which - 1].property("ADBE Vectors Group");
    for (var v = 1; v <= vectors.numProperties; v++) {
        var item = vectors.property(v);
        if (String(item.matchName) === "ADBE Vector Shape - Group") {
            return { prop: item.property("ADBE Vector Shape"), group: which };
        }
    }
    throw new Error("group " + which + " of " + layer.name + " has no vector path");
}

function dshShapeValue(shape) {
    return {
        vertices: shape.vertices,
        inTangents: shape.inTangents,
        outTangents: shape.outTangents,
        closed: shape.closed
    };
}

function dshPath(spec) {
    var comp = dshFindComp(spec.comp);
    var action = spec.action || "create";
    if (action === "get" || action === "set") {
        if (!spec.layer) {
            throw new Error("action=" + action + " needs layer (an existing shape layer)");
        }
        var target = dshFindLayer(comp, spec.layer);
        var found = dshShapePathProp(target, spec.group);
        if (action === "get") {
            var current = found.prop.value;
            return {
                action: "get",
                layer: target.name,
                group: found.group,
                points: current.vertices.length,
                closed: current.closed,
                keys: found.prop.numKeys,
                path: dshShapeValue(current)
            };
        }
        var shape = dshBuildShape(spec);
        if (spec.atTime !== undefined) {
            found.prop.setValueAtTime(Number(spec.atTime), shape);
        } else {
            found.prop.setValue(shape);
        }
        return {
            action: "set",
            layer: target.name,
            group: found.group,
            points: shape.vertices.length,
            keys: found.prop.numKeys,
            atTime: spec.atTime === undefined ? null : Number(spec.atTime)
        };
    }
    var layer = comp.layers.addShape();
    layer.name = spec.name || "Path";
    var group = layer.property("ADBE Root Vectors Group").addProperty("ADBE Vector Group");
    var vectors = group.property("ADBE Vectors Group");
    var shapeProp = vectors.addProperty("ADBE Vector Shape - Group").property("ADBE Vector Shape");
    shapeProp.setValue(dshBuildShape(spec));
    var hasFill = spec.fill !== false;
    var hasStroke = spec.stroke === true || spec.strokeWidth !== undefined;
    if (hasFill) {
        var fill = vectors.addProperty("ADBE Vector Graphic - Fill");
        fill.property("ADBE Vector Fill Color").setValue(dshResolveColor(spec.color, [1, 0.3, 0.2]));
    }
    if (hasStroke) {
        var stroke = vectors.addProperty("ADBE Vector Graphic - Stroke");
        stroke.property("ADBE Vector Stroke Color").setValue(dshResolveColor(spec.strokeColor, [1, 1, 1]));
        stroke.property("ADBE Vector Stroke Width").setValue(Number(spec.strokeWidth === undefined ? 4 : spec.strokeWidth));
        try {
            stroke.property("ADBE Vector Stroke Line Cap").setValue(spec.lineCap === undefined ? 2 : Number(spec.lineCap));
            stroke.property("ADBE Vector Stroke Line Join").setValue(spec.lineJoin === undefined ? 2 : Number(spec.lineJoin));
        } catch (ignoreStrokeEnds) {
        }
    }
    if (spec.position) {
        layer.property("ADBE Transform Group").property("ADBE Position").setValue(spec.position);
    } else {
        /* Shape layers default to comp centre + anchor (0,0); zero the position
         * so path coordinates are comp coordinates, which is what callers pass. */
        layer.property("ADBE Transform Group").property("ADBE Position").setValue([0, 0]);
    }
    return { layer: layer.name, index: layer.index, points: spec.points ? spec.points.length : 0, fill: hasFill, stroke: hasStroke };
}

function dshShapeOperator(spec) {
    var comp = dshFindComp(spec.comp);
    var layer = dshFindLayer(comp, spec.layer);
    var root = layer.property("ADBE Root Vectors Group");
    var group = null;
    for (var i = 1; i <= root.numProperties; i++) {
        if (String(root.property(i).matchName) === "ADBE Vector Group") {
            group = root.property(i);
            break;
        }
    }
    if (group === null) {
        throw new Error("layer has no vector group: " + layer.name);
    }
    var vectors = group.property("ADBE Vectors Group");
    var action = spec.action || "trim";
    if (action === "list") {
        var rows = [];
        for (var v = 1; v <= vectors.numProperties; v++) {
            rows.push({ index: v, name: vectors.property(v).name, matchName: String(vectors.property(v).matchName) });
        }
        return { layer: layer.name, operators: rows };
    }
    if (action === "set") {
        var opIndex = Math.max(1, Math.min(vectors.numProperties, Number(spec.index || 1)));
        var targetOp = vectors.property(opIndex);
        var setApplied = [];
        var setFailed = [];
        var fields = [
            ["from", ["Trim Start"]],
            ["to", ["Trim End"]],
            ["offset", ["Trim Offset", "Offset"]],
            ["copies", ["Copies"]],
            ["radius", ["Radius"]],
            ["amount", ["Amount"]]
        ];
        for (var f = 0; f < fields.length; f++) {
            var fieldValue = spec[fields[f][0]];
            if (fieldValue === undefined) {
                continue;
            }
            var fieldOk = false;
            for (var nameTry = 0; nameTry < fields[f][1].length && !fieldOk; nameTry++) {
                fieldOk = dshSetIf(targetOp, fields[f][1][nameTry], Number(fieldValue));
            }
            if (fieldOk) {
                setApplied.push(fields[f][0]);
            } else {
                setFailed.push(fields[f][0]);
            }
        }
        var endKeyProp = dshGroupProp(targetOp, "Trim End");
        if (endKeyProp !== null && spec.duration !== undefined && Number(spec.duration) > 0) {
            var revealStart = spec.time === undefined ? 0 : Number(spec.time);
            endKeyProp.setValueAtTime(revealStart, spec.from === undefined ? 0 : Number(spec.from));
            endKeyProp.setValueAtTime(revealStart + Number(spec.duration), spec.to === undefined ? 100 : Number(spec.to));
            setApplied.push("trimKeys");
        }
        return {
            action: "set",
            index: opIndex,
            matchName: String(targetOp.matchName),
            applied: setApplied,
            failed: setFailed,
            keys: endKeyProp === null ? 0 : endKeyProp.numKeys
        };
    }
    if (action === "remove") {
        var rmIndex = Math.max(1, Math.min(vectors.numProperties, Number(spec.index || vectors.numProperties)));
        var rmOp = vectors.property(rmIndex);
        var rmMatch = String(rmOp.matchName);
        rmOp.remove();
        return { action: "remove", removed: rmIndex, matchName: rmMatch, remaining: vectors.numProperties };
    }
    if (action === "trim") {
        var trim = vectors.addProperty("ADBE Vector Filter - Trim");
        dshSetIf(trim, "Trim Start", spec.from === undefined ? 0 : Number(spec.from));
        dshSetIf(trim, "Trim End", spec.to === undefined ? 100 : Number(spec.to));
        if (spec.offset !== undefined) {
            dshSetIf(trim, "Trim Offset", Number(spec.offset));
        }
        var endProp = dshGroupProp(trim, "Trim End");
        if (endProp !== null && spec.duration !== undefined && Number(spec.duration) > 0) {
            var time = spec.time === undefined ? 0 : Number(spec.time);
            endProp.setValueAtTime(time, spec.from === undefined ? 0 : Number(spec.from));
            endProp.setValueAtTime(time + Number(spec.duration), spec.to === undefined ? 100 : Number(spec.to));
        }
        return { action: "trim", kind: String(trim.matchName), keys: endProp === null ? 0 : endProp.numKeys };
    }
    if (action === "repeater") {
        var rep = vectors.addProperty("ADBE Vector Filter - Repeater");
        dshSetIf(rep, "Copies", spec.copies === undefined ? 3 : Number(spec.copies));
        if (spec.offset !== undefined) {
            dshSetIf(rep, "Offset", Number(spec.offset));
        }
        return { action: "repeater", kind: String(rep.matchName) };
    }
    if (action === "round") {
        var rc = vectors.addProperty("ADBE Vector Filter - RC");
        dshSetIf(rc, "Radius", spec.radius === undefined ? 10 : Number(spec.radius));
        return { action: "round", kind: String(rc.matchName) };
    }
    if (action === "pucker") {
        var pb = vectors.addProperty("ADBE Vector Filter - PB");
        dshSetIf(pb, "Amount", spec.amount === undefined ? 30 : Number(spec.amount));
        return { action: "pucker", kind: String(pb.matchName) };
    }
    throw new Error("unknown shape operator: " + action);
}

/* ------------------------------------------- render queue / footage / items */

function dshRenderQueue(spec) {
    var rq = app.project.renderQueue;
    var action = spec.action || "list";
    if (action === "add") {
        var comp = dshFindComp(spec.comp);
        rq.items.add(comp);
        return { action: "add", index: rq.numItems, comp: comp.name, items: rq.numItems };
    }
    if (action === "remove") {
        var removeIndex = Number(spec.index || rq.numItems);
        if (removeIndex < 1 || removeIndex > rq.numItems) {
            throw new Error("render queue index out of range: " + removeIndex);
        }
        rq.items[removeIndex].remove();
        return { action: "remove", removed: removeIndex, items: rq.numItems };
    }
    if (action === "set") {
        var setIndex = Number(spec.index || rq.numItems);
        if (setIndex < 1 || setIndex > rq.numItems) {
            throw new Error("render queue index out of range: " + setIndex);
        }
        var item = rq.items[setIndex];
        var om = item.outputModule(1);
        if (spec.output) {
            om.file = new File(spec.output);
        }
        if (spec.omTemplate) {
            om.applyTemplate(String(spec.omTemplate));
        }
        return {
            action: "set",
            index: setIndex,
            comp: item.comp.name,
            output: om.file ? om.file.fsName : null,
            omTemplate: om.name
        };
    }
    var rows = [];
    for (var i = 1; i <= rq.numItems; i++) {
        var row = rq.items[i];
        var omRow = row.outputModule(1);
        rows.push({
            index: i,
            comp: row.comp.name,
            status: row.status,
            output: omRow.file ? omRow.file.fsName : null,
            omTemplate: omRow.name
        });
    }
    return { action: "list", items: rows, total: rq.numItems, rendering: app.project.renderQueue.rendering === true };
}

function dshAudioWav(spec) {
    var project = app.project;
    var input = new File(spec.path);
    if (!input.exists) {
        throw new Error("audio not found: " + spec.path);
    }
    var out = new File(spec.output);
    if (out.parent && !out.parent.exists) {
        out.parent.create();
    }
    var comp = null;
    var footage = null;
    var queueItem = null;
    var template = "";
    try {
        footage = project.importFile(new ImportOptions(input));
        var duration = Number(footage.duration) || 10;
        comp = project.items.addComp("_dsh_audio_" + (new Date().getTime()), 320, 180, 1, duration, 25);
        comp.layers.add(footage);
        queueItem = project.renderQueue.items.add(comp);
        var om = queueItem.outputModule(1);
        var templates = [];
        try {
            templates = om.templates || [];
        } catch (ignoredTemplates) {
            templates = [];
        }
        for (var t = 0; t < templates.length; t++) {
            if (/wav/i.test(String(templates[t]))) {
                template = String(templates[t]);
                break;
            }
        }
        if (template === "") {
            for (var a = 0; a < templates.length; a++) {
                if (/aiff|audio/i.test(String(templates[a]))) {
                    template = String(templates[a]);
                    break;
                }
            }
        }
        if (template === "") {
            throw new Error("no WAV/AIFF output-module template; available: " + templates.join(", "));
        }
        /* Some installs ship only the AIFF audio template. Render AIFF next to
         * the requested wav and let the host convert the PCM payload. */
        var needsConvert = /aiff/i.test(template) && !/wav/i.test(template);
        var rendered = out;
        if (needsConvert) {
            rendered = new File(String(spec.output).replace(/\.wav$/i, "") + ".aiff");
        }
        om.applyTemplate(template);
        om.file = rendered;
        project.renderQueue.render();
        var written = new File(rendered.fsName);
        if (!written.exists) {
            /* The output module owns the extension: an AIFF template turns
             * "x.aiff" into "x.aif". Probe the neighbours before giving up. */
            var base = String(spec.output).replace(/\.(wav|aif|aiff)$/i, "");
            var exts = [".aif", ".aiff", ".wav"];
            for (var e = 0; e < exts.length; e++) {
                var probe = new File(base + exts[e]);
                if (probe.exists) {
                    written = probe;
                    break;
                }
            }
        }
        return { ok: true, path: written.fsName, bytes: written.length, template: template, duration: duration, needsConvert: needsConvert };
    } finally {
        try {
            if (queueItem !== null) {
                queueItem.remove();
            }
        } catch (ignoreQueueCleanup) {
        }
        try {
            if (comp !== null) {
                comp.remove();
            }
        } catch (ignoreCompCleanup) {
        }
        try {
            if (footage !== null) {
                footage.remove();
            }
        } catch (ignoreFootageCleanup) {
        }
    }
}

function dshFootageOps(spec) {
    var action = spec.action || "missing";
    var project = app.project;
    if (action === "missing") {
        var missing = [];
        for (var i = 1; i <= project.numItems; i++) {
            var it = project.item(i);
            if (!(it instanceof FootageItem)) {
                continue;
            }
            try {
                if (it.mainSource instanceof SolidSource) {
                    continue;
                }
            } catch (ignoreSolidSource) {
            }
            var file = null;
            try {
                file = it.file;
            } catch (ignoreMissingFile) {
                file = null;
            }
            if (file === null || !file.exists) {
                missing.push({ index: i, name: it.name });
            }
        }
        return { action: "missing", missing: missing, count: missing.length };
    }
    if (action === "relink-folder") {
        var dir = new File(spec.path);
        if (!dir.exists) {
            throw new Error("folder not found: " + spec.path);
        }
        var replaced = [];
        var unmatched = [];
        for (var f = 1; f <= project.numItems; f++) {
            var fi = project.item(f);
            if (!(fi instanceof FootageItem)) {
                continue;
            }
            var cur = null;
            try {
                cur = fi.file;
            } catch (ignoreCur) {
                cur = null;
            }
            if (cur === null) {
                continue;
            }
            if (spec.onlyMissing === true && cur.exists) {
                continue;
            }
            var rawName = String(cur.name);
            var plainName = rawName;
            try {
                plainName = decodeURIComponent(rawName);
            } catch (ignoreDecode) {
                plainName = rawName;
            }
            var wanted = new File(dir.fsName + "/" + plainName);
            if (!wanted.exists) {
                unmatched.push(fi.name);
                continue;
            }
            fi.replace(wanted);
            replaced.push(fi.name);
        }
        return { action: "relink-folder", replaced: replaced.length, unmatched: unmatched.slice(0, 50) };
    }
    var item = null;
    for (var j = 1; j <= project.numItems; j++) {
        var candidate = project.item(j);
        if (candidate instanceof FootageItem && (candidate.name === spec.item || String(candidate.id) === String(spec.item))) {
            item = candidate;
            break;
        }
    }
    if (item === null) {
        throw new Error("footage not found: " + spec.item);
    }
    if (action === "replace") {
        if (!spec.path) {
            throw new Error("replace needs path");
        }
        var replacement = new File(spec.path);
        if (!replacement.exists) {
            throw new Error("file not found: " + spec.path);
        }
        item.replace(replacement);
        return { action: "replace", item: item.name, path: item.file ? item.file.fsName : null };
    }
    if (action === "reload") {
        item.reload();
        return { action: "reload", item: item.name };
    }
    if (action === "interpret") {
        var source = item.mainSource;
        var changed = [];
        if (spec.fps !== undefined) {
            source.conformFrameRate = Number(spec.fps);
            changed.push("fps");
        }
        if (spec.pixelAspect !== undefined) {
            source.pixelAspect = Number(spec.pixelAspect);
            changed.push("pixelAspect");
        }
        if (spec.alphaMode !== undefined) {
            source.alphaMode = String(spec.alphaMode);
            changed.push("alphaMode");
        }
        return { action: "interpret", item: item.name, changed: changed };
    }
    if (action === "proxy") {
        if (spec.path === null || spec.path === "") {
            item.setProxy(null);
            return { action: "proxy", item: item.name, proxy: null };
        }
        var proxyFile = new File(spec.path);
        if (!proxyFile.exists) {
            throw new Error("proxy file not found: " + spec.path);
        }
        item.setProxy(proxyFile);
        return { action: "proxy", item: item.name, proxy: spec.path };
    }
    throw new Error("unknown footage action: " + action);
}

function dshProjectOps(spec) {
    var action = spec.action || "list";
    var project = app.project;
    if (action === "list") {
        var rows = [];
        for (var i = 1; i <= project.numItems; i++) {
            var it = project.item(i);
            rows.push({
                index: i,
                id: it.id,
                name: it.name,
                type: it instanceof CompItem ? "comp" : (it instanceof FolderItem ? "folder" : "footage"),
                parent: it.parentFolder ? it.parentFolder.name : null
            });
        }
        return { action: "list", items: rows, total: project.numItems };
    }
    if (action === "duplicate") {
        var source = dshFindItem(spec.item);
        if (!(source instanceof CompItem)) {
            throw new Error("duplicate needs a composition: " + spec.item);
        }
        var copy = source.duplicate();
        if (spec.newName) {
            copy.name = String(spec.newName);
        }
        return { action: "duplicate", source: source.name, name: copy.name, id: copy.id };
    }
    if (action === "consolidate") {
        var beforeConsolidate = project.numItems;
        project.consolidateFootage();
        return { action: "consolidate", before: beforeConsolidate, after: project.numItems };
    }
    if (action === "remove-unused") {
        var beforeUnused = project.numItems;
        project.removeUnusedFootage();
        return { action: "remove-unused", before: beforeUnused, after: project.numItems };
    }
    if (action === "settings") {
        return {
            action: "settings",
            bitsPerChannel: project.bitsPerChannel,
            expressionEngine: project.expressionEngine,
            linearBlending: project.linearBlending,
            gpuAccelType: project.gpuAccelType,
            framesUseFeetFrames: project.framesUseFeetFrames,
            displayStartFrame: project.displayStartFrame,
            items: project.numItems
        };
    }
    if (action === "fonts") {
        var seen = {};
        var order = [];
        for (var ci = 1; ci <= project.numItems; ci++) {
            var compItem = project.item(ci);
            if (!(compItem instanceof CompItem)) {
                continue;
            }
            for (var li = 1; li <= compItem.numLayers; li++) {
                var textLayer = compItem.layer(li);
                if (!(textLayer instanceof TextLayer)) {
                    continue;
                }
                try {
                    var textDoc = textLayer.property("ADBE Text Properties").property("ADBE Text Document").value;
                    var fontName = String(textDoc.font);
                    if (seen[fontName] === undefined) {
                        seen[fontName] = 0;
                        order.push(fontName);
                    }
                    seen[fontName] += 1;
                } catch (ignoredFontRead) {
                    /* a text layer whose document cannot be read is skipped */
                }
            }
        }
        var fontRows = [];
        for (var fi = 0; fi < order.length; fi++) {
            fontRows.push({ font: order[fi], layers: seen[order[fi]] });
        }
        return { action: "fonts", fonts: fontRows, count: fontRows.length };
    }
    if (action === "replace-font" || action === "autofix") {
        if (!spec.find || !spec.replace) {
            throw new Error(action + " needs find and replace");
        }
        if (action === "autofix") {
            if (typeof project.autoFixExpressions !== "function") {
                throw new Error("this AE build has no autoFixExpressions()");
            }
            project.autoFixExpressions(String(spec.find), String(spec.replace));
            return { action: "autofix", find: String(spec.find), replace: String(spec.replace), applied: true };
        }
        dshAssertFont(String(spec.replace));
        var replacedLayers = 0;
        for (var rf = 1; rf <= project.numItems; rf++) {
            var rfComp = project.item(rf);
            if (!(rfComp instanceof CompItem)) {
                continue;
            }
            for (var rl = 1; rl <= rfComp.numLayers; rl++) {
                var rfLayer = rfComp.layer(rl);
                if (!(rfLayer instanceof TextLayer)) {
                    continue;
                }
                try {
                    var rfProp = rfLayer.property("ADBE Text Properties").property("ADBE Text Document");
                    var rfDoc = rfProp.value;
                    if (String(rfDoc.font) === String(spec.find)) {
                        rfDoc.font = String(spec.replace);
                        rfProp.setValue(rfDoc);
                        replacedLayers += 1;
                    }
                } catch (ignoredReplace) {
                    /* leave unreadable text layers untouched */
                }
            }
        }
        return {
            action: "replace-font",
            find: String(spec.find),
            replace: String(spec.replace),
            replaced: replacedLayers
        };
    }
    var item = dshFindItem(spec.item);
    if (action === "activate") {
        if (item instanceof CompItem) {
            item.openInViewer();
        }
        return { action: "activate", item: item.name, type: item instanceof CompItem ? "comp" : "item" };
    }
    if (action === "rename") {
        if (!spec.newName) {
            throw new Error("rename needs newName");
        }
        item.name = String(spec.newName);
        return { action: "rename", item: item.name };
    }
    if (action === "remove") {
        var name = item.name;
        item.remove();
        return { action: "remove", item: name, remaining: project.numItems };
    }
    throw new Error("unknown project action: " + action);
}

/* ------------------------------------------- time / markers / layer extras */

function dshTime(spec) {
    var comp = dshFindComp(spec.comp);
    var action = spec.action || "get";
    if (action === "get") {
        return {
            action: "get",
            comp: comp.name,
            time: comp.time,
            frame: Math.round(comp.time * comp.frameRate),
            fps: comp.frameRate,
            duration: comp.duration,
            workAreaStart: comp.workAreaStart,
            workAreaDuration: comp.workAreaDuration,
            displayStartTime: comp.displayStartTime
        };
    }
    if (action === "set") {
        var wanted = Number(spec.time);
        if (!isFinite(wanted)) {
            throw new Error("time must be a number of seconds");
        }
        if (wanted < 0 || wanted > comp.duration) {
            throw new Error("time out of range: " + wanted + " (comp is 0.." + comp.duration + "s)");
        }
        comp.time = wanted;
        return { action: "set", comp: comp.name, time: comp.time, frame: Math.round(comp.time * comp.frameRate) };
    }
    if (action === "workarea") {
        var start = spec.start === undefined ? comp.workAreaStart : Number(spec.start);
        var duration = spec.duration === undefined ? comp.workAreaDuration : Number(spec.duration);
        if (!isFinite(start) || start < 0) {
            throw new Error("start must be a number >= 0");
        }
        if (!isFinite(duration) || duration <= 0) {
            throw new Error("duration must be a number > 0");
        }
        if (start + duration > comp.duration + 0.0005) {
            throw new Error("work area (" + start + "+" + duration + "s) exceeds the comp duration " + comp.duration + "s");
        }
        comp.workAreaStart = start;
        comp.workAreaDuration = duration;
        return { action: "workarea", comp: comp.name, start: comp.workAreaStart, duration: comp.workAreaDuration };
    }
    throw new Error("unknown time action: " + action);
}

function dshMarkerProp(spec) {
    var comp = dshFindComp(spec.comp);
    if (spec.layer) {
        var layer = dshFindLayer(comp, spec.layer);
        return { comp: comp, prop: layer.property("ADBE Marker"), owner: "layer:" + layer.name };
    }
    return { comp: comp, prop: comp.markerProperty, owner: "comp:" + comp.name };
}

function dshMarkerRows(prop) {
    var rows = [];
    for (var i = 1; i <= prop.numKeys; i++) {
        var value = prop.keyValue(i);
        rows.push({
            index: i,
            time: prop.keyTime(i),
            comment: value.comment,
            chapter: value.chapter,
            url: value.url,
            duration: value.duration
        });
    }
    return rows;
}

function dshNearestMarker(rows, time) {
    if (rows.length === 0) {
        return null;
    }
    var best = rows[0];
    var bestDistance = Math.abs(rows[0].time - time);
    for (var i = 1; i < rows.length; i++) {
        var distance = Math.abs(rows[i].time - time);
        if (distance < bestDistance) {
            best = rows[i];
            bestDistance = distance;
        }
    }
    return best;
}

function dshMarkers(spec) {
    var target = dshMarkerProp(spec);
    var prop = target.prop;
    var action = spec.action || "list";
    if (action === "list") {
        var rows = dshMarkerRows(prop);
        return { action: "list", owner: target.owner, count: rows.length, markers: rows };
    }
    if (action === "add") {
        var time = Number(spec.time);
        if (!isFinite(time)) {
            throw new Error("time must be a number of seconds");
        }
        var marker = new MarkerValue(String(spec.comment === undefined ? "" : spec.comment));
        if (spec.duration !== undefined) {
            marker.duration = Number(spec.duration);
        }
        if (spec.chapter) {
            marker.chapter = String(spec.chapter);
        }
        if (spec.url) {
            marker.url = String(spec.url);
        }
        prop.setValueAtTime(time, marker);
        return { action: "add", owner: target.owner, time: time, count: prop.numKeys };
    }
    if (action === "remove") {
        if (prop.numKeys === 0) {
            throw new Error("no markers to remove");
        }
        var index = spec.index === undefined ? prop.numKeys : Math.floor(Number(spec.index));
        if (!isFinite(index) || index < 1 || index > prop.numKeys) {
            throw new Error("index must be within 1.." + prop.numKeys);
        }
        var removedAt = prop.keyTime(index);
        prop.removeKey(index);
        return { action: "remove", owner: target.owner, removed: index, at: removedAt, count: prop.numKeys };
    }
    if (action === "nearest" || action === "snap") {
        var probeTime = Number(spec.time === undefined ? target.comp.time : spec.time);
        if (!isFinite(probeTime)) {
            throw new Error("time must be a number of seconds");
        }
        var nearest = dshNearestMarker(dshMarkerRows(prop), probeTime);
        if (nearest === null) {
            throw new Error("no markers on " + target.owner);
        }
        if (action === "snap") {
            target.comp.time = nearest.time;
            return { action: "snap", owner: target.owner, marker: nearest, time: target.comp.time };
        }
        return {
            action: "nearest",
            owner: target.owner,
            probe: probeTime,
            marker: nearest,
            delta: Math.round((nearest.time - probeTime) * 1000) / 1000
        };
    }
    throw new Error("unknown markers action: " + action);
}

/* A single place for every layer switch, so a caller never needs raw JSX for
 * "make this a guide layer" or "preserve transparency". */
function dshLayerSwitchState(layer) {
    var state = {
        enabled: layer.enabled,
        locked: layer.locked,
        solo: layer.solo,
        shy: layer.shy,
        guide: layer.guideLayer,
        threeD: layer.threeDLayer,
        adjustment: layer.adjustmentLayer,
        motionBlur: layer.motionBlur,
        frameBlending: layer.frameBlending
    };
    try {
        state.collapse = layer.collapseTransformation;
    } catch (ignoredCollapse) {
        state.collapse = null;
    }
    try {
        state.preserveTransparency = layer.preserveTransparency;
    } catch (ignoredPreserve) {
        state.preserveTransparency = null;
    }
    try {
        state.timeRemap = layer.timeRemapEnabled;
    } catch (ignoredRemap) {
        state.timeRemap = null;
    }
    return state;
}

function dshSetLayerSwitch(layer, name, value) {
    if (name === "enabled") {
        layer.enabled = value === true;
    } else if (name === "locked") {
        layer.locked = value === true;
    } else if (name === "solo") {
        layer.solo = value === true;
    } else if (name === "shy") {
        layer.shy = value === true;
    } else if (name === "guide") {
        layer.guideLayer = value === true;
    } else if (name === "threeD") {
        layer.threeDLayer = value === true;
    } else if (name === "adjustment") {
        layer.adjustmentLayer = value === true;
    } else if (name === "motionBlur") {
        layer.motionBlur = value === true;
    } else if (name === "frameBlending") {
        layer.frameBlending = value === true;
    } else if (name === "collapse") {
        if (!layer.canSetCollapseTransformation) {
            throw new Error("this layer does not support collapse transformation (precomposed layers only)");
        }
        layer.collapseTransformation = value === true;
    } else if (name === "preserveTransparency") {
        layer.preserveTransparency = value === true;
    } else if (name === "quality") {
        layer.quality = value === "draft" ? LayerQuality.DRAFT : LayerQuality.BEST;
    } else if (name === "timeRemap") {
        if (value === true && !layer.canSetTimeRemapEnabled) {
            throw new Error("this layer cannot enable time remapping (use a footage or precomp layer)");
        }
        layer.timeRemapEnabled = value === true;
    } else {
        throw new Error("unknown switch: " + name);
    }
}

function dshLayerOps(spec) {
    var comp = dshFindComp(spec.comp);
    var layer = dshFindLayer(comp, spec.layer);
    var action = spec.action || "info";
    if (action === "info") {
        return {
            action: "info",
            comp: comp.name,
            layer: layer.name,
            index: layer.index,
            id: layer.id,
            type: dshLayerKind(layer),
            matchName: String(layer.matchName || ""),
            inPoint: layer.inPoint,
            outPoint: layer.outPoint,
            startTime: layer.startTime,
            parent: layer.parent ? layer.parent.name : null,
            switches: dshLayerSwitchState(layer)
        };
    }
    if (action === "duplicate") {
        var copy = layer.duplicate();
        if (spec.name) {
            copy.name = String(spec.name);
        }
        return { action: "duplicate", source: layer.name, name: copy.name, index: copy.index, id: copy.id };
    }
    if (action === "separate-dimensions" || action === "combine-dimensions") {
        var position = layer.property("ADBE Transform Group").property("ADBE Position");
        var separate = action === "separate-dimensions";
        position.dimensionsSeparated = separate;
        return { action: action, layer: layer.name, dimensionsSeparated: position.dimensionsSeparated };
    }
    if (action === "reorder") {
        if (spec.before) {
            layer.moveBefore(dshFindLayer(comp, spec.before));
        } else if (spec.after) {
            layer.moveAfter(dshFindLayer(comp, spec.after));
        } else if (spec.index !== undefined) {
            /* Layers have no moveTo(index): move relative to the layer that
             * currently occupies the target slot (direction matters). */
            var targetIndex = Math.max(1, Math.min(comp.numLayers, Math.floor(Number(spec.index))));
            var fromIndex = layer.index;
            if (targetIndex === 1) {
                layer.moveToBeginning();
            } else if (targetIndex === comp.numLayers) {
                layer.moveToEnd();
            } else if (fromIndex > targetIndex) {
                layer.moveBefore(comp.layer(targetIndex));
            } else if (fromIndex < targetIndex) {
                layer.moveAfter(comp.layer(targetIndex));
            }
        } else {
            throw new Error("reorder needs before, after or index");
        }
        return { action: "reorder", layer: layer.name, index: layer.index };
    }
    if (action === "remove") {
        var removedName = layer.name;
        layer.remove();
        return { action: "remove", layer: removedName, layers: comp.numLayers };
    }
    if (action === "switch") {
        if (!spec.switches) {
            throw new Error("switch needs a switches object, e.g. {\"guide\": true}");
        }
        var changes = spec.switches;
        var applied = {};
        var failed = {};
        for (var key in changes) {
            if (!changes.hasOwnProperty(key)) {
                continue;
            }
            try {
                dshSetLayerSwitch(layer, key, changes[key]);
                applied[key] = changes[key];
            } catch (error) {
                failed[key] = error.message;
            }
        }
        return {
            action: "switch",
            layer: layer.name,
            applied: applied,
            failed: failed,
            switches: dshLayerSwitchState(layer)
        };
    }
    throw new Error("unknown layer action: " + action);
}

function dshEffectAt(layer, reference) {
    var parade = layer.property("ADBE Effect Parade");
    var wanted = String(reference);
    for (var i = 1; i <= parade.numProperties; i++) {
        var effect = parade.property(i);
        if (String(i) === wanted || String(effect.matchName) === wanted || String(effect.name) === wanted) {
            return effect;
        }
    }
    throw new Error("effect not found on layer " + layer.name + ": " + wanted);
}

function dshEffectParams(effect) {
    var rows = [];
    for (var i = 1; i <= effect.numProperties; i++) {
        var param = effect.property(i);
        var row = { index: i, name: param.name, matchName: param.matchName, type: "group" };
        try {
            if (param.propertyType === PropertyType.PROPERTY) {
                row.type = "value";
                row.value = dshSafeValue(param.value);
                row.canVaryOverTime = param.canVaryOverTime;
            }
        } catch (ignoredParam) {
            row.type = "unreadable";
        }
        rows.push(row);
    }
    return rows;
}

function dshEffectOps(spec) {
    var comp = dshFindComp(spec.comp);
    var layer = dshFindLayer(comp, spec.layer);
    var parade = layer.property("ADBE Effect Parade");
    var action = spec.action || "list";
    if (action === "list") {
        var rows = [];
        for (var i = 1; i <= parade.numProperties; i++) {
            var effect = parade.property(i);
            rows.push({
                index: i,
                name: effect.name,
                matchName: effect.matchName,
                enabled: effect.enabled,
                params: dshEffectParams(effect)
            });
        }
        return { action: "list", comp: comp.name, layer: layer.name, count: rows.length, effects: rows };
    }
    if (action === "set") {
        var target = dshEffectAt(layer, spec.effect);
        var param = dshFindProperty(target, spec.param);
        param.setValue(spec.value);
        return {
            action: "set",
            layer: layer.name,
            effect: target.name,
            param: param.name,
            value: dshSafeValue(param.value)
        };
    }
    if (action === "remove") {
        var doomed = dshEffectAt(layer, spec.effect);
        var doomedName = doomed.name;
        doomed.remove();
        return { action: "remove", layer: layer.name, effect: doomedName, remaining: parade.numProperties };
    }
    if (action === "rename") {
        var renamed = dshEffectAt(layer, spec.effect);
        renamed.name = String(spec.name || renamed.name);
        return { action: "rename", layer: layer.name, effect: renamed.name, matchName: renamed.matchName };
    }
    if (action === "reorder") {
        var moved = dshEffectAt(layer, spec.effect);
        var toIndex = Math.max(1, Math.min(parade.numProperties, Math.floor(Number(spec.index))));
        moved.moveTo(toIndex);
        return { action: "reorder", layer: layer.name, effect: moved.name, index: toIndex };
    }
    if (action === "copy") {
        var source = dshEffectAt(layer, spec.effect);
        var targetLayer = spec.targetLayer ? dshFindLayer(comp, spec.targetLayer) : layer;
        var created = targetLayer.property("ADBE Effect Parade").addProperty(source.matchName);
        created.name = String(spec.name || source.name);
        var copied = [];
        var skipped = [];
        for (var p = 1; p <= source.numProperties; p++) {
            var sourceParam = source.property(p);
            try {
                if (sourceParam.propertyType !== PropertyType.PROPERTY) {
                    skipped.push(sourceParam.name);
                    continue;
                }
                var targetParam = created.property(p);
                targetParam.setValue(sourceParam.value);
                copied.push(sourceParam.name);
            } catch (copyError) {
                skipped.push(sourceParam.name);
            }
        }
        return {
            action: "copy",
            from: layer.name,
            to: targetLayer.name,
            effect: created.name,
            matchName: created.matchName,
            copied: copied,
            skipped: skipped
        };
    }
    throw new Error("unknown effect action: " + action);
}

function dshCompOps(spec) {
    var comp = dshFindComp(spec.comp);
    var applied = [];
    var failed = {};
    function trySet(label, fn) {
        try {
            fn();
            applied.push(label);
        } catch (error) {
            failed[label] = error.message;
        }
    }
    if (spec.motionBlur !== undefined) {
        trySet("motionBlur", function () { comp.motionBlur = spec.motionBlur === true; });
    }
    if (spec.motionBlurSamples !== undefined) {
        trySet("motionBlurSamples", function () { comp.motionBlurSamplesPerFrame = Number(spec.motionBlurSamples); });
    }
    if (spec.motionBlurAdaptiveLimit !== undefined) {
        trySet("motionBlurAdaptiveLimit", function () { comp.motionBlurAdaptiveSampleLimit = Number(spec.motionBlurAdaptiveLimit); });
    }
    if (spec.shutterAngle !== undefined) {
        trySet("shutterAngle", function () { comp.shutterAngle = Number(spec.shutterAngle); });
    }
    if (spec.shutterPhase !== undefined) {
        trySet("shutterPhase", function () { comp.shutterPhase = Number(spec.shutterPhase); });
    }
    if (spec.bgColor) {
        trySet("bgColor", function () { comp.bgColor = dshResolveColor(spec.bgColor, comp.bgColor); });
    }
    if (spec.pixelAspect !== undefined) {
        trySet("pixelAspect", function () { comp.pixelAspect = Number(spec.pixelAspect); });
    }
    var hasFailed = false;
    for (var key in failed) {
        if (failed.hasOwnProperty(key)) {
            hasFailed = true;
        }
    }
    if (applied.length === 0 && !hasFailed) {
        throw new Error("compops needs at least one of motionBlur, motionBlurSamples, shutterAngle, shutterPhase, bgColor, pixelAspect");
    }
    return {
        comp: comp.name,
        applied: applied,
        failed: failed,
        state: {
            motionBlur: comp.motionBlur,
            motionBlurSamplesPerFrame: comp.motionBlurSamplesPerFrame,
            motionBlurAdaptiveSampleLimit: comp.motionBlurAdaptiveSampleLimit,
            shutterAngle: comp.shutterAngle,
            shutterPhase: comp.shutterPhase,
            bgColor: comp.bgColor,
            pixelAspect: comp.pixelAspect
        }
    };
}

/* Essential Graphics: only the paths verified on AE 26.5x89. Export is kept
 * because it is the documented API, but it returns false on this build even
 * with controllers, so callers get a clear note instead of a silent no-op. */
function dshMogrt(spec) {
    var comp = dshFindComp(spec.comp);
    var action = spec.action || "controllers";
    if (action === "controllers") {
        var count = comp.motionGraphicsTemplateControllerCount;
        var names = [];
        for (var i = 1; i <= count; i++) {
            var name = "";
            try {
                name = String(comp.getMotionGraphicsTemplateControllerName(i));
            } catch (ignoredName) {
                name = "";
            }
            names.push(name);
        }
        return {
            action: "controllers",
            comp: comp.name,
            count: count,
            names: names,
            templateName: comp.motionGraphicsTemplateName
        };
    }
    if (action === "add") {
        var layer = dshFindLayer(comp, spec.layer);
        var prop = dshFindProperty(layer, spec.property);
        if (!prop.canAddToMotionGraphicsTemplate(comp)) {
            throw new Error(
                "property cannot be added to the Essential Graphics panel: " + spec.property +
                " (not every property is template-safe; try a transform, effect or text value)"
            );
        }
        var added = prop.addToMotionGraphicsTemplateAs(comp, String(spec.name || prop.name));
        return {
            action: "add",
            comp: comp.name,
            layer: layer.name,
            property: prop.name,
            added: added === true,
            count: comp.motionGraphicsTemplateControllerCount
        };
    }
    if (action === "export") {
        if (!spec.path) {
            throw new Error("export needs a path ending in .mogrt");
        }
        if (comp.motionGraphicsTemplateControllerCount === 0) {
            throw new Error(
                "AE refuses to export a Motion Graphics template without at least one property controller: " +
                "add one with ae_mogrt action=add, or from the Essential Graphics panel"
            );
        }
        var file = new File(spec.path);
        var folder = file.parent;
        if (folder && !folder.exists) {
            folder.create();
        }
        var exported = comp.exportAsMotionGraphicsTemplate(file);
        return {
            action: "export",
            comp: comp.name,
            exported: exported === true,
            path: spec.path,
            exists: file.exists,
            bytes: file.exists ? file.length : 0,
            note: exported === true
                ? "template written"
                : "AE returned false; on this build finish the export from Window > Essential Graphics"
        };
    }
    throw new Error("unknown mogrt action: " + action);
}

/* --------------------------------------------------- text style / checkpoints */

function dshTextStyle(spec) {
    var comp = dshFindComp(spec.comp);
    var layer = dshFindLayer(comp, spec.layer);
    if (!(layer instanceof TextLayer)) {
        throw new Error("textstyle needs a text layer: " + layer.name);
    }
    var docProp = layer.property("ADBE Text Properties").property("ADBE Text Document");
    var doc = docProp.value;
    var applied = [];
    if (spec.text !== undefined) {
        doc.text = String(spec.text);
        applied.push("text");
    }
    if (spec.font) {
        dshAssertFont(String(spec.font));
        doc.font = String(spec.font);
        applied.push("font");
    }
    if (spec.size !== undefined) {
        doc.fontSize = Number(spec.size);
        applied.push("size");
    }
    if (spec.color) {
        doc.fillColor = dshResolveColor(spec.color, [1, 1, 1]);
        doc.applyFill = true;
        applied.push("color");
    }
    if (spec.strokeColor) {
        doc.strokeColor = dshResolveColor(spec.strokeColor, [0, 0, 0]);
        doc.applyStroke = true;
        applied.push("strokeColor");
    }
    if (spec.strokeWidth !== undefined) {
        doc.strokeWidth = Number(spec.strokeWidth);
        doc.applyStroke = true;
        applied.push("strokeWidth");
    }
    if (spec.tracking !== undefined) {
        doc.tracking = Number(spec.tracking);
        applied.push("tracking");
    }
    if (spec.leading !== undefined) {
        doc.leading = Number(spec.leading);
        applied.push("leading");
    }
    if (spec.baselineShift !== undefined) {
        doc.baselineShift = Number(spec.baselineShift);
        applied.push("baselineShift");
    }
    if (spec.fauxBold !== undefined) {
        doc.fauxBold = spec.fauxBold === true;
        applied.push("fauxBold");
    }
    if (spec.fauxItalic !== undefined) {
        doc.fauxItalic = spec.fauxItalic === true;
        applied.push("fauxItalic");
    }
    if (spec.justification !== undefined) {
        var justification = spec.justification;
        if (justification === "center") {
            justification = ParagraphJustification.CENTER_JUSTIFY;
        } else if (justification === "right") {
            justification = ParagraphJustification.RIGHT_JUSTIFY;
        } else if (justification === "left") {
            justification = ParagraphJustification.LEFT_JUSTIFY;
        } else if (justification === "full") {
            justification = ParagraphJustification.FULL_JUSTIFY_LASTLINE;
        }
        doc.justification = justification;
        applied.push("justification");
    }
    if (applied.length === 0) {
        throw new Error("textstyle needs at least one of text, font, size, color, strokeColor, strokeWidth, tracking, leading, justification, baselineShift, fauxBold, fauxItalic");
    }
    docProp.setValue(doc);
    return {
        layer: layer.name,
        applied: applied,
        state: {
            text: String(doc.text).substring(0, 80),
            font: String(doc.font),
            size: doc.fontSize,
            tracking: doc.tracking,
            leading: doc.leading
        }
    };
}

/* Checkpoints are plain .aep copies managed by the host; AE only saves/opens. */
function dshCheckpoint(spec) {
    var action = spec.action || "save";
    if (action === "save") {
        if (spec.copyOnly === true) {
            /* The project already has a file: save in place, the host copies it. */
            if (!app.project.file) {
                throw new Error("copyOnly needs a project that was already saved");
            }
            app.project.save();
            return { action: "save", mode: "copy", source: app.project.file.fsName, modified: app.project.modified === true };
        }
        if (!spec.path) {
            throw new Error("checkpoint save needs a path");
        }
        var target = new File(spec.path);
        var folder = target.parent;
        if (folder && !folder.exists) {
            folder.create();
        }
        if (target.exists) {
            target.remove();
        }
        app.project.save(target);
        return {
            action: "save",
            mode: "saveAs",
            path: target.fsName,
            exists: target.exists,
            bytes: target.exists ? target.length : 0
        };
    }
    if (action === "restore") {
        if (!spec.path) {
            throw new Error("checkpoint restore needs a path");
        }
        var source = new File(spec.path);
        if (!source.exists) {
            throw new Error("checkpoint not found: " + spec.path);
        }
        try {
            app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES);
        } catch (ignoredClose) {
            /* a never-saved project still has to be dropped, not saved */
        }
        app.open(source);
        var compCount = 0;
        for (var i = 1; i <= app.project.numItems; i++) {
            if (app.project.item(i) instanceof CompItem) {
                compCount++;
            }
        }
        return { action: "restore", path: source.fsName, comps: compCount, modified: app.project.modified === true };
    }
    throw new Error("unknown checkpoint action: " + action);
}

/* ------------------------------------------------------------ dispatcher */

function dshHandle(command) {
    var started = dshNow();
    var result = {
        id: command.id,
        ok: false,
        data: null,
        error: null,
        ms: 0,
        op: command.op
    };
    var op = command.op;
    try {
        if (op === "ping") {
            result.data = { pong: true, version: app.version, build: app.buildName, lang: app.isoLanguage };
        } else if (op === "status") {
            result.data = dshStatus();
        } else if (op === "inspect") {
            result.data = dshInspect(command.payload);
        } else if (op === "apply") {
            result.data = dshApply(command.payload || {});
        } else if (op === "dryrun") {
            result.data = dshDryRun(command.payload || {});
        } else if (op === "subtitles") {
            result.data = dshSubtitles(command.payload || {});
        } else if (op === "reformat") {
            result.data = dshReformat(command.payload || {});
        } else if (op === "eval") {
            result.data = dshEvalCode(command.payload || {});
        } else if (op === "save") {
            result.data = dshSaveProject(command.payload || {});
        } else if (op === "open") {
            result.data = dshOpenProject(command.payload || {});
        } else if (op === "preview") {
            result.data = dshPreviewFrame(command.payload || {});
        } else if (op === "assets") {
            result.data = dshAssets();
        } else if (op === "preflight") {
            result.data = dshPreflight();
        } else if (op === "import") {
            result.data = dshImportAsset(command.payload || {});
        } else if (op === "fonts") {
            result.data = dshFonts(command.payload || {});
        } else if (op === "probe") {
            result.data = dshProbeMedia(command.payload || {});
        } else if (op === "textcheck") {
            result.data = dshTextCheck(command.payload || {});
        } else if (op === "transition") {
            result.data = dshTransition(command.payload || {});
        } else if (op === "parallax") {
            result.data = dshParallax(command.payload || {});
        } else if (op === "grade") {
            result.data = dshGrade(command.payload || {});
        } else if (op === "duck") {
            result.data = dshDuck(command.payload || {});
        } else if (op === "effects") {
            result.data = dshEffects(command.payload || {});
        } else if (op === "preset") {
            result.data = dshApplyPreset(command.payload || {});
        } else if (op === "textbox") {
            result.data = dshTextBox(command.payload || {});
        } else if (op === "trim") {
            result.data = dshTrimPaths(command.payload || {});
        } else if (op === "speedramp") {
            result.data = dshSpeedRamp(command.payload || {});
        } else if (op === "organize") {
            result.data = dshOrganize(command.payload || {});
        } else if (op === "explode") {
            result.data = dshExplode(command.payload || {});
        } else if (op === "maskpath") {
            result.data = dshMaskPath(command.payload || {});
        } else if (op === "keyops") {
            result.data = dshKeyOps(command.payload || {});
        } else if (op === "exprcheck") {
            result.data = dshExpressionCheck(command.payload || {});
        } else if (op === "compcheck") {
            result.data = dshCompCheck(command.payload || {});
        } else if (op === "3d") {
            result.data = dsh3d(command.payload || {});
        } else if (op === "textanim") {
            result.data = dshTextAnimator(command.payload || {});
        } else if (op === "path") {
            result.data = dshPath(command.payload || {});
        } else if (op === "shapeop") {
            result.data = dshShapeOperator(command.payload || {});
        } else if (op === "rq") {
            result.data = dshRenderQueue(command.payload || {});
        } else if (op === "audiowav") {
            result.data = dshAudioWav(command.payload || {});
        } else if (op === "layermap") {
            result.data = dshLayerMap(command.payload || {});
        } else if (op === "footageops") {
            result.data = dshFootageOps(command.payload || {});
        } else if (op === "projectops") {
            result.data = dshProjectOps(command.payload || {});
        } else if (op === "time") {
            result.data = dshTime(command.payload || {});
        } else if (op === "markers") {
            result.data = dshMarkers(command.payload || {});
        } else if (op === "layerops") {
            result.data = dshLayerOps(command.payload || {});
        } else if (op === "effectops") {
            result.data = dshEffectOps(command.payload || {});
        } else if (op === "compops") {
            result.data = dshCompOps(command.payload || {});
        } else if (op === "mogrt") {
            result.data = dshMogrt(command.payload || {});
        } else if (op === "textstyle") {
            result.data = dshTextStyle(command.payload || {});
        } else if (op === "checkpoint") {
            result.data = dshCheckpoint(command.payload || {});
        } else if (op === "verify") {
            result.data = dshVerify(command.payload || {});
        } else if (op === "contact") {
            result.data = dshContactSheet(command.payload || {});
        } else if (op === "templates") {
            result.data = dshTemplates(command.payload || {});
        } else if (op === "undo") {
            result.data = dshUndo(command.payload);
        } else if (op === "quit") {
            /* Alerts from the quit path would block AE forever with no UI
             * response for a script; suppress them for this call. */
            try {
                app.beginSuppressDialogs();
            } catch (ignoredSuppress) {
            }
            var quitSavedPath = app.project.file ? app.project.file.fsName : null;
            if (command.payload && command.payload.save === true && app.project.file) {
                app.project.save(app.project.file);
            } else {
                /* Always discard the project before quitting, modified or not:
                 * app.quit() with an open project raises a "save changes?" prompt
                 * that ignores beginSuppressDialogs and blocks the poller. */
                try {
                    app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES);
                } catch (ignoredClose) {
                    try {
                        app.newProject();
                    } catch (ignoredNewProject) {
                    }
                }
            }
            result.data = { quitting: true, saved: quitSavedPath, modified: app.project.modified === true };
        } else {
            throw new Error("unknown op: " + op);
        }
        var readOnlyOps = "|ping|status|inspect|dryrun|assets|preflight|fonts|effects|textcheck|verify|exprcheck|compcheck|";
        if (readOnlyOps.indexOf("|" + op + "|") < 0) {
            DSH_DIRTY = true;
        }
        if (op === "save" || op === "open") {
            DSH_DIRTY = false;
        }
        result.ok = true;
    } catch (error) {
        result.ok = false;
        result.error = {
            message: error.toString(),
            line: error.line || null,
            name: error.name || null
        };
        dshLog("op " + op + " failed: " + error.toString() + " line " + (error.line || "?"));
    }
    result.ms = dshNow() - started;
    try {
        dshWriteJson(DSH_BRIDGE_DIR + "/outbox/res-" + command.id + ".json", result);
    } catch (writeError) {
        dshLog("cannot write result for " + command.id + ": " + writeError.toString());
    }
    if (op === "quit") {
        try {
            app.quit();
        } catch (ignored) {
        }
        /* If AE refused to exit we are still running: restore alerts so the next
         * interaction is not silently swallowed. */
        try {
            app.endSuppressDialogs();
        } catch (ignoredUnsuppress) {
        }
    }
}

function dshStatus() {
    var project = app.project;
    var active = null;
    try {
        active = project.activeItem;
    } catch (ignored) {
        active = null;
    }
    return {
        version: app.version,
        build: app.buildName,
        lang: app.isoLanguage,
        os: $.os,
        project: {
            name: project.name,
            file: project.file ? project.file.fsName : null,
            modified: DSH_DIRTY === true,
            items: project.numItems,
            active: active ? { name: active.name, type: active.typeName } : null,
            comps: dshCompList(60)
        },
        renderQueue: project.renderQueue.numItems,
        memory: null,
        capabilities: {
            importAsType: typeof ImportAsType !== "undefined",
            keyframeEase: typeof KeyframeEase !== "undefined",
            textDocument: true,
            essentialGraphics: (function () {
                try {
                    var active = app.project.activeItem;
                    if (!active || !(active instanceof CompItem)) {
                        return null;
                    }
                    return typeof active.exportAsMotionGraphicsTemplate === "function" &&
                        typeof active.motionGraphicsTemplateControllerCount === "number";
                } catch (ignoredEg) {
                    return null;
                }
            })()
        }
    };
}

/* ---------------------------------------------------------------- polling */

function dshPoll() {
    var op = "?";
    try {
        /* A newer injection supersedes this poller: stay inert instead of
         * racing it over the same inbox. */
        var generationText = dshReadText(DSH_BRIDGE_DIR + "/generation.txt");
        if (generationText !== null && dshTrim(generationText) !== DSH_GENERATION) {
            return;
        }
        dshHeartbeat(false);
        var inbox = new Folder(DSH_BRIDGE_DIR + "/inbox");
        if (!inbox.exists) {
            return;
        }
        var files = inbox.getFiles("cmd-*.json");
        if (!files || files.length === 0) {
            return;
        }
        var list = [];
        for (var i = 0; i < files.length; i++) {
            list.push(files[i]);
        }
        list.sort(function (a, b) {
            return a.name < b.name ? -1 : (a.name > b.name ? 1 : 0);
        });
        var file = list[0];
        var text = dshReadText(file.fsName);
        try {
            file.remove();
        } catch (ignored) {
        }
        if (!text) {
            return;
        }
        var command = dshParse(text);
        if (!command || !command.id) {
            dshLog("bad command file: " + file.name);
            var badId = String(file.name).replace(/^cmd-/i, "").replace(/\.json$/i, "");
            if (badId !== "") {
                try {
                    dshWriteJson(DSH_BRIDGE_DIR + "/outbox/res-" + badId + ".json", {
                        ok: false,
                        error: { message: "command JSON could not be parsed (malformed or contains U+2028/U+2029)" }
                    });
                } catch (ignoredBadResult) {
                }
            }
            return;
        }
        op = command.op;
        dshHandle(command);
    } catch (error) {
        dshLog("poll failure (" + op + "): " + error.toString() + " line " + (error.line || "?"));
    }
}

function dshStart() {
    /* Explicit: a cold `-r` launch must keep AE open after the script ends. */
    app.exitAfterLaunchAndEval = false;
    dshWriteReady();
    dshHeartbeat(true);
    dshLog("bootstrap started: session=" + dshSessionId() + " version=" + app.version);
    $.global.DSH_AE_POLL = dshPoll;
    app.scheduleTask("$.global.DSH_AE_POLL()", DSH_POLL_MS, true);
}

/* One poller per bridge directory. A newer generation supersedes an older
 * poller (it goes inert on the next tick); a different workspace installs its
 * own poller, so the same AE can serve several bridge folders. */
$.global.DSH_AE_BRIDGES = $.global.DSH_AE_BRIDGES || {};
if ($.global.DSH_AE_BRIDGES[DSH_BRIDGE_DIR] === DSH_GENERATION) {
    dshLog("same generation; re-attached session " + dshSessionId());
    dshWriteReady();
    dshHeartbeat(true);
} else {
    $.global.DSH_AE_BRIDGES[DSH_BRIDGE_DIR] = DSH_GENERATION;
    dshStart();
}
