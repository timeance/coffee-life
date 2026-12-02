import { useState } from 'react'
import { Button, Empty, Field, PageHeader, type PageProps } from '../components/ui'
import { useUI } from '../lib/state'
import { statistics } from '../lib/statistics'
import { coffeeName } from '../lib/format'
import { MoneySummary } from './StatsPage'

export function HomePage({ data, onBrew }: PageProps) {
  const { tx, navigate } = useUI()
  const [bagId, setBagId] = useState('')
  const stats = statistics(data)
  const bags = data.bags.filter(b => !b.deletedAt && !b.archived)
  const selected = bags.some(b => b.id === bagId) ? bagId : ''
  const recipes = data.recipes.filter(r => !r.deletedAt && !r.archived && (r.isDefault || r.favorite)).slice(0, 3)
  return <>
    <PageHeader eyebrow={tx('把好喝的一杯，留给日常', 'A good cup, every day')} title={tx('今天，喝杯什么？', 'What will you brew today?')}><Button className="primary" onClick={() => onBrew()}>{tx('开始冲煮', 'Start a brew')}</Button></PageHeader>
    <section className="panel"><h2>{tx('快速开始', 'Quick start')}</h2>
      {bags.length ? <><Field label={tx('选择这次使用的豆袋', 'Choose a bag for this brew')}><select value={selected} onChange={e => setBagId(e.target.value)}><option value="">{tx('在冲煮页选择', 'Choose on the brew page')}</option>{bags.map(b => <option key={b.id} value={b.id}>{coffeeName(b, data.coffees)} · {b.name}</option>)}</select></Field><Button className="primary" onClick={() => onBrew(selected || undefined)}>{tx('用这袋开始', 'Brew with this bag')}</Button></> : <Empty title={tx('先准备你的第一袋豆子', 'Start with your first bag')} detail={tx('可先添加豆袋，也可打开冲煮表单准备计划。', 'Add a bag, or open the brew form to prepare a plan.')}><Button onClick={() => navigate('beans')}>{tx('添加豆袋', 'Add a bag')}</Button></Empty>}
      {recipes.length > 0 && <div className="reuse-bar"><span>{tx('收藏／默认配方', 'Favorite / default recipes')}</span>{recipes.map(r => <Button key={r.id} onClick={() => onBrew(undefined, r.id)}>{r.name}</Button>)}</div>}
    </section>
    <div className="metrics"><div><small>{tx('本周正常杯数', 'Normal cups this week')}</small><strong>{stats.week.cups}</strong></div><div><small>{tx('本月正常杯数', 'Normal cups this month')}</small><strong>{stats.month.cups}</strong></div><div><small>{tx('本月正常有评分均分', 'Rated normal average this month')}</small><strong>{stats.month.mean === null ? '—' : `${stats.month.mean.toFixed(2)} / 5`}</strong><small>n={stats.month.ratedCount}</small></div></div>
    <p className="muted">{tx('周一至周日；冲煮使用记录当地日期，失败／调磨仅计消耗。当前月份', 'Monday–Sunday; brews use their recorded local date. Failed and dial-in brews count toward consumption only. Current month')}: {stats.monthKey}</p>
    <div className="card-grid"><section className="card"><h2>{tx('本月购买支出', 'Purchase spending this month')}</h2><MoneySummary rows={stats.month.purchases} />{stats.undatedPurchases > 0 && <p className="notice">{tx('另有购买日期未知豆袋', 'Additional bags with unknown purchase date')}: {stats.undatedPurchases}</p>}</section><section className="card"><h2>{tx('本月冲煮消耗成本', 'Brewing cost this month')}</h2><MoneySummary rows={stats.month.consumption} /></section></div>
    <div className="actions"><Button onClick={() => navigate('stats')}>{tx('查看完整统计', 'View statistics')}</Button><Button onClick={() => navigate('advisor')}>{tx('调参辅助与手动指南', 'Tuning advisor & manual guide')}</Button><Button onClick={() => navigate('history')}>{tx('复盘冲煮历史', 'Review brew history')}</Button></div>
  </>
}
