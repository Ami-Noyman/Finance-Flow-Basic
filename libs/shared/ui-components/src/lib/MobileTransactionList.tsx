import React, { useState, useMemo, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Transaction, TransactionType, Account, TransactionRule } from '@useful-apps/shared/types';
import {
  Plus, Trash2, Search, Edit2, ArrowRightLeft, CheckSquare, Square,
  Filter, RotateCcw, RefreshCw, X, AlertTriangle
} from 'lucide-react';
import { categorizeTransaction } from '@useful-apps/shared/services';
import { formatCurrency, sortAccounts, getPastDateWarningDays } from '@useful-apps/shared/utils';
import { format, subMonths, startOfMonth } from 'date-fns';

export interface MobileTransactionListProps {
  transactions: Transaction[];
  accounts: Account[];
  categories: string[];
  rules: TransactionRule[];
  selectedAccountId: string | null;
  onAddTransaction: (t: Transaction, makeRecurring?: boolean) => Promise<void>;
  onAddCategory: (category: string) => void;
  onEditTransaction: (t: Transaction, makeRecurring?: boolean) => Promise<void>;
  onDeleteTransaction: (id: string) => Promise<void>;
}

export const MobileTransactionList: React.FC<MobileTransactionListProps> = ({
  transactions,
  accounts,
  categories,
  rules,
  selectedAccountId,
  onAddTransaction,
  onEditTransaction,
  onDeleteTransaction,
  onAddCategory
}) => {
  const defaultStartDate = useMemo(() => format(startOfMonth(subMonths(new Date(), 1)), 'yyyy-MM-dd'), []);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [originalDate, setOriginalDate] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [showFilters, setShowFilters] = useState(false);

  const [filterDateFrom, setFilterDateFrom] = useState(defaultStartDate);
  const [filterDateTo, setFilterDateTo] = useState('');
  const [filterMinAmount, setFilterMinAmount] = useState('');
  const [filterMaxAmount, setFilterMaxAmount] = useState('');
  const [filterCategory, setFilterCategory] = useState('');
  const [filterAccount, setFilterAccount] = useState('');
  const [filterPayee, setFilterPayee] = useState('');

  const [amount, setAmount] = useState('');
  const [payee, setPayee] = useState('');
  const [notes, setNotes] = useState('');
  const [category, setCategory] = useState('');
  const [customCategory, setCustomCategory] = useState('');
  const [type, setType] = useState<TransactionType>(TransactionType.EXPENSE);
  const [date, setDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [formAccountId, setFormAccountId] = useState('');
  const [toAccountId, setToAccountId] = useState('');
  const [isAutoCategorizing, setIsAutoCategorizing] = useState(false);
  const [isReconciled, setIsReconciled] = useState(false);
  const [makeRecurring, setMakeRecurring] = useState(false);

  const [payeeSuggestions, setPayeeSuggestions] = useState<string[]>([]);
  const [showPayeeSuggestions, setShowPayeeSuggestions] = useState(false);
  const [categorySuggestions, setCategorySuggestions] = useState<string[]>([]);
  const [showCategorySuggestions, setShowCategorySuggestions] = useState(false);

  const sortedAccounts = useMemo(() => sortAccounts(accounts), [accounts]);

  const payeeRef = useRef<HTMLDivElement>(null);
  const categoryInputRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (payeeRef.current && !payeeRef.current.contains(event.target as Node)) {
        setShowPayeeSuggestions(false);
      }
      if (categoryInputRef.current && !categoryInputRef.current.contains(event.target as Node)) {
        setShowCategorySuggestions(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const lookupHistoricalCategory = (payeeName: string) => {
    if (!payeeName) return;
    const normalized = payeeName.toLowerCase().trim();

    const matchedRule = rules.find(r => r.isActive && normalized.includes(r.payeePattern.toLowerCase()));
    if (matchedRule) {
      setCategory(matchedRule.category);
      setCustomCategory('');
      return;
    }

    const matches = transactions.filter(t => (t.payee || (t as any).description || '').toLowerCase().trim() === normalized);
    if (matches.length > 0) {
      const counts: Record<string, number> = {};
      matches.forEach(m => counts[m.category] = (counts[m.category] || 0) + 1);
      const topCategory = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];

      if (categories.includes(topCategory)) {
        setCategory(topCategory);
        setCustomCategory('');
      } else {
        setCategory('Other');
        setCustomCategory(topCategory);
      }
    }
  };

  const handlePayeeChange = (value: string) => {
    setPayee(value);
    if (value.length > 0) {
      const payeesMapped = transactions.map(t => (t.payee || (t as any).description || '') as string).filter(p => !!p);
      const distinct: string[] = Array.from(new Set<string>(payeesMapped));
      const filtered = distinct.filter(p => p.toLowerCase().includes(value.toLowerCase())).slice(0, 5);
      setPayeeSuggestions(filtered);
      setShowPayeeSuggestions(true);
    } else {
      setShowPayeeSuggestions(false);
    }
  };

  const handleSelectPayee = (selectedPayee: string) => {
    setPayee(selectedPayee);
    setShowPayeeSuggestions(false);
    lookupHistoricalCategory(selectedPayee);
  };

  const handleCategoryInputChange = (value: string) => {
    setCustomCategory(value);
    if (value.length > 0) {
      const filtered = categories.filter(c => c.toLowerCase().includes(value.toLowerCase())).slice(0, 5);
      setCategorySuggestions(filtered);
      setShowCategorySuggestions(true);
    } else {
      setShowCategorySuggestions(false);
    }
  };

  const resetForm = () => {
    setEditingId(null);
    setOriginalDate(null);
    setAmount('');
    setPayee('');
    setNotes('');
    setCategory('');
    setCustomCategory('');
    setType(TransactionType.EXPENSE);
    setDate(format(new Date(), 'yyyy-MM-dd'));
    setToAccountId('');
    setIsReconciled(false);
    setMakeRecurring(false);
    setPayeeSuggestions([]);
    setShowPayeeSuggestions(false);
    setCategorySuggestions([]);
    setShowCategorySuggestions(false);
  };

  const openNew = () => {
    resetForm();
    const defaultAcc = selectedAccountId || (sortedAccounts.length > 0 ? sortedAccounts[0].id : '');
    setFormAccountId(defaultAcc);
    setEditingId(null);
    setIsModalOpen(true);
  };

  const openEdit = (t: Transaction) => {
    setEditingId(t.id);
    setOriginalDate(t.date);
    setAmount(t.amount.toString());
    setPayee(t.payee || (t as any).description || '');
    setType(t.type);
    setDate(t.date);
    setFormAccountId(t.accountId);
    setToAccountId(t.toAccountId || '');
    setNotes(t.notes || '');
    if (categories.includes(t.category)) {
      setCategory(t.category);
      setCustomCategory('');
    } else if (t.category !== 'Transfer') {
      setCategory('Other');
      setCustomCategory(t.category);
    }
    setIsReconciled(t.isReconciled || false);
    setIsModalOpen(true);
  };

  const pastDateWarningDays = useMemo(
    () => getPastDateWarningDays(date, originalDate),
    [date, originalDate]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!amount || !payee || !formAccountId) return;

    if (pastDateWarningDays !== null) {
      const confirmed = window.confirm(
        `Warning: The selected date (${date}) is ${pastDateWarningDays} days in the past.\n\nPlease double-check the month and year. Are you sure you want to save this transaction on ${date}?`
      );
      if (!confirmed) return;
    }

    let finalCategory = category === 'Other' ? customCategory : category;

    if (type !== TransactionType.TRANSFER && !finalCategory) {
      setIsAutoCategorizing(true);
      finalCategory = await categorizeTransaction(payee, parseFloat(amount), transactions, rules, categories);
      setIsAutoCategorizing(false);
    } else if (type === TransactionType.TRANSFER) {
      finalCategory = 'Transfer';
    }

    if (category === 'Other' && customCategory && !categories.includes(customCategory)) {
      onAddCategory(customCategory);
    }

    const txData: Transaction = {
      id: editingId || crypto.randomUUID(),
      date,
      amount: parseFloat(amount),
      payee,
      notes: notes.trim() || undefined,
      category: finalCategory || 'כללי',
      type,
      accountId: formAccountId,
      toAccountId: type === TransactionType.TRANSFER ? toAccountId : undefined,
      isReconciled
    };

    if (editingId) await onEditTransaction(txData, makeRecurring);
    else await onAddTransaction(txData, makeRecurring);

    resetForm();
    setIsModalOpen(false);
  };

  const filteredTransactions = useMemo(() => {
    return transactions
      .filter(t => {
        const p = t.payee || (t as any).description || '';
        if (selectedAccountId && t.accountId !== selectedAccountId && t.toAccountId !== selectedAccountId) return false;
        if (!selectedAccountId && filterAccount) {
          if (t.accountId !== filterAccount && t.toAccountId !== filterAccount) return false;
        }
        if (searchTerm && !p.toLowerCase().includes(searchTerm.toLowerCase()) && !(t.notes || '').toLowerCase().includes(searchTerm.toLowerCase())) {
          return false;
        }
        if (filterPayee && !p.toLowerCase().includes(filterPayee.toLowerCase())) return false;
        if (filterCategory && t.category !== filterCategory) return false;
        if (filterDateFrom && t.date < filterDateFrom) return false;
        if (filterDateTo && t.date > filterDateTo) return false;
        if (filterMinAmount && t.amount < parseFloat(filterMinAmount)) return false;
        if (filterMaxAmount && t.amount > parseFloat(filterMaxAmount)) return false;
        return true;
      })
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [transactions, selectedAccountId, filterAccount, searchTerm, filterPayee, filterCategory, filterDateFrom, filterDateTo, filterMinAmount, filterMaxAmount]);

  const activeAccountId = selectedAccountId || filterAccount || null;
  const getAccountName = (id: string) => accounts.find(a => a.id === id)?.name || 'Unknown';
  const getCurrency = (id: string) => accounts.find(a => a.id === id)?.currency || 'ILS';

  const runningBalanceMap = useMemo(() => {
    if (accounts.length === 0) return new Map<string, number>();

    const balances: Record<string, number> = {};
    accounts.forEach(a => { balances[a.id] = a.initialBalance; });

    const indexed = transactions.map((t, i) => ({ t, i }));
    indexed.sort((a, b) => {
      const dateDiff = a.t.date.localeCompare(b.t.date);
      if (dateDiff !== 0) return dateDiff;
      return b.i - a.i;
    });

    const map = new Map<string, number>();
    indexed.forEach(({ t }) => {
      if (t.type === TransactionType.INCOME) {
        balances[t.accountId] = (balances[t.accountId] ?? 0) + t.amount;
      } else if (t.type === TransactionType.EXPENSE) {
        balances[t.accountId] = (balances[t.accountId] ?? 0) - t.amount;
      } else if (t.type === TransactionType.TRANSFER) {
        balances[t.accountId] = (balances[t.accountId] ?? 0) - t.amount;
        if (t.toAccountId) {
          balances[t.toAccountId] = (balances[t.toAccountId] ?? 0) + t.amount;
          map.set(`${t.id}:to`, balances[t.toAccountId]);
        }
      }
      map.set(t.id, balances[t.accountId]);
    });

    return map;
  }, [accounts, transactions]);

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (filterDateFrom) count++;
    if (filterDateTo) count++;
    if (filterCategory) count++;
    if (!selectedAccountId && filterAccount) count++;
    if (filterPayee) count++;
    if (filterMinAmount) count++;
    if (filterMaxAmount) count++;
    return count;
  }, [filterDateFrom, filterDateTo, filterCategory, selectedAccountId, filterAccount, filterPayee, filterMinAmount, filterMaxAmount]);

  return (
    <div className="space-y-3 pb-24 max-w-2xl mx-auto animate-fade-in">
      {/* Sticky Search + Filter + New Entry Bar */}
      <div className="sticky top-0 z-20 bg-gray-50/95 backdrop-blur-sm pt-1 pb-2 space-y-2">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
            <input
              type="text"
              placeholder="Search payee..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-9 pr-8 py-2.5 bg-white border border-gray-200 rounded-2xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-brand-500 shadow-sm"
            />
            {searchTerm && (
              <button
                onClick={() => setSearchTerm('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
              >
                <X size={14} />
              </button>
            )}
          </div>

          <button
            onClick={() => setShowFilters(!showFilters)}
            className={`flex items-center gap-1.5 px-3.5 py-2.5 rounded-2xl border text-xs font-black uppercase tracking-wider transition-all shadow-sm shrink-0 ${
              showFilters
                ? 'bg-brand-600 border-brand-700 text-white'
                : 'bg-white border-gray-200 text-gray-700'
            }`}
          >
            <Filter size={14} />
            <span>Filter</span>
            {activeFilterCount > 0 && (
              <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${showFilters ? 'bg-white text-brand-700' : 'bg-brand-100 text-brand-700'}`}>
                {activeFilterCount}
              </span>
            )}
          </button>

          <button
            onClick={openNew}
            className="flex items-center justify-center gap-1.5 bg-slate-900 hover:bg-slate-800 text-white px-4 py-2.5 rounded-2xl shadow-md text-xs font-black uppercase tracking-wider active:scale-95 transition-all shrink-0"
          >
            <Plus size={16} />
            <span>New</span>
          </button>
        </div>

        <div className="flex items-center justify-between px-1">
          <span className="text-[11px] font-black text-gray-400 uppercase tracking-wider">
            {selectedAccountId ? `Account: ${getAccountName(selectedAccountId)}` : 'Consolidated View'}
          </span>
          <span className="text-[11px] font-black text-gray-400 uppercase tracking-wider">
            {filteredTransactions.length} records
          </span>
        </div>

        {/* Collapsible Filter Drawer */}
        {showFilters && (
          <div className="p-3.5 bg-white border border-gray-200 rounded-2xl shadow-lg space-y-3 animate-fade-in">
            <div className="flex items-center justify-between border-b border-gray-100 pb-2">
              <span className="text-xs font-black text-gray-700 uppercase tracking-wider">Filter Transactions</span>
              <button
                onClick={() => {
                  setFilterDateFrom('');
                  setFilterDateTo('');
                  setFilterCategory('');
                  setFilterAccount('');
                  setFilterMinAmount('');
                  setFilterMaxAmount('');
                  setFilterPayee('');
                }}
                className="text-xs font-black text-red-600 flex items-center gap-1 uppercase"
              >
                <RotateCcw size={12} /> Reset All
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[10px] font-black text-gray-400 uppercase mb-1">Date From</label>
                <input
                  type="date"
                  value={filterDateFrom}
                  onChange={e => setFilterDateFrom(e.target.value)}
                  className="w-full p-2 border border-gray-200 rounded-xl text-xs bg-gray-50 font-semibold"
                />
              </div>
              <div>
                <label className="block text-[10px] font-black text-gray-400 uppercase mb-1">Date To</label>
                <input
                  type="date"
                  value={filterDateTo}
                  onChange={e => setFilterDateTo(e.target.value)}
                  className="w-full p-2 border border-gray-200 rounded-xl text-xs bg-gray-50 font-semibold"
                />
              </div>
              <div>
                <label className="block text-[10px] font-black text-gray-400 uppercase mb-1">Category</label>
                <select
                  value={filterCategory}
                  onChange={e => setFilterCategory(e.target.value)}
                  className="w-full p-2 border border-gray-200 rounded-xl text-xs bg-gray-50 font-semibold"
                >
                  <option value="">All Categories</option>
                  {categories.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              {!selectedAccountId && (
                <div>
                  <label className="block text-[10px] font-black text-gray-400 uppercase mb-1">Account</label>
                  <select
                    value={filterAccount}
                    onChange={e => setFilterAccount(e.target.value)}
                    className="w-full p-2 border border-gray-200 rounded-xl text-xs bg-gray-50 font-semibold"
                  >
                    <option value="">All Accounts</option>
                    {sortedAccounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                </div>
              )}
              <div className={selectedAccountId ? 'col-span-1' : 'col-span-2'}>
                <label className="block text-[10px] font-black text-gray-400 uppercase mb-1">Payee Name</label>
                <input
                  type="text"
                  value={filterPayee}
                  onChange={e => setFilterPayee(e.target.value)}
                  placeholder="Filter by payee..."
                  className="w-full p-2 border border-gray-200 rounded-xl text-xs bg-gray-50 font-semibold"
                />
              </div>
              <div>
                <label className="block text-[10px] font-black text-gray-400 uppercase mb-1">Min Amount</label>
                <input
                  type="number"
                  value={filterMinAmount}
                  onChange={e => setFilterMinAmount(e.target.value)}
                  placeholder="0.00"
                  className="w-full p-2 border border-gray-200 rounded-xl text-xs bg-gray-50 font-semibold"
                />
              </div>
              <div>
                <label className="block text-[10px] font-black text-gray-400 uppercase mb-1">Max Amount</label>
                <input
                  type="number"
                  value={filterMaxAmount}
                  onChange={e => setFilterMaxAmount(e.target.value)}
                  placeholder="Any"
                  className="w-full p-2 border border-gray-200 rounded-xl text-xs bg-gray-50 font-semibold"
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Transaction Cards List */}
      {filteredTransactions.length === 0 ? (
        <div className="bg-white rounded-3xl p-8 text-center border border-gray-100 shadow-sm">
          <p className="text-sm font-black text-gray-400 uppercase tracking-wider">No transactions match your filters</p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredTransactions.map(t => {
            const isIncomingTransfer =
              t.type === TransactionType.TRANSFER &&
              activeAccountId !== null &&
              t.toAccountId === activeAccountId &&
              t.accountId !== activeAccountId;
            const runningBal = isIncomingTransfer
              ? runningBalanceMap.get(`${t.id}:to`)
              : runningBalanceMap.get(t.id);
            const displayAccountId = isIncomingTransfer && t.toAccountId ? t.toAccountId : t.accountId;

            return (
              <div
                key={t.id}
                className="bg-white p-3.5 rounded-2xl border border-gray-100 shadow-sm flex items-start justify-between gap-2.5 transition-all"
              >
                {/* Left: Reconciled Toggle + Payee/Meta */}
                <div className="flex items-start gap-2.5 min-w-0 flex-1">
                  <button
                    onClick={() => onEditTransaction({ ...t, isReconciled: !t.isReconciled })}
                    className={`mt-0.5 p-1 rounded-lg transition-colors shrink-0 ${
                      t.isReconciled ? 'text-green-600 bg-green-50' : 'text-gray-300 hover:text-gray-400 bg-gray-50'
                    }`}
                    title="Toggle Reconciled (R)"
                  >
                    {t.isReconciled ? <CheckSquare size={18} /> : <Square size={18} />}
                  </button>

                  <div className="min-w-0 flex-1" onClick={() => openEdit(t)}>
                    <div className="font-bold text-sm text-gray-900 truncate leading-snug">
                      {t.payee || (t as any).description}
                    </div>
                    <div className="text-xs text-gray-400 font-semibold mt-0.5">
                      {t.date}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                      <span className="px-2 py-0.5 bg-gray-100 rounded-md text-[10px] font-black uppercase text-gray-600 border border-gray-200">
                        {t.category}
                      </span>
                      {t.type === TransactionType.TRANSFER && t.toAccountId ? (
                        <span className="text-[11px] font-bold text-blue-600 flex items-center gap-1 truncate">
                          {getAccountName(t.accountId)} <ArrowRightLeft size={10} /> {getAccountName(t.toAccountId)}
                        </span>
                      ) : (
                        <span className="text-[11px] font-bold text-gray-400 truncate">
                          {getAccountName(t.accountId)}
                        </span>
                      )}
                    </div>
                    {t.notes && (
                      <div className="text-[11px] text-gray-400 italic mt-1 line-clamp-1">
                        {t.notes}
                      </div>
                    )}
                  </div>
                </div>

                {/* Right: Amount, Running Balance & Actions */}
                <div className="text-right shrink-0 flex flex-col items-end justify-between">
                  <div
                    className={`text-sm font-black tabular-nums ${
                      t.type === 'income'
                        ? 'text-green-600'
                        : t.type === 'transfer'
                        ? 'text-blue-600'
                        : 'text-red-600'
                    }`}
                  >
                    {t.type === 'income' ? '+' : t.type === 'transfer' ? '⇄ ' : '-'}
                    {formatCurrency(t.amount, getCurrency(t.accountId))}
                  </div>
                  <div
                    className={`text-[11px] font-bold tabular-nums mt-0.5 ${
                      runningBal === undefined
                        ? 'text-gray-300'
                        : runningBal >= 0
                        ? 'text-slate-500'
                        : 'text-red-500'
                    }`}
                  >
                    Bal: {runningBal !== undefined ? formatCurrency(runningBal, getCurrency(displayAccountId)) : '—'}
                  </div>
                  <div className="flex items-center gap-1 mt-2">
                    <button
                      onClick={() => openEdit(t)}
                      className="p-1.5 text-gray-400 hover:text-brand-600 bg-gray-50 rounded-lg"
                      aria-label="Edit transaction"
                    >
                      <Edit2 size={14} />
                    </button>
                    <button
                      onClick={() => confirm('Delete entry?') && onDeleteTransaction(t.id)}
                      className="p-1.5 text-gray-400 hover:text-red-600 bg-gray-50 rounded-lg"
                      aria-label="Delete transaction"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Mobile Top-Aligned Modal for Add / Edit Transaction (Portaled to document.body) */}
      {isModalOpen && createPortal(
        <div
          className="fixed inset-0 bg-black/60 z-[9999] flex items-start justify-center p-2.5 pt-3 sm:pt-8 overflow-y-auto"
          style={{ height: '100dvh' }}
        >
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[92dvh] overflow-y-auto">
            <div className="p-4 border-b border-gray-100 flex justify-between items-center bg-gray-50 sticky top-0 z-10">
              <h3 className="font-black text-base text-gray-800 tracking-tight">
                {editingId ? 'Edit Entry' : 'New Transaction Entry'}
              </h3>
              <button
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 text-gray-400 hover:text-gray-600 rounded-xl bg-white border border-gray-200"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-4 space-y-4">
              {/* Segmented Flow Type Control */}
              <div>
                <label className="block text-[10px] font-black text-gray-500 uppercase mb-1.5 ml-1">Flow Type</label>
                <div className="grid grid-cols-3 gap-1.5 bg-gray-100 p-1 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setType(TransactionType.EXPENSE)}
                    className={`py-2 rounded-lg text-xs font-black transition-all ${
                      type === TransactionType.EXPENSE
                        ? 'bg-red-600 text-white shadow'
                        : 'text-gray-600'
                    }`}
                  >
                    Expense (-)
                  </button>
                  <button
                    type="button"
                    onClick={() => setType(TransactionType.INCOME)}
                    className={`py-2 rounded-lg text-xs font-black transition-all ${
                      type === TransactionType.INCOME
                        ? 'bg-green-600 text-white shadow'
                        : 'text-gray-600'
                    }`}
                  >
                    Income (+)
                  </button>
                  <button
                    type="button"
                    onClick={() => setType(TransactionType.TRANSFER)}
                    className={`py-2 rounded-lg text-xs font-black transition-all ${
                      type === TransactionType.TRANSFER
                        ? 'bg-blue-600 text-white shadow'
                        : 'text-gray-600'
                    }`}
                  >
                    Transfer (⇄)
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-black text-gray-500 uppercase mb-1 ml-1">Amount</label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    placeholder="0.00"
                    value={amount}
                    onChange={e => setAmount(e.target.value)}
                    className="w-full p-2.5 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-brand-500 outline-none font-black"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black text-gray-500 uppercase mb-1 ml-1">Effective Date</label>
                  <input
                    type="date"
                    required
                    value={date}
                    onChange={e => setDate(e.target.value)}
                    className={`w-full p-2.5 border rounded-xl text-sm focus:ring-2 outline-none font-bold ${
                      pastDateWarningDays !== null
                        ? 'border-amber-400 bg-amber-50/50 focus:ring-amber-500'
                        : 'border-gray-200 focus:ring-brand-500'
                    }`}
                  />
                </div>
              </div>

              {pastDateWarningDays !== null && (
                <div className="flex items-start gap-2 p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold">
                  <AlertTriangle size={16} className="text-amber-600 shrink-0 mt-0.5" />
                  <span>
                    Date <strong>{date}</strong> is <strong>{pastDateWarningDays} days</strong> in the past. Please double-check the month and year before saving.
                  </span>
                </div>
              )}

              <div className="relative" ref={payeeRef}>
                <label className="block text-[10px] font-black text-gray-500 uppercase mb-1 ml-1">Payee</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Netflix"
                  value={payee}
                  onChange={e => handlePayeeChange(e.target.value)}
                  onBlur={() => lookupHistoricalCategory(payee)}
                  onFocus={() => payee.length > 0 && setShowPayeeSuggestions(true)}
                  className="w-full p-2.5 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-brand-500 outline-none font-bold"
                />
                {showPayeeSuggestions && payeeSuggestions.length > 0 && (
                  <div className="absolute z-[110] w-full mt-1 bg-white border border-gray-200 rounded-xl shadow-xl overflow-hidden">
                    {payeeSuggestions.map((s, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => handleSelectPayee(s)}
                        className="w-full text-left px-4 py-2.5 text-xs font-bold hover:bg-brand-50 text-gray-700 transition-colors border-b last:border-b-0"
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-black text-gray-500 uppercase mb-1 ml-1">Account</label>
                  <select
                    value={formAccountId}
                    onChange={e => setFormAccountId(e.target.value)}
                    className="w-full p-2.5 border border-gray-200 rounded-xl text-sm bg-white focus:ring-2 focus:ring-brand-500 outline-none font-bold"
                  >
                    {sortedAccounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                </div>

                {type === TransactionType.TRANSFER ? (
                  <div>
                    <label className="block text-[10px] font-black text-gray-500 uppercase mb-1 ml-1">To Account</label>
                    <select
                      required
                      value={toAccountId}
                      onChange={e => setToAccountId(e.target.value)}
                      className="w-full p-2.5 border border-gray-200 rounded-xl text-sm bg-white focus:ring-2 focus:ring-brand-500 outline-none font-bold"
                    >
                      <option value="">Select Destination...</option>
                      {sortedAccounts.filter(a => a.id !== formAccountId).map(a => (
                        <option key={a.id} value={a.id}>{a.name}</option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div className="relative">
                    <label className="block text-[10px] font-black text-gray-500 uppercase mb-1 ml-1">Category</label>
                    <select
                      value={category}
                      onChange={e => setCategory(e.target.value)}
                      className="w-full p-2.5 border border-gray-200 rounded-xl text-sm bg-white focus:ring-2 focus:ring-brand-500 outline-none font-bold"
                    >
                      <option value="">Auto-categorize</option>
                      {categories.map(c => <option key={c} value={c}>{c}</option>)}
                      <option value="Other">+ New Category...</option>
                    </select>
                  </div>
                )}
              </div>

              {type !== TransactionType.TRANSFER && category === 'Other' && (
                <div className="relative" ref={categoryInputRef}>
                  <label className="block text-[10px] font-black text-gray-500 uppercase mb-1 ml-1">New Category Name</label>
                  <input
                    type="text"
                    placeholder="Type Category Name..."
                    value={customCategory}
                    onChange={e => handleCategoryInputChange(e.target.value)}
                    onFocus={() => customCategory.length > 0 && setShowCategorySuggestions(true)}
                    className="w-full p-2.5 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-brand-500 outline-none font-bold"
                  />
                  {showCategorySuggestions && categorySuggestions.length > 0 && (
                    <div className="absolute z-[110] w-full mt-1 bg-white border border-gray-200 rounded-xl shadow-xl overflow-hidden">
                      {categorySuggestions.map((s, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => {
                            setCategory(s);
                            setCustomCategory('');
                            setShowCategorySuggestions(false);
                          }}
                          className="w-full text-left px-4 py-2.5 text-xs font-bold hover:bg-brand-50 text-gray-700 transition-colors border-b last:border-b-0"
                        >
                          {s}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div>
                <label className="block text-[10px] font-black text-gray-500 uppercase mb-1 ml-1">Notes (Optional)</label>
                <textarea
                  value={notes}
                  onChange={e => setNotes(e.target.value)}
                  placeholder="Transaction details..."
                  className="w-full p-2.5 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-brand-500 outline-none font-medium h-16 resize-none"
                />
              </div>

              <div className="flex items-center justify-between pt-1 px-1">
                <label className="flex items-center gap-2 cursor-pointer">
                  <div
                    onClick={() => setIsReconciled(!isReconciled)}
                    className={`w-10 h-5 rounded-full transition-all relative ${
                      isReconciled ? 'bg-green-500' : 'bg-gray-200'
                    }`}
                  >
                    <div
                      className={`absolute top-0.5 w-4 h-4 bg-white rounded-full transition-all ${
                        isReconciled ? 'translate-x-5' : 'translate-x-0.5'
                      }`}
                    />
                  </div>
                  <span className="text-xs font-black text-gray-600 uppercase">Reconciled (R)</span>
                </label>

                {!editingId && (
                  <label className="flex items-center gap-2 cursor-pointer">
                    <div
                      onClick={() => setMakeRecurring(!makeRecurring)}
                      className={`w-10 h-5 rounded-full transition-all relative ${
                        makeRecurring ? 'bg-brand-600' : 'bg-gray-200'
                      }`}
                    >
                      <div
                        className={`absolute top-0.5 w-4 h-4 bg-white rounded-full transition-all ${
                          makeRecurring ? 'translate-x-5' : 'translate-x-0.5'
                        }`}
                      />
                    </div>
                    <span className="text-xs font-black text-gray-600 uppercase">Make Recurring</span>
                  </label>
                )}
              </div>

              <button
                type="submit"
                disabled={isAutoCategorizing}
                className="w-full bg-brand-600 hover:bg-brand-700 text-white font-black py-3.5 rounded-2xl transition-all shadow-lg flex justify-center items-center gap-2 active:scale-95 uppercase tracking-widest text-xs"
              >
                {isAutoCategorizing ? <RefreshCw size={16} className="animate-spin" /> : 'Save Transaction'}
              </button>
            </form>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};
