import React, { ChangeEvent, FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  assetTypeLabels,
  buildAllocationGaps,
  buildAssetSnapshot,
  buildHoldingValues,
  buildSnapshotSummary,
  currencyLabels,
  escapeCsv,
  formatMoney,
  formatPercent,
  groupBy,
  holdingAssetLabel,
  quoteFor,
  riskLevelLabels,
  sum,
  uid,
} from './calculations';
import { defaultState, loadState, saveState, STORAGE_KEY } from './data';
import { refreshQuotes } from './prices';
import type { Account, AccountType, AllocationGap, AllocationTarget, AssetSnapshot, AssetType, Currency, DashboardState, Holding, RiskLevel, SnapshotSummary } from './types';
import './styles.css';

const accountTypes: AccountType[] = ['bank', 'broker', 'exchange', 'wallet', 'loan', 'other'];
const assetTypes: AssetType[] = ['cash', 'demand', 'crypto', 'stock', 'fund', 'debt', 'other'];
const currencies: Currency[] = ['CNY', 'USD', 'HKD', 'EUR', 'GBP', 'JPY', 'USDT', 'USDC', 'BTC', 'ETH'];
const riskLevels: RiskLevel[] = ['risk_free', 'low', 'medium_low', 'medium', 'medium_high', 'high'];

const accountTypeLabels: Record<AccountType, string> = {
  bank: '银行',
  broker: '券商',
  exchange: '交易所',
  wallet: '钱包',
  loan: '负债',
  other: '其他',
};

type PanelId = 'holdings' | 'history' | 'accounts' | 'targets' | 'backup';
type TrendMetric = keyof SnapshotSummary;

const trendMetricLabels: Record<TrendMetric, string> = {
  grossAssets: '总资产',
  netAssets: '净资产',
  liabilities: '负债',
  allocationBase: '配置基数',
};

function todayString() {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60000;
  return new Date(now.getTime() - offset).toISOString().slice(0, 10);
}

function lastItem<T>(items: T[]) {
  return items.length ? items[items.length - 1] : undefined;
}

