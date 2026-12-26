import { commonsSites as sites } from './commons'
import { compileBuiltin, type Inscription } from './grimoire'
import type { LanguageClient } from '../ide/language-service/client'
import type { Vec3 } from '../contracts'

const at=({x,y,z}:Vec3)=>`vec3(${x}, ${y}, ${z})`
const tray=at(sites.tray),drop=at(sites.drop),left=at(sites.left)
const guard=(point:string)=>`if !opening_at(${point}) { set_open(${point}, true); }`
const toggle=(p:Vec3)=>`set_open(${at(p)}, !opening_at(${at(p)}));`

function rite(name:string,title:string,point:Vec3,mana:number,summary:string,body:string) {
  const source=`spell ${name}() {
    mana_limit(${mana});
    ${body.trim()}
}`
  return {name,title,point,mana,summary,source,tint:'#ffd690',radius:1}
}

// All effects pass through the public Arc host. No direct edits to scene
// state, no success flags and no time-based trigger outside the VM.
export const rites=[
  rite('Displace','推液塞',sites.left,170,'给左腔输入 2.72 kJ，观察两端压差和气室数量。',`
    if pockets_at(${left}) > 1 { heat_air(${left}, 170); }`),
  rite('KindlePocket','点油气',sites.left,320,'给左腔输入 5.12 kJ。燃烧取决于局部油气、温度和氧气。',`
    if fuel_vapor_at(${left}) > 0.0 && air_temp_at(${left}) < 600.0 {
        heat_air(${left}, 320);
    }`),
  rite('ReleasePot','冷放壶',sites.tray,16,'只撤下托板，水和油会沿坡流向冰渠。',guard(tray)),
  rite('FireSpill','热放壶',sites.tray,9816,'加热四格表层油再卸托。沿坡追踪火线，在它入渠前补冰。',`
    if opening_at(${tray}) { return; }
    var x = -3.6475;
    for i in 0..2 {
        var z = 1.9725;
        for j in 0..2 {
            let p = vec3(x, 0.52, z);
            if fuel_at(p) > 0.04 { heat_fuel(p, 2450); }
            z = z + 0.055;
        }
        x = x + 0.055;
    }
    set_open(${tray}, true);`),
  rite('StrikeSheet','落钢球',sites.drop,16,'释放导轨上的钢球。冰厚不同，裂纹和翻滚也会不同。',guard(drop)),
  rite('ChangeFlow','调水闸',sites.gate,12,'开闸注入温水，再施放一次急关。管内流动时可产生水锤。',`
    let p = ${at(sites.gate)};
    set_gate(p, 1.0 - gate_at(p));`),
  rite('HoldSheet','护冰面',sites.ice,18000,'逐格抽热，每格最多 180 MP。重复施放可将冰层加厚至约 20 mm。',`
    var x = -2.95;
    for i in 0..10 {
        var z = 1.55;
        for j in 0..10 {
            let p = vec3(x, 0.09, z);
            let h = level_at(p);
            if h > 0.002 && ice_at(p) < 0.020 {
                chill_water(vec3(x, h - 0.002, z), 180);
            }
            z = z + 0.10;
        }
        x = x + 0.10;
    }`),
  rite('WarmHearth','点柴火',sites.wood,32000,'打开浴屋的门，瞄准炉边的柴捆。想让烟散出去，记得开窗。',`
    for b in query_sphere(${at(sites.wood)}, 0.48) {
        if fuel_of(b) > 0.0 { heat(b, 32000); return; }
    }`),
  rite('HouseDoor','开关门',sites.door,16,'开关北面小屋的门，改变空气和烟气的流向。',toggle(sites.door)),
  rite('HouseWindow','开关窗',sites.window,16,'从窗口补充空气。仍有热源和可燃气体时可能复燃。',toggle(sites.window)),
  rite('FlameRelay','火引闸',sites.left,12,'监听左腔 15 秒。油气真正燃烧时才开暖水闸，可接着施放点油气。',`
    for tick in 0..900 {
        if vessel_flame_at(${left}) {
            set_gate(${at(sites.gate)}, 1.0);
            return;
        }
        wait_ticks(1);
    }`),
  rite('IceTrip','薄冰断流',sites.ice,12,'监听冰渠 15 秒。进水口冰薄至 1 mm 或碎冰再次破裂时急关闸门。',`
    let p = ${at(sites.ice)};
    let count = floe_breaks_at(p);
    for tick in 0..900 {
        if floe_breaks_at(p) > count || ice_at(vec3(-2.95, 0.09, 2.05)) < 0.001 {
            set_gate(${at(sites.gate)}, 0.0);
            return;
        }
        wait_ticks(1);
    }`),
]

export async function packCommons(client:Pick<LanguageClient,'build'>) {
  const spells:Inscription[]=[]
  for(const spec of rites) spells.push(await compileBuiltin(client,spec))
  return spells
}
