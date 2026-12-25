// dsh-ae-studio test fixture generator — original artwork authored for this project (MIT).
// Run inside Adobe Illustrator (File > Scripts > Other Script…) or via COM.
// It draws a small 750 x 500 composition made only of simple native shapes and
// saves two top-level layers ("Background" and "Motif") as cny-1.ai.
// No external artwork, fonts, images or third-party assets are used.
(function () {
    var target = (typeof DSH_ARTWORK_OUT !== 'undefined') ? DSH_ARTWORK_OUT : (new File($.fileName).parent.fsName + '/cny-1.ai');
    var W = 750, H = 500;
    var doc = app.documents.add(DocumentColorSpace.RGB, W, H);

    function rgb(r, g, b) { var c = new RGBColor(); c.red = r; c.green = g; c.blue = b; return c; }
    function fill(item, color) { item.filled = true; item.fillColor = color; item.stroked = false; }

    var bg = doc.layers[0]; bg.name = 'Background';
    var paper = bg.pathItems.rectangle(H, 0, W, H);
    fill(paper, rgb(247, 239, 218));

    var motif = doc.layers.add(); motif.name = 'Motif';

    // Sun disc + two rings, grouped as a single design element.
    var sun = motif.groupItems.add(); sun.name = 'Sun';
    var disc = sun.pathItems.ellipse(H - 90, 70, 190, 190); fill(disc, rgb(228, 87, 46));
    var halo = sun.pathItems.ellipse(H - 70, 50, 230, 230); halo.filled = false; halo.stroked = true; halo.strokeColor = rgb(216, 155, 60); halo.strokeWidth = 5;
    var dot1 = sun.pathItems.ellipse(H - 200, 240, 22, 22); fill(dot1, rgb(216, 155, 60));
    var dot2 = sun.pathItems.ellipse(H - 230, 270, 12, 12); fill(dot2, rgb(216, 155, 60));

    // Hills: two simple polygons (independent objects).
    var hillFar = motif.pathItems.add(); hillFar.setEntirePath([[300, H - 500], [520, 170], [750, H - 500]]); fill(hillFar, rgb(63, 114, 155));
    var hillNear = motif.pathItems.add(); hillNear.setEntirePath([[420, H - 500], [620, 70], [750, H - 500]]); fill(hillNear, rgb(38, 84, 108));

    // A small house: roof triangle + wall rectangle + door, grouped.
    var house = motif.groupItems.add(); house.name = 'House';
    var wall = house.pathItems.rectangle(H - 270, 455, 120, 110); fill(wall, rgb(250, 212, 141));
    var roof = house.pathItems.add(); roof.setEntirePath([[440, H - 155], [515, H - 105], [590, H - 155]]); fill(roof, rgb(122, 47, 38));
    var door = house.pathItems.rectangle(H - 270, 500, 30, 62); fill(door, rgb(122, 47, 38));
    var windowHole = house.pathItems.ellipse(H - 238, 545, 22, 22); fill(windowHole, rgb(38, 84, 108));

    // Ribbon bars across the lower-left corner (one object each).
    var bar1 = motif.pathItems.rectangle(64, 42, 190, 16); fill(bar1, rgb(228, 87, 46));
    var bar2 = motif.pathItems.rectangle(40, 42, 130, 10); fill(bar2, rgb(216, 155, 60));

    doc.selection = null;
    var opt = new IllustratorSaveOptions();
    opt.pdfCompatible = true;
    opt.compressed = true;
    doc.saveAs(new File(target), opt);
    doc.close(SaveOptions.DONOTSAVECHANGES);
    return 'wrote ' + target;
})();
