import { CalendarDays, ChevronRight, Cloud, CloudFog, CloudRain, Moon, MoonStar, Snowflake, Sun, Sunrise, Sunset } from 'lucide-react'
import { seasons, timeText, waitingTimes, weatherNames, weathers, windText, type Sky } from './calendar'
import type { MenuProps } from './Panels'
import './almanac.css'

const symbols = { clear: Sun, cloudy: Cloud, rain: CloudRain, fog: CloudFog, snow: Snowflake }
function emblem({ sunrise, sunset, weather, minute }: Pick<Sky, 'sunrise' | 'sunset' | 'weather' | 'minute'>) {
  return weather === 'clear' && (minute < sunrise || minute >= sunset) ? MoonStar : symbols[weather]
}

export function ClockButton({ info: { sky }, session }: Pick<MenuProps, 'info' | 'session'>) {
  const Icon = emblem(sky)
  return <button className="v-clock" title="历法与天气 · T" aria-haspopup="dialog" aria-keyshortcuts="T"
    onClick={() => session.input.open('calendar')}>
    <span>{seasons[sky.season]} · {sky.month}月{sky.date}日</span>
    <time>{timeText(sky.minute)}</time>
    <span><Icon size={15}/>{weatherNames[sky.weather]}</span>
    <ChevronRight size={13}/>
  </button>
}

export function Almanac({ info: { sky, room }, session }: MenuProps) {
  const { month, year, date, minute, season, weather, sunrise, sunset, wind } = sky
  const Icon = emblem(sky), Next = emblem({ sunrise, sunset, weather: sky.next, minute: sky.nextSlot % 1440 })
  const times = waitingTimes(sky)
  const percent = (m: number) => m / 1440 * 100 + '%'
  const actions = [
    ['清晨', times.morning, Sunrise], ['正午', times.noon, Sun],
    ['黄昏', times.evening, Sunset], ['深夜', times.night, Moon],
  ] as const
  return <div className="v-almanac">
    <div className="v-almanac-now">
      <div>
        <time>{timeText(minute)}</time>
        <span>{year}年{month}月{date}日 · {seasons[season]}季</span>
        <small>{room ? '室内 · 静风' : windText(wind)}</small>
      </div>
      <strong><Icon size={30} strokeWidth={1.5}/>{weatherNames[weather]}</strong>
    </div>
    <div className="v-sun-hours">
      <span><Sunrise size={16}/>日出 {timeText(sunrise)}</span>
      <span>日落 {timeText(sunset)}<Sunset size={16}/></span>
      <div aria-hidden="true">
        <i style={{ left: percent(sunrise), right: percent(1440 - sunset) }}/>
        <b style={{ left: percent(minute) }}/>
      </div>
    </div>
    <h3>{seasons[season]}季天气概率<small>每 2 小时随机一次</small></h3>
    <dl className="v-odds">
      {weathers.map(kind => {
        const Symbol = symbols[kind]
        return <div key={kind}>
          <dt><Symbol size={18}/>{weatherNames[kind]}</dt>
          <dd>{sky.odds[kind]}%</dd>
        </div>
      })}
    </dl>
    <h3>快进时间</h3>
    <div className="v-wait">
      {actions.map(([label, target, Mark]) => <button key={label} onClick={() => session.waitUntil(target)}>
        <Mark size={17}/>{label}<small>{target >= (sky.day + 1) * 1440 && '明日 '}{timeText(target)}</small>
      </button>)}
      <button onClick={() => session.waitUntil(sky.nextSlot)}><Next size={17}/>下一时段
        <small>{sky.nextSlot % 1440 === 0 && '明日 '}{timeText(sky.nextSlot)} · {weatherNames[sky.next]}</small>
      </button>
      <button onClick={() => session.waitUntil(times.season)}><CalendarDays size={17}/>下一季
        <small>{seasons[times.nextSeason]}季 · {times.month}月1日</small>
      </button>
    </div>
    <p>快进只改变日期、时间和天气。法术和挑战会从当前进度继续。</p>
  </div>
}
