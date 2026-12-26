'use client';

import type {Weather} from '@/hooks/useWeather';
import {clock} from '@/lib/dates';
import {amount, chance, dayHours, dayName, hourName, nextHours, outlook, whole} from '@/lib/forecast';
import {tr} from '@/lib/i18n';
import {useLayoutEffect, useRef, useState} from 'react';
import {Sheet} from './setup/Sheet';
import WeatherIcon, {weatherWord} from './WeatherIcon';
import styles from './WeatherSheet.module.css';

// a number stays with its unit
const speeds = (text: string) => text.replace(/ km\/h/g, '\u00a0km/h');

// The forecast behind the weather at the top right (TopWeather): now, how long it stays like that, the next 24 hours and the
// 7 days. A tap on a day shows its hours instead, another one goes back. Only the weather, nothing about whether to mow
export default function WeatherSheet({weather, onClose}: {weather: Weather; onClose: () => void}) {
  const {days} = weather;
  // the day tapped, by its midnight: a new answer may start a day later
  const [picked, setPicked] = useState<number | null>(null);
  const day = days.findIndex((d) => d.at === picked);
  const hours = day === -1 ? nextHours(weather) : dayHours(weather, day);
  // without any rain or snow among them the hours need no lines for it
  const wet = hours.some((h) => chance(h) || amount(h));
  const strip = useRef<HTMLOListElement>(null);
  // a day from 8 o'clock on, its night is to the left
  useLayoutEffect(() => {
    const el = strip.current!;
    const [first, eight] = [el.children[0], el.children[8]] as HTMLElement[];
    el.scrollLeft = picked !== null && eight ? eight.offsetLeft - first.offsetLeft : 0;
    if (picked !== null) el.parentElement!.scrollIntoView({block: 'nearest'});
  }, [picked]);

  const lowest = Math.min(...days.map((d) => d.min));
  const range = Math.max(...days.map((d) => d.max)) - lowest || 1;
  const along = (v: number) => `${((v - lowest) / range) * 100}%`;
  return (
    <Sheet title={tr('Weather')} read onClose={onClose}>
      <div className={styles.report} data-no-swipe>
        <div className={styles.top}>
          <div className={styles.now}>
            <WeatherIcon code={weather.code} day={weather.day} size={58} />
            <strong>{whole(weather.temp)}°</strong>
            <div>
              <b>{weatherWord(weather.code)}</b>
              <span>{speeds(tr('Wind {speed} km/h, gusts {gusts} km/h', {speed: whole(weather.wind), gusts: whole(weather.gusts)}))}</span>
            </div>
          </div>
          <p className={styles.outlook} data-wet={weather.raining || weather.snowing || undefined}>
            {outlook(weather)}
          </p>
        </div>

        <section className={styles.part}>
          <header>
            <h3>{day === -1 ? tr('Next 24 hours') : dayName(days, day, true)}</h3>
            {day !== -1 && (
              <span>
                {speeds(
                  tr('Daylight from {from} to {to}, gusts up to {gusts} km/h', {
                    from: clock(days[day].sunrise),
                    to: clock(days[day].sunset),
                    gusts: whole(days[day].gusts),
                  }),
                )}
              </span>
            )}
          </header>
          <ol ref={strip} className={styles.hours}>
            {hours.map((h, i) => {
              const now = day === -1 && i === 0;
              const name = hourName(days, hours, i);
              return (
                <li key={h.at} title={weatherWord(h.code)}>
                  <span data-mark={now || name.day || undefined}>{now ? tr('Now') : name.text}</span>
                  <WeatherIcon code={h.code} day={h.day} size={26} />
                  <b>{whole(h.temp)}°</b>
                  {wet && (
                    <>
                      <i>{chance(h)}</i>
                      <small>{amount(h)}</small>
                    </>
                  )}
                </li>
              );
            })}
          </ol>
        </section>

        <section className={styles.part}>
          <header>
            <h3>{tr('7 days')}</h3>
            <span>{tr('Tap a day for hourly details')}</span>
          </header>
          <div className={styles.days}>
            {days.map((d, i) => (
              <button key={d.at} type="button" className={styles.day} data-flat="row" aria-pressed={i === day} title={weatherWord(d.code)} onClick={() => setPicked(i === day ? null : d.at)}>
                <span className={styles.name}>{dayName(days, i)}</span>
                <WeatherIcon code={d.code} size={28} />
                <span className={styles.rain}>
                  {chance(d)}
                  <small>{amount(d)}</small>
                </span>
                <span className={styles.min}>{whole(d.min)}°</span>
                <span className={styles.bar} aria-hidden="true">
                  <i style={{left: along(d.min), width: along(lowest + d.max - d.min)}} />
                </span>
                <span className={styles.max}>{whole(d.max)}°</span>
              </button>
            ))}
          </div>
        </section>

        <p className={styles.source}>
          <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">
            {tr('Weather data by Open-Meteo.com')}
          </a>
          , {tr('as of {time}', {time: clock(weather.at)})}
        </p>
      </div>
    </Sheet>
  );
}
