"""Static design-review plates only. No React Native or business code is generated."""
from pathlib import Path
import json
from PIL import Image, ImageDraw, ImageFont

OUT = Path(__file__).resolve().parent
S = 2
FONT = '/System/Library/Fonts/STHeiti Light.ttc'
BOLD = '/System/Library/Fonts/STHeiti Medium.ttc'
THEMES = {
 'a': dict(bg='#F4F6F3', surface='#FFFFFF', container='#EDF1EC', ink='#202722', muted='#566158', primary='#285C43', on='#FFFFFF', tint='#E0EBE1', tintink='#244B35', line='#D8DED7', outline='#788478', warn='#FFF1D6', warnink='#735118', error='#FCE8E6', errorink='#9B302C'),
 'b': dict(bg='#FFFFFF', surface='#FFFFFF', container='#F0F0F0', ink='#202020', muted='#5C5C5C', primary='#202020', on='#FFFFFF', tint='#EEEEEE', tintink='#202020', line='#DCDCDC', outline='#7A7A7A', warn='#FFF1D6', warnink='#735118', error='#FCE8E6', errorink='#9B302C'),
 'dark': dict(bg='#121413', surface='#1C1F1D', container='#272C28', ink='#EDF2ED', muted='#B9C3B9', primary='#A6D7B6', on='#133222', tint='#253E2D', tintink='#C8E8D0', line='#3C443E', outline='#8B988D', warn='#3B3020', warnink='#F0D39B', error='#422725', errorink='#FFC5BE')
}
SAMPLE = dict(statisticsDate='2026-10-27', meals=[dict(name='全麦面包与牛奶', time='08:10', kcal=260, low=210, high=330), dict(name='米饭、鸡肉与西兰花', time='12:25', kcal=640, low=510, high=790)], pending=1, macros=dict(protein=50.0, fat=28.0, carbs=112.0), target=None)
assert sum(m['kcal'] for m in SAMPLE['meals']) == 900
assert sum(m['low'] for m in SAMPLE['meals']) == 720
assert sum(m['high'] for m in SAMPLE['meals']) == 1120
(OUT/'sample-data.json').write_text(json.dumps(SAMPLE, ensure_ascii=False, indent=2)+'\n')

