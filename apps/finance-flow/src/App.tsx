
import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Sidebar, Dashboard, TransactionList, RecurringManager, ForecastView,
  GoalsManager, Settings, AssetClassDashboard, Auth, HelpPanel,
  MobileDashboard, MobileTransactionList, MobileRecurringManager
} from '@useful-apps/shared/ui-components';
import { Transaction, RecurringTransaction, Account, TransactionType, Frequency, AmountType, SmartCategoryBudget, Valuation, FinancialGoal, TransactionRule } from '@useful-apps/shared/types';
import {
  fetchTransactions, createAccount as saveAccountToDb, batchCreateAccounts, updateAccountsLinks, fetchAccounts, fetchRecurring, createRecurring, batchCreateRecurring, fetchCategories, createCategory, batchCreateCategories, deleteAccount as deleteAccountFromDb, deleteRecurring, deleteTransaction as deleteTx, clearAllUserData, batchCreateTransactions,
  fetchCategoryBudgets, batchCreateCategoryBudgets, saveCategoryBudget, deleteCategoryBudget, createTransaction, fetchValuations, batchCreateValuations, saveValuation, deleteValuation, createAccountSubType, batchCreateAccountSubTypes,
  fetchGoals, saveGoal, deleteGoal, batchCreateGoals, fetchRules, saveRule, deleteRule,
  initSupabase, isConfigured
} from '@useful-apps/shared/services';
import { ChevronDown, PiggyBank, ShieldCheck, LogOut, HelpCircle, Loader, CreditCard, Target, TrendingUp, RefreshCw, Zap, LayoutDashboard, List, Repeat, Monitor, Smartphone } from 'lucide-react';
import { calculateNextDate, getSmartAmount, sortAccounts } from '@useful-apps/shared/utils';
import { parseISO, format, startOfDay, isBefore, isSameDay, subMonths } from 'date-fns';
import { Chat } from "@google/genai";

const VIEW_MODE_OVERRIDE_KEY = 'financeflow_view_mode_override';

