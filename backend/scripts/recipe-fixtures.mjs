import fs from 'node:fs';
import {RECIPES} from '../../health-ai-app/src/domain/recipes/catalog.ts';
import {parseRecommendation} from '../../health-ai-app/src/domain/recipes/recommendation.ts';
const normal=RECIPES.find(r=>!r.alcoholic),alcohol=RECIPES.find(r=>r.alcoholic);
const content=JSON.stringify({reply:'合成推荐',recommendations:[{id:normal.id,reason:'日常做饭'},{id:alcohol.id,reason:'酒类'}]});
const cases=['不要酒','想喝酒'].map(question=>({question,content,expected:parseRecommendation(content,[question])}));
fs.writeFileSync(new URL('../tests/recipe-fixtures.json',import.meta.url),JSON.stringify(cases,null,2)+'\n');
