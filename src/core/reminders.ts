/**
 * 关键节点的现实提醒时间规则：倒计时、日历和下一段车票都只用这里，不许另写换算。
 * today 一律由外面传进来，方便测试固定日期。
 */
export interface RemindRule {
  /** 现实里要行动的月份（1～12） */
  months: number[];
  /** 只属于某个年级：1～4；不写就是每年都有 */
  grade?: 1 | 2 | 3 | 4;
  /** 这一届过了，以后还能再来 */
  again?: boolean;
}

export interface YearMonth {
  year: number;
  month: number;
}

/** 把年级换算成入学年份；grade=0 代表准大学生 */
export function enrollYearOf(grade: number, today: Date): number {
  const year = today.getFullYear();
  const month = today.getMonth() + 1;
  if (grade === 0) {
    return month >= 9 ? year + 1 : year;
  }
  // 大一到大四：7 月及以后按开学后的年级算
  return month >= 7 ? year - grade + 1 : year - grade;
}

function compareMonth(year: number, month: number, todayYear: number, todayMonth: number): number {
  return year !== todayYear ? year - todayYear : month - todayMonth;
}

/**
 * 返回今天之后（含本月）最近的一次 { year, month }，没有就返回 null。
 */
export function nextDate(rule: RemindRule, enrollYear: number, today: Date): YearMonth | null {
  const todayYear = today.getFullYear();
  const todayMonth = today.getMonth() + 1;
  let best: YearMonth | null = null;

  for (const month of rule.months) {
    let year: number;
    if (rule.grade !== undefined) {
      year = enrollYear + rule.grade - 1 + (month < 9 ? 1 : 0);
      if (rule.again) {
        while (compareMonth(year, month, todayYear, todayMonth) < 0) year += 1;
      }
    } else {
      year = enrollYear + (month < 9 ? 1 : 0);
      while (compareMonth(year, month, todayYear, todayMonth) < 0) year += 1;
    }

    if (compareMonth(year, month, todayYear, todayMonth) < 0) continue;
    // 准大学生不出现入学那年 9 月之前的日期
    if (year < enrollYear || (year === enrollYear && month < 9)) continue;
    // 没写 again 的，不出现毕业那年 6 月之后的日期
    if (!rule.again) {
      const gradYear = enrollYear + 4;
      if (year > gradYear || (year === gradYear && month > 6)) continue;
    }

    if (!best || compareMonth(year, month, best.year, best.month) < 0) {
      best = { year, month };
    }
  }
  return best;
}

/** 从 today 到 date 还有多少个月（同月为 0） */
export function monthsUntil(date: YearMonth, today: Date): number {
  const todayYear = today.getFullYear();
  const todayMonth = today.getMonth() + 1;
  return (date.year - todayYear) * 12 + (date.month - todayMonth);
}
