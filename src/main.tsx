import { HomePage } from './pages/HomePage'
import { StatsPage } from './pages/StatsPage'
import { AdvisorPage } from './pages/AdvisorPage'
import { FieldsPage } from './pages/FieldsPage'
import { startSync } from './lib/sync'
import { Component, useEffect, useRef, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { Modal, Button } from './components/ui'
import { initialize } from './lib/db'
import { useData, UIContext } from './lib/state'
import type { Lang } from './lib/models'
import { BeansPage } from './pages/BeansPage'
import { BrewPage } from './pages/BrewPage'
import { HistoryPage } from './pages/HistoryPage'
import { RecipesPage } from './pages/RecipesPage'
import { EquipmentPage } from './pages/EquipmentPage'
import { SettingsPage } from './pages/SettingsPage'
import './styles.css'

class ErrorBoundary extends Component<{children:ReactNode},{failed:boolean}> {
  state={failed:false}
  static getDerivedStateFromError(){return {failed:true}}
  render(){return this.state.failed?<main className="startup"><h1>暂时无法显示 / Could not display this view</h1><p>本地数据仍保留。请重新打开页面；若持续失败，请保留当前数据并反馈。<br/>Local data is retained. Reopen the page and report persistent issues.</p><button onClick={()=>location.reload()}>重新打开 / Reopen</button></main>:this.props.children}
}
function App(){
  useEffect(startSync,[]);const data=useData();const [route,setRoute]=useState(location.hash.slice(1)||'home');const [message,setMessage]=useState('');const [more,setMore]=useState(false);const [online,setOnline]=useState(navigator.onLine);const [offlineReady,setOfflineReady]=useState(false);const [update,setUpdate]=useState<ServiceWorker>()
  const lang=(data?.settings.find(s=>s.key==='language')?.value==='en'?'en':'zh') as Lang
  const langRef=useRef(lang);langRef.current=lang
  const routeRef=useRef(route);const allowedNavigation=useRef(false)
  const tx=(zh:string,en:string)=>lang==='zh'?zh:en
  const navigate=(next:string)=>{if(next===route)return;if(!window.dispatchEvent(new Event('coffee-before-navigate',{cancelable:true})))return;allowedNavigation.current=true;location.hash=next}
  useEffect(()=>{const handler=()=>{const next=location.hash.slice(1)||'home';if(next!==routeRef.current&&!allowedNavigation.current&&!window.dispatchEvent(new Event('coffee-before-navigate',{cancelable:true}))){history.replaceState(null,'','#'+routeRef.current);return}allowedNavigation.current=false;routeRef.current=next;setRoute(next);window.scrollTo({top:0})};window.addEventListener('hashchange',handler);const connect=()=>setOnline(navigator.onLine);window.addEventListener('online',connect);window.addEventListener('offline',connect);return()=>{window.removeEventListener('hashchange',handler);window.removeEventListener('online',connect);window.removeEventListener('offline',connect)}},[])
  useEffect(()=>{if(!message)return;const t=setTimeout(()=>setMessage(''),4500);return()=>clearTimeout(t)},[message])
  useEffect(()=>{document.documentElement.lang=lang==='zh'?'zh-CN':'en';const theme=String(data?.settings.find(s=>s.key==='theme')?.value||'system');const media=matchMedia('(prefers-color-scheme: dark)');const update=()=>document.documentElement.dataset.theme=theme==='system'?(media.matches?'dark':'light'):theme;update();media.addEventListener('change',update);return()=>media.removeEventListener('change',update)},[lang,data?.settings])
  useEffect(()=>{if(!import.meta.env.PROD||!('serviceWorker'in navigator))return;let active=true;void navigator.serviceWorker.register('/sw.js').then(async registration=>{if(registration.waiting&&navigator.serviceWorker.controller)setUpdate(registration.waiting);registration.addEventListener('updatefound',()=>{const worker=registration.installing;worker?.addEventListener('statechange',()=>{if(active&&worker.state==='installed'&&navigator.serviceWorker.controller)setUpdate(worker)})});await navigator.serviceWorker.ready;if(active)setOfflineReady(true)}).catch(()=>{if(active)setMessage(langRef.current==='zh'?'离线缓存未就绪，请保持页面打开后重试。':'Offline cache is not ready. Keep the page open and retry.')});return()=>{active=false}},[])
  const applyUpdate=()=>{if(!update||!window.dispatchEvent(new Event('coffee-before-navigate',{cancelable:true})))return;navigator.serviceWorker.addEventListener('controllerchange',()=>location.reload(),{once:true});update.postMessage({type:'ACTIVATE_UPDATE'})}
  const [page,query='']=route.split('?');const params=new URLSearchParams(query)
  const onBrew=(bagId?:string,recipeId?:string)=>{const p=new URLSearchParams();if(bagId)p.set('bag',bagId);if(recipeId)p.set('recipe',recipeId);navigate('brew'+(p.size?'?'+p:''))}
  const items=[['home','⌂','首页','Home'],['beans','◒','豆仓','Coffee'],['brew','＋','冲一杯','Brew'],['history','≋','历史','History'],['recipes','▤','配方','Recipes'],['equipment','⌁','设备','Gear'],['stats','◷','统计','Stats'],['advisor','✧','调参辅助','Advisor'],['settings','⚙','设置','Settings']]
  return <UIContext value={{lang,tx,notify:setMessage,navigate}}><div className="app-shell"><aside className="sidebar"><a className="brand" href="#home" onClick={e=>{e.preventDefault();navigate('home')}}><img src="/icon.svg" alt=""/><span><strong>{tx('咖啡日常','Coffee Life')}</strong><small>COFFEE, AT YOUR OWN PACE</small></span></a><nav aria-label={tx('主导航','Main navigation')}>{items.map(([id,icon,zh,en])=><button key={id} className={(page===id?'nav-item active':'nav-item')+(!['home','beans','brew','history'].includes(id)?' mobile-secondary':'')} aria-current={page===id?'page':undefined} onClick={()=>navigate(id)}><span aria-hidden="true">{icon}</span><span>{tx(zh,en)}</span></button>)}<button className={['recipes','equipment','stats','advisor','settings','fields'].includes(page)?'nav-item mobile-more active':'nav-item mobile-more'} onClick={()=>setMore(true)}><span aria-hidden="true">···</span><span>{tx('更多','More')}</span></button></nav><div className="sidebar-foot"><span className="status-dot"/>{tx('本地优先','Local first')}<small>V1.0.0</small></div></aside><div className="main-area"><div className="topbar"><span>{tx('让每一杯，都有迹可循。','A little record of every cup.')}</span><span className="connection">{!online?tx('离线 · 可继续记录','Offline · Keep recording'):offlineReady?tx('离线缓存已就绪','Offline cache ready'):tx('本地记录','Local records')}</span></div><main id="main-content">{update&&<div className="notice update-banner"><span>{tx('新版本已就绪，已保存数据会保留。','An update is ready. Saved data is retained.')}</span><button className="button" onClick={applyUpdate}>{tx('更新并重新打开','Update & reopen')}</button></div>}{!data?<div className="empty" role="status">{tx('打开你的咖啡档案…','Opening your coffee journal…')}</div>:page==='brew'?<BrewPage key={route} data={data} bagId={params.get('bag')||undefined} recipeId={params.get('recipe')||undefined} editId={params.get('edit')||undefined} sourceId={params.get('source')||undefined} onSaved={()=>navigate('history')}/>:page==='history'?<HistoryPage data={data} onBrew={onBrew}/>:page==='recipes'?<RecipesPage data={data} onBrew={onBrew}/>:page==='equipment'?<EquipmentPage data={data} onBrew={onBrew}/>:page==='settings'?<SettingsPage data={data} onBrew={onBrew}/>:page==='home'?<HomePage data={data} onBrew={onBrew}/>:page==='stats'?<StatsPage data={data} onBrew={onBrew}/>:page==='advisor'?<AdvisorPage data={data}/>:page==='fields'?<FieldsPage data={data}/>:<BeansPage data={data} onBrew={onBrew}/>}</main><footer className="page-foot">{tx('记录风味，也记录日常。','For the coffee, and the everyday.')} <span>COFFEE LIFE</span></footer></div>{more&&<Modal title={tx('更多功能','More')} onClose={()=>setMore(false)}><div className="more-menu">{items.filter(([id])=>!['home','beans','brew','history'].includes(id)).map(([id,icon,zh,en])=><Button key={id} onClick={()=>{setMore(false);navigate(id)}}>{icon} {tx(zh,en)}</Button>)}</div></Modal>}{message&&<div className="toast" role="status">{message}</div>}</div></UIContext>
}
async function start(){await initialize();createRoot(document.getElementById('root')!).render(<ErrorBoundary><App/></ErrorBoundary>)}
void start().catch(()=>{document.getElementById('root')!.textContent='本地存储无法打开。请允许此站点使用浏览器存储，并在普通浏览模式重试。 / Local storage could not open. Allow site storage and retry in a regular browsing profile.'})
