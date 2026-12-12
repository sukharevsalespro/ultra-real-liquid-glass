/**
 * The "video" of the playground: a station departure board that scrolls, ticks and blinks. It is
 * drawn into a canvas and played through a <video> element from canvas.captureStream(), so the
 * glass meets a real video element with nobody else's footage in it.
 */

interface Departure {
  time: string;
  train: string;
  to: string;
  track: string;
  status: keyof typeof STATUS;
}

const STATUS = {
  ok: { text: 'ПО РАСПИСАНИЮ', colour: '#62d48f' },
  late: { text: 'ЗАДЕРЖИВАЕТСЯ', colour: '#ff6b5e' },
  boarding: { text: 'ПОСАДКА', colour: '#ffb21e' },
};

const DEPARTURES: Departure[] = [
  { time: '14:12', train: '104С', to: 'Москва', track: '2', status: 'boarding' },
  { time: '14:25', train: '6522', to: 'Туапсе', track: '4', status: 'ok' },
  { time: '14:40', train: '012С', to: 'Санкт-Петербург', track: '1', status: 'late' },
  { time: '14:58', train: '6110', to: 'Адлер', track: '3', status: 'ok' },
  { time: '15:16', train: '470С', to: 'Казань', track: '5', status: 'ok' },
  { time: '15:31', train: '6524', to: 'Лоо', track: '4', status: 'ok' },
  { time: '15:47', train: '038С', to: 'Екатеринбург', track: '2', status: 'late' },
  { time: '16:05', train: '6112', to: 'Красная Поляна', track: '6', status: 'ok' },
  { time: '16:20', train: '102С', to: 'Москва', track: '1', status: 'ok' },
  { time: '16:44', train: '6526', to: 'Дагомыс', track: '4', status: 'ok' },
  { time: '17:02', train: '480С', to: 'Новосибирск', track: '3', status: 'ok' },
  { time: '17:30', train: '6114', to: 'Хоста', track: '5', status: 'ok' },
  { time: '17:55', train: '054С', to: 'Нижний Новгород', track: '2', status: 'late' },
  { time: '18:10', train: '6528', to: 'Сириус', track: '6', status: 'ok' },
];

const SANS = 'system-ui, sans-serif';
const MONO = 'ui-monospace, "Roboto Mono", "DejaVu Sans Mono", monospace';
const SCROLL = 16; // CSS px per second

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** One frame of the board at `seconds` since the page loaded, in CSS px of a `width` × `height` box. */
export function paintBoard(context: CanvasRenderingContext2D, width: number, height: number, seconds: number): void {
  const header = clamp(height * 0.085, 52, 78);
  const labels = 28;
  const row = clamp(height * 0.072, 44, 62);
  const size = row * 0.4;
  const pad = 16;
  const compact = width < 560;

  context.fillStyle = '#0a0e13';
  context.fillRect(0, 0, width, height);

  const top = header + labels;
  const loop = row * DEPARTURES.length;
  const travel = (seconds * SCROLL) % loop;
  const first = Math.floor(travel / row);
  context.save();
  context.beginPath();
  context.rect(0, top, width, height - top);
  context.clip();
  context.textBaseline = 'middle';
  for (let slot = 0; top + slot * row - (travel % row) < height; slot++) {
    const index = (first + slot) % DEPARTURES.length;
    const { time, train, to, track, status } = DEPARTURES[index];
    const y = top + slot * row - (travel % row);
    const middle = y + row / 2;
    context.fillStyle = index % 2 ? '#0e141b' : '#121a23';
    context.fillRect(0, y, width, row);
    // The split-flap hinge across every row.
    context.fillStyle = '#04070a';
    context.fillRect(0, middle - 0.5, width, 1);

    context.textAlign = 'left';
    context.font = `700 ${size}px ${MONO}`;
    context.fillStyle = '#f4f6f8';
    context.fillText(time, pad, middle);
    let x = pad + size * 3.6;
    if (!compact) {
      context.font = `600 ${size * 0.8}px ${MONO}`;
      context.fillStyle = '#8d99a6';
      context.fillText(train, x, middle);
      x += size * 3.4;
    }
    const trackX = compact ? width - pad - size * 1.6 : width - pad - size * 10.6;
    context.font = `700 ${size}px ${SANS}`;
    context.fillStyle = '#ffb21e';
    context.fillText(to.toUpperCase(), x, middle, trackX - x - size);

    context.strokeStyle = '#3a4552';
    context.lineWidth = 1.5;
    context.strokeRect(trackX - size * 0.2, middle - size * 0.75, size * 1.5, size * 1.5);
    context.textAlign = 'center';
    context.fillStyle = '#f4f6f8';
    context.fillText(track, trackX + size * 0.55, middle);

    const { text, colour } = STATUS[status];
    context.fillStyle = colour;
    if (compact) {
      context.fillRect(0, y + 6, 4, row - 12);
    } else {
      context.textAlign = 'left';
      context.font = `700 ${size * 0.72}px ${SANS}`;
      // Boarding blinks, as on a real board.
      if (status !== 'boarding' || Math.floor(seconds * 1.5) % 2 === 0) context.fillText(text, width - pad - size * 8.3, middle);
    }
  }
  context.restore();

  context.fillStyle = '#111821';
  context.fillRect(0, 0, width, header);
  context.fillStyle = '#ffb21e';
  context.font = `800 ${header * 0.36}px ${SANS}`;
  context.textAlign = 'left';
  context.textBaseline = 'middle';
  context.fillText('ОТПРАВЛЕНИЕ', pad, header / 2);
  const clock = 14 * 3600 + 5 * 60 + Math.floor(seconds);
  const two = (value: number) => String(value).padStart(2, '0');
  context.font = `600 ${header * 0.36}px ${MONO}`;
  context.fillStyle = '#f4f6f8';
  context.textAlign = 'right';
  context.fillText(
    `${two(Math.floor(clock / 3600) % 24)}:${two(Math.floor(clock / 60) % 60)}:${two(clock % 60)}`,
    width - pad,
    header / 2,
  );

  context.fillStyle = '#0a0e13';
  context.fillRect(0, header, width, labels);
  context.font = `600 11px ${SANS}`;
  context.fillStyle = '#7b8794';
  context.textAlign = 'left';
  context.fillText('ВРЕМЯ', pad, header + labels / 2);
  context.fillText('НАЗНАЧЕНИЕ', compact ? pad + size * 3.6 : pad + size * 7, header + labels / 2);
  if (!compact) {
    context.fillText('ПОЕЗД', pad + size * 3.6, header + labels / 2);
    context.fillText('СТАТУС', width - pad - size * 8.3, header + labels / 2);
  }
  context.textAlign = 'right';
  context.fillText('ПУТЬ', compact ? width - pad : width - pad - size * 9, header + labels / 2);
}