function App() {
  const [state, setState] = useState<DashboardState>(() => loadState());
  const [activePanel, setActivePanel] = useState<PanelId>('holdings');
  const [snapshotDate, setSnapshotDate] = useState(todayString());
  const [selectedSnapshotDate, setSelectedSnapshotDate] = useState<string | undefined>();
  const [trendMetric, setTrendMetric] = useState<TrendMetric>('netAssets');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [didAutoRefresh, setDidAutoRefresh] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => saveState(state), [state]);

  const holdingValues = useMemo(() => buildHoldingValues(state.accounts, state.holdings, state.quotes), [state.accounts, state.holdings, state.quotes]);
  const currentSummary = buildSnapshotSummary(holdingValues);
  const grossAssets = currentSummary.grossAssets;
  const liabilities = currentSummary.liabilities;
  const netAssets = currentSummary.netAssets;
  const allocationBase = currentSummary.allocationBase;
  const allocationGaps = buildAllocationGaps(holdingValues, state.targets);
  const sortedSnapshots = useMemo(() => [...state.snapshots].sort((a, b) => a.date.localeCompare(b.date)), [state.snapshots]);
  const latestSnapshot = lastItem(sortedSnapshots);
  const previousSnapshot = sortedSnapshots.length > 1 ? sortedSnapshots[sortedSnapshots.length - 2] : undefined;
  const selectedSnapshot = state.snapshots.find((snapshot) => snapshot.date === selectedSnapshotDate) ?? latestSnapshot;
  const netChange = latestSnapshot && previousSnapshot ? latestSnapshot.summary.netAssets - previousSnapshot.summary.netAssets : 0;
  const netChangePercent = latestSnapshot && previousSnapshot && previousSnapshot.summary.netAssets
    ? (netChange / Math.abs(previousSnapshot.summary.netAssets)) * 100
    : 0;
  const byAssetType = groupBy(
    holdingValues.filter((item) => !item.holding.isLiability),
    (item) => holdingAssetLabel(item.holding),
    (item) => item.valueCny,
  );
  const byCurrency = groupBy(
    holdingValues,
    (item) => item.holding.currency,
    (item) => item.valueCny,
  );
  const byRisk = groupBy(
    holdingValues.filter((item) => !item.holding.isLiability),
    (item) => riskLevelLabels[item.holding.riskLevel],
    (item) => item.valueCny,
  );
  const byAccount = groupBy(
    holdingValues,
    (item) => item.account?.name ?? '未分配账号',
    (item) => item.valueCny,
  );
  const usdQuote = quoteFor(state.quotes, 'USD', 'CNY');

  useEffect(() => {
    if (!didAutoRefresh) {
      setDidAutoRefresh(true);
      void handleRefreshPrices();
    }
  }, [didAutoRefresh]);

  async function handleRefreshPrices() {
    setIsRefreshing(true);
    const result = await refreshQuotes(state.holdings, state.quotes);
    setState((current) => ({
      ...current,
      quotes: result.quotes,
      lastPriceRefresh: result.updatedAt,
      priceRefreshError: result.error,
    }));
    setIsRefreshing(false);
  }

  function updateHolding(next: Holding) {
    setState((current) => ({
      ...current,
      holdings: current.holdings.some((item) => item.id === next.id)
        ? current.holdings.map((item) => (item.id === next.id ? next : item))
        : [...current.holdings, next],
    }));
  }

  function removeHolding(id: string) {
    setState((current) => ({ ...current, holdings: current.holdings.filter((item) => item.id !== id) }));
  }

  function updateAccount(next: Account) {
    setState((current) => ({
      ...current,
      accounts: current.accounts.some((item) => item.id === next.id)
        ? current.accounts.map((item) => (item.id === next.id ? next : item))
        : [...current.accounts, next],
    }));
  }

  function removeAccount(id: string) {
    setState((current) => ({
      ...current,
      accounts: current.accounts.filter((item) => item.id !== id),
      holdings: current.holdings.map((holding) => (holding.accountId === id ? { ...holding, accountId: current.accounts[0]?.id ?? '' } : holding)),
    }));
  }

  function updateTarget(next: AllocationTarget) {
    setState((current) => ({
      ...current,
      targets: current.targets.some((item) => item.id === next.id)
        ? current.targets.map((item) => (item.id === next.id ? next : item))
        : [...current.targets, next],
    }));
  }

  function removeTarget(id: string) {
    setState((current) => ({ ...current, targets: current.targets.filter((item) => item.id !== id) }));
  }

  function saveSnapshot() {
    const nextSnapshot = buildAssetSnapshot(snapshotDate, state.accounts, state.holdings, state.quotes);
    setState((current) => ({
      ...current,
      snapshots: [...current.snapshots.filter((snapshot) => snapshot.date !== snapshotDate), nextSnapshot].sort((a, b) => a.date.localeCompare(b.date)),
    }));
    setSelectedSnapshotDate(snapshotDate);
    setActivePanel('history');
  }

  function removeSnapshot(id: string) {
    setState((current) => ({ ...current, snapshots: current.snapshots.filter((snapshot) => snapshot.id !== id) }));
    if (selectedSnapshot?.id === id) setSelectedSnapshotDate(undefined);
  }

  function exportCsv() {
    const accountRows = state.accounts.map((account) => ['account', account.id, account.name, account.institution, account.type, account.note, '', '', '', '', '']);
    const holdingRows = state.holdings.map((holding) => [
      'holding',
      holding.id,
      holding.accountId,
      holding.name,
      holding.symbol,
      holding.assetType,
      holding.customAssetType ?? '',
      holding.riskLevel,
      holding.currency,
      holding.quantity,
      holding.manualPrice,
      holding.isLiability,
      '',
    ]);
    const targetRows = state.targets.map((target) => [
      'target',
      target.id,
      target.label,
      target.assetType,
      target.targetPercent,
      target.tolerancePercent,
      '',
      '',
      '',
      '',
      '',
    ]);
    const snapshotRows = state.snapshots.map((snapshot) => [
      'snapshot',
      snapshot.id,
      snapshot.date,
      snapshot.createdAt,
      JSON.stringify(snapshot.summary),
      JSON.stringify(snapshot.breakdowns),
      JSON.stringify(snapshot.quotes),
      '',
      '',
      '',
      '',
    ]);
    const snapshotHoldingRows = state.snapshots.flatMap((snapshot) =>
      snapshot.holdings.map((holding) => [
        'snapshot_holding',
        snapshot.id,
        holding.id,
        holding.accountId,
        holding.name,
        holding.symbol,
        holding.assetType,
        holding.customAssetType ?? '',
        holding.riskLevel,
        holding.currency,
        holding.quantity,
        holding.manualPrice,
        holding.isLiability,
      ]),
    );
    const csv = [['kind', 'id', 'field1', 'field2', 'field3', 'field4', 'field5', 'field6', 'field7', 'field8', 'field9'], ...accountRows, ...holdingRows, ...targetRows, ...snapshotRows, ...snapshotHoldingRows]
      .map((row) => row.map(escapeCsv).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `asset-dashboard-${new Date().toISOString().slice(0, 10)}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  async function importCsv(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const rows = parseCsv(text).slice(1);
    const accounts: Account[] = [];
    const holdings: Holding[] = [];
    const targets: AllocationTarget[] = [];
    const snapshotsById = new Map<string, AssetSnapshot>();
    const snapshotHoldingsById = new Map<string, Holding[]>();

    rows.forEach((row) => {
      if (row[0] === 'account') {
        accounts.push({ id: row[1], name: row[2], institution: row[3], type: row[4] as AccountType, note: row[5] });
      }
      if (row[0] === 'holding') {
        const isNewHoldingCsv = currencies.includes(row[8] as Currency);
        holdings.push({
          id: row[1],
          accountId: row[2],
          name: row[3],
          symbol: row[4],
          assetType: row[5] as AssetType,
          customAssetType: isNewHoldingCsv ? row[6] || undefined : undefined,
          riskLevel: (isNewHoldingCsv ? row[7] || 'medium' : 'medium') as RiskLevel,
          currency: (isNewHoldingCsv ? row[8] : row[6]) as Currency,
          quantity: Number(isNewHoldingCsv ? row[9] : row[7]),
          manualPrice: Number(isNewHoldingCsv ? row[10] : row[8]),
          isLiability: (isNewHoldingCsv ? row[11] : row[9]) === 'true',
        });
      }
      if (row[0] === 'target') {
        targets.push({ id: row[1], label: row[2], assetType: row[3] as AssetType, targetPercent: Number(row[4]), tolerancePercent: Number(row[5]) });
      }
      if (row[0] === 'snapshot') {
        snapshotsById.set(row[1], {
          id: row[1],
          date: row[2],
          createdAt: row[3],
          summary: JSON.parse(row[4]) as SnapshotSummary,
          breakdowns: JSON.parse(row[5]) as AssetSnapshot['breakdowns'],
          quotes: JSON.parse(row[6]) as AssetSnapshot['quotes'],
          holdings: [],
        });
      }
      if (row[0] === 'snapshot_holding') {
        const isNewSnapshotHoldingCsv = currencies.includes(row[9] as Currency);
        const snapshotHolding: Holding = {
          id: row[2],
          accountId: row[3],
          name: row[4],
          symbol: row[5],
          assetType: row[6] as AssetType,
          customAssetType: isNewSnapshotHoldingCsv ? row[7] || undefined : undefined,
          riskLevel: (isNewSnapshotHoldingCsv ? row[8] || 'medium' : 'medium') as RiskLevel,
          currency: (isNewSnapshotHoldingCsv ? row[9] : row[7]) as Currency,
          quantity: Number(isNewSnapshotHoldingCsv ? row[10] : row[8]),
          manualPrice: Number(isNewSnapshotHoldingCsv ? row[11] : row[9]),
          isLiability: (isNewSnapshotHoldingCsv ? row[12] : row[10]) === 'true',
        };
        snapshotHoldingsById.set(row[1], [...(snapshotHoldingsById.get(row[1]) ?? []), snapshotHolding]);
      }
    });
    const snapshots = Array.from(snapshotsById.values())
      .map((snapshot) => ({ ...snapshot, holdings: snapshotHoldingsById.get(snapshot.id) ?? snapshot.holdings }))
      .sort((a, b) => a.date.localeCompare(b.date));

    setState((current) => ({
      ...current,
      accounts: accounts.length ? accounts : current.accounts,
      holdings: holdings.length ? holdings : current.holdings,
      targets: targets.length ? targets : current.targets,
      snapshots: snapshots.length ? snapshots : current.snapshots,
    }));
    const importedLatest = lastItem(snapshots);
    if (importedLatest) setSelectedSnapshotDate(importedLatest.date);
    event.target.value = '';
  }

  function resetData() {
    localStorage.removeItem(STORAGE_KEY);
    setState(defaultState);
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <div>
          <p className="eyebrow">本地优先 · CNY 汇总</p>
          <h1>资产配置看板</h1>
        </div>
        <div className="topbar-actions">
          <label className="snapshot-save">
            <span>快照日期</span>
            <input type="date" value={snapshotDate} onChange={(event) => setSnapshotDate(event.target.value)} />
          </label>
          <button className="primary" type="button" onClick={saveSnapshot}>
            保存快照
          </button>
          <label className="switch">
            <input checked={state.showUsd} type="checkbox" onChange={(event) => setState((current) => ({ ...current, showUsd: event.target.checked }))} />
            <span>显示 USD</span>
          </label>
          <button className="primary" disabled={isRefreshing} type="button" onClick={handleRefreshPrices}>
            {isRefreshing ? '刷新中' : '刷新行情'}
          </button>
        </div>
      </header>

      <section className="summary-grid">
        <Metric title="总资产" value={formatMoney(grossAssets)} detail={state.showUsd ? formatMoney(grossAssets / (quoteFor(state.quotes, 'USD', 'CNY')?.price ?? 6.7), 'USD') : '不含负债'} />
        <Metric title="净资产" value={formatMoney(netAssets)} tone={netAssets >= 0 ? 'good' : 'bad'} detail={`负债 ${formatMoney(liabilities)}`} />
        <Metric title="配置基数" value={formatMoney(allocationBase)} detail="用于目标比例计算" />
        <Metric title="资产条目" value={`${state.holdings.length} 项`} detail={`${state.accounts.length} 个账号`} />
        <Metric title="最近快照" value={latestSnapshot?.date ?? '未保存'} detail={latestSnapshot && previousSnapshot ? `${formatMoney(netChange)} · ${formatPercent(netChangePercent)}` : `${state.snapshots.length} 个历史点`} tone={netChange >= 0 ? 'good' : 'bad'} />
      </section>

      <section className="status-strip">
        <span>行情更新时间：{state.lastPriceRefresh ? new Date(state.lastPriceRefresh).toLocaleString('zh-CN') : '尚未刷新'} · USD/CNY {usdQuote ? usdQuote.price.toFixed(4) : '暂无'}{usdQuote?.source ? ` · ${usdQuote.source}` : ''}</span>
        {state.priceRefreshError ? <strong>行情刷新未完成，已沿用上次价格/汇率。</strong> : <span>点击刷新行情后，会自动更新美元和其他外币市场汇率。</span>}
      </section>

      <section className="analytics-grid">
        <Distribution title="资产类型分布" items={byAssetType} total={grossAssets} />
        <Distribution title="风险分布" items={byRisk} total={grossAssets} />
        <Distribution title="币种净值分布" items={byCurrency} total={Math.max(Math.abs(netAssets), 1)} />
        <Distribution title="账号净值分布" items={byAccount} total={Math.max(Math.abs(netAssets), 1)} />
      </section>

      <section className="allocation-section">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Rebalance</p>
            <h2>目标配置偏离</h2>
          </div>
          <span>正数表示建议增加，负数表示建议减少。</span>
        </div>
        <div className="allocation-list">
          {allocationGaps.map((gap) => (
            <AllocationRow key={gap.target.id} gap={gap} />
          ))}
        </div>
      </section>

      <section className="workbench">
        <nav className="tabs" aria-label="管理面板">
          {[
            ['holdings', '资产'],
            ['history', '历史'],
            ['accounts', '账号'],
            ['targets', '目标'],
            ['backup', '备份'],
          ].map(([id, label]) => (
            <button key={id} className={activePanel === id ? 'active' : ''} type="button" onClick={() => setActivePanel(id as PanelId)}>
              {label}
            </button>
          ))}
        </nav>

        {activePanel === 'holdings' && <HoldingsPanel accounts={state.accounts} values={holdingValues} onRemove={removeHolding} onSave={updateHolding} />}
        {activePanel === 'history' && (
          <HistoryPanel
            selectedSnapshot={selectedSnapshot}
            selectedSnapshotDate={selectedSnapshot?.date}
            snapshots={sortedSnapshots}
            trendMetric={trendMetric}
            onMetricChange={setTrendMetric}
            onRemove={removeSnapshot}
            onSelect={setSelectedSnapshotDate}
          />
        )}
        {activePanel === 'accounts' && <AccountsPanel accounts={state.accounts} onRemove={removeAccount} onSave={updateAccount} />}
        {activePanel === 'targets' && <TargetsPanel targets={state.targets} onRemove={removeTarget} onSave={updateTarget} />}
        {activePanel === 'backup' && (
          <div className="backup-panel">
            <button type="button" onClick={exportCsv}>导出 CSV</button>
            <button type="button" onClick={() => fileInputRef.current?.click()}>导入 CSV</button>
            <button className="danger" type="button" onClick={resetData}>恢复示例数据</button>
            <input ref={fileInputRef} accept=".csv,text/csv" hidden type="file" onChange={importCsv} />
          </div>
        )}
      </section>
    </main>
  );
}

function Metric({ title, value, detail, tone }: { title: string; value: string; detail: string; tone?: 'good' | 'bad' }) {
  return (
    <article className={`metric ${tone ?? ''}`}>
      <span>{title}</span>
      <strong>{value}</strong>
      <small>{detail}</small>
    </article>
  );
}

function Distribution({ title, items, total }: { title: string; items: { label: string; value: number }[]; total: number }) {
  const colors = ['#2563eb', '#16a34a', '#f59e0b', '#dc2626', '#7c3aed', '#0891b2'];
  return (
    <article className="distribution">
      <h2>{title}</h2>
      <div className="bars">
        {items.map((item, index) => {
          const width = Math.min(100, Math.abs((item.value / total) * 100));
          return (
            <div className="bar-row" key={item.label}>
              <div className="bar-label">
                <span>{item.label}</span>
                <strong>{formatMoney(item.value)}</strong>
              </div>
              <div className="bar-track">
                <span style={{ width: `${width}%`, background: colors[index % colors.length] }} />
              </div>
            </div>
          );
        })}
      </div>
    </article>
  );
}

function AllocationRow({ gap }: { gap: AllocationGap }) {
  const width = Math.min(100, Math.max(0, gap.currentPercent));
  return (
    <article className={`allocation-row ${gap.status}`}>
      <div>
        <strong>{gap.target.label}</strong>
        <span>目标 {formatPercent(gap.target.targetPercent)} · 容差 ±{formatPercent(gap.target.tolerancePercent)}</span>
      </div>
      <div className="allocation-meter">
        <span style={{ width: `${width}%` }} />
      </div>
      <div className="allocation-numbers">
        <span>当前 {formatPercent(gap.currentPercent)}</span>
        <strong>{formatMoney(gap.gapCny)}</strong>
      </div>
    </article>
  );
}

function HoldingsPanel({ accounts, values, onSave, onRemove }: { accounts: Account[]; values: ReturnType<typeof buildHoldingValues>; onSave: (holding: Holding) => void; onRemove: (id: string) => void }) {
  type HoldingDraft = Omit<Holding, 'quantity' | 'manualPrice'> & { quantity: string; manualPrice: string };
  const blank: HoldingDraft = {
    id: '',
    accountId: accounts[0]?.id ?? '',
    name: '',
    symbol: '',
    assetType: 'cash',
    customAssetType: '',
    riskLevel: 'risk_free',
    currency: 'CNY',
    quantity: '',
    manualPrice: '1',
    isLiability: false,
  };
  const [draft, setDraft] = useState<HoldingDraft>(blank);

  function editHolding(holding: Holding) {
    setDraft({
      ...holding,
      customAssetType: holding.customAssetType ?? '',
      riskLevel: holding.riskLevel ?? 'medium',
      quantity: String(holding.quantity),
      manualPrice: String(holding.manualPrice),
    });
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    onSave({
      ...draft,
      id: draft.id || uid('hold'),
      symbol: draft.symbol.toUpperCase(),
      customAssetType: draft.assetType === 'other' ? draft.customAssetType?.trim() : undefined,
      quantity: Number(draft.quantity || 0),
      manualPrice: Number(draft.manualPrice || 0),
    });
    setDraft(blank);
  }

  return (
    <div className="panel-grid">
      <form className="editor" onSubmit={submit}>
        <Input label="资产名称" value={draft.name} onChange={(value) => setDraft({ ...draft, name: value })} />
        <Input label="代码" value={draft.symbol} onChange={(value) => setDraft({ ...draft, symbol: value })} />
        <Select label="账号" value={draft.accountId} options={accounts.map((account) => [account.id, account.name])} onChange={(value) => setDraft({ ...draft, accountId: value })} />
        <Select label="类型" value={draft.assetType} options={assetTypes.map((type) => [type, assetTypeLabels[type]])} onChange={(value) => setDraft({ ...draft, assetType: value as AssetType, isLiability: value === 'debt' ? true : draft.isLiability })} />
        {draft.assetType === 'other' ? <Input label="自定义类型" value={draft.customAssetType ?? ''} onChange={(value) => setDraft({ ...draft, customAssetType: value })} /> : null}
        <Select label="风险分类" value={draft.riskLevel} options={riskLevels.map((level) => [level, riskLevelLabels[level]])} onChange={(value) => setDraft({ ...draft, riskLevel: value as RiskLevel })} />
        <Select label="币种" value={draft.currency} options={currencies.map((currency) => [currency, `${currency} ${currencyLabels[currency]}`])} onChange={(value) => setDraft({ ...draft, currency: value as Currency })} />
        <Input label="数量" type="number" value={draft.quantity} onChange={(value) => setDraft({ ...draft, quantity: value })} />
        <Input label="手工单价" type="number" value={draft.manualPrice} onChange={(value) => setDraft({ ...draft, manualPrice: value })} />
        <label className="checkbox">
          <input checked={draft.isLiability} type="checkbox" onChange={(event) => setDraft({ ...draft, isLiability: event.target.checked })} />
          作为负债计入
        </label>
        <button className="primary" type="submit">{draft.id ? '保存资产' : '新增资产'}</button>
      </form>

      <div className="table-wrap">
        <table>
          <thead>
            <tr><th>资产</th><th>账号</th><th>类型</th><th>数量</th><th>估值</th><th></th></tr>
          </thead>
          <tbody>
            {values.map(({ holding, account, valueCny }) => (
              <tr key={holding.id}>
                <td><strong>{holding.name}</strong><span>{holding.symbol} · {holding.currency}</span></td>
                <td>{account?.name ?? '未分配'}</td>
                <td>{holding.isLiability ? '负债' : holdingAssetLabel(holding)}<span>{riskLevelLabels[holding.riskLevel]}</span></td>
                <td>{holding.quantity}</td>
                <td>{formatMoney(valueCny)}</td>
                <td className="row-actions">
                  <button type="button" onClick={() => editHolding(holding)}>编辑</button>
                  <button className="danger" type="button" onClick={() => onRemove(holding.id)}>删除</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function AccountsPanel({ accounts, onSave, onRemove }: { accounts: Account[]; onSave: (account: Account) => void; onRemove: (id: string) => void }) {
  const blank: Account = { id: '', name: '', institution: '', type: 'bank', note: '' };
  const [draft, setDraft] = useState<Account>(blank);
  return (
    <div className="panel-grid">
      <form className="editor" onSubmit={(event) => { event.preventDefault(); onSave({ ...draft, id: draft.id || uid('acc') }); setDraft(blank); }}>
        <Input label="账号名称" value={draft.name} onChange={(value) => setDraft({ ...draft, name: value })} />
        <Input label="机构/平台" value={draft.institution} onChange={(value) => setDraft({ ...draft, institution: value })} />
        <Select label="账号类型" value={draft.type} options={accountTypes.map((type) => [type, accountTypeLabels[type]])} onChange={(value) => setDraft({ ...draft, type: value as AccountType })} />
        <Input label="备注" value={draft.note} onChange={(value) => setDraft({ ...draft, note: value })} />
        <button className="primary" type="submit">{draft.id ? '保存账号' : '新增账号'}</button>
      </form>
      <div className="card-list">
        {accounts.map((account) => (
          <article className="mini-card" key={account.id}>
            <strong>{account.name}</strong>
            <span>{account.institution} · {accountTypeLabels[account.type]}</span>
            <small>{account.note || '无备注'}</small>
            <div className="row-actions">
              <button type="button" onClick={() => setDraft(account)}>编辑</button>
              <button className="danger" type="button" onClick={() => onRemove(account.id)}>删除</button>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}

function TargetsPanel({ targets, onSave, onRemove }: { targets: AllocationTarget[]; onSave: (target: AllocationTarget) => void; onRemove: (id: string) => void }) {
  const blank: AllocationTarget = { id: '', label: '', assetType: 'cash', targetPercent: 0, tolerancePercent: 5 };
  const [draft, setDraft] = useState<AllocationTarget>(blank);
  const total = sum(targets.map((target) => target.targetPercent));
  return (
    <div className="panel-grid">
      <form className="editor" onSubmit={(event) => { event.preventDefault(); onSave({ ...draft, id: draft.id || uid('target') }); setDraft(blank); }}>
        <Input label="目标名称" value={draft.label} onChange={(value) => setDraft({ ...draft, label: value })} />
        <Select label="资产类型" value={draft.assetType} options={assetTypes.filter((type) => type !== 'debt').map((type) => [type, assetTypeLabels[type]])} onChange={(value) => setDraft({ ...draft, assetType: value as AssetType })} />
        <Input label="目标比例 %" type="number" value={draft.targetPercent} onChange={(value) => setDraft({ ...draft, targetPercent: Number(value) })} />
        <Input label="容许偏离 %" type="number" value={draft.tolerancePercent} onChange={(value) => setDraft({ ...draft, tolerancePercent: Number(value) })} />
        <button className="primary" type="submit">{draft.id ? '保存目标' : '新增目标'}</button>
      </form>
      <div className="card-list">
        <div className={`target-total ${Math.abs(total - 100) <= 0.1 ? 'ok' : 'warn'}`}>目标比例合计 {formatPercent(total)}</div>
        {targets.map((target) => (
          <article className="mini-card" key={target.id}>
            <strong>{target.label}</strong>
            <span>{assetTypeLabels[target.assetType]} · 目标 {formatPercent(target.targetPercent)}</span>
            <small>容许偏离 ±{formatPercent(target.tolerancePercent)}</small>
            <div className="row-actions">
              <button type="button" onClick={() => setDraft(target)}>编辑</button>
              <button className="danger" type="button" onClick={() => onRemove(target.id)}>删除</button>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}

function HistoryPanel({
  snapshots,
  selectedSnapshot,
  selectedSnapshotDate,
  trendMetric,
  onMetricChange,
  onSelect,
  onRemove,
}: {
  snapshots: AssetSnapshot[];
  selectedSnapshot?: AssetSnapshot;
  selectedSnapshotDate?: string;
  trendMetric: TrendMetric;
  onMetricChange: (metric: TrendMetric) => void;
  onSelect: (date: string) => void;
  onRemove: (id: string) => void;
}) {
  const previousCandidates = snapshots.filter((snapshot) => selectedSnapshot && snapshot.date < selectedSnapshot.date);
  const previous = lastItem(previousCandidates);
  const selectedChange = selectedSnapshot && previous ? selectedSnapshot.summary.netAssets - previous.summary.netAssets : 0;
  const selectedChangePercent = selectedSnapshot && previous && previous.summary.netAssets
    ? (selectedChange / Math.abs(previous.summary.netAssets)) * 100
    : 0;

  if (!snapshots.length) {
    return (
      <div className="empty-state">
        <strong>还没有历史快照</strong>
        <span>录入资产后，在顶部选择日期并点击“保存快照”，这里就会生成资产趋势。</span>
      </div>
    );
  }

  return (
    <div className="history-panel">
      <section className="history-overview">
        <article className="trend-card">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Trend</p>
              <h2>资产趋势</h2>
            </div>
            <select className="metric-select" value={trendMetric} onChange={(event) => onMetricChange(event.target.value as TrendMetric)}>
              {Object.entries(trendMetricLabels).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </div>
          <TrendChart metric={trendMetric} snapshots={snapshots} />
        </article>

        <article className="snapshot-summary">
          <span>选中日期</span>
          <strong>{selectedSnapshot?.date ?? '-'}</strong>
          <small>{previous ? `较 ${previous.date}：${formatMoney(selectedChange)} · ${formatPercent(selectedChangePercent)}` : '还没有上一条快照可比较'}</small>
          {selectedSnapshot ? (
            <div className="snapshot-metrics">
              <span>总资产 {formatMoney(selectedSnapshot.summary.grossAssets)}</span>
              <span>净资产 {formatMoney(selectedSnapshot.summary.netAssets)}</span>
              <span>负债 {formatMoney(selectedSnapshot.summary.liabilities)}</span>
              <span>配置基数 {formatMoney(selectedSnapshot.summary.allocationBase)}</span>
            </div>
          ) : null}
        </article>
      </section>

      <section className="history-grid">
        <div className="snapshot-list">
          {[...snapshots].reverse().map((snapshot) => (
            <button
              key={snapshot.id}
              className={selectedSnapshotDate === snapshot.date ? 'snapshot-item active' : 'snapshot-item'}
              type="button"
              onClick={() => onSelect(snapshot.date)}
            >
              <span>{snapshot.date}</span>
              <strong>{formatMoney(snapshot.summary.netAssets)}</strong>
              <small>总资产 {formatMoney(snapshot.summary.grossAssets)}</small>
            </button>
          ))}
        </div>

        <div className="snapshot-detail">
          {selectedSnapshot ? (
            <>
              <div className="snapshot-detail-header">
                <div>
                  <p className="eyebrow">Snapshot</p>
                  <h2>{selectedSnapshot.date} 明细</h2>
                </div>
                <button className="danger" type="button" onClick={() => onRemove(selectedSnapshot.id)}>删除快照</button>
              </div>
              <div className="analytics-grid compact">
                <Distribution title="资产类型" items={selectedSnapshot.breakdowns.byAssetType} total={selectedSnapshot.summary.grossAssets || 1} />
                <Distribution title="账号分布" items={selectedSnapshot.breakdowns.byAccount} total={Math.max(Math.abs(selectedSnapshot.summary.netAssets), 1)} />
                <Distribution title="币种分布" items={selectedSnapshot.breakdowns.byCurrency} total={Math.max(Math.abs(selectedSnapshot.summary.netAssets), 1)} />
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr><th>资产</th><th>类型</th><th>币种</th><th>数量</th><th>手工单价</th><th>性质</th></tr>
                  </thead>
                  <tbody>
                    {selectedSnapshot.holdings.map((holding) => (
                      <tr key={holding.id}>
                        <td><strong>{holding.name}</strong><span>{holding.symbol}</span></td>
                        <td>{assetTypeLabels[holding.assetType]}</td>
                        <td>{holding.currency}</td>
                        <td>{holding.quantity}</td>
                        <td>{holding.manualPrice}</td>
                        <td>{holding.isLiability ? '负债' : '资产'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : null}
        </div>
      </section>
    </div>
  );
}

function TrendChart({ snapshots, metric }: { snapshots: AssetSnapshot[]; metric: TrendMetric }) {
  const width = 720;
  const height = 260;
  const leftPadding = 78;
  const rightPadding = 34;
  const topPadding = 34;
  const bottomPadding = 48;
  const isSinglePoint = snapshots.length === 1;
  const [activeDate, setActiveDate] = useState<string | undefined>();
  const values = snapshots.map((snapshot) => snapshot.summary[metric]);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || Math.max(Math.abs(max), 1);
  const points = snapshots.map((snapshot, index) => {
    const x = snapshots.length === 1 ? (leftPadding + width - rightPadding) / 2 : leftPadding + (index / (snapshots.length - 1)) * (width - leftPadding - rightPadding);
    const y = isSinglePoint ? (topPadding + height - bottomPadding) / 2 : height - bottomPadding - ((snapshot.summary[metric] - min) / range) * (height - topPadding - bottomPadding);
    return { x, y, snapshot };
  });
  const path = points.map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x} ${point.y}`).join(' ');
  const activePoint = points.find((point) => point.snapshot.date === activeDate) ?? points[points.length - 1];
  const tooltipWidth = 176;
  const tooltipHeight = 94;
  const tooltipX = activePoint ? Math.min(width - tooltipWidth - 10, Math.max(10, activePoint.x - tooltipWidth / 2)) : 0;
  const tooltipY = activePoint ? Math.max(8, activePoint.y - tooltipHeight - 14) : 0;

  return (
    <div className="trend-chart" onMouseLeave={() => setActiveDate(undefined)}>
      <svg aria-label={`${trendMetricLabels[metric]}趋势图`} role="img" viewBox={`0 0 ${width} ${height}`}>
        <line className="chart-axis" x1={leftPadding} x2={width - rightPadding} y1={height - bottomPadding} y2={height - bottomPadding} />
        <line className="chart-axis" x1={leftPadding} x2={leftPadding} y1={topPadding} y2={height - bottomPadding} />
        {points.length > 1 ? <path className="chart-line" d={path} /> : null}
        {points.map((point) => (
          <g key={point.snapshot.id} className="chart-point" onClick={() => setActiveDate(point.snapshot.date)} onMouseEnter={() => setActiveDate(point.snapshot.date)}>
            <circle className={activePoint?.snapshot.date === point.snapshot.date ? 'chart-dot active' : 'chart-dot'} cx={point.x} cy={point.y} r="5" />
            <circle className="chart-hit-area" cx={point.x} cy={point.y} r="16" />
            <title>{`${point.snapshot.date} ${formatMoney(point.snapshot.summary[metric])}`}</title>
          </g>
        ))}
        <text className="chart-label y-label" x={leftPadding - 10} y={topPadding + 4}>{formatMoney(max)}</text>
        <text className="chart-label y-label" x={leftPadding - 10} y={height - bottomPadding + 4}>{formatMoney(min)}</text>
        {isSinglePoint ? (
          <text className="chart-label middle" x={points[0]?.x ?? width / 2} y={height - 14}>{snapshots[0]?.date}</text>
        ) : (
          <>
            <text className="chart-label" x={leftPadding} y={height - 14}>{snapshots[0]?.date}</text>
            <text className="chart-label end" x={width - rightPadding} y={height - 14}>{snapshots[snapshots.length - 1]?.date}</text>
          </>
        )}
        {activePoint ? (
          <g className="chart-tooltip" pointerEvents="none">
            <rect height={tooltipHeight} rx="8" width={tooltipWidth} x={tooltipX} y={tooltipY} />
            <text x={tooltipX + 12} y={tooltipY + 22}>{activePoint.snapshot.date}</text>
            <text className="strong" x={tooltipX + 12} y={tooltipY + 42}>{trendMetricLabels[metric]} {formatMoney(activePoint.snapshot.summary[metric])}</text>
            <text x={tooltipX + 12} y={tooltipY + 62}>总资产 {formatMoney(activePoint.snapshot.summary.grossAssets)}</text>
            <text x={tooltipX + 12} y={tooltipY + 80}>负债 {formatMoney(activePoint.snapshot.summary.liabilities)}</text>
          </g>
        ) : null}
      </svg>
      {snapshots.length < 2 ? <span className="chart-hint">保存至少两个不同日期的快照后会形成趋势线。</span> : null}
    </div>
  );
}

function Input({ label, value, onChange, type = 'text' }: { label: string; value: string | number; type?: string; onChange: (value: string) => void }) {
  return (
    <label>
      <span>{label}</span>
      <input required={label !== '备注'} step="any" type={type} value={value} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

function Select({ label, value, options, onChange }: { label: string; value: string; options: string[][]; onChange: (value: string) => void }) {
  return (
    <label>
      <span>{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map(([optionValue, optionLabel]) => <option key={optionValue} value={optionValue}>{optionLabel}</option>)}
      </select>
    </label>
  );
}

function parseCsv(text: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    const next = text[index + 1];
    if (char === '"' && quoted && next === '"') {
      cell += '"';
      index += 1;
    } else if (char === '"') {
      quoted = !quoted;
    } else if (char === ',' && !quoted) {
      row.push(cell);
      cell = '';
    } else if ((char === '\n' || char === '\r') && !quoted) {
      if (char === '\r' && next === '\n') index += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += char;
    }
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((csvRow) => csvRow.some(Boolean));
}

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
