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
  '合成标注：主盘可见整鱼、辣椒和红油，盘沿印有烤全鱼。假设无个人份量线索。→ {"display_name":"香辣烤鱼","visual_evidence":"整鱼覆辣椒，周围有红油","preparation":"烤","portion":{"group":"fish","region":"主盘","kind":"mixed","scope":"uncertain","size":"large","basis":""},"portion_estimable":false,"intake_estimable":false,"exclusion_reason":"无法估计可食重量或本人吃了多少"}',
  '合成标注：近处整盘烤鱼属于本餐，盘与餐具提供大小线索，鱼身清楚可辨。假设整道菜可粗估。→ {"display_name":"香辣烤鱼","preparation":"烤","visual_evidence":"近处主盘有完整鱼身与辣椒","portion":{"scope":"whole_dish","group":"fish","region":"近处主盘","kind":"mixed","size":"large","basis":"以盘和餐具为尺度，估可食鱼肉与附着酱料，扣除骨刺和剩余油汁"}}；另给有依据的重量区间与整份营养。',
  '合成标注：桌中火锅有可见食材，未见分装。→ {"display_name":"火锅","visual_evidence":"桌中热锅内有汤底和可见配料","portion":{"group":"hotpot","region":"桌中锅","kind":"mixed","scope":"shared","size":"large","basis":""},"portion_estimable":false,"intake_estimable":false,"exclusion_reason":"共享锅内食物，个人摄入不明"}',
  '合成标注：个人小碗白饭与一大盘可辨认的麻辣香锅。假设仅白饭可归属并估量。→ [{"display_name":"白米饭","portion":{"scope":"meal","group":"rice"}},{"display_name":"麻辣香锅","visual_evidence":"盘内可见辣椒与多种炒制配料","portion":{"scope":"shared","group":"wok"}}]',
  '合成标注：空餐具上印着“新疆烤全鱼”，桌上没有食物。→ {"food_items":[],"unreliable_image":false,"shared_plate_or_portion_ambiguous":false,"uncertainty_notes":[]}',
].join('\n');
