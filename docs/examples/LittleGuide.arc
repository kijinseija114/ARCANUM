spell LittleGuide() {
    mana_limit(4096);
    let star = summon(Light, cast_origin());
    set_color(star, color(0.35, 0.91, 1));
    for i in 0..120 {
        var center = caster_position();
        if ground_cast() { center = cast_origin(); }
        let goal = center + vec3(0, 2.65 + 0.15 * sin(i * 0.16), 0);
        set_velocity(star, (goal - star.position) * 10);
        wait_ticks(2);
    }
    destroy(star);
}