class Plate:
 def __init__(self, theme='a'):
  self.t=THEMES[theme]; self.im=Image.new('RGB',(390*S,844*S),self.t['bg']); self.d=ImageDraw.Draw(self.im)
 def text(self,x,y,value,size=14,color=None,bold=False,anchor=None):
  self.d.text((int(x*S),int(y*S)),str(value),font=ImageFont.truetype(BOLD if bold else FONT,int(size*S)),fill=color or self.t['ink'],anchor=anchor)
 def box(self,x,y,w,h,color,r=0,stroke=None):
  self.d.rounded_rectangle((x*S,y*S,(x+w)*S,(y+h)*S),r*S,fill=color,outline=stroke,width=S)
 def line(self,x,y,x2,y2,color=None,width=1):
  self.d.line((x*S,y*S,x2*S,y2*S),fill=color or self.t['line'],width=width*S)
 def circle(self,x,y,r,color,stroke=None):
  self.d.ellipse(((x-r)*S,(y-r)*S,(x+r)*S,(y+r)*S),fill=color,outline=stroke,width=2*S)
 def icon(self,x,y,kind,color=None):
  c=color or self.t['ink']
  if kind=='back': self.line(x+15,y+4,x+7,y+12,c,2);self.line(x+7,y+12,x+15,y+20,c,2);self.line(x+7,y+12,x+23,y+12,c,2)
  elif kind=='camera':
   self.box(x+2,y+6,22,16,self.t['primary'],3,c); self.line(x+8,y+6,x+10,y+2,c,2);self.line(x+10,y+2,x+17,y+2,c,2);self.circle(x+13,y+14,4,self.t['primary'],c)
  elif kind=='home':
   self.line(x+2,y+11,x+12,y+2,c,2);self.line(x+12,y+2,x+22,y+11,c,2);self.line(x+5,y+9,x+5,y+22,c,2);self.line(x+5,y+22,x+19,y+22,c,2);self.line(x+19,y+22,x+19,y+9,c,2)
  elif kind=='records':
   for z in (5,12,19): self.line(x+5,y+z,x+22,y+z,c,2)
  elif kind=='trend':
   self.line(x+2,y+21,x+22,y+21,c,2);self.line(x+3,y+17,x+10,y+10,c,2);self.line(x+10,y+10,x+15,y+13,c,2);self.line(x+15,y+13,x+22,y+3,c,2)
  elif kind=='report': self.box(x+5,y+2,16,21,self.t['container'],2,c);self.line(x+9,y+9,x+17,y+9,c);self.line(x+9,y+14,x+17,y+14,c)
  elif kind=='person': self.circle(x+12,y+7,5,self.t['container'],c);self.d.arc((x*S,(y+12)*S,(x+24)*S,(y+34)*S),180,360,fill=c,width=2*S)
  elif kind=='more':
   for z in (5,12,19):self.circle(x+z,y+12,1.4,c)
 def system(self):
  self.text(22,10,'9:41',12,bold=True);self.text(302,10,'5G   100%',11)
  self.box(148,828,94,4,self.t['ink'],2)
 def header(self,title,back=False,sub=None):
  self.system()
  if back:self.icon(16,47,'back');self.text(56,46,title,24,bold=True)
  else:self.text(20,46,title,24,bold=True)
  self.icon(346,47,'more')
  if sub:self.text(20,91,sub,14,self.t['muted'])
 def button(self,y,label,secondary=False,x=20,w=350):
  self.box(x,y,w,50,self.t['tint'] if secondary else self.t['primary'],25)
  self.text(x+w/2,y+25,label,16,self.t['tintink'] if secondary else self.t['on'],True,'mm')
 def notice(self,y,lines,kind='warn',h=68):
  self.box(20,y,350,h,self.t[kind],12)
  for i,l in enumerate(lines):self.text(36,y+13+i*21,l,14,self.t[kind+'ink'])
 def nav(self,selected='home',fab=True):
  self.box(0,740,390,78,self.t['container'])
  kinds=['home','records','trend','report','person'];names=['首页','记录','趋势','报告','我的']
  for i,(k,n) in enumerate(zip(kinds,names)):
   x=39+78*i
   if k==selected:self.box(x-27,747,54,30,self.t['tint'],15)
   self.icon(x-12,751,k,self.t['ink'] if k==selected else self.t['muted'])
   self.text(x,789,n,12,self.t['ink'] if k==selected else self.t['muted'],k==selected,'mm')
  if fab:
   self.box(218,668,152,56,self.t['primary'],16);self.icon(232,683,'camera',self.t['on']);self.text(270,687,'拍照记录',16,self.t['on'],True)
 def photo(self,y,h=100):
  self.box(20,y,350,h,self.t['container'],12)
  self.text(195,y+h/2-10,'本机餐食照片',16,self.t['muted'],anchor='mm')
  self.text(195,y+h/2+15,'证据区占位 · 非用户数据',12,self.t['muted'],anchor='mm')
 def row(self,y,name,meta,value,range_=None,photo=True):
  x=20
  if photo:
   self.box(20,y,48,48,self.t['container'],8)
   self.text(44,y+24,'照片',12,self.t['muted'],anchor='mm');x=80
  self.text(x,y,name,16,bold=True);self.text(x,y+27,meta,14,self.t['muted'])
  self.text(370,y+55,value,16,bold=True,anchor='ra')
  if range_:self.text(x,y+56,range_,12,self.t['muted'])
  self.line(20,y+83,370,y+83)

