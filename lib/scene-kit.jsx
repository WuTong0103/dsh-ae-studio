/* ============================================================================
 * dsh-ae-studio — scene kit (ES3, runs INSIDE After Effects)
 * ----------------------------------------------------------------------------
 * Load it from a run_jsx call with { kit: true }:
 *
 *   ae_run_jsx { "kit": true, "code": "var c = kitEnsureComp('Main'); ..." }
 *
 * The helpers cover the boilerplate every MG build repeats: finding/creating
 * comps and bins, solids and text, keyframes with easing, staggering layers,
 * parenting, fitting a layer to the frame, precomposing and mask rectangles.
 * They never guess property names through JSON — everything is ES3.
 * ========================================================================== */

function kitFindItem(name) {
    for (var i = 1; i <= app.project.numItems; i++) {
        if (app.project.item(i).name === name) {
            return app.project.item(i);
        }
    }
    return null;
}

function kitFindComp(name) {
    var item = kitFindItem(name);
    return item instanceof CompItem ? item : null;
}

function kitEnsureComp(name, width, height, duration, fps, bg) {
    var comp = kitFindComp(name);
    if (comp !== null) {
        return comp;
    }
    comp = app.project.items.addComp(name, width || 1920, height || 1080, 1, duration || 10, fps || 25);
    if (bg) {
        comp.bgColor = bg;
    }
    return comp;
}

function kitBin(name) {
    for (var i = 1; i <= app.project.numItems; i++) {
        var item = app.project.item(i);
        if (item instanceof FolderItem && item.name === name) {
            return item;
        }
    }
    return app.project.items.addFolder(name);
}

function kitMove(item, binName) {
    if (item === null) {
        return null;
    }
    var target = kitBin(binName);
    if (item.parentFolder !== target) {
        item.parentFolder = target;
    }
    return item;
}

function kitLayer(comp, name) {
    for (var i = 1; i <= comp.numLayers; i++) {
        if (comp.layer(i).name === name) {
            return comp.layer(i);
        }
    }
    return null;
}

function kitSolid(comp, name, width, height, color) {
    var solid = comp.layers.addSolid(color || [0, 0, 0], name, width || comp.width, height || comp.height, 1);
    solid.name = name;
    return solid;
}

function kitText(comp, name, text, opts) {
    opts = opts || {};
    var layer = comp.layers.addText(text);
    layer.name = name;
    var source = layer.property("ADBE Text Properties").property("ADBE Text Document");
    var doc = source.value;
    doc.text = text;
    if (opts.font) { doc.font = opts.font; }
    if (opts.size) { doc.fontSize = Number(opts.size); }
    if (opts.color) { doc.fillColor = opts.color; }
    if (opts.tracking !== undefined) { doc.tracking = Number(opts.tracking); }
    if (opts.justify !== undefined) { doc.justification = opts.justify; }
    source.setValue(doc);
    if (opts.x !== undefined || opts.y !== undefined) {
        layer.property("ADBE Transform Group").property("ADBE Position").setValue([
            opts.x === undefined ? comp.width / 2 : Number(opts.x),
            opts.y === undefined ? comp.height / 2 : Number(opts.y)
        ]);
    }
    return layer;
}

/* Property path: "ADBE Transform Group/ADBE Position" or display names. */
function kitProp(layer, path) {
    var parts = String(path).split("/");
    var group = layer;
    for (var i = 0; i < parts.length; i++) {
        group = group.property(parts[i]);
        if (group === null) {
            throw new Error("property not found: " + path + " (at " + parts[i] + ")");
        }
    }
    return group;
}

var KIT_EASE_PRESETS = {
    soft: { speed: 0, influence: 20 },  /* 慢起慢收，适合大块背景 */
    ease: { speed: 0, influence: 33 },  /* 标准缓动 */
    snap: { speed: 0, influence: 60 },  /* 快起快收，适合图标/强调 */
    hold: { speed: 0, influence: 1 }    /* 近线性，适合机械/齿轮 */
};

