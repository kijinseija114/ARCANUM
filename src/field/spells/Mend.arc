// 补冰 · 横跨浅渠的四行薄冰。只对未承重的薄格抽热。
spell Mend() {
    mana_limit(25600);
    var x = -0.3125;
    for col in 0..6 {
        var z = -0.1875;
        for row in 0..4 {
            let p = vec3(x, 0, z);
            if ice_at(p) < 0.03 && ice_load_at(p) < 1.0 {
                chill_water(vec3(x, level_at(p) - 0.002, z), 1050);
            }
            z = z + 0.125;
        }
        x = x + 0.125;
    }
}