def home(theme='a',missing=False):
 p=Plate(theme);t=p.t;p.header('今日健康',sub='AI 健康管理 · 10月27日 · 04:00 起算')
 isb=theme=='b'
 if isb:
  p.text(20,132,'今日估算摄入',16,bold=True);p.text(20,163,'约 900',32,bold=True);p.text(158,176,'kcal',14,t['muted'])
  p.text(20,211,'范围 720–1,120 kcal · 部分估算',14,t['muted'])
  p.line(20,249,370,249);p.text(20,269,'1 条待识别，当前合计不完整',14,t['warnink'])
  p.text(20,305,'目标未确认',16,bold=True);p.text(370,306,'查看草稿',14,anchor='ra');p.line(20,341,370,341)
  p.text(20,364,'今日饮食',20,bold=True)
  p.row(407,'米饭、鸡肉与西兰花','午餐 · 12:25','约 640 kcal','510–790 kcal')
  p.row(507,'全麦面包与牛奶','早餐 · 08:10','约 260 kcal','210–330 kcal')
  p.text(20,619,'营养素  50.0 / 28.0 / 112.0 g',14,t['muted']);p.text(20,642,'蛋白质 / 脂肪 / 碳水 · 无目标进度',12,t['muted'])
 else:
  p.box(20,128,350,222,t['surface'],16)
  p.text(36,146,'今日估算摄入',16,bold=True)
  p.text(36,182,'热量待估算' if missing else '约 900',24 if missing else 32,bold=True)
  if not missing:p.text(177,195,'kcal',14,t['muted'])
  p.text(36,232,'已有餐食，尚无可靠营养数据' if missing else '估算范围 720–1,120 kcal',14,t['muted'])
  p.line(36,268,354,268)
  p.text(36,287,'1 条营养待完善' if missing else '1 条待识别 · 当前为部分估算',14,t['warnink'])
  p.text(36,316,'不把待处理餐食计入，不计算参考剩余',12,t['muted'])
  p.text(20,373,'目标尚未确认',16,bold=True);p.text(370,375,'查看草稿',14,t['primary'],anchor='ra')
  p.text(20,402,'确认后才显示个人目标与进度',14,t['muted']);p.line(20,433,370,433)
  p.text(20,453,'三大营养素',16,bold=True)
  for i,(n,v) in enumerate(zip(['蛋白质','脂肪','碳水化合物'],['50.0 g','28.0 g','112.0 g'])):
   p.text(20,486+i*29,n,14,t['muted']);p.text(370,486+i*29,'待估算' if missing else v,14,anchor='ra')
  p.text(20,592,'今日饮食',20,bold=True);p.text(370,598,'查看记录',14,t['primary'],anchor='ra')
  p.text(20,632,'米饭、鸡肉与西兰花' if not missing else '已识别食物 · 营养待完善',16)
 p.nav();return p

def result(theme='a',state='success'):
 p=Plate(theme);t=p.t;p.header('餐食详情',True,sub='午餐 · 10月27日 12:25')
 p.photo(125,114)
 if state=='success':
  p.text(20,264,'米饭、鸡肉与西兰花',20,bold=True);p.text(20,301,'已自动保存 · AI 估算',14,t['muted'])
  p.text(20,340,'约 640',32,bold=True);p.text(171,354,'kcal',14,t['muted']);p.text(20,388,'估算范围 510–790 kcal',16)
  p.text(20,421,'份量与烹调用油存在不确定性',14,t['muted']);p.line(20,456,370,456)
  for i,(n,v) in enumerate([('米饭 · 估算份量','约 230 kcal'),('鸡肉 · 估算份量','约 300 kcal'),('西兰花 · 估算份量','约 110 kcal')]):
   p.text(20,477+i*39,n,16);p.text(370,477+i*39,v,14,anchor='ra')
  p.line(20,604,370,604);p.text(20,625,'查看营养来源与估算依据',16,t['primary']);p.text(20,657,'蛋白质 38.0 g  /  脂肪 20.0 g',14,t['muted']);p.text(20,682,'碳水化合物 75.0 g · 均为估算值',14,t['muted'])
  p.button(751,'返回今日记录')
 elif state=='processing':
  p.text(20,273,'照片已保存在本机',20,bold=True);p.notice(319,['正在识别这份餐食','可以离开，完成后会自动更新'])
  p.text(20,417,'热量待估算',24,bold=True);p.text(20,461,'此餐暂不计入今日估算',16,t['muted']);p.text(20,493,'不展示虚假的识别百分比或倒计时',14,t['muted']);p.button(751,'返回首页，继续记录')
 else:
  p.text(20,273,'识别未完成',24,bold=True);p.notice(319,['网络请求未完成，照片仍在本机','本次没有可计入的营养估算'],'error')
  p.text(20,418,'你可以稍后重新识别',16);p.text(20,454,'重试会再次调用 DeepSeek，可能产生费用',14,t['muted']);p.text(20,495,'若图片模糊，可重新拍摄',14,t['muted']);p.button(689,'重新识别');p.button(751,'返回记录',True)
 return p

