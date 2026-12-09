import React, { useState, useMemo, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  RecurringTransaction, TransactionType, Frequency, Account,
  AmountType, Transaction, TransactionRule
} from '@useful-apps/shared/types';
import {
  Plus, Trash2, Edit2, Clock, CheckCircle, ArrowRightLeft,
  Play, Filter, RotateCcw, RefreshCw, Search, X
} from 'lucide-react';
import { categorizeTransaction } from '@useful-apps/shared/services';
import { formatCurrency, sortAccounts } from '@useful-apps/shared/utils';
import { format } from 'date-fns';

export interface MobileRecurringManagerProps {
  recurring: RecurringTransaction[];
  accounts: Account[];
  categories: string[];
  rules: TransactionRule[];
  transactions?: Transaction[];
  selectedAccountId?: string | null;
  onAddRecurring: (r: RecurringTransaction) => Promise<void>;
  onEditRecurring: (r: RecurringTransaction) => Promise<void>;
  onDeleteRecurring: (id: string) => Promise<void>;
  onAddCategory: (category: string) => void;
  onManualProcess?: () => void;
  onMoveSingle?: (r: RecurringTransaction) => void;
}

export const MobileRecurringManager: React.FC<MobileRecurringManagerProps> = ({
  recurring,
  accounts,
  categories,
  rules,
  transactions = [],
  selectedAccountId = null,
  onAddRecurring,
  onEditRecurring,
  onDeleteRecurring,
  onAddCategory,
  onManualProcess,
  onMoveSingle
}) => {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  // Filtering state
  const [showFilters, setShowFilters] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterCategory, setFilterCategory] = useState('');
  const [filterAccount, setFilterAccount] = useState('');
  const [filterType, setFilterType] = useState('');
  const [filterMinAmount, setFilterMinAmount] = useState('');

  // Recurring Form
  const [amount, setAmount] = useState('');
  const [originalAmount, setOriginalAmount] = useState('');
  const [amountType, setAmountType] = useState<AmountType>(AmountType.FIXED);
  const [payee, setPayee] = useState('');
  const [notes, setNotes] = useState('');
  const [category, setCategory] = useState('');
  const [customCategory, setCustomCategory] = useState('');
  const [type, setType] = useState<TransactionType>(TransactionType.EXPENSE);
  const [frequency, setFrequency] = useState<Frequency>(Frequency.MONTHLY);
  const [customInterval, setCustomInterval] = useState('1');
  const [customUnit, setCustomUnit] = useState<'day' | 'week' | 'month' | 'year'>('month');
  const [startDate, setStartDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [accountId, setAccountId] = useState('');
  const [toAccountId, setToAccountId] = useState('');
  const [totalOccurrences, setTotalOccurrences] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);

  // Type-ahead states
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
    const recMatches = recurring.filter(r => (r.payee || '').toLowerCase().trim() === normalized);

    const combined = [...matches, ...recMatches];
    if (combined.length > 0) {
      const counts: Record<string, number> = {};
      combined.forEach(m => counts[m.category] = (counts[m.category] || 0) + 1);
      const topCategory = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];

      if (categories.includes(topCategory)) {
        setCategory(topCategory);
        setCustomCategory('');
      } else if (topCategory !== 'Transfer') {
        setCategory('Other');
        setCustomCategory(topCategory);
      }
    }
  };

  const handlePayeeInputChange = (value: string) => {
    setPayee(value);
    if (value.length > 0) {
      const distinct = Array.from(new Set([
        ...transactions.map(t => (t.payee || (t as any).description || '') as string),
        ...recurring.map(r => (r.payee || '') as string)
      ])).filter(p => !!p);
      const filtered = distinct.filter(p => p.toLowerCase().includes(value.toLowerCase())).slice(0, 5);
      setPayeeSuggestions(filtered);
      setShowPayeeSuggestions(true);
    } else {
      setShowPayeeSuggestions(false);
    }
  };

  const handleSelectPayeeSuggestion = (selected: string) => {
    setPayee(selected);
    setShowPayeeSuggestions(false);
    lookupHistoricalCategory(selected);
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

  const getPayeeName = (r: any) => r.payee || r.description || '';

  const resetForm = () => {
    setEditingId(null);
    setAmount('');
    setOriginalAmount('');
    setPayee('');
    setNotes('');
    setCategory('');
    setCustomCategory('');
    setType(TransactionType.EXPENSE);
    setFrequency(Frequency.MONTHLY);
    setStartDate(format(new Date(), 'yyyy-MM-dd'));
    setAccountId('');
    setToAccountId('');
    setAmountType(AmountType.FIXED);
    setCustomInterval('1');
    setCustomUnit('month');
    setTotalOccurrences('');
    setPayeeSuggestions([]);
    setShowPayeeSuggestions(false);
    setCategorySuggestions([]);
    setShowCategorySuggestions(false);
  };

  const handleOpenModal = (r?: RecurringTransaction) => {
    if (r) {
      const rAny = r as any;
      setEditingId(r.id);
      setAmount(r.amount.toString());
      setOriginalAmount(r.amount.toString());
      setAmountType(r.amountType || AmountType.FIXED);
      setPayee(r.payee || rAny.description || '');
      setNotes(r.notes || '');
      setCategory(categories.includes(r.category) ? r.category : 'Other');
      if (!categories.includes(r.category) && r.type !== TransactionType.TRANSFER) setCustomCategory(r.category);
      setType(r.type);
      setFrequency(r.frequency);
      setCustomInterval(r.customInterval ? r.customInterval.toString() : '1');
      setCustomUnit(r.customUnit || 'month');
      setStartDate(r.nextDueDate || r.startDate || format(new Date(), 'yyyy-MM-dd'));
      setAccountId(r.accountId);
      setToAccountId(r.toAccountId || '');
      setTotalOccurrences(r.totalOccurrences ? r.totalOccurrences.toString() : '');
    } else {
      resetForm();
      const defaultAcc = selectedAccountId || (sortedAccounts.length > 0 ? sortedAccounts[0].id : '');
      setAccountId(defaultAcc);
    }
    setIsModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!amount || !payee || !accountId) return;
    setIsProcessing(true);

    let finalCategory = category === 'Other' ? customCategory : category;
    if (type === TransactionType.TRANSFER) {
      finalCategory = 'Transfer';
    } else if (!finalCategory) {
      finalCategory = await categorizeTransaction(payee, parseFloat(amount), transactions, rules, categories);
    }

    if (category === 'Other' && customCategory && !categories.includes(customCategory)) {
      onAddCategory(customCategory);
    }

    const recData: RecurringTransaction = {
      id: editingId || crypto.randomUUID(),
      amount: parseFloat(amount),
      amountType,
      payee,
      notes: notes.trim() || undefined,
      category: finalCategory || 'כללי',
      type,
      accountId,
      toAccountId: type === TransactionType.TRANSFER ? toAccountId : undefined,
      frequency,
      customInterval: frequency === Frequency.CUSTOM ? parseInt(customInterval) : undefined,
      customUnit: frequency === Frequency.CUSTOM ? customUnit : undefined,
      startDate: editingId ? (recurring.find(r => r.id === editingId)?.startDate || startDate) : startDate,
      nextDueDate: startDate,
      isActive: true,
      totalOccurrences: totalOccurrences ? parseInt(totalOccurrences) : undefined,
      occurrencesProcessed: editingId ? (recurring.find(r => r.id === editingId)?.occurrencesProcessed || 0) : 0
    };

    if (editingId) await onEditRecurring(recData);
    else await onAddRecurring(recData);

    setIsProcessing(false);
    setIsModalOpen(false);
    resetForm();
  };

  const resetFilters = () => {
    setSearchTerm('');
    setFilterCategory('');
    setFilterAccount('');
    setFilterType('');
    setFilterMinAmount('');
  };

  const filteredRecurring = useMemo(() => {
    return recurring
      .filter(r => {
        if (!r.isActive) return false;
        if (selectedAccountId && r.accountId !== selectedAccountId && r.toAccountId !== selectedAccountId) return false;

        const pName = getPayeeName(r).toLowerCase();
        if (searchTerm && !pName.includes(searchTerm.toLowerCase()) && !(r.notes || '').toLowerCase().includes(searchTerm.toLowerCase())) {
          return false;
        }
        if (filterCategory && r.category !== filterCategory) return false;
        if (!selectedAccountId && filterAccount && r.accountId !== filterAccount && r.toAccountId !== filterAccount) {
          return false;
        }
        if (filterType && r.type !== filterType) return false;
        if (filterMinAmount) {
          const min = parseFloat(filterMinAmount);
          if (!isNaN(min) && r.amount < min) return false;
        }
        return true;
      })
      .sort((a, b) => (a.nextDueDate || '').localeCompare(b.nextDueDate || ''));
  }, [recurring, selectedAccountId, searchTerm, filterCategory, filterAccount, filterType, filterMinAmount]);

  const totalMonthlyCommitted = useMemo(() => {
    return recurring
      .filter(r => r.isActive && r.type === TransactionType.EXPENSE)
      .filter(r => !selectedAccountId || r.accountId === selectedAccountId)
      .reduce((sum, r) => {
        let multiplier = 1;
        switch (r.frequency) {
          case Frequency.WEEKLY: multiplier = 52 / 12; break;
          case Frequency.BIWEEKLY: multiplier = 26 / 12; break;
          case Frequency.MONTHLY: multiplier = 1; break;
          case Frequency.BIMONTHLY: multiplier = 0.5; break;
          case Frequency.QUARTERLY: multiplier = 1 / 3; break;
          case Frequency.YEARLY: multiplier = 1 / 12; break;
          case Frequency.CUSTOM: {
            const interval = r.customInterval || 1;
            const unit = r.customUnit || 'month';
            if (unit === 'day') multiplier = (365 / 12) / interval;
            else if (unit === 'week') multiplier = (52 / 12) / interval;
            else if (unit === 'month') multiplier = 1 / interval;
            else if (unit === 'year') multiplier = (1 / 12) / interval;
            break;
          }
        }
        return sum + r.amount * multiplier;
      }, 0);
  }, [recurring, selectedAccountId]);

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (filterCategory) count++;
    if (!selectedAccountId && filterAccount) count++;
    if (filterType) count++;
    if (filterMinAmount) count++;
    return count;
  }, [filterCategory, selectedAccountId, filterAccount, filterType, filterMinAmount]);

  return (
    <div className="space-y-3 pb-24 max-w-2xl mx-auto animate-fade-in">
      {/* Top Dark Summary Card: Monthly Commitment + Run Processing + Add */}
      <div className="bg-slate-900 text-white p-4 rounded-3xl shadow-lg flex items-center justify-between gap-3">
        <div>
          <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Monthly Commitment</p>
          <p className="text-xl font-black text-white leading-tight mt-0.5">{formatCurrency(totalMonthlyCommitted)}</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={onManualProcess}
            className="px-3.5 py-2.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white rounded-2xl text-xs font-black flex items-center gap-1.5 transition-all active:scale-95"
          >
            <Play size={13} fill="currentColor" />
            <span>Run Processing</span>
          </button>
          <button
            onClick={() => handleOpenModal()}
            className="bg-orange-600 hover:bg-orange-500 text-white px-3.5 py-2.5 rounded-2xl flex items-center gap-1.5 text-xs font-black shadow-md transition-all active:scale-95"
          >
            <Plus size={16} />
            <span>New</span>
          </button>
        </div>
      </div>

      {/* Sticky Search + Filter Bar */}
      <div className="sticky top-0 z-20 bg-gray-50/95 backdrop-blur-sm pt-1 pb-1.5 space-y-2">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
            <input
              type="text"
              placeholder="Search commitment..."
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
        </div>

        {/* Collapsible Filter Drawer */}
        {showFilters && (
          <div className="p-3.5 bg-white border border-gray-200 rounded-2xl shadow-lg space-y-3 animate-fade-in">
            <div className="flex items-center justify-between border-b border-gray-100 pb-2">
              <span className="text-xs font-black text-gray-700 uppercase tracking-wider">Filter Commitments</span>
              <button
                onClick={resetFilters}
                className="text-xs font-black text-red-600 flex items-center gap-1 uppercase"
              >
                <RotateCcw size={12} /> Reset
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {!selectedAccountId && (
                <div>
                  <label className="block text-[10px] font-black text-gray-400 uppercase mb-1">Account</label>
                  <select
                    value={filterAccount}
                    onChange={e => setFilterAccount(e.target.value)}
                    className="w-full p-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-semibold"
                  >
                    <option value="">All Accounts</option>
                    {sortedAccounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                </div>
              )}
              <div>
                <label className="block text-[10px] font-black text-gray-400 uppercase mb-1">Category</label>
                <select
                  value={filterCategory}
                  onChange={e => setFilterCategory(e.target.value)}
                  className="w-full p-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-semibold"
                >
                  <option value="">All Categories</option>
                  {categories.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-black text-gray-400 uppercase mb-1">Type</label>
                <select
                  value={filterType}
                  onChange={e => setFilterType(e.target.value)}
                  className="w-full p-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-semibold"
                >
                  <option value="">All Types</option>
                  <option value={TransactionType.EXPENSE}>Expense</option>
                  <option value={TransactionType.INCOME}>Income</option>
                  <option value={TransactionType.TRANSFER}>Transfer</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-black text-gray-400 uppercase mb-1">Min Amount</label>
                <input
                  type="number"
                  value={filterMinAmount}
                  onChange={e => setFilterMinAmount(e.target.value)}
                  placeholder="0.00"
                  className="w-full p-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-semibold"
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Recurring Commitments Cards List */}
      {filteredRecurring.length === 0 ? (
        <div className="bg-white rounded-3xl p-8 text-center border border-gray-100 shadow-sm">
          <p className="text-sm font-black text-gray-400 uppercase tracking-wider">No active recurring commitments</p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredRecurring.map(r => {
            const sourceAcc = accounts.find(a => a.id === r.accountId);
            const destAcc = accounts.find(a => a.id === r.toAccountId);
            const processed = r.occurrencesProcessed || 0;
            const totalOcc = r.totalOccurrences || 0;
            const installmentPct = totalOcc > 0 ? Math.min(100, (processed / totalOcc) * 100) : 0;

            return (
              <div
                key={r.id}
                className="bg-white p-4 rounded-2xl border border-gray-100 shadow-sm space-y-3 transition-all"
              >
                {/* Top Row: Payee & Amount */}
                <div className="flex justify-between items-start gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <h4 className="font-black text-sm text-gray-900 truncate">{getPayeeName(r)}</h4>
                      {r.amountType && r.amountType !== AmountType.FIXED && (
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-black uppercase ${
                            r.amountType === AmountType.FIXED_THEN_AVERAGE || r.amountType === AmountType.FIXED_THEN_LAST_YEAR
                              ? 'bg-orange-100 text-orange-700'
                              : 'bg-brand-50 text-brand-700'
                          }`}
                        >
                          {r.amountType === AmountType.AVERAGE
                            ? 'Smart Avg'
                            : r.amountType === AmountType.LAST_YEAR
                            ? 'Smart YoY'
                            : r.amountType === AmountType.FIXED_THEN_LAST_YEAR
                            ? 'Override → YoY'
                            : 'Override → Avg'}
                        </span>
                      )}
                    </div>
                    {r.notes && (
                      <p className="text-xs text-gray-400 italic mt-0.5 line-clamp-1">{r.notes}</p>
                    )}
                  </div>

                  <div
                    className={`font-black text-sm tabular-nums shrink-0 ${
                      r.type === 'income'
                        ? 'text-green-600'
                        : r.type === 'transfer'
                        ? 'text-blue-600'
                        : 'text-red-600'
                    }`}
                  >
                    {r.type === 'income' ? '+' : r.type === 'transfer' ? '⇄ ' : '-'}
                    {formatCurrency(r.amount, sourceAcc?.currency)}
                  </div>
                </div>

                {/* Middle Row: Next Due, Frequency, Account, Category */}
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="px-2 py-0.5 bg-slate-100 text-slate-700 rounded-md font-bold">
                    Next Due: {r.nextDueDate}
                  </span>
                  <span className="px-2 py-0.5 bg-brand-50 text-brand-700 rounded-md font-bold flex items-center gap-1">
                    <Clock size={11} />
                    {r.frequency === Frequency.CUSTOM ? `${r.customInterval} ${r.customUnit}` : r.frequency}
                  </span>
                  <span className="px-2 py-0.5 bg-gray-50 border border-gray-200 rounded-md text-[10px] font-black text-gray-500 uppercase">
                    {r.category}
                  </span>
                  {r.type === TransactionType.TRANSFER ? (
                    <span className="px-2 py-0.5 bg-blue-50 text-blue-700 rounded-md font-bold flex items-center gap-1">
                      {sourceAcc?.name} <ArrowRightLeft size={10} /> {destAcc?.name}
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 bg-gray-100 text-gray-600 rounded-md font-semibold">
                      {sourceAcc?.name}
                    </span>
                  )}
                </div>

                {/* Installments Progress Bar if totalOccurrences is set */}
                {totalOcc > 0 && (
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px] font-black text-brand-700 uppercase">
                      <span className="flex items-center gap-1">
                        <RotateCcw size={11} /> Installments Progress
                      </span>
                      <span>{processed} / {totalOcc} installments</span>
                    </div>
                    <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-brand-600 rounded-full transition-all"
                        style={{ width: `${installmentPct}%` }}
                      />
                    </div>
                  </div>
                )}

                {/* Bottom Action Buttons */}
                <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100">
                  <button
                    onClick={() => onMoveSingle?.(r)}
                    className="flex-1 py-2 px-3 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition-all active:scale-95"
                  >
                    <CheckCircle size={14} />
                    <span>Post Now</span>
                  </button>
                  <button
                    onClick={() => handleOpenModal(r)}
                    className="py-2 px-3.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl text-xs font-bold flex items-center gap-1 transition-all active:scale-95"
                  >
                    <Edit2 size={13} />
                    <span>Edit</span>
                  </button>
                  <button
                    onClick={() => confirm('Delete commitment?') && onDeleteRecurring(r.id)}
                    className="py-2 px-3 bg-red-50 hover:bg-red-100 text-red-600 rounded-xl text-xs font-bold flex items-center gap-1 transition-all active:scale-95"
                  >
                    <Trash2 size={13} />
                    <span>Delete</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Mobile Top-Aligned Commitment Modal (Portaled to document.body) */}
      {isModalOpen && createPortal(
        <div
          className="fixed inset-0 bg-slate-900/60 z-[9999] flex items-start justify-center p-2.5 pt-3 sm:pt-8 overflow-y-auto"
          style={{ height: '100dvh' }}
        >
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[92dvh] overflow-y-auto">
            <div className="p-4 border-b bg-gray-50 flex justify-between items-center sticky top-0 z-10">
              <h3 className="font-black text-base text-gray-800">
                {editingId ? 'Edit Commitment' : 'New Commitment'}
              </h3>
              <button
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 text-gray-400 hover:text-gray-600 rounded-xl bg-white border border-gray-200"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-4 space-y-4">
              {/* Segmented Commitment Type */}
              <div>
                <label className="block text-[10px] font-black text-gray-500 uppercase mb-1.5 ml-1">Commitment Type</label>
                <div className="grid grid-cols-3 gap-1.5 bg-gray-100 p-1 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setType(TransactionType.EXPENSE)}
                    className={`py-2 rounded-lg text-xs font-black transition-all ${
                      type === TransactionType.EXPENSE ? 'bg-red-600 text-white shadow' : 'text-gray-600'
                    }`}
                  >
                    Expense (-)
                  </button>
                  <button
                    type="button"
                    onClick={() => setType(TransactionType.INCOME)}
                    className={`py-2 rounded-lg text-xs font-black transition-all ${
                      type === TransactionType.INCOME ? 'bg-green-600 text-white shadow' : 'text-gray-600'
                    }`}
                  >
                    Income (+)
                  </button>
                  <button
                    type="button"
                    onClick={() => setType(TransactionType.TRANSFER)}
                    className={`py-2 rounded-lg text-xs font-black transition-all ${
                      type === TransactionType.TRANSFER ? 'bg-blue-600 text-white shadow' : 'text-gray-600'
                    }`}
                  >
                    Transfer (⇄)
                  </button>
                </div>
              </div>

              <div className="relative" ref={payeeRef}>
                <label className="block text-[10px] font-black text-gray-500 uppercase mb-1 ml-1">Payee</label>
                <input
                  type="text"
                  required
                  value={payee}
                  onChange={e => handlePayeeInputChange(e.target.value)}
                  onBlur={() => lookupHistoricalCategory(payee)}
                  onFocus={() => payee.length > 0 && setShowPayeeSuggestions(true)}
                  className="w-full p-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-brand-500 font-bold"
                  placeholder="e.g. Monthly Rent"
                />
                {showPayeeSuggestions && payeeSuggestions.length > 0 && (
                  <div className="absolute z-[110] w-full mt-1 bg-white border border-gray-200 rounded-xl shadow-xl overflow-hidden">
                    {payeeSuggestions.map((s, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => handleSelectPayeeSuggestion(s)}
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
                  <label className="block text-[10px] font-black text-gray-500 uppercase mb-1 ml-1">
                    {type === TransactionType.TRANSFER ? 'Source Account' : 'Account'}
                  </label>
                  <select
                    value={accountId}
                    onChange={e => setAccountId(e.target.value)}
                    className="w-full p-2.5 border border-gray-200 rounded-xl text-sm bg-white outline-none focus:ring-2 focus:ring-brand-500 font-bold"
                  >
                    <option value="">Select Account...</option>
                    {sortedAccounts.map(a => <option key={a.id} value={a.id}>{a.name} ({a.currency})</option>)}
                  </select>
                </div>

                {type === TransactionType.TRANSFER ? (
                  <div>
                    <label className="block text-[10px] font-black text-gray-500 uppercase mb-1 ml-1">Destination Account</label>
                    <select
                      required
                      value={toAccountId}
                      onChange={e => setToAccountId(e.target.value)}
                      className="w-full p-2.5 border border-gray-200 rounded-xl text-sm bg-white outline-none focus:ring-2 focus:ring-brand-500 font-bold"
                    >
                      <option value="">Select Account...</option>
                      {sortedAccounts.filter(a => a.id !== accountId).map(a => (
                        <option key={a.id} value={a.id}>{a.name} ({a.currency})</option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div>
                    <label className="block text-[10px] font-black text-gray-500 uppercase mb-1 ml-1">Category</label>
                    <select
                      value={category}
                      onChange={e => setCategory(e.target.value)}
                      className="w-full p-2.5 border border-gray-200 rounded-xl text-sm bg-white outline-none focus:ring-2 focus:ring-brand-500 font-bold"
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

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-black text-gray-500 uppercase mb-1 ml-1 flex items-center justify-between">
                    <span>Amount</span>
                    <select
                      value={
                        amountType === AmountType.FIXED_THEN_AVERAGE
                          ? AmountType.AVERAGE
                          : amountType === AmountType.FIXED_THEN_LAST_YEAR
                          ? AmountType.LAST_YEAR
                          : amountType
                      }
                      onChange={(e) => setAmountType(e.target.value as AmountType)}
                      className={`text-[10px] font-black uppercase outline-none py-0.5 px-1.5 rounded border cursor-pointer ${
                        amountType === AmountType.FIXED
                          ? 'bg-slate-100 border-slate-200 text-slate-600'
                          : 'bg-brand-50 border-brand-200 text-brand-600'
                      }`}
                    >
                      <option value={AmountType.FIXED}>Fixed</option>
                      <option value={AmountType.AVERAGE}>Smart Avg</option>
                      <option value={AmountType.LAST_YEAR}>Smart YoY</option>
                    </select>
                  </label>
                  <input
                    type="number"
                    required
                    min="0"
                    step="0.01"
                    value={amount}
                    onChange={(e) => {
                      const val = e.target.value;
                      setAmount(val);
                      if (val !== originalAmount && amountType === AmountType.AVERAGE) {
                        setAmountType(AmountType.FIXED_THEN_AVERAGE);
                      } else if (val === originalAmount && amountType === AmountType.FIXED_THEN_AVERAGE) {
                        setAmountType(AmountType.AVERAGE);
                      } else if (val !== originalAmount && amountType === AmountType.LAST_YEAR) {
                        setAmountType(AmountType.FIXED_THEN_LAST_YEAR);
                      } else if (val === originalAmount && amountType === AmountType.FIXED_THEN_LAST_YEAR) {
                        setAmountType(AmountType.LAST_YEAR);
                      }
                    }}
                    className={`w-full p-2.5 border rounded-xl text-sm outline-none focus:ring-2 focus:ring-brand-500 font-black ${
                      amountType === AmountType.FIXED_THEN_AVERAGE || amountType === AmountType.FIXED_THEN_LAST_YEAR
                        ? 'border-orange-300 bg-orange-50 text-orange-900'
                        : 'border-gray-200'
                    }`}
                  />
                  {(amountType === AmountType.FIXED_THEN_AVERAGE || amountType === AmountType.FIXED_THEN_LAST_YEAR) && (
                    <div className="mt-1 flex items-center justify-between gap-1">
                      <span className="text-[10px] text-orange-600 font-bold">
                        Next only → {amountType === AmountType.FIXED_THEN_LAST_YEAR ? 'Smart YoY' : 'Smart Avg'}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setAmountType(
                            amountType === AmountType.FIXED_THEN_LAST_YEAR
                              ? AmountType.LAST_YEAR
                              : AmountType.AVERAGE
                          );
                          setAmount(originalAmount);
                        }}
                        className="text-[10px] font-black text-orange-700 underline shrink-0"
                      >
                        Revert
                      </button>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-[10px] font-black text-gray-500 uppercase mb-1 ml-1">Installments</label>
                  <input
                    type="number"
                    value={totalOccurrences}
                    onChange={e => setTotalOccurrences(e.target.value)}
                    className="w-full p-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-brand-500 font-bold"
                    placeholder="Infinite"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-black text-gray-500 uppercase mb-1 ml-1">Frequency</label>
                  <select
                    value={frequency}
                    onChange={e => setFrequency(e.target.value as any)}
                    className="w-full p-2.5 border border-gray-200 rounded-xl text-sm bg-white outline-none focus:ring-2 focus:ring-brand-500 font-bold"
                  >
                    <option value={Frequency.MONTHLY}>Monthly</option>
                    <option value={Frequency.WEEKLY}>Weekly</option>
                    <option value={Frequency.BIWEEKLY}>Bi-Weekly</option>
                    <option value={Frequency.BIMONTHLY}>Every 2 Months</option>
                    <option value={Frequency.QUARTERLY}>Quarterly</option>
                    <option value={Frequency.YEARLY}>Yearly</option>
                    <option value={Frequency.CUSTOM}>Custom...</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-black text-gray-500 uppercase mb-1 ml-1">Start / Next Due</label>
                  <input
                    type="date"
                    required
                    value={startDate}
                    onChange={e => setStartDate(e.target.value)}
                    className="w-full p-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-brand-500 font-bold"
                  />
                </div>
              </div>

              {frequency === Frequency.CUSTOM && (
                <div className="grid grid-cols-2 gap-3 p-3 bg-slate-50 rounded-xl border border-slate-200">
                  <div>
                    <label className="block text-[10px] font-black text-gray-400 uppercase mb-1">Interval</label>
                    <input
                      type="number"
                      min="1"
                      value={customInterval}
                      onChange={e => setCustomInterval(e.target.value)}
                      className="w-full p-2 border border-gray-200 rounded-xl text-sm font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-black text-gray-400 uppercase mb-1">Unit</label>
                    <select
                      value={customUnit}
                      onChange={e => setCustomUnit(e.target.value as any)}
                      className="w-full p-2 border border-gray-200 rounded-xl text-sm bg-white font-bold"
                    >
                      <option value="day">Day(s)</option>
                      <option value="week">Week(s)</option>
                      <option value="month">Month(s)</option>
                      <option value="year">Year(s)</option>
                    </select>
                  </div>
                </div>
              )}

              <div>
                <label className="block text-[10px] font-black text-gray-500 uppercase mb-1 ml-1">Notes</label>
                <textarea
                  value={notes}
                  onChange={e => setNotes(e.target.value)}
                  className="w-full p-2.5 border border-gray-200 rounded-xl text-sm h-16 resize-none outline-none focus:ring-2 focus:ring-brand-500 font-medium"
                  placeholder="Optional details..."
                />
              </div>

              <button
                type="submit"
                disabled={isProcessing}
                className="w-full bg-slate-900 hover:bg-slate-800 text-white py-3.5 rounded-2xl font-black shadow-lg transition-all active:scale-95 flex items-center justify-center gap-2 uppercase tracking-widest text-xs"
              >
                {isProcessing ? (
                  <>
                    <RefreshCw size={16} className="animate-spin" /> Saving...
                  </>
                ) : (
                  'Save Commitment'
                )}
              </button>
            </form>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};
