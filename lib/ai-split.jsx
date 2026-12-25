/* ============================================================================
 * dsh-ae-studio — Illustrator object splitter (ES3; runs INSIDE Illustrator)
 * ----------------------------------------------------------------------------
 * AE's layered .ai import only guarantees one layer per Illustrator TOP-LEVEL
 * layer. Artwork drawn inside a single layer (or a single group) therefore
 * arrives in AE as one flat picture and cannot be animated part by part.
 *
 * This script opens the artwork, promotes every top-level object to its own
 * top-level layer (preserving stacking order), optionally converts live text
 * to outlines, and saves a SIDE COPY — the original file is never written.
 *
 * Host contract: the generated file replaces @@CFG@@ with a JS object literal
 * and @@RESULT@@ with a result path. Nothing here uses JSON (ES3 has none).
 * ========================================================================== */

var DSH_CFG = @@CFG@@;
var DSH_RESULT = @@RESULT@@;

function dshLine(file, text) {
    file.writeln(String(text));
}

function dshWriteResult(value) {
    var file = new File(DSH_RESULT);
    file.encoding = "UTF-8";
    if (!file.open("w")) {
        return;
    }
    dshLine(file, "ok=" + (value.ok === true ? "true" : "false"));
    dshLine(file, "error=" + String(value.error || ""));
    dshLine(file, "units=" + Number(value.units || 0));
    dshLine(file, "layersBefore=" + Number(value.layersBefore || 0));
    dshLine(file, "layersAfter=" + Number(value.layersAfter || 0));
    dshLine(file, "textOutlined=" + Number(value.textOutlined || 0));
    dshLine(file, "textFound=" + Number(value.textFound || 0));
    dshLine(file, "warnings=" + (value.warnings || []).join("\u0001"));
    dshLine(file, "names=" + (value.names || []).join("\u0001"));
    dshLine(file, "boxes=" + (value.boxes || []).join("\u0001"));
    dshLine(file, "types=" + (value.types || []).join("\u0001"));
    dshLine(file, "artboard=" + (value.artboard ? value.artboard.width + "," + value.artboard.height : ""));
    dshLine(file, "ms=" + Number(value.ms || 0));
    file.close();
}

/* Every page item under `container`, descending only as far as `depth` says:
 * depth 1 keeps groups whole, depth 2 opens one group level, and a negative
 * depth means "all the way down to leaves" (one layer per drawn path). */
function dshCollect(container, level, depth, out) {
    var items = container.pageItems;
    for (var i = 0; i < items.length; i++) {
        var item = items[i];
        var isGroup = false;
        try {
            isGroup = item.typename === "GroupItem";
        } catch (ignoredTypename) {
            isGroup = false;
        }
        if (isGroup && (depth < 0 || level < depth)) {
            dshCollect(item, level + 1, depth, out);
        } else {
            out.push(item);
        }
    }
}

/* Every text frame in the document, however deep it sits. Text outlining must
 * not depend on the promotion depth: a title nested three groups down is still
 * a font risk on the machine that opens the copy. */
function dshCollectText(container, out) {
    var items = container.pageItems;
    for (var i = 0; i < items.length; i++) {
        var item = items[i];
        var kind = "";
        try {
            kind = item.typename;
        } catch (ignoredKind) {
            kind = "";
        }
        if (kind === "TextFrame") {
            out.push(item);
        } else if (kind === "GroupItem") {
            dshCollectText(item, out);
        }
    }
}

function dshNum(value, digits) {
    var n = Number(value);
    if (!isFinite(n)) { return 0; }
    if (n === 0) { return 0; }
    var factor = Math.pow(10, digits || 3);
    return Math.round(n * factor) / factor;
}

function dshObjectName(item, index) {
    var name = "";
    try {
        name = String(item.name || "");
    } catch (ignoredName) {
        name = "";
    }
    name = name.replace(/^\s+|\s+$/g, "");
    if (name === "") {
        name = "Object " + String(index + 1);
    }
    if (name.length > 60) {
        name = name.substring(0, 60);
    }
    return name;
}

