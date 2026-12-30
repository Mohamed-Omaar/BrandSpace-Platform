import { describe, expect, it } from 'vitest';
import {
  readQuick,
  settleQuick,
  type QuickKind,
} from '../../apps/dashboard/src/app/[locale]/my-space/quick-add';

/** MY SPACE (D-631) — quick add's reading of a line. Tuesday 13 October 2026, 14:20. */
const TODAY = '2026-10-13';
const NOW = 14 * 60 + 20;

const add = (line: string, kind: QuickKind = 'TASK') => {
  const item = settleQuick(readQuick(line, TODAY, NOW), kind, TODAY, NOW);
  const minute = item.startMinute;
  const clock =
    minute === null
      ? null
      : `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
  return [item.title, item.date, clock];
};

describe('a day and a time are taken out of the line', () => {
  it.each([
    // The page's own examples.
    ['Taste the menu tomorrow at 5', 'Taste the menu', '2026-10-14', '17:00'],
    ['تذوّق القائمة غدًا الساعة 5', 'تذوّق القائمة', '2026-10-14', '17:00'],
    ['Call the printer on Thursday at 10', 'Call the printer', '2026-10-15', '10:00'],
    ['الاتصال بالمطبعة الخميس الساعة 10', 'الاتصال بالمطبعة', '2026-10-15', '10:00'],
    // Days.
    ['Tonight: send the file', 'send the file', '2026-10-13', null],
    ['Send the file the day after tomorrow', 'Send the file', '2026-10-15', null],
    ['إرسال الملف بعد غد', 'إرسال الملف', '2026-10-15', null],
    ['اجتماع يوم الأحد القادم', 'اجتماع', '2026-10-18', null],
    ['اجتماع الاربعاء', 'اجتماع', '2026-10-14', null],
    ['اجتماع يوم غد', 'اجتماع', '2026-10-14', null],
    ['اجتماع الجمعة المقبلة', 'اجتماع', '2026-10-16', null],
    ['Report by Friday', 'Report', '2026-10-16', null],
    ['Meeting next Tuesday', 'Meeting', '2026-10-20', null],
    ['Meet Sam Fri 5pm', 'Meet Sam', '2026-10-16', '17:00'],
    ['Pay in 3 days', 'Pay', '2026-10-16', null],
    ['الدفع بعد ٣ أيام', 'الدفع', '2026-10-16', null],
    ['الدفع بعد يومين', 'الدفع', '2026-10-15', null],
    ['Review next week', 'Review', '2026-10-20', null],
    ['المراجعة الأسبوع القادم', 'المراجعة', '2026-10-20', null],
    // Dates: the next one there is, unless it names its year.
    ['Launch 15 October', 'Launch', '2026-10-15', null],
    ['Launch on Oct 15 at 9:30', 'Launch', '2026-10-15', '09:30'],
    ['Pay rent 1st of January', 'Pay rent', '2027-01-01', null],
    ['دفع الإيجار ١ يناير', 'دفع الإيجار', '2027-01-01', null],
    ['الإطلاق يوم الخميس 15 أكتوبر 2026', 'الإطلاق', '2026-10-15', null],
    ['Launch 2027-02-03', 'Launch', '2027-02-03', null],
    // Times.
    ['Call at 5:30 tomorrow', 'Call', '2026-10-14', '17:30'],
    ['Call 05:30 tomorrow', 'Call', '2026-10-14', '05:30'],
    ['Call tomorrow 12am', 'Call', '2026-10-14', '00:00'],
    ['Lunch tomorrow at noon', 'Lunch', '2026-10-14', '12:00'],
    ['اجتماع غدا ٨ صباحاً', 'اجتماع', '2026-10-14', '08:00'],
    ['اجتماع غدًا 8:15 م', 'اجتماع', '2026-10-14', '20:15'],
    ['اجتماع غدًا الساعة الخامسة والنصف', 'اجتماع', '2026-10-14', '17:30'],
    ['اجتماع غدًا الساعة الثانية عشرة ظهرًا', 'اجتماع', '2026-10-14', '12:00'],
    ['Stretch in 30 minutes', 'Stretch', '2026-10-13', '14:50'],
    ['استراحة بعد ساعتين', 'استراحة', '2026-10-13', '16:20'],
    ['Check the oven in 10 hours', 'Check the oven', '2026-10-14', '00:20'],
  ])('%s', (line, title, date, clock) => {
    expect(add(line)).toEqual([title, date, clock]);
  });

  it.each([
    'Buy 5 apples',
    'Buy sun cream',
    'Review the weekly report',
    'Black Friday offer',
    'عرض الجمعة البيضاء',
    'منشور اليوم الوطني',
    'مراجعة كل المنشورات',
    'Reply to every comment',
    'Launch 31 February',
    'Order 15 pm cups',
    'Costs $& and $1',
  ])('%s: only words, so all of it is the title', (line) => {
    expect(add(line)).toEqual([line, null, null]);
    expect(readQuick(line, TODAY, NOW)).toMatchObject({ repeat: null, otherRepeat: false });
  });

  it('the title keeps the digits as they were typed', () => {
    expect(add('شراء ٥ كتب غدًا')).toEqual(['شراء ٥ كتب', '2026-10-14', null]);
  });

  it('nothing but a time has no title', () => {
    expect(add('tomorrow at 5')[0]).toBe('');
    expect(add('   ')).toEqual(['', null, null]);
  });
});

describe('a time that has passed', () => {
  it('is the next time the clock, or the week, says it', () => {
    expect(add('Call at 9')).toEqual(['Call', '2026-10-14', '09:00']);
    expect(add('Call at 16')).toEqual(['Call', '2026-10-13', '16:00']);
    expect(add('Call Tuesday at 9')).toEqual(['Call', '2026-10-20', '09:00']);
    expect(add('Call Tuesday at 16')).toEqual(['Call', '2026-10-13', '16:00']);
  });

  it('on a day named outright stays there, and a reminder says it is past', () => {
    expect(add('Call today at 9')).toEqual(['Call', TODAY, '09:00']);
    const past = (line: string, kind: QuickKind) =>
      settleQuick(readQuick(line, TODAY, NOW), kind, TODAY, NOW).past;
    expect(past('Call today at 9', 'REMINDER')).toBe(true);
    expect(past('Call 2026-10-12', 'REMINDER')).toBe(true);
    expect(past('Call today at 9', 'TASK')).toBe(false);
    expect(past('Call at 9', 'REMINDER')).toBe(false);
  });
});

describe('what each kind needs', () => {
  it('a reminder has a time, nine in the morning if none is said; an event has a day', () => {
    expect(add('Call', 'REMINDER')).toEqual(['Call', '2026-10-14', '09:00']);
    expect(add('Call tomorrow', 'REMINDER')).toEqual(['Call', '2026-10-14', '09:00']);
    expect(add('Open day', 'EVENT')).toEqual(['Open day', TODAY, null]);
    expect(add('Call', 'TASK')).toEqual(['Call', null, null]);
  });
});

describe('“every …”', () => {
  const settled = (line: string, kind: QuickKind = 'REMINDER') =>
    settleQuick(readQuick(line, TODAY, NOW), kind, TODAY, NOW);

  it.each([
    ['Post every day', 'DAILY', 'Post', '2026-10-14', 540],
    ['Post daily at 18', 'DAILY', 'Post', TODAY, 1080],
    ['متابعة التعليقات يوميًا', 'DAILY', 'متابعة التعليقات', '2026-10-14', 540],
    ['متابعة التعليقات كل يوم الساعة 16', 'DAILY', 'متابعة التعليقات', TODAY, 960],
    ['Send the report every week', 'WEEKLY', 'Send the report', '2026-10-14', 540],
    ['Send the report weekly', 'WEEKLY', 'Send the report', '2026-10-14', 540],
    ['Team meeting every Friday at 10', 'WEEKLY', 'Team meeting', '2026-10-16', 600],
    ['إرسال التقرير كل أسبوع', 'WEEKLY', 'إرسال التقرير', '2026-10-14', 540],
    ['إرسال التقرير أسبوعيًا', 'WEEKLY', 'إرسال التقرير', '2026-10-14', 540],
    ['اجتماع كل يوم أحد', 'WEEKLY', 'اجتماع', '2026-10-18', 540],
    ['اجتماع كل خميس', 'WEEKLY', 'اجتماع', '2026-10-15', 540],
    ['Pay the rent every month', 'MONTHLY', 'Pay the rent', '2026-10-14', 540],
    ['Pay the rent monthly', 'MONTHLY', 'Pay the rent', '2026-10-14', 540],
    ['دفع الإيجار كل شهر', 'MONTHLY', 'دفع الإيجار', '2026-10-14', 540],
    ['دفع الإيجار شهريًا', 'MONTHLY', 'دفع الإيجار', '2026-10-14', 540],
    // The day of the month it names: the next one there is.
    ['Pay the rent on the 5th of every month', 'MONTHLY', 'Pay the rent', '2026-11-05', 540],
    ['Pay the rent every month on the 31st', 'MONTHLY', 'Pay the rent', '2026-10-31', 540],
    ['دفع الإيجار يوم ٥ من كل شهر', 'MONTHLY', 'دفع الإيجار', '2026-11-05', 540],
  ])('%s repeats, and its words are not in the title', (line, repeat, title, date, startMinute) => {
    expect(settled(line)).toMatchObject({ repeat, title, date, startMinute, once: null });
  });

  it.each([
    'Water the plants every 2 days',
    'Pay every two weeks',
    'Pay every three months',
    'Report every working day',
    'Renew the licence every year',
    'Renew the licence yearly',
    'Call every other day',
    'Post every weekday',
    'Post every morning',
    'Meet every Monday and Thursday',
    'Post every day until Friday',
    'Post every day for 3 weeks',
    'دفع الاشتراك كل أسبوعين',
    'دفع الاشتراك كل ثلاثة أشهر',
    'تجديد الرخصة كل سنة',
    'تجديد الرخصة سنويًا',
    'سقي النبات كل 3 أيام',
  ])('%s: said to be unavailable, and every word about it stays', (line) => {
    const item = settled(line);
    expect(item).toMatchObject({ repeat: null, once: 'other' });
    expect(item.title).toMatch(/every|yearly|كل|سنوي/);
  });

  it('only a reminder repeats: a task or an event is added once, with the words', () => {
    for (const kind of ['TASK', 'EVENT'] as const) {
      expect(settled('Pay the rent every month', kind)).toMatchObject({
        repeat: null,
        once: 'kind',
        title: 'Pay the rent every month',
      });
    }
    expect(settled('Team meeting every Friday at 10', 'EVENT')).toMatchObject({
      title: 'Team meeting every Friday',
      date: '2026-10-16',
      startMinute: 600,
    });
  });
});