def profile(theme='a'):
 p=Plate(theme);t=p.t;p.header('建立健康档案',True,sub='资料仅保存在本机 · 可稍后补充')
 p.text(20,130,'基础信息',20,bold=True)
 for y,label,value in [(174,'年龄（周岁）','30'),(272,'身高（cm）','170'),(370,'当前体重（kg）','65')]:
  p.text(20,y,label,16);p.box(20,y+32,350,56,t['surface'],12,t['outline']);p.text(36,y+49,value,16)
 p.text(20,477,'公式所需生理参数',16,bold=True)
 p.text(20,508,'用于能量公式，不代表性别认同',14,t['muted'])
 for i,label in enumerate(['男性参数','女性参数']):
  x=20+i*179;p.box(x,544,171,52,t['tint'] if i==0 else t['surface'],12,t['outline']);p.circle(x+22,570,9,t['surface'],t['primary'] if i==0 else t['outline'])
  if i==0:p.circle(x+22,570,4,t['primary'])
  p.text(x+42,562,label,16)
 p.text(20,613,'不适用 / 不愿提供',16,t['primary']);p.line(20,653,370,653)
 p.text(20,674,'向下继续：活动水平、目标与适用声明',14,t['muted'])
 p.button(718,'保存并预览目标');p.text(195,792,'稍后建档，先去记录',16,t['primary'],anchor='mm');return p

def confirm(theme='a'):
 p=Plate(theme);t=p.t;p.header('确认营养目标',True,sub='新计划草稿 · 尚未启用')
 p.box(20,132,350,209,t['surface'] if theme!='b' else t['container'],16)
 p.text(36,151,'健康维持',20,bold=True);p.text(36,198,'2,190',32,bold=True);p.text(160,214,'kcal / 天',14,t['muted'])
 p.text(36,254,'这是生活方式参考，不是实测消耗',14,t['muted']);p.text(36,289,'确认后生效，28 天后再复核',14,t['muted'])
 for i,(n,v) in enumerate([('蛋白质','109.5 g'),('脂肪','73.0 g'),('碳水化合物','273.8 g')]):
  p.text(20,369+i*39,n,16);p.text(370,369+i*39,v,16,anchor='ra')
 p.line(20,500,370,500);p.text(20,525,'查看计算依据与适用范围',16,t['primary']);p.text(20,564,'30 岁 · 170 cm · 65 kg',14,t['muted']);p.text(20,593,'男性参数 · 活动系数 1.4 · 健康维持',14,t['muted']);p.notice(632,['当前尚无已确认目标','返回修改不会启用这份草稿'])
 p.button(718,'确认并启用目标');p.text(195,792,'返回修改（暂不启用）',16,t['primary'],anchor='mm');return p

def history(theme='a'):
 p=Plate(theme);t=p.t;p.header('饮食记录',sub='按统计日查看 · 保留待处理餐食')
 p.box(20,127,350,52,t['container'],12);p.text(44,144,'‹',20);p.text(195,153,'10月27日  周二',16,bold=True,anchor='mm');p.text(338,144,'›',20)
 p.text(20,204,'约 900 kcal',24,bold=True);p.text(20,247,'范围 720–1,120 kcal · 部分估算',14,t['muted']);p.notice(281,['3 条记录 · 1 条待识别','待处理餐食不计入合计'])
 p.row(378,'餐食照片已保存','加餐 · 15:10','等待识别',None)
 p.row(474,'米饭、鸡肉与西兰花','午餐 · 12:25','约 640 kcal','510–790 kcal')
 p.row(570,'全麦面包与牛奶','早餐 · 08:10','约 260 kcal','210–330 kcal')
 p.nav('records');return p

