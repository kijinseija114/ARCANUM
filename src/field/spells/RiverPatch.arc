// 护渠 · 逐列测厚，只给低于 4.2 毫米的水柱抽热。
spell RiverPatch() {
    mana_limit(16000);
    var x = 0.05;
    for col in 0..6 {
        var z = -0.25;
        for row in 0..6 {
            let p = vec3(x, 0.09, z);
            let h = level_at(p);
            if h > 0.0 && ice_at(p) < 0.0042 {
                chill_water(vec3(x, h - 0.002, z), 420);
            }
            z = z + 0.10;
        }
        x = x + 0.10;
    }
}
