// 每颗落星先撞击场景。余火短暂悬起，分出的两瓣受重力牵引。
fn shower(center: Vec3, wave: Int, i: Int) {
    let a = i * 2.4 + wave * 0.89;
    let r = 1.13 * sqrt(i);
    let landing = center + vec3(cos(a), 0, sin(a)) * r;
    let wind = vec3(cos(wave * 1.7), 0, sin(wave * 1.7));
    let start = landing - wind * 2.15 + vec3(0, 8.5 + 0.8 * (i % 4), 0);
    let coral = color(1, 0.23 + 0.1 * (i % 4), 0.24 + 0.08 * (i % 4));
    let ember = summon(Shard, start);
    set_color(ember, coral);
    set_gravity(ember, 1.4);
    set_velocity(ember, wind * 2.58 - vec3(0, 5.5, 0));

    // 碰到地面或其他实体后，下降速度骤减。场边落空时也有时限。
    for step in 0..32 {
        wait_ticks(2);
        if ember.velocity.y > -3 { break; }
    }
    let base = ember.position;
    emit_particles(base, coral, 22);
    emit_light(base, coral, 7);
    set_velocity(ember, vec3(0, 2.8, 0));
    let petals: Array<Entity> = [];
    for side in [-1, 1] {
        let petal = summon(Light, base);
        set_color(petal, color(1, 0.69, 0.41));
        set_gravity(petal, 1.2);
        set_velocity(petal, vec3(2 * cos(a) * side, 4.6, 2 * sin(a) * side));
        petals.push(petal);
    }
    wait_ticks(28);
    destroy(ember);
    wait_ticks(20);
    for petal in petals {
        emit_particles(petal.position, coral, 5);
        destroy(petal);
    }
}

spell EmberRain() {
    mana_limit(18432);
    var site = cast_aim();
    if ground_cast() { site = cast_origin(); }
    let center = vec3(site.x, 0, site.z);
    parallel for i in 0..15 {
        wait_ticks(3 * i + 1);
        for wave in 0..4 { shower(center, wave, i); }
    }
}
