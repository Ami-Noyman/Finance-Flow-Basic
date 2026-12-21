
import { RecurringTransaction, Transaction, Frequency, AmountType, SmartCategoryBudget, Account, BalanceAlert, TransactionType, Valuation, FinancialGoal, TransactionRule } from '@useful-apps/shared/types';
import { addDays, addWeeks, addMonths, addYears, parseISO, startOfMonth, endOfMonth, isWithinInterval, format, subMonths, differenceInCalendarMonths, differenceInCalendarDays, isBefore, isSameDay, startOfDay } from 'date-fns';

/**
 * Sorts accounts by priority: Checking (עו״ש) -> Credit Cards -> Cash -> Others
 */
export const sortAccounts = (accounts: Account[]): Account[] => {
  return [...accounts].sort((a, b) => {
    const nameA = (a.name || '').toLowerCase();
    const nameB = (b.name || '').toLowerCase();
    
    const isOshA = nameA.includes('עו״ש') || nameA.includes('עוש') || a.type === 'checking';
    const isOshB = nameB.includes('עו״ש') || nameB.includes('עוש') || b.type === 'checking';
    
    // Priority 1: Checking
    if (isOshA && !isOshB) return -1;
    if (!isOshA && isOshB) return 1;

    // Priority 2: Credit Cards
    if (a.type === 'credit' && b.type !== 'credit') return -1;
    if (a.type !== 'credit' && b.type === 'credit') return 1;

    // Priority 3: Cash
    if (a.type === 'cash' && b.type !== 'cash') return -1;
    if (a.type !== 'cash' && b.type === 'cash') return 1;

    // Alphabetical for same priority
    return nameA.localeCompare(nameB);
  });
};

export const calculateNextDate = (
  date: Date, 
  frequency: Frequency, 
  customInterval: number = 1, 
  customUnit: 'day' | 'week' | 'month' | 'year' = 'month'
): Date => {
  const safeInterval = Math.max(1, customInterval || 1);

  switch (frequency) {
    case Frequency.WEEKLY: return addWeeks(date, 1);
    case Frequency.BIWEEKLY: return addWeeks(date, 2);
    case Frequency.MONTHLY: return addMonths(date, 1);
    case Frequency.BIMONTHLY: return addMonths(date, 2);
    case Frequency.QUARTERLY: return addMonths(date, 3);
    case Frequency.YEARLY: return addYears(date, 1);
    case Frequency.CUSTOM:
      switch (customUnit) {
        case 'day': return addDays(date, safeInterval);
        case 'week': return addWeeks(date, safeInterval);
        case 'month': return addMonths(date, safeInterval);
        case 'year': return addYears(date, safeInterval);
        default: return addMonths(date, safeInterval);
      }
    default: return addMonths(date, 1);
  }
};

export const getNextAmountTypeAfterPost = (amountType?: AmountType): AmountType | undefined => {
  if (amountType === AmountType.FIXED_THEN_AVERAGE) return AmountType.AVERAGE;
  if (amountType === AmountType.FIXED_THEN_LAST_YEAR) return AmountType.LAST_YEAR;
  return amountType;
};

export const getSmartAmount = (r: RecurringTransaction, targetDate: Date, history: Transaction[]): number => {
  if (
    !r.amountType ||
    r.amountType === AmountType.FIXED ||
    r.amountType === AmountType.FIXED_THEN_AVERAGE ||
    r.amountType === AmountType.FIXED_THEN_LAST_YEAR
  ) return r.amount;
  const matches = history.filter(t => (t.payee === r.payee || (t as any).description === r.payee) && t.type === r.type);
  if (r.amountType === AmountType.AVERAGE) {
      if (matches.length === 0) return r.amount;
      const sum = matches.reduce((acc, t) => acc + t.amount, 0);
      return sum / matches.length;
  }
  if (r.amountType === AmountType.LAST_YEAR) {
      const targetMonth = targetDate.getMonth();
      const targetYear = targetDate.getFullYear() - 1;
      const match = matches.find(t => {
         const d = parseISO(t.date);
         return d.getMonth() === targetMonth && d.getFullYear() === targetYear;
      });
      return match ? match.amount : r.amount;
  }
  return r.amount;
};

/**
 * Calculates upcoming committed spend for a category within the remainder of the current month.
 */
export const calculateRemainingCommittedSpend = (category: string, recurring: RecurringTransaction[], history: Transaction[]): number => {
    const today = startOfDay(new Date());
    const monthEnd = endOfMonth(today);
    let committedTotal = 0;

    recurring.filter(r => r.isActive && r.category === category && r.type === 'expense').forEach(r => {
        const simRec = { ...r };
        let simDate = parseISO(simRec.nextDueDate);
        let processedCount = simRec.occurrencesProcessed || 0;
        
        // Walk through the occurrences for the remainder of this month
        while ((isBefore(simDate, monthEnd) || isSameDay(simDate, monthEnd)) && (!isBefore(simDate, today))) {
            if (simRec.totalOccurrences && processedCount >= simRec.totalOccurrences) break;
            
            committedTotal += getSmartAmount(simRec, simDate, history);
            simRec.amountType = getNextAmountTypeAfterPost(simRec.amountType);
            simDate = calculateNextDate(simDate, simRec.frequency, simRec.customInterval, simRec.customUnit);
            processedCount++;
        }
    });

    return committedTotal;
};

