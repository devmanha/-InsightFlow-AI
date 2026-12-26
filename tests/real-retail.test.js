import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {parseCSV,clean,planQuestion,calculatePlan,categoricalRows,mayUseModel} from '../src/engine.js';
test('real retail CSV loads and answers filtered and grouped questions',()=>{
 const d=clean(parseCSV(fs.readFileSync(new URL('../examples/InsightFlow_Real_Retail_Sales.csv',import.meta.url),'utf8')));
 assert.equal(d.rows.length,13515);
 assert.equal(d.quality.duplicates,0);
 assert.deepEqual(d.numeric,['Units','Revenue','Sales Lines']);
 const cases=[
  ['What is the total revenue?',[[703890.73]]],
  ['Revenue from France',[[177954.08]]],
  ['France revenue',[[177954.08]]],
  ['Which country has the highest revenue?',[['Netherlands',272161.32]]],
  ['Which month has the highest revenue?',[['2011-10',100750.44]]],
  ['How many countries are there?',[[4]]]
 ];
 const round=rows=>rows.map(r=>r.map(v=>typeof v==='number'?Math.round(v*100)/100:v));
 for(const [q,expected] of cases){
   const p=planQuestion(q,d);
   assert.ok(p,q);
   assert.deepEqual(round(calculatePlan(p,d,d.rows).rows),expected,q);
 }
 assert.equal(mayUseModel('Please describe France revenue',d),false);
 assert.equal(categoricalRows(d).length,13515);
 assert.deepEqual(Object.keys(categoricalRows(d)[0]),['Country','Product']);
});

test('real retail display metadata is content-specific, not a filename or schema guess',async()=>{
 const {isRealRetail,metricFormat,metricLabel,answerPlan,sample}=await import('../src/engine.js');
 const raw=parseCSV(fs.readFileSync(new URL('../examples/InsightFlow_Real_Retail_Sales.csv',import.meta.url),'utf8'));
 const d=clean(raw);
 assert.equal(isRealRetail(d),true);
 assert.equal(isRealRetail(clean([raw[0],...raw.slice(1).reverse()])),true);
 const modified=raw.map(r=>r.slice());modified[1][4]='21.40';
 assert.equal(isRealRetail(clean(modified)),false);
 const generic=clean(raw.slice(0,3));
 assert.equal(isRealRetail(generic),false);
 assert.equal(isRealRetail(clean(sample())),false);
 assert.equal(metricFormat(d,'Revenue',703890.73),'£703,890.73');
 assert.equal(metricFormat(d,'Revenue',null),'—');
 for(const metric of ['Units','Sales Lines']){
  assert.equal(metricFormat(d,metric,100),'100');
  assert.ok(!metricFormat(d,metric,100000,true).includes('£'));
 }
 assert.equal(metricFormat(generic,'Revenue',100),'100');
 assert.match(metricLabel(d,'Revenue','average'),/Average Revenue per monthly country–product record/);
 assert.match(metricLabel(d,'Units','max'),/Maximum Units per monthly country–product record/);
 assert.equal(metricLabel(generic,'Revenue','average'),'Average Revenue');
 assert.match(answerPlan({op:'total',metric:'Revenue'},d,d.rows),/£703,890\.73/);
 assert.match(answerPlan({op:'average',metric:'Revenue'},d,d.rows),/Average Revenue per monthly country–product record: £52\.08/);
 assert.match(answerPlan({op:'max',metric:'Sales Lines'},d,d.rows),/Maximum Sales Lines per monthly country–product record: /);
 assert.doesNotMatch(answerPlan({op:'max',metric:'Sales Lines'},d,d.rows),/£/);
 assert.match(answerPlan({op:'group_top',metric:'Revenue',aggregate:'average',group:'Country'},d,d.rows),/Highest average Revenue per monthly country–product record by Country/);
 assert.doesNotMatch(answerPlan({op:'count'},d,d.rows),/£/);
});

test('every retail product is selectable and searchable without losing an active filter',async()=>{
 const {filterValuesFor,searchFilterValues}=await import('../src/engine.js');
 const d=clean(parseCSV(fs.readFileSync(new URL('../examples/InsightFlow_Real_Retail_Sales.csv',import.meta.url),'utf8')));
 const products=filterValuesFor(d,'Product');
 assert.equal(products.length,2274);
 assert.equal(searchFilterValues(products,'','').length,2274);
 const last=products.at(-1);
 assert.ok(searchFilterValues(products,last.toLowerCase(),'').includes(last));
 assert.deepEqual(searchFilterValues(products,'no_such_product_123','v:'+last),[last]);
 assert.deepEqual(searchFilterValues(products,'no_such_product_123',''),[]);
 assert.ok(d.rows.some(r=>r.Product===last));
});

test('monthly retail summaries are chronological in browser and SQL preview, rankings remain by value',async()=>{
 const {breakdown}=await import('../src/engine.js');
 const {previewQuery}=await import('../src/query.ts');
 const d=clean(parseCSV(fs.readFileSync(new URL('../examples/InsightFlow_Real_Retail_Sales.csv',import.meta.url),'utf8')));
 const expected=['2010-12',...Array.from({length:11},(_,i)=>'2011-'+String(i+1).padStart(2,'0'))];
 const p=planQuestion('Total revenue by month',d);
 assert.equal(p.op,'group_summary');
 const summary=previewQuery(p,d,d.rows);
 assert.deepEqual(summary.rows.map(r=>r[0]),expected);
 assert.match(summary.sql,/ORDER BY group_name ASC;/);
 assert.deepEqual(breakdown(d.rows,'Revenue','Date',true).map(r=>r.name),expected);
 assert.equal(Math.round(summary.rows.reduce((sum,r)=>sum+r[1],0)*100)/100,703890.73);
 const ranking=previewQuery({...p,op:'group_top',limit:3},d,d.rows);
 assert.equal(ranking.rows[0][0],'2011-10');
 assert.ok(ranking.rows[0][1]>=ranking.rows[1][1]&&ranking.rows[1][1]>=ranking.rows[2][1]);
 assert.match(ranking.sql,/ORDER BY value DESC, group_name ASC LIMIT 3;/);
 const bottom=previewQuery({...p,op:'group_bottom',limit:3},d,d.rows);
 assert.ok(bottom.rows[0][1]<=bottom.rows[1][1]&&bottom.rows[1][1]<=bottom.rows[2][1]);
 const categories=previewQuery({op:'group_summary',metric:'Revenue',group:'Country'},d,d.rows);
 assert.equal(categories.rows[0][0],'Netherlands');
 assert.match(categories.sql,/ORDER BY value DESC, group_name ASC;/);
});

test('README retains data attribution, licence and limitations without interview or company references',()=>{
 const readme=fs.readFileSync(new URL('../README.md',import.meta.url),'utf8');
 assert.doesNotMatch(readme,/Interview explanation|MNB Research|Heizen/i);
 assert.match(readme,/## Known limitations/);
 assert.match(readme,/UCI Online Retail dataset/);
 assert.match(readme,/CC BY 4\.0 license/);
});
