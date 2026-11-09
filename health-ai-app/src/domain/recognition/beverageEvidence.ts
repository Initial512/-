import type { FoodItemCandidate } from './foodRecognition.ts';
import type { PortionEvidence } from './portionEvidence.ts';

const BEVERAGE = /饮料|飲料|汽水|可乐|可樂|雪碧|芬达|芬達|果汁|橙汁|苹果汁|蘋果汁|葡萄汁|西瓜汁|柠檬汁|檸檬汁|果味饮|果味飲|奶茶|牛奶|豆奶|乳饮|乳飲|咖啡|茶饮|茶飲|红茶|紅茶|绿茶|綠茶|乌龙茶|烏龍茶|矿泉水|礦泉水|纯净水|純淨水|饮用水|飲用水|饮用天然水|飲用天然水|纯水|純水|瓶装水|瓶裝水|普通水|白开水|白開水|白水|气泡水|氣泡水/u;
const SWEETENED = /(?:^|[^无無不])(?:含糖|有糖)|(?:^|[^无無未不添])加糖|(?:^|[^无無未不])添加糖|低糖|微糖|非零(?:热量|熱量|能量)|(?:并非|並非|不是)\s*(?:0\s*(?:卡|kcal)|零(?:热量|熱量|能量))/iu;
const ZERO_CLAIM = /零(?:热量|熱量|能量)|(?:^|[^\d.])0\s*(?:千卡|大卡|卡|kcal)(?!糖)/iu;
const WATER = /(?:矿泉水|礦泉水|纯净水|純淨水|饮用水|飲用水|饮用天然水|飲用天然水|纯水|純水|瓶装水|瓶裝水|普通水|白开水|白開水|白水)(?:$|[（(\s]|\d+(?:\.\d+)?\s*(?:ml|毫升)$)/iu;
const VOLUME = '(\\d+(?:\\.\\d+)?)\\s*(?:ml|毫升)';
const PACKAGE_VOLUME = new RegExp(`(?:包装容量|包裝容量|标称(?:容量)?|標稱(?:容量)?)\\s*[:：=]?\\s*${VOLUME}`, 'iu');
const REFERENCE_VOLUME = new RegExp(`(?:参考容量|參考容量)\\s*[:：=]?\\s*(?:约|約)?\\s*${VOLUME}`, 'iu');
const LABEL_UNIT = /(?:标签|標籤)(?:原值)?[\s:：=,，]*(?:标示|標示)?[\s,，]*(?:每\s*(份|\d+(?:\.\d+)?\s*(?:ml|毫升))|(?:整|每)(瓶|罐|盒))/iu;
const LABEL_ENERGY = /(?:^|[^\d.])\s*(\d+(?:\.\d+)?)\s*(kcal|千卡|大卡|kj|千焦)/iu;

export function beverageEvidence(food: FoodItemCandidate, portion: PortionEvidence) {
  if (portion.kind !== 'other') return null;
  const name = food.display_name.normalize('NFKC');
  const basis = portion.basis.normalize('NFKC');
  const visual = food.visual_evidence.normalize('NFKC');
  if (/蛋糕|饼干|餅乾|面包|麵包|糖果|布丁|冰淇淋|雪糕/u.test(name)) return null;
  if (name !== '水' && !BEVERAGE.test(name) && !/(?:饮料类别|飲料類別)\s*[:：=]/u.test(basis)) return null;

  const evidence = `${visual}；${basis}`;
  const capacity = Number(PACKAGE_VOLUME.exec(evidence)?.[1]) || 0;
  const reference = capacity || Number(REFERENCE_VOLUME.exec(basis)?.[1]) || 0;
  const density = Number(/(\d+(?:\.\d+)?)\s*(?:g|克)\s*\/\s*(?:ml|毫升)/iu.exec(basis)?.[1]);
  const grams = food.estimated_portion_g;
  const expectedWeight = reference * (density >= 0.8 && density <= 1.3 ? density : 1);
  const conflict = reference > 0 && Math.abs(grams - expectedWeight) > Math.max(20, expectedWeight * 0.2);
  const plainIngredients = /(?:配料(?:表)?)\s*[:：=]\s*(?:仅|僅)?(?:饮用水|飲用水|水)(?:[、和及]二氧化碳)?\s*(?:$|[；;。])/u.test(evidence);
  const water = (name === '水' || WATER.test(name) || plainIngredients) && !/果味|调味|調味|糖|茶|维生素|維生素/u.test(name);
  const sweetened = SWEETENED.test(name) || SWEETENED.test(evidence)
    || /配料(?:表)?\s*[:：=][^；;。]*(?:白砂糖|蔗糖|果葡糖浆|果葡糖漿)/u.test(evidence);
  const zeroEvidence = evidence.split(/[，,；;]/u).some(clause => ZERO_CLAIM.test(clause)
    && /标识|標識|标签|標籤|配料/u.test(clause) && !/未见|未見|看不清|无法|無法|未标|未標|非零|不是|并非|並非/u.test(clause));
  const label = /营养来源\s*[:：=]\s*可读标签|按(?:可读)?标签|可读(?:营养)?标签|标签(?:每|标示)|營養來源\s*[:：=]\s*可讀標籤|按(?:可讀)?標籤|標籤(?:每|標示)/u.test(basis)
    && !/无标签|無標籤|标签(?:不可读|模糊|看不清)|標籤(?:不可讀|模糊|看不清)/u.test(basis);
  const labelTotal = /(?:标签换算热量|標籤換算熱量)\s*[:：=]?\s*(?:约|約)?\s*(\d+(?:\.\d+)?)\s*(?:kcal|千卡|大卡)/iu.exec(basis);
  const unit = LABEL_UNIT.exec(basis);
  const raw = unit ? basis.slice(unit.index + unit[0].length).split(/[;；。]/u)[0]! : '';
  const servingVolume = unit?.[2] ? reference : unit?.[1] === '份'
    ? Number(new RegExp(VOLUME, 'iu').exec(raw)?.[1]) : Number.parseFloat(unit?.[1] ?? '');
  const factor = unit?.[2] ? 1 : reference / servingVolume;
  const energy = LABEL_ENERGY.exec(raw);
  const scaledKcal = energy && Number.isFinite(factor) && factor > 0
    ? Number(energy[1]) * factor / (/^(kj|千焦)$/iu.test(energy[2]!) ? 4.184 : 1) : null;
  const claimedKcal = labelTotal ? Number(labelTotal[1]) : null;
  const labelKcal = scaledKcal ?? claimedKcal;
  const macros = [
    [/蛋白质|蛋白質/u, food.protein_g],
    [/脂肪/u, food.fat_g],
    [/碳水(?:化合物)?/u, food.carbs_g],
  ] as const;
  const macroConflict = macros.some(([name, estimate]) => {
    const amount = new RegExp(`(?:${name.source})\\s*[:：=]?\\s*(\\d+(?:\\.\\d+)?)\\s*(?:g|克)|(?:^|[^\\d.])(\\d+(?:\\.\\d+)?)\\s*(?:g|克)\\s*(?:${name.source})`, 'iu').exec(raw);
    if (!amount) return false;
    const expected = Number(amount[1] ?? amount[2]) * factor;
    return !Number.isFinite(expected) || factor <= 0 || estimate === null
      || Math.abs(estimate - expected) > Math.max(0.5, expected * 0.05);
  });
  const labelConflict = macroConflict || !!energy && (scaledKcal === null
    || (claimedKcal !== null && Math.abs(scaledKcal - claimedKcal) > Math.max(2, scaledKcal * 0.05)));
  return {
    conflict,
    uncertain: !capacity,
    water,
    zeroAllowed: !sweetened && (water || zeroEvidence),
    label: label || !!unit,
    labelKcal,
    labelConflict,
  };
}