export const calculateCategoryMonthlyAverage = (category: string, history: Transaction[], monthsToAverage: number = 12): number => {
  const now = new Date();
  const totalsByMonth: Record<string, number> = {};
  
  for (let i = 0; i < monthsToAverage; i++) {
    const targetMonthDate = subMonths(now, i);
    const monthKey = format(targetMonthDate, 'yyyy-MM');
    totalsByMonth[monthKey] = 0;
  }

  let earliestDate: Date | null = null;

  history.forEach(t => {
    if (t.category === category && t.type === 'expense') {
      const tDate = parseISO(t.date);
      const monthKey = format(tDate, 'yyyy-MM');
      if (totalsByMonth[monthKey] !== undefined) {
        totalsByMonth[monthKey] += t.amount;
        if (!earliestDate || tDate < earliestDate) earliestDate = tDate;
      }
    }
  });

  const monthValues = Object.values(totalsByMonth);
  const totalSpent = monthValues.reduce((a, b) => a + b, 0);
  
  if (totalSpent === 0) return 0;

  let divisor = monthsToAverage;
  if (earliestDate) {
    const monthsElapsed = differenceInCalendarMonths(now, earliestDate) + 1;
    divisor = Math.min(monthsToAverage, Math.max(1, monthsElapsed));
  }

  return totalSpent / divisor;
};

export const getEffectiveCategoryBudget = (budget: SmartCategoryBudget, history: Transaction[]): number => {
  if (budget.useAverage) {
    const avg = calculateCategoryMonthlyAverage(budget.categoryName, history);
    return avg > 0 ? avg : budget.monthlyLimit;
  }
  return budget.monthlyLimit;
};

/**
 * Predicts balance issues over the next 45 days.
 */
export const calculateBalanceAlerts = (
  accounts: Account[],
  transactions: Transaction[],
  recurring: RecurringTransaction[]
): BalanceAlert[] => {
    const alerts: BalanceAlert[] = [];
    const today = startOfDay(new Date());
    const horizon = addDays(today, 45);

    // Initial current balances
    const currentBalances: Record<string, number> = {};
    accounts.forEach(a => currentBalances[a.id] = a.initialBalance);

    transactions.forEach(t => {
        if (parseISO(t.date) <= today) {
            if (t.type === TransactionType.INCOME) currentBalances[t.accountId] += t.amount;
            else if (t.type === TransactionType.EXPENSE) currentBalances[t.accountId] -= t.amount;
            else if (t.type === TransactionType.TRANSFER && t.toAccountId) {
                currentBalances[t.accountId] -= t.amount;
                currentBalances[t.toAccountId] += t.amount;
            }
        }
    });

    // Forecast per day
    const workingBalances = { ...currentBalances };
    const activeRecs = recurring.filter(r => r.isActive).map(r => ({
        ...r,
        simDate: parseISO(r.nextDueDate),
        simProcessedCount: r.occurrencesProcessed || 0
    }));

    for (let i = 1; i <= 45; i++) {
        const simDate = addDays(today, i);
        const dateStr = format(simDate, 'yyyy-MM-dd');

        // Apply future manual transactions
        transactions.filter(t => t.date === dateStr).forEach(t => {
            if (t.type === TransactionType.INCOME) workingBalances[t.accountId] += t.amount;
            else if (t.type === TransactionType.EXPENSE) workingBalances[t.accountId] -= t.amount;
            else if (t.type === TransactionType.TRANSFER && t.toAccountId) {
                workingBalances[t.accountId] -= t.amount;
                workingBalances[t.toAccountId] += t.amount;
            }
        });

        // Apply recurring
        activeRecs.forEach(r => {
            if (isSameDay(r.simDate, simDate)) {
                // Skip if we've already hit the limit
                if (r.totalOccurrences && r.simProcessedCount >= r.totalOccurrences) return;

                const amount = getSmartAmount(r, simDate, transactions);
                r.amountType = getNextAmountTypeAfterPost(r.amountType);
                if (r.type === TransactionType.INCOME) workingBalances[r.accountId] += amount;
                else if (r.type === TransactionType.EXPENSE) workingBalances[r.accountId] -= amount;
                else if (r.type === TransactionType.TRANSFER && r.toAccountId) {
                    workingBalances[r.accountId] -= amount;
                    workingBalances[r.toAccountId] += amount;
                }

                r.simProcessedCount++;
                // Advance to next occurrence (only once!)
                r.simDate = calculateNextDate(r.simDate, r.frequency, r.customInterval, r.customUnit);

                if (workingBalances[r.accountId] < 0) {
                    const acc = accounts.find(a => a.id === r.accountId);
                    if (acc && (acc.type === 'checking' || acc.type === 'cash')) {
                        // Only add one alert per account (the first violation)
                        if (!alerts.some(a => a.accountId === acc.id)) {
                            alerts.push({
                                accountId: acc.id,
                                accountName: acc.name,
                                date: dateStr,
                                projectedBalance: workingBalances[r.accountId],
                                triggerPayee: r.payee,
                                triggerAmount: amount,
                                severity: workingBalances[r.accountId] < -1000 ? 'critical' : 'warning'
                            });
                        }
                    }
                }
            }
        });
    }

    return alerts;
};

export const PAST_DATE_WARNING_DAYS = 60;

/**
 * Returns how many calendar days in the past `dateStr` is when it exceeds
 * `thresholdDays` (and differs from `originalDate` when editing an existing entry),
 * or `null` if no warning is needed.
 */
export const getPastDateWarningDays = (
  dateStr: string,
  originalDate?: string | null,
  thresholdDays: number = PAST_DATE_WARNING_DAYS
): number | null => {
  if (!dateStr) return null;
  if (originalDate && dateStr === originalDate) return null;
  const parsed = parseISO(dateStr);
  if (Number.isNaN(parsed.getTime())) return null;
  const daysAgo = differenceInCalendarDays(startOfDay(new Date()), startOfDay(parsed));
  return daysAgo > thresholdDays ? daysAgo : null;
};