function dshSplit() {
    var started = new Date().getTime();
    var result = {
        ok: false,
        error: "",
        units: 0,
        layersBefore: 0,
        layersAfter: 0,
        textOutlined: 0,
        textFound: 0,
        warnings: [],
        names: [],
        boxes: [],
        types: [],
        artboard: null,
        ms: 0
    };
    var doc = null;
    try {
        app.userInteractionLevel = UserInteractionLevel.DONTDISPLAYALERTS;
        var inputFile = new File(DSH_CFG.input);
        if (!inputFile.exists) {
            throw new Error("input not found: " + DSH_CFG.input);
        }
        doc = app.open(inputFile);
        if (!doc) {
            throw new Error("Illustrator could not open " + DSH_CFG.input +
                " (it may be open in another window or locked)");
        }
        result.layersBefore = doc.layers.length;

        /* Outline first, over the whole document: by the time objects are
         * promoted, text may still be buried inside untouched groups. */
        var textFound = 0;
        if (DSH_CFG.outlineText === true) {
            var textFrames = [];
            for (var t = 0; t < doc.layers.length; t++) {
                dshCollectText(doc.layers[t], textFrames);
            }
            textFound = textFrames.length;
            for (var tf = 0; tf < textFrames.length; tf++) {
                try {
                    if (textFrames[tf].createOutline()) {
                        result.textOutlined++;
                    }
                } catch (ignoredOutline) {
                    /* a text frame that cannot be outlined keeps its fonts */
                }
            }
            result.textFound = textFound;
        }

        /* Snapshot first: moving items while iterating live collections skips
         * every other object. */
        var depth = Number(DSH_CFG.depth);
        if (!isFinite(depth) || depth === 0) {
            depth = 1;
        }
        var units = [];
        for (var l = 0; l < doc.layers.length; l++) {
            dshCollect(doc.layers[l], 1, depth, units);
        }
        if (units.length === 0) {
            throw new Error("no page items found in " + DSH_CFG.input + " (empty artwork?)");
        }
        if (DSH_CFG.outlineText === true && textFound === 0) {
            result.warnings.push("outline_text was requested but the artwork has no text frames");
        }
        if (DSH_CFG.outlineText === true && result.textOutlined < textFound) {
            result.warnings.push(result.textOutlined + " of " + textFound +
                " text frames could not be outlined and still depend on fonts");
        }
        var maxUnits = Number(DSH_CFG.maxUnits) || 200;
        if (units.length > maxUnits) {
            throw new Error("too many objects: " + units.length + " > " + maxUnits +
                ". Lower depth (1 keeps groups whole) or raise max_layers.");
        }
        var renames = DSH_CFG.names;
        if (renames && renames.length > 0 && renames.length !== units.length) {
            result.warnings.push("names has " + renames.length + " entries but the split produced " +
                units.length + " objects; unmatched objects keep their Illustrator name");
        }

        /* Artboard rect, in the same AI coordinate system as geometricBounds.
         * AE imports the artboard as the comp, so bounds relative to it are
         * directly comparable with AE layer positions. */
        var artboard = doc.artboards[0].artboardRect;
        var abLeft = Math.min(artboard[0], artboard[2]);
        var abTop = Math.max(artboard[1], artboard[3]);
        result.artboard = {
            width: dshNum(Math.abs(artboard[2] - artboard[0])),
            height: dshNum(Math.abs(artboard[3] - artboard[1]))
        };

        /* Bottom-to-top, each new layer lands on top: the last object promoted
         * therefore ends up topmost, which matches the original stacking. */
        var used = {};
        var names = [];
        var boxes = [];
        var types = [];
        var override = DSH_CFG.names;
        for (var v = units.length - 1; v >= 0; v--) {
            var unit = units[v];
            var base = dshObjectName(unit, v);
            if (override && override[v] && String(override[v]).replace(/^\s+|\s+$/g, "") !== "") {
                base = String(override[v]).substring(0, 60);
            }
            var unique = base;
            var suffix = 2;
            while (used[unique.toUpperCase()] === true) {
                unique = base + " " + suffix;
                suffix++;
            }
            used[unique.toUpperCase()] = true;
            /* Bounds are recorded before the move: they are the only way an
             * agent can tell which promoted layer is which object. Illustrator
             * reports them y-up, so they are flipped into AE's y-down frame. */
            try {
                var bounds = unit.geometricBounds;
                boxes[v] = [
                    dshNum(bounds[0] - abLeft),
                    dshNum(abTop - bounds[1]),
                    dshNum(Math.abs(bounds[2] - bounds[0])),
                    dshNum(Math.abs(bounds[1] - bounds[3]))
                ];
            } catch (ignoredBounds) {
                boxes[v] = null;
            }
            try {
                types[v] = String(unit.typename);
            } catch (ignoredType) {
                types[v] = "";
            }
            var layer = doc.layers.add();
            layer.name = unique;
            unit.move(layer, ElementPlacement.INSIDE);
            names.unshift(unique);
        }

        /* Promotion leaves the groups it opened empty inside their original
         * layer. Illustrator only prunes them on save, which would keep the
         * original layer alive — and AE would import it as a blank layer.
         * Drop them here so the old layers can be dropped below. */
        function dshPruneEmptyGroups(container) {
            for (var g = container.pageItems.length - 1; g >= 0; g--) {
                var probe = container.pageItems[g];
                var isGroup = false;
                try {
                    isGroup = probe.typename === "GroupItem";
                } catch (ignoredProbe) {
                    isGroup = false;
                }
                if (!isGroup) {
                    continue;
                }
                dshPruneEmptyGroups(probe);
                if (probe.pageItems.length === 0) {
                    probe.remove();
                }
            }
        }

        /* Original layers are empty now; drop them so AE's import produces
         * exactly one layer per object. */
        for (var r = doc.layers.length - 1; r >= 0; r--) {
            var candidate = doc.layers[r];
            dshPruneEmptyGroups(candidate);
            if (candidate.pageItems.length === 0 && candidate.layers.length === 0 && doc.layers.length > 1) {
                candidate.remove();
            }
        }

        var outputFile = new File(DSH_CFG.output);
        var outputFolder = outputFile.parent;
        if (outputFolder && !outputFolder.exists) {
            outputFolder.create();
        }
        try {
            doc.saveAs(outputFile);
        } catch (firstSaveError) {
            /* Older/odd installs need explicit options; PDF-compatible keeps the
             * file openable by AE's importer. */
            var options = new IllustratorSaveOptions();
            options.pdfCompatible = true;
            doc.saveAs(outputFile, options);
        }

        result.units = units.length;
        result.layersAfter = doc.layers.length;
        result.names = names;
        var boxText = [];
        var typeText = [];
        for (var bb = 0; bb < boxes.length; bb++) {
            var box = boxes[bb];
            boxText.push(box === null ? "" : [box[0], box[1], box[2], box[3]].join(","));
            typeText.push(types[bb] || "");
        }
        result.boxes = boxText;
        result.types = typeText;
        result.ok = true;
    } catch (error) {
        result.ok = false;
        result.error = error.toString() + (error.line ? " line " + error.line : "");
    }
    result.ms = new Date().getTime() - started;
    try {
        if (doc) {
            doc.close(SaveOptions.DONOTSAVECHANGES);
        }
    } catch (ignoredClose) {
    }
    dshWriteResult(result);
    return "ok";
}

dshSplit();
