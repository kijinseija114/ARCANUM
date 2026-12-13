spell GravityWell(target: Entity) {
    mana_limit(8192);
    let center = target.position + vec3(0, 1.4, 0);
    let violet = color(0.64, 0.32, 1);
    let core = summon(Light, center);
    set_color(core, violet);

    // 引力、切向力与速度阻尼
    for frame in 0..360 {
        for body in query_sphere(center, 12.0) {
            if body != target && body != core {
                let delta = center - body.position;
                let tangent = cross(delta, vec3(0, 1, 0));
                let force = normalize(delta) * 24.0
                          + tangent * 2.8
                          - body.velocity * 2.5;
                apply_force(body, force);
            }
        }
        if frame % 6 == 0 {
            emit_light(center, violet, 4);
            emit_particles(center, violet, 12);
        }
        wait_ticks(1);
    }
    destroy(core);
}
