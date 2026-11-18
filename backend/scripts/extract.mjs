import fs from 'node:fs';
import crypto from 'node:crypto';
import {SYSTEM_PROMPT,USER_PROMPT} from '../../health-ai-app/src/infrastructure/deepseek/visionRequest.ts';
import {RECIPE_SYSTEM_PROMPT} from '../../health-ai-app/src/infrastructure/deepseek/recipeRequest.ts';
import {PORTION_EXAMPLE_CASES} from '../../health-ai-app/src/infrastructure/deepseek/portionExamples.ts';
import {RECIPES} from '../../health-ai-app/src/domain/recipes/catalog.ts';
import {parseFoodRecognition} from '../../health-ai-app/src/infrastructure/deepseek/foodRecognition.ts';
import {estimateRecognizedMeal} from '../../health-ai-app/src/domain/recognition/portionValidation.ts';
const catalog=JSON.stringify(RECIPES);
const bundle={food_prompt_version:'food-portion-v8',recipe_prompt_version:'recipe-recommend-v3',food_system:SYSTEM_PROMPT,food_user:USER_PROMPT,recipe_system:RECIPE_SYSTEM_PROMPT,catalog_version:'sha256:'+crypto.createHash('sha256').update(catalog).digest('hex'),catalog:RECIPES};
fs.writeFileSync(new URL('../prompts/bundle.json',import.meta.url),JSON.stringify(bundle,null,2)+'\n');
const cases=PORTION_EXAMPLE_CASES.map((content,i)=>({name:'synthetic-'+i,content,finish_reason:'stop',requirePortion:true}));
cases.push({name:'unreliable',content:JSON.stringify({food_items:[],shared_plate_or_portion_ambiguous:false,unreliable_image:true,uncertainty_notes:[]}),finish_reason:'stop',requirePortion:true});
const old=JSON.parse(PORTION_EXAMPLE_CASES[0]);delete old.food_items[0].portion;cases.push({name:'legacy',content:JSON.stringify(old),finish_reason:'stop',requirePortion:false});
cases.push({name:'invalid',content:'{broken',finish_reason:'stop',requirePortion:true},{name:'truncated',content:PORTION_EXAMPLE_CASES[0],finish_reason:'length',requirePortion:true});
for(const c of cases){const p=parseFoodRecognition(c.content,{requirePortion:c.requirePortion});c.expected=c.finish_reason==='length'?null:p.ok?estimateRecognizedMeal(p.value):null;}
fs.writeFileSync(new URL('../tests/fixtures.json',import.meta.url),JSON.stringify(cases,null,2)+'\n');
