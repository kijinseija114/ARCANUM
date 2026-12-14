// 带进星栖村，原地施法。空格测试直击，连按两次 E 测试近处爆炸。
// 两种方式都以出手时的角色位置为准。光球亮起后也可以走开躲避。
spell WardTrial() {
    mana_limit(1024);
    let feet = caster_position();
    var start = feet + vec3(0, 1, -2);
    var velocity = vec3(0, 0, 24);
    let ground = ground_cast();
    if ground {
        start = feet + vec3(1.8, 1, 0);
        velocity = vec3(0, -24, 0);
    }
    let orb = summon(Light, start);
    let glow = color(1, 0.52, 0.33);
    set_color(orb, glow);
    emit_light(start, glow, 5);
    wait_ticks(30);
    if ground { charge(orb, 64); }
    set_velocity(orb, velocity);
    wait_ticks(12);
    destroy(orb);
}
