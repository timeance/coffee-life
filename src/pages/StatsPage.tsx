import { useState } from 'react'
import { Button, Empty, Field, PageHeader, type PageProps } from '../components/ui'
import { useUI } from '../lib/state'
import { statistics, type MoneyGroup, type Usage } from '../lib/statistics'
import { amount, grams } from '../lib/format'

export function MoneySummary({ rows, perCup = false }: { rows: MoneyGroup[]; perCup?: boolean }) {
  const { tx } = useUI()
  if (!rows.length) return <p className="muted">{tx('暂无记录', 'No records')}</p>
  return <dl>{rows.map(row => <div key={row.currency}>
    <dt>{row.currency === 'UNKNOWN' ? tx('币种未知', 'Unknown currency') : row.currency}</dt>
    <dd>{row.knownCount ? `${amount(row.knownMinor, row.currency)} · ${tx('已知', 'known')} ${row.knownCount}` : tx('成本未知', 'Cost unknown')}
      {row.unknownCount > 0 && <p className="notice">{tx('未知成本条目', 'Unknown-cost entries')}: {row.unknownCount}</p>}
      {perCup && <p>{tx('正常单杯豆成本（仅已知样本）', 'Bean cost per normal cup (known samples only)')}: {row.normalKnownCount ? `${amount(row.normalKnownMinor / row.normalKnownCount, row.currency)} · n=${row.normalKnownCount}` : tx('未知', 'Unknown')}</p>}
    </dd>
  </div>)}</dl>
}

function UsageTable({ rows, title }: { rows: Usage[]; title: string }) {
  const { tx } = useUI()
  return <section className="panel"><h2>{title}</h2>{!rows.length ? <Empty title={tx('暂无使用记录', 'No usage yet')} /> : <div className="table-scroll"><table>
    <caption>{tx('全部有效历史；归档仍计入。尝试含正常、失败及调磨。', 'All saved history, including archived items. Attempts include normal, failed and dial-in brews.')}</caption>
    <thead><tr><th scope="col">{tx('名称', 'Name')}</th><th scope="col">{tx('尝试次数', 'Attempts')}</th><th scope="col">{tx('成功次数（正常）', 'Successes (normal)')}</th><th scope="col">{tx('正常有评分均分', 'Rated normal average')}</th></tr></thead>
    <tbody>{rows.map(row => <tr key={row.id ?? 'unassigned'}><th scope="row">{row.name || (row.id ? tx('历史名称未知', 'Unknown historical name') : tx('未关联', 'Unassigned'))}</th><td>{row.uses}</td><td>{row.success}</td><td>{row.mean === null ? tx('未评分', 'Unrated') : `${row.mean.toFixed(2)} / 5 · n=${row.ratedCount}`}</td></tr>)}</tbody>
  </table></div>}</section>
}

export function StatsPage({ data, onBrew }: PageProps) {
  const { tx } = useUI()
  const [period, setPeriod] = useState<'month' | 'year'>('month')
  const stats = statistics(data), current = stats[period]
  return <>
    <PageHeader eyebrow={tx('记录每一杯的真实去向', 'Understand your everyday coffee')} title={tx('日常统计', 'Statistics')}><Button className="primary" onClick={() => onBrew()}>{tx('开始冲煮', 'Start a brew')}</Button></PageHeader>
    <p className="muted">{tx('冲煮按记录的当地时区日历日期归组；本周从周一开始。当前统计日历', 'Brews use their recorded local calendar date; weeks start Monday. Current calendar')}: {stats.today} · {stats.timeZone}</p>
    <div className="metrics"><div><small>{tx('本周正常杯数', 'Normal cups this week')}</small><strong>{stats.week.cups}</strong></div><div><small>{tx('本月正常杯数', 'Normal cups this month')}</small><strong>{stats.month.cups}</strong></div><div><small>{tx('本月正常有评分均分', 'Rated normal average this month')}</small><strong>{stats.month.mean === null ? '—' : `${stats.month.mean.toFixed(2)} / 5`}</strong><small>n={stats.month.ratedCount}</small></div></div>
    <Field label={tx('成本与消耗周期', 'Cost and consumption period')}><select value={period} onChange={e => setPeriod(e.target.value as typeof period)}><option value="month">{tx('本月', 'This month')} · {stats.monthKey}</option><option value="year">{tx('本年', 'This year')} · {stats.yearKey}</option></select></Field>
    <div className="card-grid"><section className="card"><h2>{tx('购买支出', 'Purchase spending')}</h2><p className="muted">{tx('按豆袋购买日期和币种；与冲煮成本分开。', 'By bag purchase date and currency; separate from brewing costs.')}</p><MoneySummary rows={current.purchases} /></section>
      <section className="card"><h2>{tx('冲煮消耗成本', 'Brewing consumption cost')}</h2><p className="muted">{tx('包括失败和调磨；已知批次价格 × 实际粉量 ÷ 购入重量。只在显示时舍入。', 'Includes failed and dial-in brews. Known bag price × measured dose ÷ purchased weight; rounded only for display.')}</p><MoneySummary rows={current.consumption} perCup /></section>
      <section className="card"><h2>{tx('豆子消耗', 'Bean consumption')}</h2><dl><dt>{tx('已知实测粉量合计', 'Total known measured dose')}</dt><dd>{grams(current.consumedMg)}</dd><dt>{tx('粉量未知条目', 'Entries with unknown dose')}</dt><dd>{current.unknownDoseCount}</dd><dt>{tx('实际尝试 / 正常杯数', 'Attempts / normal cups')}</dt><dd>{current.attempts} / {current.cups}</dd></dl><p className="muted">{tx('草稿、已删除记录及盘点调整不计为冲煮。', 'Drafts, deleted records and stock adjustments are not brews.')}</p></section></div>
    {stats.undatedPurchases > 0 && <p className="notice">{tx('购买日期未知，未分配到月／年的豆袋', 'Bags with unknown purchase date, excluded from monthly/yearly spending')}: {stats.undatedPurchases}</p>}
    <UsageTable rows={stats.equipment} title={tx('设备使用', 'Equipment usage')} /><UsageTable rows={stats.recipes} title={tx('配方使用', 'Recipe usage')} />
  </>
}
