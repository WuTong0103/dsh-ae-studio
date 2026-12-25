/*
 * dsh-ae-studio test fixture generator — original preset authored for this project (MIT).
 *
 * Run inside Adobe After Effects 2026 via File > Scripts > Run Script File…
 * It builds a throw-away 640x360 comp, animates one solid (opacity 0 -> 100 in
 * 0.6s, position slides in by 40px), and saves the layer's animation as
 * fade-in.ffx with Layer.savePreset() (an undocumented but present ExtendScript
 * method in AE 26.5x89). No Adobe stock preset or third-party preset is used.
 *
 * The comp is left unsaved; discard it afterwards.
 */
(function () {
    var target = new File(new File($.fileName).parent.fsName + '/fade-in.ffx');
    if (target.exists) target.remove();

    var comp = app.project.items.addComp('PresetFixtureBuilder', 640, 360, 1, 2, 25);
    var layer = comp.layers.addSolid([1, 1, 1], 'FadeInSource', 640, 360, 1);
    var group = layer.property('ADBE Transform Group');

    var opacity = group.property('ADBE Opacity');
    opacity.setValueAtTime(0, 0);
    opacity.setValueAtTime(0.6, 100);

    var position = group.property('ADBE Position');
    var atRest = position.value;
    position.setValueAtTime(0, [atRest[0] - 40, atRest[1]]);
    position.setValueAtTime(0.6, [atRest[0], atRest[1]]);

    layer.savePreset(target);
    if (!target.exists || target.length === 0) throw new Error('preset was not written: ' + target.fsName);
    return 'wrote ' + target.fsName + ' (' + target.length + ' bytes)';
})();
