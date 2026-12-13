fn branch(origin: Vec3, a: Float, size: Float,
          depth: Int, lights: Array<Entity>) {
    if depth == 0 { return; }
    let v = vec3(sin(a), cos(a), 0.0) * size;
    let tip = origin + v;
    let orb = summon(Light, tip);
    push(lights, orb);
    set_color(orb, color(1, 0.42 + to_float(depth) * 0.08, 0.26));
    emit_particles(tip, color(1, 0.72, 0.3), 6);

    wait_ticks(2);
    branch(tip, a - 0.61, size * 0.76, depth - 1, lights);
    branch(tip, a + 0.61, size * 0.76, depth - 1, lights);
}

spell FractalGenesis(target: Entity) {
    mana_limit(24576);
    let lights: Array<Entity> = [];
    let root = target.position + vec3(0, -0.9, -2.0);
    branch(root, 0.0, 1.95, 6, lights);
    wait_ticks(180);
    for light in lights { destroy(light); }
}
