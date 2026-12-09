import React, { useMemo, useState, useEffect } from 'react';
import {
  CartesianGrid, XAxis, YAxis, Tooltip, ResponsiveContainer,
  ReferenceLine, AreaChart, Area
} from 'recharts';
import { Transaction, TransactionType, Account, RecurringTransaction } from '@useful-apps/shared/types';
import { Activity, Wallet, Info, AlertTriangle, ArrowRight, X, Database, Server, RefreshCw, BarChart3 } from 'lucide-react';
import { formatCurrency, calculateNextDate, getNextAmountTypeAfterPost, getSmartAmount, sortAccounts, calculateBalanceAlerts } from '@useful-apps/shared/utils';
import { addDays, format, parseISO, startOfDay, subDays } from 'date-fns';
import { checkTableHealth } from '@useful-apps/shared/services';

const DISMISSED_ALERTS_KEY = 'financeflow_dismissed_alerts';

export interface MobileDashboardProps {
  transactions: Transaction[];
  recurring: RecurringTransaction[];
  accounts: Account[];
  selectedAccountId: string | null;
  isHistoryLoaded?: boolean;
}

export const MobileDashboard: React.FC<MobileDashboardProps> = ({
  transactions,
  recurring,
  accounts,
  selectedAccountId,
  isHistoryLoaded = true
}) => {
  const [showIndividualLines, setShowIndividualLines] = useState(true);
  const [dbUnhealthy, setDbUnhealthy] = useState(false);

  const [dismissedAlerts, setDismissedAlerts] = useState<string[]>(() => {
    try {
      const stored = sessionStorage.getItem(DISMISSED_ALERTS_KEY);
      return stored ? JSON.parse(stored) : [];
    } catch (e) {
      return [];
    }
  });

  useEffect(() => {
    const checkHealth = async () => {
      const health = await checkTableHealth();
      setDbUnhealthy(Object.values(health).some(v => v === false));
    };
    checkHealth();
  }, []);

  const balanceAlerts = useMemo(() => {
    const rawAlerts = calculateBalanceAlerts(accounts, transactions, recurring);
    return rawAlerts.filter(alert => !dismissedAlerts.includes(`${alert.accountId}-${alert.date}`));
  }, [accounts, transactions, recurring, dismissedAlerts]);

  const handleDismissAlert = (accountId: string, date: string) => {
    const alertId = `${accountId}-${date}`;
    const updated = [...dismissedAlerts, alertId];
    setDismissedAlerts(updated);
    sessionStorage.setItem(DISMISSED_ALERTS_KEY, JSON.stringify(updated));
  };

  const displayCurrency = selectedAccountId
    ? (accounts.find(a => a.id === selectedAccountId)?.currency || 'ILS')
    : (accounts[0]?.currency || 'ILS');

  const balances = useMemo(() => {
    const accBalances: Record<string, number> = {};
    accounts.forEach(a => accBalances[a.id] = a.initialBalance || 0);
    const todayStr = format(new Date(), 'yyyy-MM-dd');
    transactions.forEach(t => {
      if (t.date > todayStr) return;
      if (t.type === TransactionType.INCOME) accBalances[t.accountId] += t.amount;
      else if (t.type === TransactionType.EXPENSE) accBalances[t.accountId] -= t.amount;
      else if (t.type === TransactionType.TRANSFER) {
        accBalances[t.accountId] -= t.amount;
        if (t.toAccountId && accBalances[t.toAccountId] !== undefined) accBalances[t.toAccountId] += t.amount;
      }
    });
    return accBalances;
  }, [transactions, accounts]);

  const liquidAccountBarData = useMemo(() => {
    const liquidTypes = ['checking', 'credit', 'cash'];
    return sortAccounts(accounts)
      .filter(a => liquidTypes.includes(a.type))
      .filter(a => (!selectedAccountId || a.id === selectedAccountId))
      .map(a => ({ id: a.id, name: a.name, type: a.type, balance: balances[a.id] || 0, color: a.color, currency: a.currency || displayCurrency }))
      .sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance));
  }, [accounts, balances, selectedAccountId, displayCurrency]);

  const totalLiquidNet = useMemo(() => {
    return liquidAccountBarData.reduce((sum, item) => sum + item.balance, 0);
  }, [liquidAccountBarData]);

  const maxAbsLiquidBalance = useMemo(() => {
    if (liquidAccountBarData.length === 0) return 1;
    return Math.max(...liquidAccountBarData.map(a => Math.abs(a.balance)), 1);
  }, [liquidAccountBarData]);

  // Liquidity Trend: specifically 2 weeks ago (-14 days) to 1 month ahead (+30 days)
  const balanceHistory = useMemo(() => {
    const isLiquid = (a: Account) => a.type === 'checking' || a.type === 'credit' || a.type === 'cash';
    const targetAccountIds = selectedAccountId
      ? [selectedAccountId]
      : accounts.filter(a => a.currency === displayCurrency && isLiquid(a)).map(a => a.id);
    if (targetAccountIds.length === 0) return [];

    const today = startOfDay(new Date());
    const todayStr = format(today, 'yyyy-MM-dd');
    const currentBalancesAtHistory: Record<string, number> = {};
    targetAccountIds.forEach(id => {
      currentBalancesAtHistory[id] = accounts.find(a => a.id === id)?.initialBalance || 0;
    });

    const txByDate = new Map<string, Transaction[]>();
    transactions.forEach(t => {
      if (!txByDate.has(t.date)) txByDate.set(t.date, []);
      txByDate.get(t.date)!.push(t);

      if (t.date <= todayStr) {
        if (targetAccountIds.includes(t.accountId)) {
          if (t.type === TransactionType.INCOME) currentBalancesAtHistory[t.accountId] += t.amount;
          else currentBalancesAtHistory[t.accountId] -= t.amount;
        }
        if (t.toAccountId && targetAccountIds.includes(t.toAccountId)) {
          currentBalancesAtHistory[t.toAccountId] += t.amount;
        }
      }
    });

    const dataPoints: any[] = [];
    const getSum = (bals: Record<string, number>) => Object.values(bals).reduce((s, v) => s + v, 0);
    const tempBals = { ...currentBalancesAtHistory };
    const todaySum = getSum(tempBals);

    // Bridge point: Today has both 'balance' and 'forecast' so the solid and dashed lines connect seamlessly
    dataPoints.push({
      date: todayStr,
      displayDate: 'Today',
      balance: todaySum,
      forecast: todaySum,
      type: 'actual',
      ...tempBals
    });

    // Past 2 weeks (14 days)
    for (let i = 1; i <= 14; i++) {
      const dayToReverse = subDays(today, i - 1);
      const dayToReverseStr = format(dayToReverse, 'yyyy-MM-dd');
      const txsToReverse = txByDate.get(dayToReverseStr) || [];

      txsToReverse.forEach(t => {
        if (targetAccountIds.includes(t.accountId)) {
          if (t.type === TransactionType.INCOME) tempBals[t.accountId] -= t.amount;
          else tempBals[t.accountId] += t.amount;
        }
        if (t.toAccountId && targetAccountIds.includes(t.toAccountId)) {
          tempBals[t.toAccountId] -= t.amount;
        }
      });

      const d = subDays(today, i);
      const dStr = format(d, 'yyyy-MM-dd');
      dataPoints.unshift({
        date: dStr,
        displayDate: format(d, 'MMM d'),
        balance: getSum(tempBals),
        type: 'actual',
        ...tempBals
      });
    }

    // Future 1 month (30 days)
    const forecastBals = { ...currentBalancesAtHistory };
    const activeRecs = recurring
      .filter(r => r.isActive)
      .map(r => ({ ...r, nextStr: r.nextDueDate || format(new Date(), 'yyyy-MM-dd') }));

    for (let i = 1; i <= 30; i++) {
      const d = addDays(today, i);
      const dStr = format(d, 'yyyy-MM-dd');
      const todaysTxs = txByDate.get(dStr) || [];

      todaysTxs.forEach(t => {
        if (targetAccountIds.includes(t.accountId)) {
          if (t.type === TransactionType.INCOME) forecastBals[t.accountId] += t.amount;
          else forecastBals[t.accountId] -= t.amount;
        }
        if (t.toAccountId && targetAccountIds.includes(t.toAccountId)) {
          forecastBals[t.toAccountId] += t.amount;
        }
      });

      activeRecs.forEach(r => {
        if (r.nextStr === dStr) {
          const amt = getSmartAmount(r, d, transactions);
          r.amountType = getNextAmountTypeAfterPost(r.amountType);
          if (targetAccountIds.includes(r.accountId)) {
            if (r.type === TransactionType.INCOME) forecastBals[r.accountId] += amt;
            else forecastBals[r.accountId] -= amt;
          }
          if (r.toAccountId && targetAccountIds.includes(r.toAccountId)) {
            forecastBals[r.toAccountId] += amt;
          }
          const updatedDate = calculateNextDate(parseISO(r.nextStr), r.frequency, r.customInterval, r.customUnit);
          r.nextStr = format(updatedDate, 'yyyy-MM-dd');
        }
      });

      dataPoints.push({
        date: dStr,
        displayDate: format(d, 'MMM d'),
        forecast: getSum(forecastBals),
        type: 'forecast',
        ...forecastBals
      });
    }

    return dataPoints;
  }, [transactions, recurring, accounts, selectedAccountId, displayCurrency]);

  const trendSummary = useMemo(() => {
    if (balanceHistory.length === 0) return { twoWeeksAgo: 0, today: 0, oneMonthAhead: 0 };
    const first = balanceHistory[0];
    const todayPt = balanceHistory.find(p => p.displayDate === 'Today');
    const last = balanceHistory[balanceHistory.length - 1];
    return {
      twoWeeksAgo: first?.balance ?? 0,
      today: todayPt?.balance ?? 0,
      oneMonthAhead: last?.forecast ?? last?.balance ?? 0
    };
  }, [balanceHistory]);

  const tooltipStyle = {
    backgroundColor: '#ffffff',
    border: '1px solid #e2e8f0',
    borderRadius: '14px',
    boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.1)',
    padding: '10px 12px',
    fontSize: '12px',
    zIndex: 1000
  };

  return (
    <div className="space-y-4 animate-fade-in pb-24 max-w-2xl mx-auto">
      {/* Syncing History Banner */}
      {!isHistoryLoaded && (
        <div className="bg-amber-500 text-white p-3.5 rounded-2xl shadow-md flex items-center gap-3">
          <div className="p-2 bg-white/20 rounded-xl shrink-0">
            <RefreshCw size={18} className="animate-spin" />
          </div>
          <div>
            <h2 className="text-xs font-black tracking-tight uppercase">Syncing History...</h2>
            <p className="text-amber-50 text-[11px] leading-snug">
              Loading full transaction history. Balances will update momentarily.
            </p>
          </div>
        </div>
      )}

      {/* DB Unhealthy Banner */}
      {dbUnhealthy && (
        <div className="bg-red-600 text-white p-4 rounded-2xl shadow-lg border-2 border-red-500/50 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-white/20 rounded-xl"><Server size={22} /></div>
            <div>
              <h2 className="text-sm font-black uppercase">Database Schema Error</h2>
              <p className="text-red-100 text-xs mt-0.5">Supabase tables need initialization.</p>
            </div>
          </div>
          <button
            onClick={() => window.dispatchEvent(new CustomEvent('changeTab', { detail: 'settings:db' }))}
            className="bg-white text-red-600 px-3 py-2 rounded-xl font-black uppercase text-xs shadow flex items-center gap-1 shrink-0"
          >
            Repair <ArrowRight size={14} />
          </button>
        </div>
      )}

      {/* Liquidity Gap Alerts */}
      {balanceAlerts.length > 0 && !dbUnhealthy && (
        <div className="space-y-2.5">
          {balanceAlerts.map((alert) => (
            <div
              key={`${alert.accountId}-${alert.date}`}
              className={`p-3.5 rounded-2xl border flex items-start justify-between gap-3 shadow-sm ${
                alert.severity === 'critical'
                  ? 'bg-red-50 border-red-200 text-red-900'
                  : 'bg-amber-50 border-amber-200 text-amber-900'
              }`}
            >
              <div className="flex items-start gap-3 flex-1 min-w-0">
                <div
                  className={`p-2 rounded-xl shrink-0 mt-0.5 ${
                    alert.severity === 'critical' ? 'bg-red-100 text-red-600' : 'bg-amber-100 text-amber-600'
                  }`}
                >
                  <AlertTriangle size={18} />
                </div>
                <div className="min-w-0">
                  <p className="font-black text-xs uppercase tracking-tight">Liquidity Gap Alert</p>
                  <p className="text-xs font-medium mt-0.5 leading-snug">
                    Your <strong>{alert.accountName}</strong> will hit{' '}
                    <span className="font-black">{formatCurrency(alert.projectedBalance, displayCurrency)}</span> on {alert.date}.
                  </p>
                </div>
              </div>
              <button
                onClick={() => handleDismissAlert(alert.accountId, alert.date)}
                className="p-1.5 hover:bg-black/5 rounded-lg shrink-0"
                aria-label="Dismiss alert"
              >
                <X size={16} />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* 1. LIQUIDITY TREND (-14d to +30d) */}
      <div className="bg-white p-4 rounded-3xl shadow-sm border border-gray-100">
        <div className="flex justify-between items-start gap-2 mb-3">
          <div>
            <h3 className="text-base font-black text-gray-800 flex items-center gap-2">
              <Activity size={18} className="text-brand-500" />
              Liquidity Trend
            </h3>
            <p className="text-[11px] text-gray-400 font-bold uppercase tracking-wider flex items-center gap-1 mt-0.5">
              <Info size={11} /> 2 Weeks Ago (-14d) → 1 Month Ahead (+30d)
            </p>
          </div>
          <button
            onClick={() => setShowIndividualLines(!showIndividualLines)}
            className={`text-[11px] font-black uppercase px-3 py-1.5 rounded-xl border transition-all shrink-0 ${
              showIndividualLines
                ? 'bg-brand-50 border-brand-200 text-brand-700'
                : 'bg-gray-50 border-gray-200 text-gray-500'
            }`}
          >
            {showIndividualLines ? 'Details: ON' : 'Details: OFF'}
          </button>
        </div>

        {/* Summary KPI Pills for the 45-Day Window */}
        <div className="grid grid-cols-3 gap-2 mb-3 text-center">
          <div className="bg-slate-50 border border-slate-100 rounded-2xl p-2">
            <div className="text-[10px] font-bold text-slate-400 uppercase">-14d (2w Ago)</div>
            <div className="text-xs font-black text-slate-700 mt-0.5 truncate">
              {formatCurrency(trendSummary.twoWeeksAgo, displayCurrency)}
            </div>
          </div>
          <div className="bg-sky-50 border border-sky-100 rounded-2xl p-2">
            <div className="text-[10px] font-black text-sky-600 uppercase">Today</div>
            <div className="text-xs font-black text-sky-900 mt-0.5 truncate">
              {formatCurrency(trendSummary.today, displayCurrency)}
            </div>
          </div>
          <div className="bg-purple-50 border border-purple-100 rounded-2xl p-2">
            <div className="text-[10px] font-black text-purple-600 uppercase">+30d (1m Ahead)</div>
            <div className="text-xs font-black text-purple-900 mt-0.5 truncate">
              {formatCurrency(trendSummary.oneMonthAhead, displayCurrency)}
            </div>
          </div>
        </div>

        <div className="h-[240px] -ml-3">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={balanceHistory} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="mobileColorNet" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#0ea5e9" stopOpacity={0.18} />
                  <stop offset="95%" stopColor="#0ea5e9" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
              <XAxis
                dataKey="displayDate"
                tick={{ fontSize: 10, fill: '#94a3b8', fontWeight: 700 }}
                axisLine={false}
                tickLine={false}
                interval={6}
              />
              <YAxis
                tick={{ fontSize: 10, fill: '#94a3b8' }}
                axisLine={false}
                tickLine={false}
                width={48}
                tickFormatter={(v) => (Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(0)}k` : v)}
              />
              <Tooltip
                contentStyle={tooltipStyle}
                formatter={(v: number, name: string) => [formatCurrency(v, displayCurrency), name]}
              />
              <ReferenceLine x="Today" stroke="#64748b" strokeDasharray="3 3" strokeWidth={1.5} />
              <Area
                type="monotone"
                dataKey="balance"
                stroke="#0ea5e9"
                strokeWidth={3}
                fill="url(#mobileColorNet)"
                name="Actual Net"
                isAnimationActive={false}
              />
              <Area
                type="monotone"
                dataKey="forecast"
                stroke="#8b5cf6"
                strokeWidth={3}
                strokeDasharray="6 4"
                fill="transparent"
                name="Forecast Net"
                isAnimationActive={false}
              />
              {showIndividualLines &&
                accounts
                  .filter(a => a.currency === displayCurrency && (a.type === 'checking' || a.type === 'credit' || a.type === 'cash'))
                  .map(acc => (
                    <Area
                      key={acc.id}
                      type="monotone"
                      dataKey={acc.id}
                      stroke={acc.color}
                      strokeWidth={1.5}
                      fill="transparent"
                      name={acc.name}
                      isAnimationActive={false}
                    />
                  ))}
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* 2. LIQUID ASSETS OVERVIEW */}
      <div className="bg-white p-4 rounded-3xl shadow-sm border border-gray-100">
        <div className="flex items-center justify-between gap-2 mb-4">
          <div className="flex items-center gap-2.5">
            <div className="p-2.5 bg-brand-50 text-brand-600 rounded-2xl">
              <Wallet size={18} />
            </div>
            <div>
              <h3 className="text-base font-black text-gray-800">Liquid Assets Overview</h3>
              <p className="text-[11px] text-gray-400 font-bold uppercase tracking-wider">
                Checking, Credit & Cash
              </p>
            </div>
          </div>
          <div className="text-right bg-slate-100 px-3 py-1.5 rounded-xl">
            <div className="text-[10px] font-bold text-slate-400 uppercase">Total Liquid</div>
            <div className={`text-xs font-black ${totalLiquidNet >= 0 ? 'text-slate-900' : 'text-red-600'}`}>
              {formatCurrency(totalLiquidNet, displayCurrency)}
            </div>
          </div>
        </div>

        {liquidAccountBarData.length === 0 ? (
          <div className="flex flex-col items-center justify-center text-center p-6 border-2 border-dashed border-slate-100 rounded-2xl">
            <BarChart3 size={36} className="text-slate-200 mb-2" />
            <p className="text-xs font-black text-slate-400 uppercase tracking-widest">No Liquid Accounts Defined</p>
          </div>
        ) : (
          <div className="space-y-3.5">
            {liquidAccountBarData.map((acc) => {
              const widthPct = Math.max(6, Math.min(100, (Math.abs(acc.balance) / maxAbsLiquidBalance) * 100));
              const isNegative = acc.balance < 0;
              return (
                <div key={acc.id} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-3 h-3 rounded-full shrink-0"
                        style={{ backgroundColor: acc.color || '#0ea5e9' }}
                      />
                      <span className="font-bold text-slate-800 truncate">{acc.name}</span>
                      <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-slate-100 text-slate-500">
                        {acc.type}
                      </span>
                    </div>
                    <span className={`font-black tabular-nums shrink-0 ${isNegative ? 'text-red-600' : 'text-slate-900'}`}>
                      {formatCurrency(acc.balance, acc.currency)}
                    </span>
                  </div>
                  <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-500"
                      style={{
                        width: `${widthPct}%`,
                        backgroundColor: acc.color || (isNegative ? '#ef4444' : '#0ea5e9')
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
