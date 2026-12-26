import starflare from './Starflare.arc?raw'
import jadeWard from './JadeWard.arc?raw'
import sunbloom from './Sunbloom.arc?raw'
import emberRain from './EmberRain.arc?raw'
import celestialOrrery from './CelestialOrrery.arc?raw'

export const fieldSpells = [
  {
    name: 'Starflare', title: '星芒', source: starflare, tint: '#56ceff', mana: 1024, radius: 1.6,
    summary: '一发热弹和四发散弹。迎风会减速，近距离爆发会波及自己。',
  },
  {
    name: 'JadeWard', title: '翡翠环', source: jadeWard, tint: '#3defba', mana: 7168, radius: 2.6,
    summary: '双环随身交转，布阵后留在原地。',
  },
  {
    name: 'Sunbloom', title: '星花庭', source: sunbloom, tint: '#ffbd50', mana: 15360, radius: 4.2,
    summary: '六瓣金泉在瞄准处或阵心反复绽放。',
  },
  {
    name: 'EmberRain', title: '落星雨', source: emberRain, tint: '#ff7672', mana: 18432, radius: 4.6,
    summary: '四阵赤星斜降，触地溅起成对的花瓣。',
  },
  {
    name: 'CelestialOrrery', title: '日月天穹', source: celestialOrrery, tint: '#9481ff', mana: 32768, radius: 6,
    summary: '日月引动百星，三重天环合拢后再度绽开。',
  },
] as const
