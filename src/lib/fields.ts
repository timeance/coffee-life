import type { Method, ParamMap, FieldSnapshot } from './models'
export interface FieldDef { key: string; zh: string; en: string; unit: string; scale: number; min: number; max: number; methods?: Method[]; text?: boolean; advanced?: boolean; section: 'target' | 'settings' | 'actual' }
const n = (key:string,zh:string,en:string,unit:string,scale:number,min:number,max:number,section:FieldDef['section'],advanced=false,methods?:Method[]):FieldDef => ({key,zh,en,unit,scale,min,max,section,advanced,methods})
export const fields: FieldDef[] = [
  n('doseMg','粉量','Dose','g',1000,0,1e9,'actual'),
  n('waterMg','实际注水','Water in','g',1000,0,1e9,'actual',false,['pour_over']),
  n('yieldMg','实际出液','Beverage out','g',1000,0,1e9,'actual'),
  n('durationMs','总时间','Total time','s',1000,0,2678400000,'actual'),
  n('temperatureDeci','实际水温','Measured temperature','°C',10,-1000,3000,'actual',true),
  n('targetDoseMg','目标粉量','Target dose','g',1000,0,1e9,'target'),
  n('targetWaterMg','目标注水','Target water','g',1000,0,1e9,'target',false,['pour_over']),
  n('targetYieldMg','目标出液','Target yield','g',1000,0,1e9,'target',false,['espresso']),
  n('targetDurationMs','目标时间','Target time','s',1000,0,2678400000,'target'),
  n('setTemperatureDeci','设定水温','Set temperature','°C',10,-1000,3000,'settings'),
  {...n('grind','研磨设置（随磨豆机）','Grind setting (per grinder)','',1,0,0,'settings'),text:true},
  {...n('waterType','饮用水类型','Water type','',1,0,0,'settings',true),text:true},
  n('pressureCenti','压力','Pressure','bar',100,0,10000,'settings',true,['espresso']),
  {...n('basket','粉碗规格 / 容量','Basket / capacity','',1,0,0,'settings',true,['espresso']),text:true},
  {...n('distribution','布粉方式','Distribution','',1,0,0,'settings',true,['espresso']),text:true},
  {...n('tamping','压粉设置','Tamping','',1,0,0,'settings',true,['espresso']),text:true},
  n('preinfusionMs','预浸泡时间','Preinfusion','s',1000,0,2678400000,'settings',true,['espresso']),
  n('pauseMs','停顿','Pause','s',1000,0,2678400000,'settings',true,['espresso']),
  {...n('flowLevel','流速档位','Flow setting','',1,0,0,'settings',true,['espresso']),text:true},
  n('firstDropMs','首滴时间','First drop','s',1000,0,2678400000,'actual',true,['espresso']),
  n('continuousMs','连续出液时间','Continuous flow','s',1000,0,2678400000,'actual',true,['espresso']),
  n('continuousMg','连续出液时累计重量','Weight at continuous flow','g',1000,0,1e9,'actual',true,['espresso']),
  {...n('flowState','出液状态','Flow observation','',1,0,0,'actual',true,['espresso']),text:true},
  {...n('filter','滤纸','Filter paper','',1,0,0,'settings',true,['pour_over']),text:true},
  n('bloomMs','闷蒸时间','Bloom time','s',1000,0,2678400000,'settings',true,['pour_over']),
  n('bloomMg','闷蒸水量','Bloom water','g',1000,0,1e9,'settings',true,['pour_over']),
  {...n('pourStyle','注水手法','Pouring technique','',1,0,0,'settings',true,['pour_over']),text:true},
  {...n('stages','实际各段时间 / 水量','Actual stages: time / water','',1,0,0,'actual',true,['pour_over']),text:true},
  n('ambientDeci','环境温度','Ambient temperature','°C',10,-1000,3000,'actual',true),
  n('humidityDeci','相对湿度','Relative humidity','%',10,0,1000,'actual',true),
]
export const snapshots = (maps: { target:ParamMap; settings:ParamMap; actual:ParamMap }, method:Method):FieldSnapshot[] => fields.filter(f=>!f.methods||f.methods.includes(method)).map(f=>({ key:f.key,label:f.zh,labelEn:f.en,unit:f.unit,type:f.text?'text':'number',value:maps[f.section][f.key]??null }))
export const displayParam = (key:string,value:unknown) => { const f=fields.find(f=>f.key===key);return value==null||value===''?'—':typeof value==='number'&&f?`${value/f.scale}${f.unit?' '+f.unit:''}`:String(value) }
export const methodName = (method:Method,lang='zh')=>method==='espresso'?(lang==='zh'?'意式':'Espresso'):(lang==='zh'?'手冲':'Pour-over')
export const tasteTags = [ ['茉莉','Jasmine'],['柑橘','Citrus'],['莓果','Berries'],['桃','Peach'],['热带水果','Tropical fruit'],['可可','Cocoa'],['坚果','Nuts'],['焦糖','Caramel'],['蜂蜜','Honey'],['香料','Spices'],['茶感','Tea-like'] ] as const
export const defectTags = [ ['焦苦','Burnt'],['木质','Woody'],['纸感','Papery'],['青涩','Green'],['发酵过度','Over-fermented'] ] as const
export const sensoryFields = [['acidity','酸','Acidity'],['sweetness','甜','Sweetness'],['bitterness','苦','Bitterness'],['astringency','涩','Astringency'],['body','醇厚','Body'],['aroma','香气','Aroma']] as const
