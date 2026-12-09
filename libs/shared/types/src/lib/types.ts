
export enum TransactionType {
  INCOME = 'income',
  EXPENSE = 'expense',
  TRANSFER = 'transfer',
}

export enum Frequency {
  WEEKLY = 'weekly',
  BIWEEKLY = 'biweekly',
  MONTHLY = 'monthly',
  BIMONTHLY = 'bimonthly',
  QUARTERLY = 'quarterly',
  YEARLY = 'yearly',
  CUSTOM = 'custom'
}

export enum AmountType {
  FIXED = 'fixed',
  AVERAGE = 'average',
  LAST_YEAR = 'last_year',
  FIXED_THEN_AVERAGE = 'fixed_then_average',
  FIXED_THEN_LAST_YEAR = 'fixed_then_last_year'
}

export interface Valuation {
  id: string;
  accountId: string;
  date: string;
  value: number;
}

export interface Account {
  id: string;
  name: string;
  owner?: string;
  type: 'checking' | 'savings' | 'credit' | 'investment' | 'cash' | 'pension' | 'loan' | 'mortgage';
  subType?: string;
  currency: string;
  color: string;
  initialBalance: number; 
  creditLimit?: number;
  paymentDay?: number;
  payFromAccountId?: string;
  lastPaymentDate?: string;
  investmentTrack?: string;
  estimatedPension?: number;
  interestRate?: number; 
  termMonths?: number;   
}

export interface FinancialGoal {
  id: string;
  name: string;
  targetAmount: number;
  currentAmount: number;
  deadline?: string;
  color: string;
  accountId?: string;
  isActive: boolean;
}

export interface Transaction {
  id: string;
  date: string;
  amount: number;
  payee: string;
  notes?: string;
  category: string;
  type: TransactionType;
  accountId: string;
  toAccountId?: string;
  isRecurring?: boolean;
  recurringId?: string;
  isReconciled?: boolean;
}

export interface RecurringTransaction {
  id: string;
  amount: number;
  amountType?: AmountType;
  payee: string;
  notes?: string;
  category: string;
  type: TransactionType;
  accountId: string;
  toAccountId?: string;
  frequency: Frequency;
  customInterval?: number;
  customUnit?: 'day' | 'week' | 'month' | 'year';
  startDate: string;
  nextDueDate: string;
  isActive: boolean;
  totalOccurrences?: number;
  occurrencesProcessed?: number;
}

export interface SmartCategoryBudget {
  id: string;
  categoryName: string;
  monthlyLimit: number;
  useAverage: boolean;
  isActive: boolean;
}

export interface TransactionRule {
  id: string;
  payeePattern: string;
  amountCondition: 'less' | 'greater' | 'equal' | 'any';
  amountValue?: number;
  category: string;
  isActive: boolean;
}

export interface BalanceAlert {
  accountId: string;
  accountName: string;
  date: string;
  projectedBalance: number;
  triggerPayee: string;
  triggerAmount: number;
  severity: 'warning' | 'critical';
}

export interface ForecastPoint {
  date: string;
  balance: number;
  checkingBalance: number;
  [key: string]: any;
}

export interface AppState {
  transactions: Transaction[];
  recurring: RecurringTransaction[];
  accounts: Account[];
  categories: string[];
  categoryBudgets: SmartCategoryBudget[];
  valuations: Valuation[];
  goals: FinancialGoal[];
  rules: TransactionRule[];
}
