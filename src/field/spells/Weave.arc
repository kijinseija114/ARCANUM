// 凝桥 · 每一列先测液面，只给不足 3 cm 的冰带抽热。
spell Weave(target: Entity) {
    mana_limit(11200);
    let p = target.position;
    var x = p.x - 0.28;
    for column in 0..8 {
        var z = p.z - 0.04;
        for row in 0..2 {
            let probe = vec3(x, p.y, z);
            let h = level_at(probe);
            if h > 0.0 && ice_at(probe) < 0.03 {
                chill_water(vec3(x, h - 0.001, z), 650);
            }
            z = z + 0.08;
        }
        x = x + 0.08;
    }
}
