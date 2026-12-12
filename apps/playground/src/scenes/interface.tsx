const TODAY = [
  { time: '09:30', title: 'Планёрка', tag: 'Команда', tone: 'teal' },
  { time: '11:00', title: 'Созвон с поставщиком', tag: 'Закупки', tone: 'orange' },
  { time: '14:00', title: 'Ревью макетов', tag: 'Дизайн', tone: 'blue' },
  { time: '16:30', title: 'Приёмка заказа 4821', tag: 'Склад', tone: 'olive' },
  { time: '18:00', title: 'Тренировка', tag: 'Личное', tone: 'red' },
];

const EVENTS: Record<number, { title: string; tone: string }> = {
  2: { title: 'Отчёт', tone: 'teal' },
  4: { title: 'Склад', tone: 'olive' },
  8: { title: 'Ревью', tone: 'blue' },
  10: { title: 'Отпуск', tone: 'orange' },
  11: { title: 'Отпуск', tone: 'orange' },
  15: { title: 'Аудит', tone: 'red' },
  17: { title: 'Выставка', tone: 'teal' },
  22: { title: 'Релиз', tone: 'blue' },
  24: { title: 'Склад', tone: 'olive' },
  29: { title: 'Итоги года', tone: 'red' },
};

const LOAD = [4, 6, 3, 7, 8, 2, 1, 5, 9, 6, 7, 4, 2, 3];
const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
// 1 December 2026 is a Tuesday.
const LEADING = 1;

/** An application screen as a backdrop: lines, small type and coloured chips for the rim to bend. */
export function Interface() {
  const days = Array.from({ length: 35 }, (_, index) => index - LEADING + 1);
  return (
    <div className="pg-backdrop pg-ui">
      <header className="pg-ui-bar">
        <strong>Расписание</strong>
        <span className="pg-ui-search">Поиск по записям</span>
        <span className="pg-ui-avatar">АС</span>
      </header>
      <section className="pg-ui-today">
        <h2>Сегодня, 8 декабря</h2>
        <ul>
          {TODAY.map(({ time, title, tag, tone }) => (
            <li key={time}>
              <time>{time}</time>
              <span>{title}</span>
              <em className={`pg-ui-tone-${tone}`}>{tag}</em>
            </li>
          ))}
        </ul>
      </section>
      <section className="pg-ui-month">
        <h2>Декабрь 2026</h2>
        <div className="pg-ui-grid">
          {WEEKDAYS.map((day) => (
            <b key={day}>{day}</b>
          ))}
          {days.map((day) => {
            const event = EVENTS[day];
            return (
              <span key={day} className={day === 8 ? 'pg-ui-day pg-ui-now' : 'pg-ui-day'}>
                {day > 0 && day <= 31 ? day : ''}
                {event && <i className={`pg-ui-tone-${event.tone}`}>{event.title}</i>}
              </span>
            );
          })}
        </div>
      </section>
      <section className="pg-ui-load">
        <h2>Загрузка по дням</h2>
        <div className="pg-ui-bars">
          {LOAD.map((value, index) => (
            <span key={index} style={{ height: `${value * 10}%` }} />
          ))}
        </div>
      </section>
    </div>
  );
}