def board(plates,title,subtitle,labels,path):
 w=40+len(plates)*414;im=Image.new('RGB',(w*S,1010*S),'#E8ECE7');d=ImageDraw.Draw(im)
 def txt(x,y,v,size=16,bold=False,c='#202722'):
  d.text((x*S,y*S),v,font=ImageFont.truetype(BOLD if bold else FONT,size*S),fill=c)
 txt(28,20,title,28,True);txt(28,61,subtitle,14)
 for i,(p,label) in enumerate(zip(plates,labels)):
  x=28+i*414;txt(x,99,label,16,True);im.paste(p.im,(x*S,133*S))
 txt(28,986,'静态设计评审稿 · 合成样例 · 非 Android 运行截图 · 2026-10-27',12,c='#566158')
 im.save(OUT/path)

if __name__=='__main__':
 for theme,title in [('a','A 自然留白'),('b','B 极简食记')]:
  plates=[home(theme),result(theme),profile(theme),confirm(theme),history(theme)]
  board(plates,title,'相同业务契约，不同视觉权重；四个关键页面 / 五个视图',['首页健康仪表盘','AI 食物识别结果','健康建档 · 滚动页首屏','目标确认 · 独立页面','饮食历史'],f'direction-{theme}.png')
  for label,p in zip(['home','result','profile','confirm','history'],plates):p.im.save(OUT/f'{theme}-{label}.png')
 board([home('a'),home('b')],'视觉方向对比','A 更强调估算与完整性；B 更强调可核对的食记列表',['A 自然留白 · 推荐','B 极简食记'],'comparison.png')
 board([home('dark'),home('a',True),result('a','processing'),result('a','failed')],'深色与真实业务状态','完整数值路径是未来能力示例；当前没有可靠快照时应显示待估算',['A 深色 · 部分估算','当前能力 · 营养待完善','识别中 · 不计入','失败 · 照片保留 / 可恢复'],'dark-and-states.png')
 # WCAG relative luminance checks for role pairs, not a claim of native a11y validation.
 def lum(h):
  c=[int(h[i:i+2],16)/255 for i in (1,3,5)];v=[x/12.92 if x<=.04045 else ((x+.055)/1.055)**2.4 for x in c];return sum(x*y for x,y in zip(v,[.2126,.7152,.0722]))
 checks=[]
 for name,t in THEMES.items():
  for fg,bg,minimum in [('ink','bg',4.5),('muted','surface',4.5),('muted','bg',4.5),('on','primary',4.5),('tintink','tint',4.5),('warnink','warn',4.5),('errorink','error',4.5),('outline','surface',3),('outline','bg',3),('primary','bg',4.5)]:
   a,b=sorted([lum(t[fg]),lum(t[bg])]);ratio=(b+.05)/(a+.05);checks.append(dict(theme=name,foreground=fg,background=bg,ratio=round(ratio,2),minimum=minimum,pass_=ratio>=minimum))
 assert all(c['pass_'] for c in checks),checks
 (OUT/'contrast-report.json').write_text(json.dumps(checks,ensure_ascii=False,indent=2)+'\n')
 goal_kcal=int(2194.5/10+.5)*10
 assert goal_kcal == 2190
 (OUT/'sample-checks.json').write_text(json.dumps(dict(kcal=900,low=720,high=1120,pendingExcluded=True,remaining=None,targetConfirmed=False,goalPreview=dict(age=30,height=170,weight=65,sex='male',activity=1.4,resting=1567.5,maintenance=2194.5,kcalRounded=goal_kcal,protein=109.5,fat=73.0,carbs=273.8),method='Design fixture arithmetic only; not a production engine test'),ensure_ascii=False,indent=2)+'\n')
 print('Rendered 14 static views and 4 review boards; role contrast checks passed.')