const detectMobileOrTabletDevice = (): boolean => {
  if (typeof window === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isMobileOrTabletUA = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile|Tablet/i.test(ua);
  const isIPadOS = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  const isMobileOrTabletViewport = window.innerWidth <= 1024;
  return isMobileOrTabletUA || isIPadOS || isMobileOrTabletViewport;
};

const App: React.FC = () => {
  const [session, setSession] = useState<any>(null);
  const [activeTab, setActiveTab] = useState('dashboard');
  const [isMobileView, setIsMobileView] = useState<boolean>(() => {
    try {
      const override = sessionStorage.getItem(VIEW_MODE_OVERRIDE_KEY);
      if (override === 'mobile') return true;
      if (override === 'full') return false;
    } catch (e) {}
    return detectMobileOrTabletDevice();
  });
  const [isSetup, setIsSetup] = useState(true);
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);
  const [restorationProgress, setRestorationProgress] = useState('');

  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [recurring, setRecurring] = useState<RecurringTransaction[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [categoryBudgets, setCategoryBudgets] = useState<SmartCategoryBudget[]>([]);
  const [valuations, setValuations] = useState<Valuation[]>([]);
  const [goals, setGoals] = useState<FinancialGoal[]>([]);
  const [rules, setRules] = useState<TransactionRule[]>([]);

  const [chatMessages, setChatMessages] = useState<{ role: 'user' | 'model'; text: string }[]>([]);
  const chatSessionRef = useRef<Chat | null>(null);
  const loadedUserIdRef = useRef<string | null>(null);

  const [isLoading, setIsLoading] = useState(true);
  const [isDataLoading, setIsDataLoading] = useState(false);
  const [isHistoryLoaded, setIsHistoryLoaded] = useState(false);
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null);
  const [financialInsight, setFinancialInsight] = useState<string | null>(null);

  const mainContentRef = useRef<HTMLDivElement>(null);

  const processDueRecurring = async (currentRecurring: RecurringTransaction[], currentTransactions: Transaction[]) => {
    if (!currentRecurring.length || !session?.user) return;

    const today = startOfDay(new Date());
    const newTransactions: Transaction[] = [];
    const updatedRecurring: RecurringTransaction[] = [];

    const workingRecurring = JSON.parse(JSON.stringify(currentRecurring)) as RecurringTransaction[];

    for (let r of workingRecurring) {
      if (!r.isActive) {
        continue;
      }

      let nextDue = parseISO(r.nextDueDate);

      let processedCount = r.occurrencesProcessed || 0;
      let hasUpdatedRule = false;

      while (isBefore(nextDue, today) || isSameDay(nextDue, today)) {
        if (r.totalOccurrences && processedCount >= r.totalOccurrences) {
          r.isActive = false;
          break;
        }

        const dateStr = format(nextDue, 'yyyy-MM-dd');
        // Check if this occurrence was already posted to transactions
        const alreadyExists = currentTransactions.some(
          t => t.recurringId === r.id && t.date === dateStr
        );

        if (!alreadyExists) {
          const amount = getSmartAmount(r, nextDue, currentTransactions);
          const newTx: Transaction = {
            id: crypto.randomUUID(),
            date: dateStr,
            amount,
            payee: r.payee,
            category: r.category,
            type: r.type,
            accountId: r.accountId,
            toAccountId: r.toAccountId,
            isRecurring: true,
            recurringId: r.id,
            isReconciled: false
          };
          newTransactions.push(newTx);
        }

        processedCount++;
        hasUpdatedRule = true;

        nextDue = calculateNextDate(nextDue, r.frequency, r.customInterval, r.customUnit);

        r.nextDueDate = format(nextDue, 'yyyy-MM-dd');
        r.occurrencesProcessed = processedCount;
        
        if (r.amountType === 'fixed_then_average') r.amountType = 'average';

        if (r.totalOccurrences && processedCount >= r.totalOccurrences) {
          r.isActive = false;
          break;
        }
      }

      if (hasUpdatedRule) {
        updatedRecurring.push(r);
      }
    }

    if (newTransactions.length > 0 || updatedRecurring.length > 0) {
      try {
        console.log(`[Recurring Engine] Persisting ${newTransactions.length} transactions and ${updatedRecurring.length} rule updates...`);
        if (newTransactions.length > 0) {
          await batchCreateTransactions(newTransactions);
        }
        if (updatedRecurring.length > 0) {
          await batchCreateRecurring(updatedRecurring);
        }

        if (newTransactions.length > 0) {
          setTransactions(prev => [...newTransactions, ...prev]);
        }
        if (updatedRecurring.length > 0) {
          setRecurring(prev => prev.map(old => {
            const found = updatedRecurring.find(u => u.id === old.id);
            return found ? found : old;
          }));
        }
        console.log("[Recurring Engine] Finished processing successfully.");
      } catch (e) {
        console.error("[Recurring Engine] ERROR:", e);
      }
    } else {
      console.log("[Recurring Engine] No due transactions found.");
    }
  };

  useEffect(() => {
    const handleTabChange = (e: any) => {
      if (e.detail) {
        const [tab] = e.detail.split(':');
        if (!['dashboard', 'transactions', 'recurring'].includes(tab)) {
          setIsMobileView(false);
        }
        setActiveTab(tab);
      }
    };
    window.addEventListener('changeTab', handleTabChange);
    return () => window.removeEventListener('changeTab', handleTabChange);
  }, []);

  useEffect(() => {
    const handleResize = () => {
      try {
        const override = sessionStorage.getItem(VIEW_MODE_OVERRIDE_KEY);
        if (override === 'mobile' || override === 'full') return;
      } catch (e) {}
      setIsMobileView(detectMobileOrTabletDevice());
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const handleToggleViewMode = (targetMobile: boolean) => {
    setIsMobileView(targetMobile);
    try {
      sessionStorage.setItem(VIEW_MODE_OVERRIDE_KEY, targetMobile ? 'mobile' : 'full');
    } catch (e) {}
    if (targetMobile && !['dashboard', 'transactions', 'recurring'].includes(activeTab)) {
      setActiveTab('dashboard');
    }
  };

  useEffect(() => {
    const supabase = initSupabase();
    if (!supabase) { setIsLoading(false); return; }

    supabase.auth.getSession().then(({ data: { session }, error }: any) => {
      console.log("[App] Initial getSession result:", session?.user?.email || "No session");
      if (error) {
        supabase.auth.signOut().then(() => { setSession(null); setIsLoading(false); });
        return;
      }
      setSession(session);
      setIsLoading(false);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      console.log("[App] onAuthStateChange event:", event, "Session present:", !!session);
      setSession(session);
    });

    // SAFETY TIMEOUT: Ensure loader doesn't hang forever
    const timer = setTimeout(() => {
      setIsLoading(prev => {
        if (prev) console.warn("[App] Force-closing loader after 10s safety timeout.");
        return false;
      });
    }, 10000);

    return () => {
      subscription.unsubscribe();
      clearTimeout(timer);
    };
  }, [isSetup]);

  useEffect(() => {
    if (session?.user) {
      if (loadedUserIdRef.current === session.user.id) {
        console.log("[App] Session updated but user ID same as loaded. Skipping redundant load.");
        return;
      }

      console.log("[App] Session updated, triggering primary loadData for:", session.user.id);
      loadedUserIdRef.current = session.user.id;
      setIsDataLoading(true);

      // SAFETY TIMEOUT for Interaction Guard
      const syncTimer = setTimeout(() => {
        setIsDataLoading(prev => {
          if (prev) console.warn("[App] Interaction Guard: Force-closing due to sync timeout.");
          return false;
        });
      }, 15000);

      // Phase 1: PRIORITY (Accounts, Recurring, Recent TXs)
      setIsHistoryLoaded(false);
      loadData(session.user.id, true).then(({ recurring: recs, transactions: txs }) => {
        console.log("[App] Priority data loaded, triggering initial rules process...");
        processDueRecurring(recs, txs).finally(() => {
          console.log("[App] Phase 1 Completion: Unlocking UI Interaction.");
          clearTimeout(syncTimer);
          setIsDataLoading(false);

          // Phase 2: BACKGROUND (History, Budgets, Goals, Vals)
          setTimeout(() => {
            console.log("[App] Starting Phase 2: Full History Sync...");
            loadData(session.user.id, false).then(() => {
              console.log("[App] Phase 2 Completion: Full History Synced.");
              setIsHistoryLoaded(true);
            }).catch(err => {
              console.error("[App] Phase 2 Sync Failed:", err);
            });
          }, 1000); // 1s breather
        });
      });
    } else {
      loadedUserIdRef.current = null;
      setIsHistoryLoaded(false);
    }
  }, [session]);

  const loadData = async (uid: string, priorityOnly: boolean = false) => {
    console.log(`[App] loadData (priorityOnly: ${priorityOnly}) starting...`);
    try {
      if (priorityOnly) {
        const twoMonthsAgo = format(subMonths(new Date(), 2), 'yyyy-MM-dd');
        const [accs, txs, recs, cats, rls] = await Promise.all([
          fetchAccounts(uid),
          fetchTransactions(uid, twoMonthsAgo),
          fetchRecurring(uid),
          fetchCategories(uid),
          fetchRules(uid)
        ]);

        const sortedAccs = sortAccounts(accs || []);
        setAccounts(sortedAccs);
        setTransactions(txs || []);
        setRecurring(recs || []);
        setCategories(cats || []);
        setRules(rls || []);

        return { recurring: recs || [], transactions: txs || [] };
      } else {
        // Deep Background Load
        const [fullTxs, budgets, vals, gls] = await Promise.all([
          fetchTransactions(uid),
          fetchCategoryBudgets(uid),
          fetchValuations(uid),
          fetchGoals(uid)
        ]);

        setTransactions(fullTxs || []);
        setCategoryBudgets(budgets || []);
        setValuations(vals || []);
        setGoals(gls || []);

        return { recurring: [], transactions: fullTxs || [] };
      }
    } catch (e: any) {
      console.error("[App] loadData ERROR:", e);
      if (!priorityOnly) {
        throw e;
      }
      return { recurring: [], transactions: [] };
    }
  };

  const handleRenameCategory = async (oldName: string, newName: string) => {
    const supabase = initSupabase();
    if (!supabase || !session?.user) return;
    const uid = session.user.id;
    try {
      await supabase.from('categories').update({ name: newName }).eq('name', oldName).eq('user_id', uid);
      await supabase.from('transactions').update({ category: newName }).eq('category', oldName).eq('user_id', uid);
      await supabase.from('recurring').update({ category: newName }).eq('category', oldName).eq('user_id', uid);
      await supabase.from('category_budgets').update({ category_name: newName }).eq('category_name', oldName).eq('user_id', uid);
      setCategories(prev => prev.map(c => c === oldName ? newName : c).sort());
      setTransactions(prev => prev.map(t => t.category === oldName ? { ...t, category: newName } : t));
      setRecurring(prev => prev.map(r => r.category === oldName ? { ...r, category: newName } : r));
      setCategoryBudgets(prev => prev.map(b => b.categoryName === oldName ? { ...b, categoryName: newName } : b));
    } catch (e) { console.error("Rename failed:", e); }
  };

  const handleCreateCategory = async (name: string) => {
    setCategories(prev => [...new Set([...prev, name])].sort());
    try { await createCategory(name); } catch (e) { console.error(e); }
  };

  const handleDeleteCategory = async (name: string) => {
    const supabase = initSupabase();
    if (!supabase || !session?.user) return;
    setCategories(prev => prev.filter(c => c !== name));
    try { await supabase.from('categories').delete().eq('name', name).eq('user_id', session.user.id); } catch (e) { console.error(e); }
  };

  const handleLogout = async () => {
    const supabase = initSupabase();
    if (supabase) await supabase.auth.signOut();
    setSession(null);
  };

  const handleSaveAccount = async (acc: Account) => { setAccounts(prev => sortAccounts(prev.some(a => a.id === acc.id) ? prev.map(a => a.id === acc.id ? acc : a) : [...prev, acc])); try { await saveAccountToDb(acc); } catch (e) { console.error(e); } };
  const handleDeleteAccount = async (id: string) => { if (accounts.length <= 1) return alert("Min 1 account required."); setAccounts(prev => prev.filter(a => a.id !== id)); try { await deleteAccountFromDb(id); } catch (e) { console.error(e); } };
  const handleSaveRule = async (r: TransactionRule) => { setRules(prev => prev.some(item => item.id === r.id) ? prev.map(item => item.id === r.id ? r : item) : [...prev, r]); try { await saveRule(r); } catch (e) { console.error(e); } };
  const handleDeleteRule = async (id: string) => { setRules(prev => prev.filter(r => r.id !== id)); try { await deleteRule(id); } catch (e) { console.error(e); } };

  const handleAddTransaction = async (newTx: Transaction, makeRec?: boolean) => {
    setTransactions(prev => [newTx, ...prev]);
    try {
      await createTransaction(newTx);
      if (makeRec) {
        const r: RecurringTransaction = {
          id: crypto.randomUUID(),
          amount: newTx.amount,
          payee: newTx.payee,
          category: newTx.category,
          type: newTx.type,
          accountId: newTx.accountId,
          toAccountId: newTx.toAccountId,
          frequency: Frequency.MONTHLY,
          startDate: newTx.date,
          nextDueDate: format(calculateNextDate(parseISO(newTx.date), Frequency.MONTHLY), 'yyyy-MM-dd'),
          isActive: true,
          occurrencesProcessed: 1 // We already processed the first one
        };
        await createRecurring(r);
        setRecurring(prev => [...prev, r]);
      }
    } catch (e) { console.error(e); }
  };

  const handleEditTransaction = async (tx: Transaction) => { setTransactions(prev => prev.map(t => t.id === tx.id ? tx : t)); try { await createTransaction(tx); } catch (e) { console.error(e); } };
  const handleDeleteTransaction = async (id: string) => { setTransactions(prev => prev.filter(t => t.id !== id)); try { await deleteTx(id); } catch (e) { console.error(e); } };
  const handleAddRecurring = async (r: RecurringTransaction) => { setRecurring(prev => [...prev, r]); try { await createRecurring(r); } catch (e) { console.error(e); } };
  const handleEditRecurring = async (r: RecurringTransaction) => { setRecurring(prev => prev.map(item => item.id === r.id ? r : item)); try { await createRecurring(r); } catch (e) { console.error(e); } };
  const handleDeleteRecurring = async (id: string) => { setRecurring(prev => prev.filter(r => r.id !== id)); try { await deleteRecurring(id); } catch (e) { console.error(e); } };
  const handleSaveValuation = async (v: Valuation) => { setValuations(prev => prev.some(item => item.id === v.id) ? prev.map(item => item.id === v.id ? v : item) : [...prev, v]); try { await saveValuation(v); } catch (e) { console.error(e); } };
  const handleDeleteValuation = async (id: string) => { setValuations(prev => prev.filter(v => v.id !== id)); try { await deleteValuation(id); } catch (e) { console.error(e); } };
  const handleSaveGoal = async (g: FinancialGoal) => { setGoals(prev => prev.some(item => item.id === g.id) ? prev.map(item => item.id === g.id ? g : item) : [...prev, g]); try { await saveGoal(g); } catch (e) { console.error(e); } };
  const handleDeleteGoal = async (id: string) => { setGoals(prev => prev.filter(g => g.id !== id)); try { await deleteGoal(id); } catch (e) { console.error(e); } };

  const handleMoveSingleRecurring = async (r: RecurringTransaction) => {
    const nextDue = parseISO(r.nextDueDate);
    const amount = getSmartAmount(r, nextDue, transactions);
    const newTx: Transaction = {
      id: crypto.randomUUID(),
      date: format(nextDue, 'yyyy-MM-dd'),
      amount,
      payee: r.payee,
      category: r.category,
      type: r.type,
      accountId: r.accountId,
      toAccountId: r.toAccountId,
      isRecurring: true,
      recurringId: r.id,
      isReconciled: false
    };

    const newNextDue = calculateNextDate(nextDue, r.frequency, r.customInterval, r.customUnit);
    const updatedCount = (r.occurrencesProcessed || 0) + 1;
    const isNowActive = r.totalOccurrences ? (updatedCount < r.totalOccurrences) : true;

    const updatedR: RecurringTransaction = {
      ...r,
      nextDueDate: format(newNextDue, 'yyyy-MM-dd'),
      occurrencesProcessed: updatedCount,
      isActive: isNowActive,
      amountType: r.amountType === 'fixed_then_average' ? ('average' as any) : r.amountType
    };

    try {
      await createTransaction(newTx);
      await createRecurring(updatedR);
      setTransactions(prev => [newTx, ...prev]);
      setRecurring(prev => prev.map(old => old.id === r.id ? updatedR : old));
    } catch (e) {
      alert("Failed to post transaction.");
    }
  };

  const handleRestoreData = async (data: any) => {
    setIsRestoring(true); setRestorationProgress('Preparing restoration...');
    try {
      await clearAllUserData();
      if (data.categories?.length) await batchCreateCategories(data.categories);
      if (data.accounts?.length) await batchCreateAccounts(data.accounts);
      if (data.transactions?.length) await batchCreateTransactions(data.transactions);
      if (data.recurring?.length) await batchCreateRecurring(data.recurring);
      if (data.valuations?.length) await batchCreateValuations(data.valuations);
      if (data.goals?.length) await batchCreateGoals(data.goals);
      if (data.rules?.length) for (const r of data.rules) await saveRule(r);
      if (session?.user) {
        await loadData(session.user.id, false);
      }
      alert("Data successfully restored from backup.");
    } catch (e: any) { alert("Restore failed: " + e.message); } finally { setIsRestoring(false); }
  };

  const renderMobileContent = () => {
    const sortedAccs = sortAccounts(accounts);
    switch (activeTab) {
      case 'transactions':
        return (
          <MobileTransactionList
            transactions={transactions}
            accounts={sortedAccs}
            categories={categories}
            rules={rules}
            selectedAccountId={selectedAccountId}
            onAddTransaction={handleAddTransaction}
            onEditTransaction={handleEditTransaction}
            onDeleteTransaction={handleDeleteTransaction}
            onAddCategory={handleCreateCategory}
          />
        );
      case 'recurring':
        return (
          <MobileRecurringManager
            recurring={recurring}
            accounts={sortedAccs}
            categories={categories}
            rules={rules}
            transactions={transactions}
            selectedAccountId={selectedAccountId}
            onAddRecurring={handleAddRecurring}
            onEditRecurring={handleEditRecurring}
            onDeleteRecurring={handleDeleteRecurring}
            onAddCategory={handleCreateCategory}
            onManualProcess={() => processDueRecurring(recurring, transactions)}
            onMoveSingle={handleMoveSingleRecurring}
          />
        );
      case 'dashboard':
      default:
        return (
          <MobileDashboard
            transactions={transactions}
            recurring={recurring}
            accounts={sortedAccs}
            selectedAccountId={selectedAccountId}
            isHistoryLoaded={isHistoryLoaded}
          />
        );
    }
  };

  const renderContent = () => {
    const sortedAccs = sortAccounts(accounts);
    const commonProps = { transactions, recurring, categoryBudgets, accounts: sortedAccs, goals, selectedAccountId, valuations, rules, isHistoryLoaded };
    switch (activeTab) {
      case 'dashboard': return <Dashboard {...commonProps} />;
      case 'transactions': return <TransactionList {...commonProps} categories={categories} onAddTransaction={handleAddTransaction} onEditTransaction={handleEditTransaction} onDeleteTransaction={handleDeleteTransaction} onAddCategory={handleCreateCategory} />;
      case 'recurring': return (
        <RecurringManager
          {...commonProps}
          categories={categories}
          onAddRecurring={handleAddRecurring}
          onEditRecurring={handleEditRecurring}
          onDeleteRecurring={handleDeleteRecurring}
          onSaveCategoryBudget={saveCategoryBudget}
          onDeleteCategoryBudget={deleteCategoryBudget}
          onAddCategory={handleCreateCategory}
          onManualProcess={() => processDueRecurring(recurring, transactions)}
          onMoveSingle={handleMoveSingleRecurring}
        />
      );
      case 'goals': return <GoalsManager goals={goals} accounts={sortedAccs} onSaveGoal={handleSaveGoal} onDeleteGoal={handleDeleteGoal} />;
      case 'savings': return <AssetClassDashboard title="Savings" accountType="savings" icon={PiggyBank} {...commonProps} onSaveValuation={handleSaveValuation} onDeleteValuation={handleDeleteValuation} />;
      case 'investments': return <AssetClassDashboard title="Investments" accountType="investment" icon={TrendingUp} {...commonProps} onSaveValuation={handleSaveValuation} onDeleteValuation={handleDeleteValuation} />;
      case 'pension': return <AssetClassDashboard title="Pension" accountType="pension" icon={ShieldCheck} {...commonProps} onSaveValuation={handleSaveValuation} onDeleteValuation={handleDeleteValuation} />;
      case 'liabilities': return <AssetClassDashboard title="Liabilities" accountType="loan" icon={CreditCard} {...commonProps} onSaveValuation={handleSaveValuation} onDeleteValuation={handleDeleteValuation} />;
      case 'forecast': return <ForecastView {...commonProps} insight={financialInsight} setInsight={setFinancialInsight} persistentChatMessages={chatMessages} onUpdateChatMessages={setChatMessages} chatSessionRef={chatSessionRef} />;
      case 'ai': return <ForecastView viewMode="ai" {...commonProps} insight={financialInsight} setInsight={setFinancialInsight} persistentChatMessages={chatMessages} onUpdateChatMessages={setChatMessages} chatSessionRef={chatSessionRef} />;
      case 'settings': return <Settings {...commonProps} categories={categories} onSaveAccount={handleSaveAccount} onDeleteAccount={handleDeleteAccount} onUpdateCategories={setCategories} onRenameCategory={handleRenameCategory} onRestoreData={handleRestoreData} onSaveRule={handleSaveRule} onDeleteRule={handleDeleteRule} onCreateCategory={handleCreateCategory} onDeleteCategory={handleDeleteCategory} />;
      default: return <Dashboard {...commonProps} />;
    }
  };

  if (isLoading) return <div className="flex h-screen w-screen items-center justify-center bg-gray-50 flex-col gap-4 text-orange-600"> <div className="w-8 h-8 border-2 border-current border-t-transparent rounded-full animate-spin"></div> <div>Loading your flow...</div> </div>;
  if (!session) return <Auth onConfigured={() => setIsSetup(true)} />;

  if (isMobileView) {
    const mobileTab = ['dashboard', 'transactions', 'recurring'].includes(activeTab) ? activeTab : 'dashboard';
    return (
      <div
        className="flex flex-col h-screen bg-gray-50 overflow-hidden font-sans text-gray-900 relative"
        style={{ height: '100dvh' }}
      >
        {/* Mobile & Tablet Top Orange Header + Always-Visible Top Navigation Tabs */}
        <header className="bg-orange-600 border-b border-orange-700 px-3.5 pt-2.5 pb-2 shadow-md z-40 shrink-0 space-y-2.5">
          <div className="flex justify-between items-center gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <h1 className="text-base font-black text-white capitalize truncate">
                {mobileTab}
              </h1>
              {(isDataLoading || !isHistoryLoaded) && (
                <span className="flex items-center gap-1 px-2 py-0.5 bg-white/20 rounded-full text-[10px] font-black text-white uppercase tracking-wider animate-pulse shrink-0">
                  <RefreshCw size={10} className="animate-spin" />
                  Sync
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {/* Touch-friendly Account Filter Select */}
              <select
                value={selectedAccountId || ''}
                onChange={(e) => setSelectedAccountId(e.target.value || null)}
                className="bg-orange-700 text-white text-xs font-bold px-2 py-1.5 rounded-xl border border-orange-800 outline-none max-w-[130px] truncate cursor-pointer"
                aria-label="Select Account"
              >
                <option value="">All Accounts</option>
                {sortAccounts(accounts).map(acc => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name}
                  </option>
                ))}
              </select>

              {/* Toggle to Full Desktop View */}
              <button
                onClick={() => handleToggleViewMode(false)}
                className="flex items-center gap-1 bg-white/15 hover:bg-white/25 text-white px-2.5 py-1.5 rounded-xl text-xs font-bold transition-all"
                title="Switch to Full Desktop View"
              >
                <Monitor size={14} />
                <span>Full View</span>
              </button>

              <button
                onClick={handleLogout}
                className="p-1.5 text-white/85 hover:text-white rounded-xl"
                title="Logout"
              >
                <LogOut size={18} />
              </button>
            </div>
          </div>

          {/* Always-Visible Top 3-Tab Switcher (Never obscured by mobile browser bars) */}
          <div className="grid grid-cols-3 gap-1.5 bg-orange-700/70 p-1 rounded-xl">
            <button
              onClick={() => setActiveTab('dashboard')}
              className={`flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-black transition-all ${
                mobileTab === 'dashboard'
                  ? 'bg-white text-orange-700 shadow-sm'
                  : 'text-orange-100 hover:bg-white/10'
              }`}
            >
              <LayoutDashboard size={14} />
              <span>Dashboard</span>
            </button>
            <button
              onClick={() => setActiveTab('transactions')}
              className={`flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-black transition-all ${
                mobileTab === 'transactions'
                  ? 'bg-white text-orange-700 shadow-sm'
                  : 'text-orange-100 hover:bg-white/10'
              }`}
            >
              <List size={14} />
              <span>Transactions</span>
            </button>
            <button
              onClick={() => setActiveTab('recurring')}
              className={`flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-black transition-all ${
                mobileTab === 'recurring'
                  ? 'bg-white text-orange-700 shadow-sm'
                  : 'text-orange-100 hover:bg-white/10'
              }`}
            >
              <Repeat size={14} />
              <span>Recurring</span>
            </button>
          </div>
        </header>

        {/* Scrollable Mobile Content Area */}
        <main className="flex-1 overflow-y-auto p-3.5 pb-28" ref={mainContentRef}>
          {renderMobileContent()}
        </main>

        {/* Fixed Mobile Bottom Navigation Bar (Pinned to visual viewport bottom) */}
        <nav
          className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 px-3 pt-2 grid grid-cols-3 gap-2 shadow-[0_-4px_12px_rgba(0,0,0,0.08)] z-40"
          style={{ paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom))' }}
        >
          <button
            onClick={() => setActiveTab('dashboard')}
            className={`flex flex-col items-center justify-center py-1.5 rounded-2xl transition-all ${
              mobileTab === 'dashboard'
                ? 'bg-orange-50 text-orange-600 font-black'
                : 'text-gray-500 font-bold hover:bg-gray-50'
            }`}
          >
            <LayoutDashboard size={20} />
            <span className="text-[11px] mt-0.5">Dashboard</span>
          </button>

          <button
            onClick={() => setActiveTab('transactions')}
            className={`flex flex-col items-center justify-center py-1.5 rounded-2xl transition-all ${
              mobileTab === 'transactions'
                ? 'bg-orange-50 text-orange-600 font-black'
                : 'text-gray-500 font-bold hover:bg-gray-50'
            }`}
          >
            <List size={20} />
            <span className="text-[11px] mt-0.5">Transactions</span>
          </button>

          <button
            onClick={() => setActiveTab('recurring')}
            className={`flex flex-col items-center justify-center py-1.5 rounded-2xl transition-all ${
              mobileTab === 'recurring'
                ? 'bg-orange-50 text-orange-600 font-black'
                : 'text-gray-500 font-bold hover:bg-gray-50'
            }`}
          >
            <Repeat size={20} />
            <span className="text-[11px] mt-0.5">Recurring</span>
          </button>
        </nav>
      </div>
    );
  }

  return (
    <div className="flex h-screen bg-gray-50 overflow-hidden font-sans text-gray-900 relative">
      <Sidebar activeTab={activeTab} setActiveTab={setActiveTab} />
      <main className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <header className="bg-orange-600 border-b border-orange-700 px-6 py-3 flex justify-between items-center shadow-sm z-10">
          <h1 className="text-xl font-bold text-white capitalize flex items-center gap-2">
            {activeTab}
            <span className="ml-2 px-2 py-0.5 bg-white/20 rounded text-[10px] font-black text-white/60 select-none">V18</span>
            {(isDataLoading || !isHistoryLoaded) && (
              <span className="flex items-center gap-1 px-2 py-0.5 bg-white/20 rounded text-[10px] font-black uppercase tracking-widest animate-pulse">
                <RefreshCw size={10} className="animate-spin" />
                {isDataLoading ? 'Syncing' : 'Syncing History'}
              </span>
            )}
          </h1>
          <div className="flex items-center gap-3">
            <button
              onClick={() => handleToggleViewMode(true)}
              className="flex items-center gap-1.5 bg-white/15 hover:bg-white/25 text-white px-3 py-1.5 rounded-lg text-xs font-bold transition-all"
              title="Switch to Mobile View"
            >
              <Smartphone size={15} />
              <span>Mobile View</span>
            </button>
            <button onClick={() => setIsHelpOpen(true)} className="p-2 text-white/80 hover:text-white"><HelpCircle size={20} /></button>
            <div className="relative group">
              <div className="flex items-center gap-2 cursor-pointer bg-orange-700 px-3 py-1.5 rounded-lg border border-orange-800 text-white text-sm font-medium">
                {selectedAccountId ? accounts.find(a => a.id === selectedAccountId)?.name : 'All Accounts'} <ChevronDown size={16} />
              </div>
              <div className="absolute right-0 top-full mt-2 w-56 bg-white border border-gray-100 rounded-xl shadow-xl opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all z-50">
                <button onClick={() => setSelectedAccountId(null)} className="w-full text-left px-4 py-3 text-sm hover:bg-gray-50 border-b">All Accounts</button>
                {accounts.map(acc => (<button key={acc.id} onClick={() => setSelectedAccountId(acc.id)} className="w-full text-left px-4 py-3 text-sm hover:bg-gray-50"> {acc.name} </button>))}
              </div>
            </div>
            <button onClick={handleLogout} className="text-white/80 hover:text-white"><LogOut size={18} /></button>
          </div>
        </header>
        <div className="flex-1 overflow-auto p-4 lg:p-8" ref={mainContentRef}>
          <div className="max-w-7xl mx-auto min-h-full"> {renderContent()} </div>
        </div>
      </main>
      <HelpPanel activeTab={activeTab} isOpen={isHelpOpen} onClose={() => setIsHelpOpen(false)} />
      {isRestoring && (
        <div className="fixed inset-0 z-[100] bg-slate-900/80 backdrop-blur-md flex flex-col items-center justify-center text-white gap-4">
          <div className="w-12 h-12 border-4 border-orange-500 border-t-transparent rounded-full animate-spin"></div>
          <div className="text-xl font-black uppercase tracking-widest">Restoring...</div>
          <p className="text-slate-200 text-sm font-black animate-pulse">{restorationProgress}</p>
        </div>
      )}
    </div>
  );
};
export default App;