function kitEase(prop, ease) {
    var spec = ease;
    if (typeof ease === "string") {
        spec = KIT_EASE_PRESETS[ease] || KIT_EASE_PRESETS.ease;
    }
    var speed = spec && spec.speed !== undefined ? Number(spec.speed) : 0;
    var influence = spec && spec.influence !== undefined ? Number(spec.influence) : 33;
    var easeObj = new KeyframeEase(speed, influence);
    for (var k = 1; k <= prop.numKeys; k++) {
        try {
            prop.setTemporalEaseAtKey(k, [easeObj], [easeObj]);
        } catch (singleDimension) {
            try {
                prop.setTemporalEaseAtKey(k, [easeObj, easeObj], [easeObj, easeObj]);
            } catch (twoDimensions) {
                try {
                    prop.setTemporalEaseAtKey(k, [easeObj, easeObj, easeObj], [easeObj, easeObj, easeObj]);
                } catch (threeDimensions) {
                    /* unsupported dimension: leave the key as-is */
                }
            }
        }
    }
    return prop;
}

/* times: [0, 1]; values: [[x,y], [x,y]] or [0, 100] */
function kitKey(layer, path, times, values, ease) {
    var prop = kitProp(layer, path);
    for (var i = 0; i < times.length; i++) {
        var value = values[Math.min(i, values.length - 1)];
        try {
            prop.setValueAtTime(Number(times[i]), value);
        } catch (scalar) {
            prop.setValueAtTime(Number(times[i]), typeof value === "number" ? value : value[0]);
        }
    }
    if (ease) {
        kitEase(prop, ease === true ? null : ease);
    }
    return prop;
}

/* Stagger the same keyframe pattern across a list of layers. */
function kitStagger(layers, path, start, step, values, ease) {
    var out = [];
    var times = [start, start + (values.length > 1 ? step : step)];
    for (var i = 0; i < layers.length; i++) {
        var times2 = [];
        for (var t = 0; t < values.length; t++) {
            times2.push(start + i * step + t * step);
        }
        out.push(kitKey(layers[i], path, times2, values, ease));
    }
    return out;
}

function kitParent(child, parent) {
    child.parent = parent;
    return child;
}

/* Scale a layer to the comp width (percent of frame) and centre it. */
function kitFit(layer, comp, percent) {
    var scalePercent = (Number(percent || 100) * comp.width) / layer.width;
    layer.property("ADBE Transform Group").property("ADBE Scale").setValue([scalePercent, scalePercent]);
    layer.property("ADBE Transform Group").property("ADBE Position").setValue([comp.width / 2, comp.height / 2]);
    return layer;
}

function kitNest(comp, layerNames, name) {
    var indices = [];
    for (var i = 0; i < layerNames.length; i++) {
        var layer = kitLayer(comp, layerNames[i]);
        if (layer !== null) {
            indices.push(layer.index);
        }
    }
    if (indices.length === 0) {
        throw new Error("kitNest found none of: " + layerNames.join(", "));
    }
    return comp.layers.precompose(indices, name, true);
}

function kitMaskRect(layer, x, y, width, height, feather) {
    var masks = layer.property("ADBE Mask Parade");
    var mask = masks.addProperty("ADBE Mask Atom");
    mask.maskMode = MaskMode.ADD;
    var shape = mask.property("ADBE Mask Shape");
    var verts = [[x, y], [x + width, y], [x + width, y + height], [x, y + height]];
    var path = shape.value;
    path.vertices = verts;
    path.closed = true;
    shape.setValue(path);
    if (feather) {
        mask.property("ADBE Mask Feather").setValue([Number(feather), Number(feather)]);
    }
    return mask;
}

function kitComment(item, text) {
    try {
        item.comment = String(text);
    } catch (ignoredComment) {
    }
    return item;
}

function kitLabel(layer, value) {
    if (layer !== null) {
        layer.label = Number(value);
    }
    return layer;
}

/* Remove comps (and by default their items) whose name starts with prefix. */
function kitCleanup(prefix, includeItems) {
    var removed = 0;
    for (var i = app.project.numItems; i >= 1; i--) {
        var item = app.project.item(i);
        if (String(item.name).indexOf(prefix) !== 0) {
            continue;
        }
        if (item instanceof CompItem) {
            item.remove();
            removed += 1;
        } else if (includeItems === true) {
            item.remove();
            removed += 1;
        }
    }
    return removed;
}
