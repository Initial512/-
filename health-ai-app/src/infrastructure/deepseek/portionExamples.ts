// Synthetic teaching cases. “标注” describes the invented scene, not measured intake.
// “假设” is the deliberately uncertain interpretation; values are not calorie targets.
export const PORTION_EXAMPLES = [
  '合成标注：主盘白、绿水饺混装。假设大小相近，颜色不代表馅料。→ [{"group":"a","region":"主盘","scope":"meal","kind":"dumpling","size":"medium","count":[10,13],"unit_g":[17,26],"basis":"两色同盘同做法，按整盘可见轮廓与筷子比较"}]',
  '合成标注：水饺旁小碟有浅层蘸料，无食用痕迹。假设用量未知。→ [{"group":"b","region":"旁碟","scope":"uncertain","kind":"sauce","size":"small","basis":"只看见供应量"}]',
  '合成标注：两格分别为底面焦黄煎饺和表皮湿润水饺。假设两格都是本人份。→ [{"group":"c","region":"左格","scope":"meal","kind":"dumpling","size":"large","preparation":"煎"},{"group":"d","region":"右格","scope":"meal","kind":"dumpling","size":"small","preparation":"水煮"}]',
  '合成标注：白饭碗、两格配菜分别可见。假设碗径只可粗估。→ [{"group":"e","region":"饭碗","scope":"meal","kind":"staple","basis":"碗口和盛装深度估体积"},{"group":"f","region":"左格","scope":"meal","kind":"mixed"},{"group":"g","region":"右格","scope":"meal","kind":"mixed"}]',
  '合成标注：两只包子、两半白煮蛋。假设均为个人份。→ [{"group":"h","region":"蒸笼","scope":"meal","kind":"bun","size":"large","count":[2,2]},{"group":"i","region":"个人碟","scope":"meal","kind":"egg","size":"medium","count":[1,1],"preparation":"水煮"}]',
  '合成标注：混合盖饭被盖子严重挡住，只见几口边缘。假设盘内组成和总量均不清楚。→ [{"group":"j","region":"个人碗","scope":"uncertain","kind":"mixed","size":"unknown","basis":"遮挡，整体体积不可见"}]',
  '合成标注：有本人小碗和桌中共用大盘，远桌还有菜。假设只有小碗可归属本人。→ [{"group":"k","region":"近处小碗","scope":"meal"},{"group":"l","region":"桌中大盘","scope":"shared"},{"group":"m","region":"远桌","scope":"background"}]',
].join('\n');
